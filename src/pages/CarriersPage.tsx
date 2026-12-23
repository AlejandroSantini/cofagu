import React, { useState, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate, useParams } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { carrierSchema, type CarrierFormValues } from '../schemas/carrier.schema';
import { authService, carrierService } from '../api/services';

import { type Carrier, type User } from '../types';

import { getErrorMessage } from '../api/errorUtils';
import { PageHeader } from '../components/ui/PageHeader';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { SearchInput } from '../components/ui/SearchInput';
import { ErrorMessage } from '../components/ui/ErrorMessage';
import { useToast } from '../hooks/useToast';
import { useAutoRefresh } from '../hooks/useAutoRefresh';
import { Toast } from '../components/ui/Toast';
import { useConfirm } from '../hooks/useConfirm';
import { useAuthStore } from '../store/useAuthStore';
import {
  Plus, ChevronLeft, Save, Building,
  Mail, Phone, ShieldAlert, Key, Copy, Check, Info
} from 'lucide-react';
import CarrierList from '../components/carriers/CarrierList';
import CarrierDetails from '../components/carriers/CarrierDetails';

export const CarriersPage: React.FC = () => {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const [carriers, setCarriers] = useState<Carrier[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState('');
  const [page, setPage] = useState(1);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  // Paginación/búsqueda 100% server-side (search/page/limit se mandan
  // siempre, sin filtro de respaldo client-side) — ver CLAUDE.md,
  // "Buscadores y filtros". `paginationInfo` refleja lo que el backend
  // devuelva en `pagination`.
  const [paginationInfo, setPaginationInfo] = useState<{ total: number; page: number; limit: number } | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearchTerm(searchTerm), 300);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  // Comparamos contra el valor anterior (no un simple flag de "primera
  // corrida") porque bajo StrictMode (dev) React re-ejecuta este efecto una
  // vez de más al montar con el mismo valor — un flag booleano queda mal
  // seteado por esa repetición fantasma y dispara un refetch de más con la
  // búsqueda todavía vacía, que puede pisar el resultado ya filtrado si esa
  // respuesta vieja resuelve después.
  const prevSearchRef = React.useRef(debouncedSearchTerm);
  useEffect(() => {
    const prev = prevSearchRef.current;
    prevSearchRef.current = debouncedSearchTerm;
    if (prev === debouncedSearchTerm) {
      return;
    }
    setPage(1);
    setRefreshTrigger((n) => n + 1);
  }, [debouncedSearchTerm]);
  const [submitLoading, setSubmitLoading] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [error, setError] = useState('');

  // Credentials modal state
  const [credentialsModal, setCredentialsModal] = useState<{ email: string; password?: string } | null>(null);
  const [copied, setCopied] = useState(false);

  // Selected carrier detail state
  const [selectedCarrier, setSelectedCarrier] = useState<Carrier | null>(null);
  const [carrierDetailsLoading, setCarrierDetailsLoading] = useState(false);
  const [detailTab, setDetailTab] = useState<'DRIVERS' | 'TRUCKS' | 'USERS' | 'CANCELLATIONS'>('DRIVERS');
  const [cancelledApps, setCancelledApps] = useState<any[]>([]);
  const [cancelledLoading, setCancelledLoading] = useState(false);

  const { toast, showToast, hideToast } = useToast();
  const { isOpen: isDelOpen, data: delId, ask: askDelete, confirm: confirmDelete, cancel: cancelDelete } = useConfirm<number>();

  const canWrite = useAuthStore((state) => state.canWrite());
  const isLogistics = useAuthStore((state) => state.isLogistics());
  const isAdmin = useAuthStore((state) => state.isAdmin());

  // Cuentas de acceso por transportista, para la llave "Restablecer clave" del
  // listado (pedido de un admin: crea las cuentas desde acá, no desde
  // Personal / Usuarios). `GET /carriers` no trae los usuarios, pero
  // `GET /users` devuelve la lista COMPLETA sin paginar (confirmado contra el
  // backend real: ignora page/limit/search), así que alcanza con traerla una
  // vez y agrupar por carrierId. Solo ADMIN: el endpoint de reset es solo suyo.
  const [carrierAccounts, setCarrierAccounts] = useState<User[]>([]);
  const [accountsTrigger, setAccountsTrigger] = useState(0);
  useEffect(() => {
    if (!isAdmin) return;
    let ignore = false;
    authService.getUsers()
      .then((res) => {
        if (!ignore) setCarrierAccounts((res.data.data || []).filter((u) => u.role === 'CARRIER'));
      })
      .catch((err: unknown) => console.error('Error cargando cuentas de transportistas', err));
    return () => { ignore = true; };
  }, [isAdmin, accountsTrigger]);
  const accountsByCarrier = React.useMemo(() => {
    const map = new Map<number, User[]>();
    for (const u of carrierAccounts) {
      if (u.carrierId == null) continue;
      map.set(u.carrierId, [...(map.get(u.carrierId) ?? []), u]);
    }
    return map;
  }, [carrierAccounts]);


  const {
    register,
    handleSubmit,
    reset,
    setValue,
    formState: { errors, isValid }
  } = useForm<CarrierFormValues>({
    resolver: zodResolver(carrierSchema),
    mode: 'onChange',
    defaultValues: {
      name: '',
      cuit: '',
      contactEmail: '',
      contactPhone: '',
      password: ''
    }
  });

  // Pedido directo (auto-refresh, etc.) — no compite con el efecto de abajo,
  // así que no necesita guarda contra respuestas obsoletas.
  const fetchCarriers = async (targetPage: number = page) => {
    try {
      const res = await carrierService.getCarriers({
        page: targetPage,
        limit: 20,
        search: debouncedSearchTerm.trim() || undefined,
      });
      if (res.data.success) {
        setCarriers(res.data.data);
        setPaginationInfo(
          res.data.pagination
            ? {
                total: res.data.pagination.total,
                page: res.data.pagination.page ?? targetPage,
                limit: res.data.pagination.limit ?? 20,
              }
            : null,
        );
      }
    } catch (err) {
      console.error(err);
      setError('Error al cargar la lista de transportistas.');
    } finally {
      setLoading(false);
    }
  };

  // React (en dev, por StrictMode) puede disparar este efecto más de una vez
  // seguida, y con el debounce de la búsqueda puede haber un fetch viejo (sin
  // search) todavía en vuelo cuando ya se pidió uno nuevo (con search). Si el
  // viejo resuelve después, pisaría la lista filtrada con la vieja — por eso
  // la guarda `ignore` descarta cualquier respuesta que ya no corresponda a
  // este efecto.
  useEffect(() => {
    let ignore = false;
    (async () => {
      try {
        const res = await carrierService.getCarriers({
          page,
          limit: 20,
          search: debouncedSearchTerm.trim() || undefined,
        });
        if (ignore) return;
        if (res.data.success) {
          setCarriers(res.data.data);
          setPaginationInfo(
            res.data.pagination
              ? {
                  total: res.data.pagination.total,
                  page: res.data.pagination.page ?? page,
                  limit: res.data.pagination.limit ?? 20,
                }
              : null,
          );
        }
      } catch (err) {
        if (!ignore) {
          console.error(err);
          setError('Error al cargar la lista de transportistas.');
        }
      } finally {
        if (!ignore) setLoading(false);
      }
    })();
    return () => {
      ignore = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, refreshTrigger]);

  useAutoRefresh(() => fetchCarriers(page));

  useEffect(() => {
    let active = true;
    const fetchSelectedCarrier = async () => {
      if (!id) {
        if (active) setSelectedCarrier(null);
        return;
      }
      setCarrierDetailsLoading(true);
      setCancelledLoading(true);
      try {
        const [res, historyRes] = await Promise.allSettled([
          carrierService.getCarrier(Number(id)),
          carrierService.getCarrierHistory(Number(id))
        ]);

        if (active && res.status === 'fulfilled' && res.value.data.success) {
          setSelectedCarrier(res.value.data.data);
        }
        if (active && historyRes.status === 'fulfilled' && historyRes.value.data.success) {
          setCancelledApps(historyRes.value.data.data || []);
        }
      } catch (err) {
        console.error(err);
        if (active) showToast('Error al cargar detalles del transportista.', 'error');
      } finally {
        if (active) {
          setCarrierDetailsLoading(false);
          setCancelledLoading(false);
        }
      }
    };
    fetchSelectedCarrier();
    return () => { active = false; };
  }, [id]);

  const handleRowClick = async (carrier: Carrier) => {
    navigate(`/carriers/${carrier.id}`);
  };

  // Sin filtro de respaldo client-side a propósito: lo que se muestra es
  // exactamente lo que devuelve el backend para `search`/`page`/`limit`
  // (el backend pagina y busca de verdad, confirmado 2026-12-22).


  const handleEdit = (carrier: Carrier) => {
    navigate('/carriers');
    setEditingId(carrier.id);
    setValue('name', carrier.name);
    setValue('cuit', carrier.cuit);
    setValue('contactEmail', carrier.contactEmail || '');
    setValue('contactPhone', carrier.contactPhone);
    setValue('password', '');
    setShowForm(true);
  };

  const onSubmit = async (data: CarrierFormValues) => {
    setSubmitLoading(true);
    setError('');
    try {
      const payload: any = {
        name: data.name,
        cuit: data.cuit,
        contactPhone: data.contactPhone,
      };

      if (data.contactEmail && data.contactEmail.trim() !== '') {
        payload.contactEmail = data.contactEmail.trim();
      }

      if (data.password && data.password.trim() !== '') {
        payload.password = data.password.trim();
      }

      const res = editingId
        ? await carrierService.updateCarrier(editingId, payload)
        : await carrierService.createCarrier(payload);


      if (res.data.success) {
        // Si el CUIT ya existía (dado de alta por otra logística), el
        // backend ahora lo vincula en vez de devolver 409 — no hay forma
        // confiable de distinguir "recién creado" de "vinculado a uno ya
        // existente" desde la respuesta, así que para LOGISTICS usamos una
        // frase que es correcta en los dos casos.
        showToast(
          editingId
            ? 'Transportista actualizado con éxito'
            : isLogistics
              ? 'Transportista vinculado a tu logística con éxito'
              : 'Transportista creado con éxito',
        );
        const createdCarrier = res.data.data;
        handleBack();
        setLoading(true);
        await fetchCarriers();
        setAccountsTrigger((n) => n + 1);
        if (!editingId && !isLogistics && createdCarrier.user) {
          setCredentialsModal({
            email: createdCarrier.user.email,
            password: data.password || '12345'
          });
        }
      }
    } catch (err) {
      setError(getErrorMessage(err, 'Error al guardar el transportista.'));
    } finally {
      setSubmitLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!delId) return;
    setSubmitLoading(true);
    try {
      const res = await carrierService.deleteCarrier(delId);
      if (res.data.success) {
        showToast('Transportista eliminado con éxito');
        confirmDelete();
        navigate('/carriers');
        setLoading(true);
        fetchCarriers();
      }
    } catch (err) {
      setError(getErrorMessage(err, 'Error al eliminar el transportista.'));
      cancelDelete();
    } finally {
      setSubmitLoading(false);
    }
  };

  const handleBack = () => {
    setShowForm(false);
    setEditingId(null);
    reset({
      name: '',
      cuit: '',
      contactEmail: '',
      contactPhone: '',
      password: ''
    });
    setError('');
  };

  const handleCopyCredentials = () => {
    if (!credentialsModal) return;
    const text = `Email: ${credentialsModal.email}\nContraseña: ${credentialsModal.password || '12345'}`;
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="max-w-6xl mx-auto">
      <Toast message={toast.message} isVisible={toast.isVisible} onClose={hideToast} type={toast.type} />

      {/* Delete confirmation modal */}
      <Modal
        isOpen={isDelOpen}
        onClose={cancelDelete}
        onConfirm={handleDelete}
        title="Eliminar Transportista"
        description="¿Estás seguro de que deseas eliminar este transportista? Se desactivará de forma permanente."
        type="danger"
        confirmText="Eliminar"
        isLoading={submitLoading}
      />

      {/* Credentials modal */}
      <Modal
        isOpen={credentialsModal !== null}
        onClose={() => setCredentialsModal(null)}
        title="Credenciales de Acceso Creadas"
        confirmText="Copiar y Cerrar"
        onConfirm={() => { handleCopyCredentials(); setCredentialsModal(null); }}
      >
        {credentialsModal && (
          <div className="space-y-4 pt-2">
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Se ha creado automáticamente un usuario transportista (`CARRIER`) para el acceso a la plataforma. Comparte estos datos con la empresa:
            </p>
            <div className="bg-slate-50 dark:bg-zinc-800/50 p-4 rounded-md border border-slate-100 dark:border-zinc-800 space-y-3">
              <div>
                <span className="text-xs font-bold text-slate-400 block uppercase">Correo Electrónico</span>
                <span className="text-sm font-bold text-slate-800 dark:text-zinc-200">{credentialsModal.email}</span>
              </div>
              <div>
                <span className="text-xs font-bold text-slate-400 block uppercase">Contraseña</span>
                <span className="text-sm font-bold text-slate-800 dark:text-zinc-200 font-mono">{credentialsModal.password || '12345'}</span>
              </div>
            </div>
            <div className="flex gap-2 p-3 bg-amber-500/10 rounded-md text-amber-600 text-xs items-start">
              <Info size={16} className="mt-0.5 shrink-0" />
              <span>
                El transportista tiene la bandera `mustChangePassword` activa, por lo que el sistema le obligará a actualizar su contraseña inmediatamente después de su primer inicio de sesión.
              </span>
            </div>
            <Button
              variant="outline"
              icon={copied ? Check : Copy}
              iconClassName={copied ? 'text-emerald-500' : ''}
              onClick={handleCopyCredentials}
              className="w-full"
            >
              {copied ? 'Copiado' : 'Copiar al portapapeles'}
            </Button>
          </div>
        )}
      </Modal>

      {/* Header and action button */}
      <div className="flex flex-col gap-6 mb-8">
        <PageHeader
          title={showForm ? (editingId ? 'Editar Transportista' : 'Nuevo Transportista') : 'Empresas Transportistas'}
          description={showForm ? 'Completa los datos de la empresa transportista.' : 'Administra las empresas asociadas para la asignación de cargas.'}
        />
        {canWrite && (
          <div>
            <Button
              variant={showForm ? 'outline' : 'primary'}
              onClick={() => { if (showForm) handleBack(); else setShowForm(true); }}
              icon={showForm ? ChevronLeft : Plus}
              className="w-full md:w-fit px-8"
            >
              {showForm ? 'Volver al Listado' : 'Nuevo Transportista'}
            </Button>
          </div>
        )}
      </div>

      <ErrorMessage message={error} className="mb-6" />

      {showForm ? (
        <div className="bg-white dark:bg-zinc-900 rounded-md p-6 border border-slate-200 dark:border-zinc-800 shadow-sm">
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <Input label="Nombre / Razón Social" placeholder="Ej: Transportes del Norte S.A." icon={Building} {...register('name')} error={errors.name?.message} />
              <Input label="CUIT" placeholder="Ej: 30-12345678-9" icon={ShieldAlert} {...register('cuit')} error={errors.cuit?.message} />
              
              {!isLogistics && (
                <Input label="Email de Contacto (Usuario)" type="email" placeholder="Ej: contacto@transporte.com" icon={Mail} {...register('contactEmail')} error={errors.contactEmail?.message} />
              )}
              
              <Input label="Teléfono de Contacto" placeholder="Ej: 3446662836" icon={Phone} {...register('contactPhone')} error={errors.contactPhone?.message} />
              
              {!editingId && !isLogistics && (
                <Input label="Contraseña de Acceso (Opcional)" type="password" placeholder="Por defecto: 12345" icon={Key} {...register('password')} error={errors.password?.message} />
              )}
            </div>
            <div className="flex justify-end gap-3 pt-4 border-t border-slate-100 dark:border-zinc-800">
              <Button type="button" variant="secondary" onClick={handleBack}>Cancelar</Button>
              <Button type="submit" isLoading={submitLoading} disabled={!isValid} icon={Save}>Guardar</Button>
            </div>
          </form>
        </div>

      ) : selectedCarrier ? (
        <CarrierDetails
          carrier={selectedCarrier}
          loading={carrierDetailsLoading}
          detailTab={detailTab}
          setDetailTab={setDetailTab}
          onEdit={handleEdit}
          onBack={() => navigate('/carriers')}
          canWrite={canWrite}
          onCopyCredentials={handleCopyCredentials}
          credentialsModal={credentialsModal}
          copied={copied}
          cancelledApps={cancelledApps}
          cancelledLoading={cancelledLoading}
        />

      ) : (
        <div className="bg-white dark:bg-zinc-900 rounded-md border border-slate-200 dark:border-zinc-800 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-100 dark:border-zinc-800 flex items-center gap-3">
            <SearchInput
              containerClassName="w-full sm:w-64"
              placeholder="Buscar por nombre, CUIT, email o teléfono..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            <span className="shrink-0 text-xs bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400 px-3 py-1 rounded-full font-bold">
              Total: {paginationInfo?.total ?? carriers.length}
            </span>
          </div>
          <CarrierList
            carriers={carriers}
            loading={loading}
            onRowClick={handleRowClick}
            canWrite={canWrite}
            onDeleteConfirm={askDelete}
            accountsByCarrier={accountsByCarrier}
            // Server-side siempre, nunca el fallback de paginación local de
            // `Table` (que cortaría de a 10 por su cuenta). Con paginación
            // real del backend, pageSize = su `limit`. Sin ella (caso de
            // hoy), pageSize = la cantidad recibida: la tabla muestra TODO
            // sin armar páginas falsas — la ausencia de controles de
            // paginación reales es la señal de que falta el backend, no
            // algo para disimular acá.
            pagination={
              paginationInfo
                ? { total: paginationInfo.total, page, onPageChange: (p) => setPage(p) }
                : { total: carriers.length, page: 1, onPageChange: () => {} }
            }
            pageSize={paginationInfo ? paginationInfo.limit : Math.max(carriers.length, 1)}
          />
        </div>
      )}
    </div>
  );
};

export default CarriersPage;
