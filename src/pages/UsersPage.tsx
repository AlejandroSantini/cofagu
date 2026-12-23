import React, { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Users, Plus, ChevronLeft, Shield, Mail, Trash2, Save, Building, Copy, Check } from 'lucide-react';
import { authService, carrierService } from '../api/services';
import { PageHeader } from '../components/ui/PageHeader';
import { Input } from '../components/ui/Input';
import { Select } from '../components/ui/Select';
import { Button } from '../components/ui/Button';
import { Table } from '../components/ui/Table';
import { Modal } from '../components/ui/Modal';
import { Toast } from '../components/ui/Toast';
import { useToast } from '../hooks/useToast';
import { useAutoRefresh } from '../hooks/useAutoRefresh';
import { useConfirm } from '../hooks/useConfirm';
import { getErrorMessage } from '../api/errorUtils';
import { ErrorMessage } from '../components/ui/ErrorMessage';
import { SearchInput } from '../components/ui/SearchInput';
import { type User, type Carrier } from '../types';
import { ResetPasswordButton } from '../components/users/ResetPasswordButton';

export const UsersPage: React.FC = () => {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [carriers, setCarriers] = useState<Carrier[]>([]);
  const [fetching, setFetching] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  const { toast, showToast, hideToast } = useToast();
  const { isOpen: isDelOpen, data: delData, ask: askDelete, confirm: confirmDelete, cancel: cancelDelete } = useConfirm<number>();
  const [credentialsModal, setCredentialsModal] = useState<{ email: string; password: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const [formData, setFormData] = useState({
    name: '',
    email: '',
    password: '',
    role: 'EMPLOYEE',
    carrierId: '' as string | number
  });

  const loadUsers = async () => {
    try {
      const response = await authService.getUsers();
      if (response.data.success) {
        setUsers(response.data.data || []);
      }
    } catch (err) {
      console.error('Error loading users', err);
    } finally {
      setFetching(false);
    }
  };

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      try {
        const [usersRes, carriersRes] = await Promise.all([
          authService.getUsers(),
          carrierService.getCarriers()
        ]);
        if (mounted) {
          if (usersRes.data.success) {
            setUsers(usersRes.data.data || []);
          }
          if (carriersRes.data.success) {
            setCarriers(carriersRes.data.data || []);
          }
        }
      } catch (err) {
        console.error('Error loading initial data', err);
      } finally {
        if (mounted) setFetching(false);
      }
    };
    load();
    return () => { mounted = false; };
  }, []);

  useAutoRefresh(loadUsers);

  useEffect(() => {
    let active = true;
    const fetchSelectedUser = async () => {
      if (!id) {
        if (active) {
          setShowForm(false);
          setEditingId(null);
          setFormData({ name: '', email: '', password: '', role: 'EMPLOYEE', carrierId: '' });
        }
        return;
      }
      try {
        const res = await authService.getUser(Number(id));
        if (active && res.data.success) {
          const user = res.data.data;
          setEditingId(user.id);
          setFormData({
            name: user.name,
            email: user.email,
            password: '',
            role: user.role,
            carrierId: user.carrierId || ''
          });
          setShowForm(true);
        }
      } catch (err) {
        console.error(err);
        if (active) showToast('Error al cargar detalles del usuario.', 'error');
      }
    };
    fetchSelectedUser();
    return () => { active = false; };
  }, [id]);

  // Solo el personal propio: las cuentas de transportistas (164 de 187) se
  // manejan desde Transportistas, donde el admin las crea y ahora también les
  // restablece la clave (pedido explícito de un admin por video).
  //
  // Búsqueda en memoria A PROPÓSITO (excepción de CLAUDE.md, "Buscadores y
  // filtros"): `GET /users` devuelve la lista COMPLETA sin paginar e ignora
  // page/limit/search/role (confirmado contra el backend real 2026-12-22), así
  // que no hay páginas escondidas. Si el endpoint empieza a paginar, esto pasa
  // a `?search=` server-side.
  const staffUsers = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return users
      .filter((u) => u.role !== 'CARRIER')
      .filter((u) => !q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q));
  }, [users, search]);

  const handleEdit = (user: User) => {
    navigate(`/users/${user.id}`);
  };

  const handleDelete = async () => {
    if (!delData) return;
    setLoading(true);
    try {
      const response = await authService.deleteUser(delData);
      if (response.data.success) {
        loadUsers();
        showToast('Usuario eliminado');
        confirmDelete();
      }
    } catch (err) {
      setError(getErrorMessage(err, 'Error al eliminar usuario.'));
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    
    try {
      const payload: any = {
        name: formData.name,
        email: formData.email,
        role: formData.role as any,
        carrierId: formData.role === 'CARRIER' && formData.carrierId ? Number(formData.carrierId) : null
      };

      if (formData.password && formData.password.trim() !== '') {
        payload.password = formData.password.trim();
      }

      const response = editingId 
        ? await authService.updateUser(editingId, payload)
        : await authService.register(payload);

      if (response.data.success) {
        loadUsers();
        // Guardar antes de resetear el form: sin esto no hay forma de
        // volver a ver el email/contraseña recién creados para
        // reenviárselos a la persona (pedido explícito de un admin).
        if (!editingId) {
          setCredentialsModal({ email: formData.email, password: formData.password.trim() });
        }
        if (id) {
          navigate('/users');
        } else {
          setEditingId(null);
          setShowForm(false);
          setFormData({ name: '', email: '', password: '', role: 'EMPLOYEE', carrierId: '' });
        }
        showToast(editingId ? 'Usuario actualizado' : 'Usuario creado con éxito');
      }
    } catch (err) {
      setError(getErrorMessage(err, 'Error al guardar usuario.'));
    } finally {
      setLoading(false);
    }
  };

  const handleCopyCredentials = () => {
    if (!credentialsModal) return;
    const text = `Email: ${credentialsModal.email}\nContraseña: ${credentialsModal.password}`;
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const columns = [
    { 
      header: 'Usuario', 
      render: (u: User) => {
        const carrier = carriers.find(c => c.id === u.carrierId);
        return (
          <div>
            <p className="font-bold text-slate-900 dark:text-white">{u.name}</p>
            <p className="text-xs text-slate-500">{u.email}</p>
            {carrier && (
              <p className="text-xs text-emerald-600 dark:text-emerald-400 mt-1 font-semibold flex items-center gap-1.5">
                <Building size={14} className="shrink-0" />
                {carrier.name}
              </p>
            )}
          </div>
        );
      }
    },
    { 
      header: 'Rol', 
      render: (u: User) => (
        <span className={`inline-block whitespace-nowrap px-2.5 py-1 rounded-sm text-[10px] font-black uppercase tracking-wider ${
          u.role === 'ADMIN' ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400' :
          u.role === 'LOGISTICS' ? 'bg-purple-100 text-purple-700 dark:bg-purple-950/40 dark:text-purple-400' :
          u.role === 'TECHNICAL_CENTER' ? 'bg-cyan-100 text-cyan-800 dark:bg-cyan-950/40 dark:text-cyan-400' :
          u.role === 'CONTROL_VIAJES' || u.role === 'OPERATOR' ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-400' :
          u.role === 'PLAYERO' || u.role === 'GAS_STATION' ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-400' :
          u.role === 'CARRIER' ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-400' :
          'bg-slate-100 text-slate-600 dark:bg-zinc-800 dark:text-zinc-300'
        }`}>
          {u.role === 'ADMIN' ? 'ADMINISTRADOR' : u.role === 'EMPLOYEE' ? 'EMPLEADO: BALANZA' : u.role === 'PLAYERO' ? 'PLAYA DE CAMIONES' : u.role === 'GAS_STATION' ? 'COMBUSTIBLES' : u.role === 'TECHNICAL_CENTER' ? 'CENTRO AGROTÉCNICO' : u.role === 'OPERATOR' ? 'OPERADOR' : u.role === 'CONTROL_VIAJES' ? 'CONTROL VIAJES' : u.role === 'LOGISTICS' ? 'LOGÍSTICA' : u.role === 'CARRIER' ? 'TRANSPORTISTA' : u.role}
        </span>
      )
    },
    {
      header: 'Acciones',
      className: 'w-28',
      render: (u: User) => (
        <div className="flex items-center gap-1">
          <ResetPasswordButton users={[u]} />
          <Button variant="ghost" size="sm" icon={Trash2} iconClassName="text-rose-600" onClick={() => askDelete(u.id)} title="Eliminar" />
        </div>
      )
    }
  ];

  return (
    <div className="max-w-6xl mx-auto">
      {/* Toast */}
      <Toast 
        message={toast.message} 
        isVisible={toast.isVisible} 
        onClose={hideToast} 
        type={toast.type} 
      />

      {/* Delete Modal */}
      <Modal
        isOpen={isDelOpen}
        onClose={cancelDelete}
        onConfirm={handleDelete}
        title="Eliminar Usuario"
        description="¿Estás seguro de que deseas eliminar este acceso al sistema? El usuario no podrá volver a ingresar."
        type="danger"
        confirmText="Eliminar Usuario"
        isLoading={loading}
      />

      {/* Credentials modal */}
      <Modal
        isOpen={credentialsModal !== null}
        onClose={() => setCredentialsModal(null)}
        title="Credenciales de Acceso Creadas"
        confirmText="Copiar y Cerrar"
        onConfirm={() => { handleCopyCredentials(); setCredentialsModal(null); }}
        hideIcon
      >
        {credentialsModal && (
          <div className="space-y-4 pt-2">
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Se creó el usuario. Comparte estos datos con la persona que va a usarlo:
            </p>
            <div className="bg-slate-50 dark:bg-zinc-800/50 p-4 rounded-md border border-slate-100 dark:border-zinc-800 space-y-3">
              <div>
                <span className="text-xs font-bold text-slate-400 block uppercase">Correo Electrónico</span>
                <span className="text-sm font-bold text-slate-800 dark:text-zinc-200">{credentialsModal.email}</span>
              </div>
              <div>
                <span className="text-xs font-bold text-slate-400 block uppercase">Contraseña</span>
                <span className="text-sm font-bold text-slate-800 dark:text-zinc-200 font-mono">{credentialsModal.password}</span>
              </div>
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

      <div className="flex flex-col gap-4 mb-8">
        <PageHeader 
          title={showForm ? (editingId ? "Editar Personal" : "Registrar Personal") : "Gestión de Personal"}
          description={showForm ? "Modifica los datos de acceso." : "Usuarios del personal y logísticas. Las cuentas de transportistas se manejan desde Transportistas. Hacé clic en una fila para editar."}
        />
        <Button 
          variant={showForm ? "outline" : "primary"}
          onClick={() => {
            if (showForm) {
              if (id) navigate('/users');
              else {
                setEditingId(null);
                setFormData({ name: '', email: '', password: '', role: 'EMPLOYEE', carrierId: '' });
                setShowForm(false);
              }
            } else {
              navigate('/users');
              setEditingId(null);
              setFormData({ name: '', email: '', password: '', role: 'EMPLOYEE', carrierId: '' });
              setShowForm(true);
            }
          }}
          icon={showForm ? ChevronLeft : Plus}
          className="w-full md:w-fit px-8"
        >
          {showForm ? "Volver al Listado" : "Nuevo Usuario"}
        </Button>
      </div>

      <ErrorMessage message={error} className="mb-8" />

      {showForm ? (
        <div className="bg-white dark:bg-zinc-900 rounded-md p-4 md:p-8 pb-8 md:pb-10 border border-slate-200 dark:border-zinc-800 shadow-sm">
          <form onSubmit={handleSubmit} className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-6">
              <Input 
                label="Nombre Completo"
                placeholder="Ej: Juan Pérez"
                icon={Users}
                value={formData.name}
                onChange={(e) => setFormData({...formData, name: e.target.value})}
                required
              />
              <Input 
                label="Correo Electrónico"
                type="email"
                placeholder="juan@empresa.com"
                icon={Mail}
                value={formData.email}
                onChange={(e) => setFormData({...formData, email: e.target.value})}
                required
              />
              <Input 
                label={editingId ? "Nueva Contraseña (Opcional)" : "Contraseña"}
                type="password"
                placeholder={editingId ? "Dejar en blanco para mantener" : "••••••••"}
                icon={Shield}
                value={formData.password}
                onChange={(e) => setFormData({...formData, password: e.target.value})}
                required={!editingId}
                autoComplete="new-password"
              />
              <Select 
                label="Rol de Usuario"
                icon={Shield}
                options={[
                  { value: 'ADMIN', label: 'Empleado: Administrador' },
                  { value: 'EMPLOYEE', label: 'Empleado: Balanza (Carga)' },
                  { value: 'PLAYERO', label: 'Empleado: Playa de Camiones' },
                  { value: 'GAS_STATION', label: 'Empleado: Combustibles' },
                  { value: 'TECHNICAL_CENTER', label: 'Empleado: Centro Agrotécnico (Visualización)' },
                  { value: 'OPERATOR', label: 'Empleado: Operador' },
                  { value: 'CONTROL_VIAJES', label: 'Empleado: Control de Viajes (Descarga / CTG)' },
                  // Las cuentas de transportista se crean desde Transportistas;
                  // la opción queda solo para editar una que ya lo sea.
                  ...(editingId && formData.role === 'CARRIER' ? [{ value: 'CARRIER', label: 'Transportistas' }] : []),
                  { value: 'LOGISTICS', label: 'Logísticas' }
                ]}
                value={formData.role}
                onChange={(e) => setFormData({...formData, role: e.target.value})}
                required
              />



              {formData.role === 'CARRIER' && (
                <Select 
                  label="Transportista Asociado"
                  icon={Building}
                  options={[
                    { value: '', label: 'Seleccione un transportista' },
                    ...carriers.map((c) => ({ value: String(c.id), label: c.name }))
                  ]}
                  value={String(formData.carrierId)}
                  onChange={(e) => setFormData({...formData, carrierId: e.target.value})}
                  required
                />
              )}
            </div>
            <div className="flex justify-end pt-4">
              <Button type="submit" className="w-full md:w-72" isLoading={loading} icon={Save}>
                {editingId ? 'Guardar Cambios' : 'Crear Cuenta'}
              </Button>
            </div>
          </form>
        </div>
      ) : (
        <div className="bg-white dark:bg-zinc-900 rounded-md border border-slate-200 dark:border-zinc-800 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-100 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <SearchInput
              containerClassName="w-full sm:w-64"
              placeholder="Buscar por nombre o email..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <span className="shrink-0 self-start sm:self-auto text-xs bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400 px-3 py-1 rounded-full font-bold">
              Total: {staffUsers.length}
            </span>
          </div>
          <Table
            columns={columns}
            data={staffUsers}
            isLoading={fetching}
            onRowClick={handleEdit}
            emptyMessage={search.trim() ? 'No hay usuarios que coincidan con la búsqueda.' : 'No hay usuarios cargados.'}
          />
        </div>
      )}
    </div>
  );
};
