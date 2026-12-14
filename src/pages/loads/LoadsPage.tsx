import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { loadService, driverService, truckService } from '../../api/services';
import { type Load, type Driver, type Truck, type Application, type ScaleLoadSearchResult } from '../../types';
import { getErrorMessage } from '../../api/errorUtils';
import { isQuotaFullApplication, QUOTA_FULL_LABEL, QUOTA_FULL_MESSAGE } from '../../utils/cupos';
import { findSubloadForApplication } from '../../utils/subloads';
import { QuotaFullBadge } from '../../components/loads/QuotaFullBadge';
import { dateOnlyToISOString } from '../../utils/dateOnly';
import { type LoadFormValues } from '../../schemas/load.schema';
import { PageHeader } from '../../components/ui/PageHeader';
import { Button } from '../../components/ui/Button';
import { SearchInput } from '../../components/ui/SearchInput';
import { Modal } from '../../components/ui/Modal';
import { Input } from '../../components/ui/Input';
import { Table } from '../../components/ui/Table';
import { Badge } from '../../components/ui/Badge';
import { useNotificationStore } from '../../store/useNotificationStore';
import { ErrorMessage } from '../../components/ui/ErrorMessage';
import { Skeleton } from '../../components/ui/Skeleton';




import { useToast } from '../../hooks/useToast';
import { useAutoRefresh } from '../../hooks/useAutoRefresh';
import { Toast } from '../../components/ui/Toast';
import { useConfirm } from '../../hooks/useConfirm';
import { useAuthStore } from '../../store/useAuthStore';

// Tabs, Form & Details Subcomponents (Local to Page Module)
import { LoadsTable } from './LoadsTable';
import { LoadForm } from './LoadForm';
import { LoadDetails } from './LoadDetails';
import { PendingUnloadedBanner } from '../../components/loads/PendingUnloadedAlert';
import { usePendingUnloadedStore } from '../../store/usePendingUnloadedStore';

import { Plus, ChevronLeft, AlertTriangle, Layers } from 'lucide-react';

// Balanza: carga que el camión canceló (o que fue rechazada). Solo aparece
// al buscar una patente puntual — sin búsqueda el backend ya la saca.
const isScaleLoadCancelled = (r: ScaleLoadSearchResult) =>
  r.isCancelled === true || r.status === 'CANCELLED' || r.status === 'REJECTED';

export const LoadsPage: React.FC = () => {
  const navigate = useNavigate();
  const { id: routeId } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const id = routeId || searchParams.get('id');
  const user = useAuthStore((state) => state.user);
  const isCarrier = user?.role === 'CARRIER';
  const isPlayero = user?.role === 'PLAYERO' || user?.role === 'GAS_STATION';
  const isEmployee = user?.role === 'EMPLOYEE';
  const canWrite = useAuthStore((state) => state.canWrite()) && !isPlayero;


  const [loads, setLoads] = useState<Load[]>([]);
  // "Canceladas": postulaciones canceladas por el transportista ANTES de
  // ser aceptadas nunca llegan a tener un registro de carga (Load) — por
  // eso /loads?status=CANCELLED siempre viene vacío (confirmado contra el
  // backend real). Se resuelven aparte con getCancelledApplications();
  // mientras esa ruta no exista en el backend (hoy 404), esto queda en
  // null y la pestaña muestra el mensaje de "no disponible todavía".
  const [cancelledApps, setCancelledApps] = useState<Application[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitLoading, setSubmitLoading] = useState(false);
  const [showForm, setShowForm] = useState(false);
  // Viaje en edición (solo su creador: `canEdit`). Mientras no es null el
  // formulario se muestra precargado en lugar del detalle.
  const [editingTrip, setEditingTrip] = useState<Load | null>(null);
  // "Editar" desde la tabla: se navega al detalle y, cuando llega el viaje
  // completo (GET /trips/:id, con grupos y excluidos), se abre el formulario.
  const [pendingEditTripId, setPendingEditTripId] = useState<number | null>(null);
  const [editMaxTrucksError, setEditMaxTrucksError] = useState('');
  const [selectedLoad, setSelectedLoad] = useState<Load | null>(null);
  
  // Filtering & Selection for Assignment
  const [activeTab, setActiveTab] = useState<'ACTIVE' | 'ASSIGNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED'>(isEmployee ? 'ASSIGNED' : 'ACTIVE');

  const [selectedAppId, setSelectedAppId] = useState<number | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [selectedCarrierId, setSelectedCarrierId] = useState<number | null>(() => isCarrier ? user?.carrierId || null : null);
  const [carrierDrivers, setCarrierDrivers] = useState<Driver[]>([]);
  const [carrierTrucks, setCarrierTrucks] = useState<Truck[]>([]);
  const [refreshTrigger, setRefreshTrigger] = useState(0);

  const [error, setError] = useState('');
  const { toast, showToast, hideToast } = useToast();
  const { isOpen: isDelOpen, data: delId, ask: askDelete, confirm: confirmDelete, cancel: cancelDelete } = useConfirm<number | string>();
  const {
    isOpen: isCloseCuposOpen,
    data: closeCuposData,
    ask: askCloseCupos,
    confirm: confirmCloseCupos,
    cancel: cancelCloseCupos,
  } = useConfirm<{ id: number | string; minTrucks: number; currentMaxTrucks: number }>();
  // Cuántos cupos totales dejar (editable) — por defecto arranca en el
  // mínimo (cierra todos los restantes, comportamiento de antes), pero se
  // puede subir hasta currentMaxTrucks para sacar solo algunos y dejar el
  // resto todavía disponible (pedido explícito de ADMIN).
  const [closeCuposInput, setCloseCuposInput] = useState('');

  const triggerRefresh = () => setRefreshTrigger(prev => prev + 1);

  // Auto-refresh using global configuration interval
  useAutoRefresh(triggerRefresh);

  // Buscador del Control de Combustible (rol PLAYERO/GAS_STATION): filtra
  // server-side (GET /loads?search=...), no en el cliente. Debounce de
  // 300ms antes de disparar el fetch.
  const [plateSearch, setPlateSearch] = useState('');
  const [debouncedPlateSearch, setDebouncedPlateSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedPlateSearch(plateSearch), 300);
    return () => clearTimeout(timer);
  }, [plateSearch]);

  // Buscador unificado de Balanza (ADMIN/EMPLOYEE): un solo ?search= que
  // junta ASSIGNED + IN_PROGRESS + COMPLETED (no hace falta cambiar de
  // pestaña para ver si un transportista está en viaje o ya descargó).
  // Pedido explícito por WhatsApp, implementado por backend 2026-09-26.
  //
  // Además es la vista DEFAULT de las pestañas Asignados/En Curso/
  // Completadas para estos roles (no solo al escribir algo en el
  // buscador) — confirmado contra el backend real que el endpoint
  // funciona igual sin `search` (devuelve todo). Antes, sin buscar nada,
  // esas pestañas caían en `LoadsTable` (columnas de viaje genéricas:
  // Fecha/Ruta/Cereal/Tarifa, sin Patente/Chofer/CTG/Estado) — balanza
  // reportó que "solo le muestra los datos al filtrar" (WhatsApp,
  // 2026-10-10). Se filtra client-side por `activeTab` cuando no hay
  // término de búsqueda; al buscar, se muestran los resultados de
  // cualquier estado (comportamiento ya existente, sin cambios).
  const isBalanceSearchRole = user?.role === 'ADMIN' || isEmployee;
  const [scaleSearchResults, setScaleSearchResults] = useState<ScaleLoadSearchResult[] | null>(null);
  const [scaleSearchLoading, setScaleSearchLoading] = useState(false);
  // Sin búsqueda el backend devuelve solo ASSIGNED + IN_PROGRESS (los que
  // balanza todavía espera; los cancelados desaparecen solos). Completadas
  // ya no viene en esa vista general, así que se pide por estado.
  const scaleStatusParam =
    !debouncedPlateSearch.trim() && activeTab === 'COMPLETED' ? 'COMPLETED' : undefined;
  useEffect(() => {
    let active = true;
    if (!isBalanceSearchRole) {
      setScaleSearchResults(null);
      return;
    }
    setScaleSearchLoading(true);
    loadService.searchScaleLoads(debouncedPlateSearch.trim(), scaleStatusParam)
      .then((res) => {
        // Validar que sea array: al pedirse siempre (no solo al buscar),
        // puede pisar un mock de otro endpoint con patrón amplio
        // ("**/api/loads*") pensado para otra cosa — ignorarlo en vez de
        // romper el render es más seguro que confiar ciegamente en la forma.
        if (active && res.data && res.data.success !== false && Array.isArray(res.data.data)) {
          setScaleSearchResults(res.data.data);
        } else if (active) {
          setScaleSearchResults(null);
        }
      })
      .catch((err) => {
        // Endpoint nuevo (GET /loads/scale/loads/search) — si todavía no
        // está desplegado o falla, no rompemos la pantalla: se cae de
        // nuevo a la búsqueda de siempre, acotada a la pestaña actual.
        console.warn('GET /loads/scale/loads/search no disponible:', err);
        if (active) setScaleSearchResults(null);
      })
      .finally(() => {
        if (active) setScaleSearchLoading(false);
      });
    return () => { active = false; };
  }, [isBalanceSearchRole, debouncedPlateSearch, refreshTrigger, scaleStatusParam]);

  // Balanza: cuando llega una push con la app abierta (típicamente
  // "🚨 Camión canceló carga", TRIP_CANCELLED) se refresca la grilla al
  // toque para que el camión cancelado salga de la espera. No se filtra por
  // `type` (TRIP_CANCELLED / TRIP_REJECTED / …): cualquier push puede
  // cambiar la grilla y un refresco de más no cuesta nada.
  const lastPushAt = useNotificationStore((s) => s.lastPush?.at);
  useEffect(() => {
    if (!isBalanceSearchRole || !lastPushAt) return;
    setRefreshTrigger((prev) => prev + 1);
  }, [isBalanceSearchRole, lastPushAt]);

  // Sin término de búsqueda, respeta la pestaña activa (mismo criterio que
  // tenía `loads` antes); buscando, muestra cualquier estado (cross-tab).
  const scaleTabResults = React.useMemo(() => {
    if (scaleSearchResults === null) return null;
    if (debouncedPlateSearch.trim()) return scaleSearchResults;
    return scaleSearchResults.filter((r) => r.status === activeTab);
  }, [scaleSearchResults, debouncedPlateSearch, activeTab]);
  // ASSIGNED/IN_PROGRESS/COMPLETED son los únicos estados que trae este
  // endpoint — "Disponibles" (ACTIVE, viajes sin camión asignado todavía)
  // sigue resolviéndose con el `loads`/`getTrips` de siempre más abajo.
  const isScaleTab = activeTab === 'ASSIGNED' || activeTab === 'IN_PROGRESS' || activeTab === 'COMPLETED';
  const showScaleTable =
    isBalanceSearchRole && scaleTabResults !== null && (isScaleTab || !!debouncedPlateSearch.trim());

  useEffect(() => {
    let active = true;
    const fetchLoads = async () => {
      // En Control de Combustible, si ya hay datos en pantalla (típico de
      // una búsqueda mientras se escribe), no volver a mostrar el skeleton.
      if (!(isPlayero && loads.length > 0)) setLoading(true);
      setError('');

      if (activeTab === 'CANCELLED' && !isPlayero) {
        try {
          const res = await loadService.getCancelledApplications();
          if (active && res.data && res.data.success !== false) {
            setCancelledApps(res.data.data);
            setLoads([]);
          }
        } catch (err) {
          // Pendiente de backend (ver prompt de "GET /loads/applications/
          // cancelled" — hoy 404). No es un error real de la app: se
          // muestra el mensaje de "todavía no disponible" en vez de un
          // toast de error.
          console.warn('GET /loads/applications/cancelled no disponible todavía:', err);
          if (active) setCancelledApps(null);
        } finally {
          if (active) setLoading(false);
        }
        return;
      }

      try {
        // Combustible: se arma con /loads?status=ASSIGNED (un registro por
        // camión ya asignado), NO con /trips?status=ACTIVE. Un viaje
        // desaparece de "ACTIVE" apenas se llenan todos sus cupos, y con
        // eso el camión ya asignado dejaba de verse acá aunque siguiera
        // esperando cargar combustible (confirmado contra el backend real).
        // Además, /loads?status=ASSIGNED ya excluye los que despacharon
        // (IN_PROGRESS/COMPLETED) — el combustible se carga antes que el
        // cereal, así que un camión que ya salió no debe seguir en la cola.
        const loadParams: { status?: string; search?: string } = { status: isPlayero ? 'ASSIGNED' : activeTab };
        // Buscador por transportista/patente/chofer: server-side (?search=),
        // confirmado contra el backend real que ya lo soporta en /loads
        // (no en /trips — por eso queda afuera de "Disponibles"). Pedido
        // explícito para Balanza (EMPLOYEE) y ahora también ADMIN/staff:
        // encontrar rápido un transportista para cargar CTG/kg sin
        // scrollear "Asignados"/"En Curso"/"Completadas".
        if ((isPlayero || activeTab !== 'ACTIVE') && debouncedPlateSearch.trim()) {
          loadParams.search = debouncedPlateSearch.trim();
        }
        const res = isPlayero
          ? await loadService.getLoads(loadParams)
          : activeTab === 'ACTIVE'
            ? await loadService.getTrips(loadParams)
            : await loadService.getLoads(loadParams);
        if (active && res.data && res.data.success !== false) {
          const rawData: Load[] = Array.isArray(res.data) ? res.data : res.data.data;
          // El backend a veces devuelve viajes/cargas CANCELLED o REJECTED
          // mezclados aunque se filtre por otro status. La pestaña de
          // Canceladas se resuelve aparte (más arriba, con
          // getCancelledApplications) — acá nunca deben quedar "flotando".
          const filtered = rawData.filter((l) => (l.status as string) !== 'CANCELLED' && (l.status as string) !== 'REJECTED');
          setLoads(filtered);
        }
      } catch (err) {
        console.error(err);
        if (active) setError('Error al cargar la información de cargas.');
      } finally {
        if (active) setLoading(false);
      }
    };
    fetchLoads();
    return () => { active = false; };
  }, [activeTab, refreshTrigger, isPlayero, debouncedPlateSearch]);


  useEffect(() => {
    let active = true;
    const fetchSelectedLoad = async () => {
      if (!id) {
        if (active) setSelectedLoad(null);
        return;
      }

      setError('');
      try {
        let res;
        const type = searchParams.get('type');
        if (type === 'trip') {
          res = await loadService.getTrip(Number(id));
        } else if (type === 'load') {
          res = await loadService.getLoad(Number(id));
        } else {
          // Fallback if URL is accessed directly without type parameter
          if (activeTab === 'ACTIVE') {
            try {
              res = await loadService.getTrip(Number(id));
            } catch {
              res = await loadService.getLoad(Number(id));
            }
          } else {
            try {
              res = await loadService.getLoad(Number(id));
            } catch {
              res = await loadService.getTrip(Number(id));
            }
          }
        }
        
        if (active && res.data && res.data.success !== false) {
          setSelectedLoad(res.data.data || res.data);
          setLoadError(false);
        } else if (active) {
          setLoadError(true);
        }
      } catch (err) {
        console.error(err);
        if (active) {
          setLoadError(true);
          showToast('Error al cargar detalle del viaje.', 'error');
        }
      }
    };
    fetchSelectedLoad();
    return () => { active = false; };
  }, [id, refreshTrigger, activeTab]);

  // Load details refresh helper after action mutations
  const refreshDetails = async () => {
    triggerRefresh();
  };



  const isLogistics = user?.role === 'LOGISTICS';

  // Carga camiones/choferes SOLO cuando el carrier abre el modal de postulación
  // o cuando se está creando un viaje (showForm). NO en cada refresh del detalle.
  const fetchCarrierResources = useCallback(async () => {
    try {
      const tripId = selectedLoad?.id ? Number(selectedLoad.id) : undefined;
      const params = {
        ...(selectedCarrierId ? { carrierId: selectedCarrierId } : {}),
        ...(tripId ? { tripId } : {}),
        available: true, // Siempre pedir solo los disponibles al postular
        // GET /trucks pagina en 20 por defecto sin `limit` — un
        // transportista con más de 20 camiones no veía todos los
        // disponibles para elegir al postularse. Ver nota en
        // CarrierDocumentsPage.tsx.
        limit: 1000,
      };
      const [drvRes, trkRes] = await Promise.all([
        driverService.getDrivers(params),
        truckService.getTrucks(params)
      ]);
      if (drvRes.data.success) setCarrierDrivers(drvRes.data.data);
      if (trkRes.data.success) setCarrierTrucks(trkRes.data.data);
    } catch (err) {
      console.error(err);
    }
  }, [selectedCarrierId, selectedLoad]);

  // Solo auto-fetch cuando cambia el carrierId en el formulario de creación de viaje
  useEffect(() => {
    if (showForm) {
      fetchCarrierResources();
    }
  }, [selectedCarrierId, showForm]);


  // Ajuste de estado durante el render (no en un effect): apenas llega el
  // viaje pedido desde la tabla, se abre su edición.
  if (
    pendingEditTripId != null &&
    selectedLoad &&
    Number(selectedLoad.id) === pendingEditTripId &&
    selectedLoad.loads !== undefined
  ) {
    setPendingEditTripId(null);
    setError('');
    setEditMaxTrucksError('');
    setEditingTrip(selectedLoad);
  }

  const handleEditFromTable = (load: Load) => {
    const tripId = Number(load.tripId || load.id);
    setPendingEditTripId(tripId);
    navigate(`/loads/${tripId}?type=trip`);
  };

  const handleRowClick = async (load: Load) => {
    // If we're clicking a Load object (from a non-ACTIVE tab), navigate to its parent Trip ID
    // so we can see the full trip context (with all trucks) in the detail view.
    const targetId = load.tripId || load.id;
    // We navigate to parent trip ID so we can see the full trip context
    navigate(`/loads/${targetId}?type=trip`);
    setSelectedAppId(null);
    if (!isCarrier && !isLogistics) {
      setSelectedCarrierId(null);
      setCarrierDrivers([]);
      setCarrierTrucks([]);
    }
  };


  // `forUpdate`: `isCombo` no se manda al editar (no se puede convertir un
  // viaje publicado en combo ni al revés; el checkbox queda bloqueado).
  const buildTripPayload = (data: LoadFormValues, forUpdate = false) => {
    const { isCombo, leg2Origin, leg2Destination, leg2Cargo, leg2LoadingDate, leg2Notes, ...rest } = data;
    return {
      ...rest,
      maxTrucks: Number(data.maxTrucks),
      loadingDate: dateOnlyToISOString(data.loadingDate),
      quotaDate: dateOnlyToISOString(data.quotaDate),
      date: dateOnlyToISOString(data.loadingDate),
      ...(isCombo
        ? {
            ...(forUpdate ? {} : { isCombo: true }),
            leg2Origin: leg2Origin?.trim(),
            leg2Destination: leg2Destination?.trim(),
            leg2Cargo: leg2Cargo?.trim(),
            leg2LoadingDate: leg2LoadingDate ? dateOnlyToISOString(leg2LoadingDate) : null,
            leg2Notes: leg2Notes?.trim() || null,
          }
        : {}),
    };
  };

  const onSubmitEdit = async (data: LoadFormValues) => {
    if (!editingTrip) return;
    setSubmitLoading(true);
    setError('');
    setEditMaxTrucksError('');
    try {
      const res = await loadService.updateTrip(editingTrip.id, buildTripPayload(data, true));
      if (res.data && res.data.success !== false) {
        showToast('Viaje actualizado con éxito');
        setEditingTrip(null);
        await refreshDetails();
        triggerRefresh();
      }
    } catch (err) {
      const status = axios.isAxiosError(err) ? err.response?.status : undefined;
      const message = getErrorMessage(err, 'Error al guardar los cambios del viaje.');
      if (status === 403) {
        // Solo el creador puede editar: se cierra el formulario.
        showToast(message, 'error');
        setEditingTrip(null);
      } else if (status === 404) {
        showToast(message, 'error');
        setEditingTrip(null);
        navigate('/loads');
        triggerRefresh();
      } else if (status === 400 && /cupo de camiones/i.test(message)) {
        setEditMaxTrucksError(message);
      } else if (status === 400 && /no se puede editar/i.test(message)) {
        // El viaje ya finalizó o se canceló mientras se editaba.
        showToast(message, 'error');
        setEditingTrip(null);
        await refreshDetails();
      } else {
        setError(message);
      }
    } finally {
      setSubmitLoading(false);
    }
  };

  const onSubmit = async (data: LoadFormValues) => {
    setSubmitLoading(true);
    setError('');
    try {
      const res = await loadService.createTrip(buildTripPayload(data));
      if (res.data && res.data.success !== false) {
        showToast('Carga publicada con éxito');
        handleBack();
        triggerRefresh();
      }
    } catch (err) {
      setError(getErrorMessage(err, 'Error al publicar la carga.'));
    } finally {
      setSubmitLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!delId) return;
    setSubmitLoading(true);
    try {
      const targetLoad = (selectedLoad && (selectedLoad.id === delId || String(selectedLoad.id) === String(delId))) 
        ? selectedLoad 
        : loads.find(l => l.id === delId || String(l.id) === String(delId));

      if (targetLoad && targetLoad.loads && targetLoad.loads.length > 0) {
        // Un camión recién ASIGNADO (sin CTG, no salió todavía) se puede
        // cancelar en bloque sin riesgo — confirmado contra el backend
        // real. Lo que hay que proteger es lo que ya salió con carga (en
        // curso, demorado) o ya completó. Defensa en profundidad: el botón
        // ya queda deshabilitado en ese caso (ver LoadDetails), esto es
        // solo por si se llega acá por otro camino.
        const inTransitOrCompleted = targetLoad.loads.filter((l: any) =>
          ['IN_PROGRESS', 'DELAYED', 'COMPLETED'].includes(l.status),
        );
        if (inTransitOrCompleted.length > 0) {
          showToast(
            'Este viaje ya tiene camiones en curso, demorados o completados — no se puede cancelar la publicación completa sin afectarlos. Para liberar un cupo puntual, cancelá esa postulación individual desde su tarjeta.',
            'error',
          );
          confirmDelete();
          return;
        }
      }

      let isTrip = activeTab === 'ACTIVE';
      if (selectedLoad) {
        // En vista de detalle, sabemos si es viaje porque tiene array de loads/applications
        isTrip = searchParams.get('type') === 'trip' || (selectedLoad.loads !== undefined && selectedLoad.applications !== undefined);
      } else if (searchParams.get('type')) {
        isTrip = searchParams.get('type') === 'trip';
      }
      
      const res = isTrip 
        ? await loadService.deleteTrip(delId) 
        : await loadService.deleteLoad(delId);
      if (res.status === 204 || (res.data && res.data.success !== false) || !res.data) {
        showToast('Carga cancelada/eliminada correctamente');
        confirmDelete();
        navigate('/loads');
        triggerRefresh();
      }
    } catch (err) {
      setError(getErrorMessage(err, 'Error al eliminar la carga.'));
      cancelDelete();
    } finally {
      setSubmitLoading(false);
    }
  };

  const handleCloseRemainingCupos = async () => {
    if (!closeCuposData) return;
    const newMaxTrucks = Number(closeCuposInput);
    if (
      !Number.isInteger(newMaxTrucks) ||
      newMaxTrucks < closeCuposData.minTrucks ||
      newMaxTrucks > closeCuposData.currentMaxTrucks
    ) {
      return;
    }
    setSubmitLoading(true);
    try {
      const res = await loadService.updateTrip(closeCuposData.id, {
        maxTrucks: newMaxTrucks,
      });
      if (res.data && res.data.success !== false) {
        showToast(
          newMaxTrucks === closeCuposData.minTrucks
            ? 'Se cerraron los cupos restantes. Los camiones ya asignados no se vieron afectados.'
            : `Cupos actualizados a ${newMaxTrucks}. Los camiones ya asignados no se vieron afectados.`,
          'success',
        );
        confirmCloseCupos();
        refreshDetails();
        triggerRefresh();
      }
    } catch (err) {
      showToast(getErrorMessage(err, 'Error al actualizar los cupos.'), 'error');
    } finally {
      setSubmitLoading(false);
    }
  };

  const handleApply = async (notes: string, driverId: number, truckId: number): Promise<boolean> => {
    if (!selectedLoad) return false;

    // For LOGISTICS, resolve carrierId from selected driver or truck if user.carrierId is null
    let targetCarrierId = user?.carrierId;
    if (!targetCarrierId && isLogistics) {
      const drv = carrierDrivers.find(d => d.id === driverId);
      const trk = carrierTrucks.find(t => t.id === truckId);
      targetCarrierId = drv?.carrierId || trk?.carrierId;
    }

    if (!targetCarrierId) {
      showToast('No se pudo determinar el transportista asociado a la postulación.', 'error');
      return false;
    }

    try {
      const res = await loadService.applyToTrip(selectedLoad.id, {
        carrierId: targetCarrierId,
        notes,
        driverId,
        truckId
      });
      if (res.data && res.data.success !== false) {
        showToast('Postulación enviada correctamente');
        refreshDetails();
        triggerRefresh();
        return true;
      }
    } catch (err: unknown) {
      const errMsg = getErrorMessage(err, 'Error al enviar postulación');
      // Fijo hasta que lo cierren: antes se iba solo (y con el error de seguro
      // además saltaba a /trucks a los 3s) y el transportista no llegaba a
      // leer por qué lo rechazaban.
      showToast(errMsg, 'error', { persistent: true });
      const status = axios.isAxiosError(err) ? err.response?.status : undefined;
      const lowerMsg = errMsg.toLowerCase();
      // Sin cupos: los datos en pantalla quedaron viejos (otro camión tomó el
      // último cupo). Se refresca para que se vea "Sin cupos disponibles".
      if (status === 400 && lowerMsg.includes('cupos')) {
        refreshDetails();
        triggerRefresh();
      }
    }
    return false;
  };


  const handleAssign = async (appId?: number) => {
    const idToUse = appId || selectedAppId;
    if (!selectedLoad || !idToUse) {
      showToast('Por favor, selecciona una postulación.', 'error');
      return;
    }
    const selectedApp = selectedLoad.applications?.find(a => a.id === idToUse);
    if (!selectedApp || !selectedApp.driverId || !selectedApp.truckId) {
      showToast('La postulación no cuenta con chofer o camión propuesto.', 'error');
      return;
    }
    setSubmitLoading(true);
    try {
      const res = await loadService.acceptTripApplication(idToUse, {
        driverId: Number(selectedApp.driverId),
        truckId: Number(selectedApp.truckId)
      });
      if (res.data && (res.data as any).success !== false) {
        showToast('Viaje asignado correctamente', 'success');

        setSelectedAppId(null);
        setSelectedCarrierId(null);
        setCarrierDrivers([]);
        setCarrierTrucks([]);
        refreshDetails();
        triggerRefresh();
      }
    } catch (err) {
      showToast(getErrorMessage(err, 'Error al asignar viaje.'), 'error');
    } finally {
      setSubmitLoading(false);
    }
  };

  const handleStatusChange = async (newStatus: string) => {
    if (!selectedLoad) return;
    setSubmitLoading(true);
    try {
      const res = await loadService.patchLoadStatus(selectedLoad.id, newStatus);
      if (res.data && res.data.success !== false) {
        showToast(`Estado actualizado a ${newStatus}`);
        refreshDetails();
        triggerRefresh();
      }
    } catch (err) {
      showToast(getErrorMessage(err, 'Error al actualizar estado.'), 'error');
    } finally {
      setSubmitLoading(false);
    }
  };

  const handleReportContingency = async (description: string, reportedBy: string, loadId: number | string): Promise<boolean> => {
    if (!selectedLoad || !description || !loadId) return false;
    try {
      const res = await loadService.reportContingency(loadId, {
        description,
        reportedBy: reportedBy || user?.name || 'Chofer'
      });
      if (res.data && res.data.success !== false) {
        showToast('Contingencia reportada con éxito');
        refreshDetails();
        triggerRefresh();
        return true;
      }
    } catch (err) {
      showToast(getErrorMessage(err, 'Error al registrar contingencia'), 'error');
    }
    return false;
  };


  const handleConfirmDeparture = async (appId: number, ctg: string, loadedWeight: number): Promise<boolean> => {
    if (!selectedLoad) return false;
    
    let targetId = appId;
    const isLoad = selectedLoad.tripId !== undefined && selectedLoad.applications === undefined;
    
    // If selectedLoad is a Trip, it has .loads and .applications
    if (!isLoad && selectedLoad.loads && selectedLoad.applications) {
      const app = selectedLoad.applications.find((a: any) => a.id === appId);
      if (app) {
        const matchedLoad = findSubloadForApplication(selectedLoad.loads, app);
        if (matchedLoad) {
          targetId = Number(matchedLoad.id);
        } else {
          showToast('No se encontró la carga correspondiente para esta postulación.', 'error');
          return false;
        }
      } else {
        // `appId` no coincide con ninguna postulación real de este viaje:
        // si seguimos, `targetId` queda en el `appId` recibido tal cual, que
        // puede terminar siendo el id DEL VIAJE (mismo bug que en
        // handleCompleteLoad) — postea el CTG/kg cargado a un cupo ajeno.
        // Mejor frenar acá que corromper datos.
        showToast('No se encontró la postulación para confirmar la salida.', 'error');
        return false;
      }
    }

    try {
      const res = await loadService.confirmDeparture(targetId, { ctg, loadedWeight });
      if (res.data && res.data.success !== false) {
        showToast('Salida de balanza confirmada con éxito', 'success');
        refreshDetails();
        triggerRefresh();
        return true;
      }
    } catch (err) {
      showToast(getErrorMessage(err, 'Error al confirmar salida de balanza.'), 'error');
    }
    return false;
  };

  const handleStartTrip = async (appId: number, ctg?: string): Promise<boolean> => {
    try {
      const res = await loadService.startTrip(appId, ctg ? { ctg } : undefined);
      if (res.data && res.data.success !== false) {
        showToast('Viaje iniciado correctamente', 'success');
        refreshDetails();
        triggerRefresh();
        return true;
      }
    } catch (err) {
      showToast(getErrorMessage(err, 'Error al iniciar el viaje.'), 'error');
    }
    return false;
  };



  const handleCompleteLoad = async (data: { 
    unloadedWeight: number; 
    fuelConsumption?: number; 
    mileage?: number;
    arrivedTrucks?: number;
    notes?: string;
    invoiceUrl?: string;
    waybillUrl?: string;
  }, appId?: number): Promise<boolean> => {
    if (!selectedLoad) return false;
    setSubmitLoading(true);
    
    let targetId = selectedLoad.id;
    // Check if the currently viewed item is a Trip (parent) instead of a Load
    const isLoad = 'tripId' in selectedLoad && selectedLoad.tripId !== null;

    if (appId && !isLoad) {
      const selectedApp = selectedLoad.applications?.find((a: any) => a.id === appId);
      if (selectedApp) {
        const matchedLoad = findSubloadForApplication(selectedLoad.loads, selectedApp);
        if (matchedLoad) {
          targetId = matchedLoad.id;
        } else {
          showToast('No se encontró la carga correspondiente para esta postulación.', 'error');
          setSubmitLoading(false);
          return false;
        }
      } else {
        // `appId` no coincide con ninguna postulación real: si seguimos, `targetId`
        // queda en `selectedLoad.id` — el id DEL VIAJE (así navega toda la app,
        // ?type=trip), no el del cupo. Confirmado contra el backend real: eso
        // termina posteando los kilos de descarga a un cupo ajeno y sin relación
        // (bug reportado 2026-09-24). Mejor frenar acá que corromper datos.
        showToast('No se encontró la postulación para completar este viaje.', 'error');
        setSubmitLoading(false);
        return false;
      }
    }

    try {
      const res = await loadService.postCompletionData(targetId, {
        unloadedWeight: data.unloadedWeight,
        kg_discharge: data.unloadedWeight,
        fuelConsumption: data.fuelConsumption,
        mileage: data.mileage,
        invoiceUrl: data.invoiceUrl,
        waybillUrl: data.waybillUrl,
        notes: data.notes,
        arrivedTrucks: data.arrivedTrucks
      });
      if (res.data && res.data.success !== false) {
        showToast('Viaje finalizado con éxito', 'success');
        refreshDetails();
        triggerRefresh();
        // El aviso de kilos de descarga pendientes se actualiza al toque.
        usePendingUnloadedStore.getState().fetch();
        return true;
      }
    } catch (err) {
      showToast(getErrorMessage(err, 'Error al finalizar el viaje'), 'error');
    } finally {
      setSubmitLoading(false);
    }
    return false;
  };


  const handleBack = () => {
    setError('');
    setShowForm(false);
    setEditingTrip(null);
    setEditMaxTrucksError('');
  };

  const handleTabChange = (tab: 'ACTIVE' | 'ASSIGNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED') => {
    setLoading(true);
    setActiveTab(tab);
  };

  // /loads?status=ASSIGNED ya trae un registro por camión asignado, sin
  // depender de si el viaje padre se llenó o no. Filtramos los que ya
  // tengan fuelConsumption cargado (confirmado contra el backend real:
  // "Cargó"/"No cargó" persiste bien, así que alcanza con este chequeo).
  // La búsqueda por patente/chofer/transportista ya la resuelve el backend
  // (ver `debouncedPlateSearch` más arriba); acá sólo queda este filtro de
  // negocio, que no depende de lo que el usuario haya escrito.
  const assignedFuelLoads = React.useMemo(() => {
    if (!isPlayero) return loads;
    return loads.filter((l: any) => l.fuelConsumption == null);
  }, [loads, isPlayero]);

  // --- Combustible: marcar si un camión cargó o no combustible ---
  const [fuelModalLoad, setFuelModalLoad] = useState<{ id: number | string } | null>(null);
  const [fuelLitersInput, setFuelLitersInput] = useState('');
  const [fuelActionLoadingId, setFuelActionLoadingId] = useState<number | string | null>(null);

  const handleRegisterFuel = async (id: number | string, fuelConsumption: number) => {
    setFuelActionLoadingId(id);
    try {
      const res = await loadService.updateLoad(id, { fuelConsumption });
      if (res.data && res.data.success !== false) {
        showToast(
          fuelConsumption > 0 ? 'Carga de combustible registrada' : 'Se registró que el camión no cargó combustible',
          'success'
        );
        setFuelModalLoad(null);
        setFuelLitersInput('');
        triggerRefresh();
      }
    } catch (err) {
      showToast(getErrorMessage(err, 'Error al registrar el combustible.'), 'error');
    } finally {
      setFuelActionLoadingId(null);
    }
  };

  const handleConfirmFuelLoaded = () => {
    if (!fuelModalLoad) return;
    const liters = Number(fuelLitersInput);
    if (!fuelLitersInput || isNaN(liters) || liters <= 0) {
      showToast('Ingresá una cantidad de litros válida.', 'error');
      return;
    }
    handleRegisterFuel(fuelModalLoad.id, liters);
  };

  const [noShowModalLoad, setNoShowModalLoad] = useState<{ loadId: number; appId?: number } | null>(null);

  const handleConfirmNoShow = async () => {
    if (!noShowModalLoad) return;
    setSubmitLoading(true);
    try {
      const res = await loadService.reportNoShow(noShowModalLoad.loadId, { applicationId: noShowModalLoad.appId });
      if (res.data && res.data.success !== false) {
        showToast('Inasistencia registrada correctamente. Se liberó el cupo y se acumuló falta.', 'success');
        setNoShowModalLoad(null);
        if (selectedLoad?.id === noShowModalLoad.loadId) {
          setSelectedLoad(null);
        }
        triggerRefresh();
      }
    } catch (err) {
      showToast(getErrorMessage(err, 'Error al registrar la inasistencia.'), 'error');
    } finally {
      setSubmitLoading(false);
    }
  };

  const delTargetLoad = (selectedLoad && (selectedLoad.id === delId || String(selectedLoad.id) === String(delId)))
    ? selectedLoad
    : loads.find(l => l.id === delId || String(l.id) === String(delId));
  const isHardDelete = (delTargetLoad?.status as string) === 'CANCELLED' || (delTargetLoad?.status as string) === 'REJECTED';

  return (
    <div className="max-w-6xl mx-auto">
      <Toast message={toast.message} isVisible={toast.isVisible} onClose={hideToast} type={toast.type} />

      <Modal
        isOpen={!!noShowModalLoad}
        onClose={() => setNoShowModalLoad(null)}
        onConfirm={handleConfirmNoShow}
        title="Confirmar Inasistencia ('No Llegó a Horario')"
        description="¿Está seguro de marcar la inasistencia para este camión? Esto cancelará la reserva del turno actual, liberará el cupo para que se re-publique la carga, y acumulará una falta para el chofer y el camión (los cuales se suspenderán automáticamente si alcanzan 5 faltas)."
        type="danger"
        confirmText="Confirmar Inasistencia"
        isLoading={submitLoading}
      />

      <Modal
        isOpen={!!fuelModalLoad}
        onClose={() => {
          setFuelModalLoad(null);
          setFuelLitersInput('');
        }}
        onConfirm={handleConfirmFuelLoaded}
        title="Registrar Carga de Combustible"
        description="Ingresá la cantidad de litros cargados por el camión."
        type="success"
        confirmText="Confirmar Carga"
        isLoading={fuelActionLoadingId === fuelModalLoad?.id}
      >
        <Input
          label="Litros Cargados *"
          type="number"
          min="1"
          step="any"
          placeholder="Ej: 150"
          value={fuelLitersInput}
          onChange={(e) => setFuelLitersInput(e.target.value)}
        />
      </Modal>

      <Modal
        isOpen={loadError}
        onClose={() => {
          setLoadError(false);
          navigate('/loads', { replace: true });
        }}
        title="Viaje no encontrado"
      >
        <div className="space-y-4">
          <p className="text-slate-600 dark:text-zinc-400">
            No se pudo cargar la información del viaje. Es posible que no exista, haya sido eliminado o no tengas los permisos necesarios para verlo.
          </p>
          <div className="flex justify-end">
            <Button
              variant="primary"
              onClick={() => {
                setLoadError(false);
                navigate('/loads', { replace: true });
              }}
            >
              Volver al listado
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={isDelOpen}
        onClose={cancelDelete}
        onConfirm={handleDelete}
        title={isHardDelete ? "Eliminar Definitivamente" : "Cancelar Carga"}
        description={
          isHardDelete
            ? "Esta acción es permanente y no se puede deshacer. La publicación va a desaparecer completamente del sistema."
            : "¿Estás seguro de que deseas cancelar esta publicación? Se desactivará del listado."
        }
        type="danger"
        confirmText={isHardDelete ? "Confirmar Eliminación" : "Cancelar Carga"}
        isLoading={submitLoading}
      />

      <Modal
        isOpen={isCloseCuposOpen}
        onClose={cancelCloseCupos}
        onConfirm={handleCloseRemainingCupos}
        title="Reducir / Cerrar Cupos"
        description="Bajá el total de cupos de este viaje. Los camiones ya asignados, en curso o completados NO se ven afectados — solo se dejan de ofrecer los cupos que saques."
        type="danger"
        confirmText={
          closeCuposData && Number(closeCuposInput) === closeCuposData.minTrucks
            ? 'Cerrar Todos los Restantes'
            : 'Actualizar Cupos'
        }
        isConfirmDisabled={
          !closeCuposData ||
          !Number.isInteger(Number(closeCuposInput)) ||
          Number(closeCuposInput) < closeCuposData.minTrucks ||
          Number(closeCuposInput) > closeCuposData.currentMaxTrucks
        }
        isLoading={submitLoading}
      >
        {closeCuposData && (
          <div className="space-y-2">
            <Input
              label={`Cantidad total de cupos (mín. ${closeCuposData.minTrucks}, máx. ${closeCuposData.currentMaxTrucks})`}
              type="number"
              min={closeCuposData.minTrucks}
              max={closeCuposData.currentMaxTrucks}
              value={closeCuposInput}
              onChange={(e) => setCloseCuposInput(e.target.value)}
              autoFocus
            />
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Actualmente publicados: {closeCuposData.currentMaxTrucks}. Ya asignados/comprometidos: {closeCuposData.minTrucks}.
            </p>
          </div>
        )}
      </Modal>

      {!(id && !selectedLoad && !loadError) && (
        <div className="flex flex-col gap-6 mb-8">
          <PageHeader
            title={
              isPlayero
                ? 'Control de Combustible (Estación / Playero)'
                : isEmployee
                  ? 'Control de Báscula y Planta'
                  : editingTrip
                    ? 'Editar Viaje'
                    : showForm
                    ? 'Nueva Carga'
                    : selectedLoad
                      ? 'Detalle de Carga'
                      : 'Gestión de Cargas'
            }
            description={
              isPlayero
                ? 'Consulta de camiones activos habilitados para carga de combustible.'
                : isEmployee
                  ? 'Listado de cargas para ingreso/salida y registro de CTG.'
                  : editingTrip
                    ? 'Modificá los datos del viaje publicado. Los transportistas ven los cambios al instante.'
                    : showForm 
                    ? 'Publica una nueva solicitud de traslado.' 
                    : selectedLoad 
                      ? 'Consulta la información, postulaciones y estado operativo de este viaje.' 
                      : 'Consulta cargas disponibles, postulaciones y estado operativo.'
            }
          />

          <div>
            {showForm || selectedLoad ? (
              <Button
                variant="outline"
                onClick={() => {
                  // Editando: "Volver" vuelve al detalle del viaje, no al listado.
                  if (editingTrip) {
                    handleBack();
                    return;
                  }
                  if (showForm) handleBack();
                  if (id) navigate('/loads');
                }}
                icon={ChevronLeft}
                className="w-full md:w-fit px-8"
              >
                {editingTrip ? 'Volver al Viaje' : 'Volver al Listado'}
              </Button>
            ) : (
              canWrite && !isEmployee && !isPlayero && !isLogistics && (
                <Button 
                  variant="primary" 
                  icon={Plus} 
                  onClick={() => setShowForm(true)} 
                  className="w-full md:w-fit px-8"
                >
                  Publicar Carga
                </Button>
              )
            )}
          </div>
        </div>
      )}

      <ErrorMessage message={error} className="mb-6" />

      {id && !selectedLoad && !loadError ? (
        <div className="max-w-6xl mx-auto space-y-6">
          <div className="bg-white dark:bg-zinc-900 rounded-md p-6 border border-slate-200 dark:border-zinc-800 shadow-sm space-y-6">
            <div className="flex justify-between items-start gap-4">
              <div className="space-y-2">
                <Skeleton className="h-3 w-24" />
                <Skeleton radius="md" className="h-7 w-64 max-w-full" />
              </div>
              <Skeleton className="h-6 w-24 shrink-0" />
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-6 pt-4 border-t border-slate-100 dark:border-zinc-800/50">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="flex items-center gap-3">
                  <Skeleton radius="md" className="h-11 w-11 shrink-0" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-2.5 w-16" />
                    <Skeleton className="h-3.5 w-24" />
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="bg-white dark:bg-zinc-900 rounded-md p-6 border border-slate-200 dark:border-zinc-800 shadow-sm space-y-4">
            <Skeleton radius="md" className="h-5 w-56" />
            <Skeleton lines={3} />
          </div>
        </div>
      ) : id && loadError ? (
        <div className="bg-rose-50 border border-rose-200 text-rose-700 p-8 rounded-md flex flex-col items-center justify-center text-center max-w-md mx-auto my-12">
          <AlertTriangle size={48} className="mb-4 opacity-80" />
          <p className="font-black text-xl mb-2">No se pudo cargar el viaje</p>
          <p className="text-sm font-medium mb-6">El viaje solicitado no existe o no tienes permisos para acceder a él.</p>
          <Button variant="outline" className="border-rose-300 hover:bg-rose-100 text-rose-700 font-bold" onClick={() => navigate('/loads')}>
            Volver al listado principal
          </Button>
        </div>
      ) : isPlayero && !selectedLoad ? (
        <div className="space-y-6">
          <div className="bg-white dark:bg-zinc-900 rounded-md border border-slate-200 dark:border-zinc-800 shadow-sm overflow-hidden">
            <div className="p-4 border-b border-slate-100 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h3 className="text-md font-black text-slate-800 dark:text-zinc-200 uppercase tracking-wider">
                Buscador de Camiones Autorizados a Combustible
              </h3>
              <div className="flex items-center gap-3">
                <SearchInput
                  containerClassName="w-full sm:w-64"
                  placeholder="Buscar por Patente (Chasis/Acoplado), Chofer o Transportista..."
                  value={plateSearch}
                  onChange={(e) => setPlateSearch(e.target.value)}
                />
                <span className="shrink-0 text-xs bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400 px-3 py-1 rounded-full font-bold">
                  Total: {assignedFuelLoads.length}
                </span>
              </div>
            </div>
            <Table
              columns={[
                {
                  header: 'Patente (Chasis / Acoplado)',
                  render: (loadItem: any) => (
                    <div className="flex flex-col">
                      <span className="font-bold font-mono text-slate-900 dark:text-white uppercase">
                        {loadItem.truck?.chassisPlate || loadItem.truck?.plate || 'S/P'}
                      </span>
                      {loadItem.truck?.trailerPlate && (
                        <span className="text-xs font-mono text-slate-500 uppercase">
                          Acoplado: {loadItem.truck.trailerPlate}
                        </span>
                      )}
                    </div>
                  )
                },
                {
                  header: 'Chofer',
                  render: (loadItem: any) => (
                    <div className="flex flex-col">
                      <span className="font-bold text-slate-800 dark:text-zinc-200">
                        {loadItem.driver?.name || 'N/D'}
                      </span>
                      {loadItem.driver?.dni && (
                        <span className="text-xs text-slate-500 font-mono">
                          DNI: {loadItem.driver.dni}
                        </span>
                      )}
                    </div>
                  )
                },
                {
                  header: 'Transportista',
                  render: (loadItem: any) => (
                    <span className="font-semibold text-slate-700 dark:text-zinc-300">
                      {loadItem.carrier?.name || 'N/D'}
                    </span>
                  )
                },
                {
                  header: 'Ruta',
                  render: (loadItem: any) => (
                    <div className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-zinc-300 text-xs whitespace-nowrap">
                      <span>{loadItem.origin || 'N/D'}</span>
                      <span className="text-emerald-500 font-black shrink-0">→</span>
                      <span>{loadItem.destination || 'N/D'}</span>
                    </div>
                  )
                },
                {
                  header: 'Franja Horaria',
                  render: (loadItem: Load) => (
                    <span className="font-mono text-xs font-bold text-slate-700 dark:text-zinc-300">
                      {loadItem.loadingTimeStart && loadItem.loadingTimeEnd
                        ? `${loadItem.loadingTimeStart} - ${loadItem.loadingTimeEnd} hs`
                        : 'No especificado'}
                    </span>
                  )
                },
                {
                  header: 'Cereal',
                  render: (loadItem: Load) => (
                    <span className="font-medium text-slate-600 dark:text-zinc-400">
                      {loadItem.cereal || 'N/D'}
                    </span>
                  )
                },
                {
                  header: 'Acciones',
                  render: (loadItem: any) => (
                    <div className="flex flex-col sm:flex-row gap-2">
                      <Button
                        variant="primary"
                        size="sm"
                        className="text-xs font-bold whitespace-nowrap"
                        isLoading={fuelActionLoadingId === loadItem.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          setFuelModalLoad({ id: loadItem.id });
                        }}
                      >
                        Cargó
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="text-xs font-bold whitespace-nowrap"
                        isLoading={fuelActionLoadingId === loadItem.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRegisterFuel(loadItem.id, 0);
                        }}
                      >
                        No cargó
                      </Button>
                    </div>
                  )
                }
              ]}
              data={assignedFuelLoads}
              isLoading={loading}
              emptyMessage="No se encontraron camiones autorizados para combustible."
            />
          </div>
        </div>
      ) : editingTrip ? (
        <LoadForm
          key={`edit-${editingTrip.id}`}
          initialTrip={editingTrip}
          maxTrucksError={editMaxTrucksError}
          onSubmit={onSubmitEdit}
          onCancel={handleBack}
          isLoading={submitLoading}
        />
      ) : selectedLoad ? (
        <LoadDetails
          load={selectedLoad}
          user={user}
          onEditTrip={() => {
            setError('');
            setEditMaxTrucksError('');
            setEditingTrip(selectedLoad);
          }}
          onComboUpdated={async (message) => {
            showToast(message, 'success');
            await refreshDetails();
            triggerRefresh();
          }}
          onCancelLoad={askDelete}
          onCloseRemainingCupos={(id, minTrucks, currentMaxTrucks) => {
            askCloseCupos({ id, minTrucks, currentMaxTrucks });
            setCloseCuposInput(String(minTrucks));
          }}
          onApply={handleApply}
          onStatusChange={handleStatusChange}
          onReportContingency={handleReportContingency}
          onConfirmDeparture={handleConfirmDeparture}
          onStartTrip={handleStartTrip}
          onCompleteLoad={handleCompleteLoad}
          onCancelApplication={async (appId, reason) => {
            try {
              const res = await loadService.cancelApplication(appId, reason);
              if (res.data && res.data.success !== false) {
                showToast('Postulación cancelada correctamente', 'success');
                refreshDetails();
                triggerRefresh();
                return true;
              }
            } catch (err) {
              showToast(getErrorMessage(err, 'Error al cancelar la postulación'), 'error');
            }
            return false;
          }}
          onNoShow={async (loadId, appId) => {
            try {
              const res = await loadService.reportNoShow(loadId, { applicationId: appId });
              if (res.data && res.data.success !== false) {
                showToast("Inasistencia ('No Llegó') registrada. Cupo liberado.", 'success');
                refreshDetails();
                triggerRefresh();
                return true;
              }
            } catch (err) {
              showToast(getErrorMessage(err, 'Error al registrar la inasistencia'), 'error');
            }
            return false;
          }}


          carrierDrivers={carrierDrivers}
          carrierTrucks={carrierTrucks}
          onFetchCarrierResources={fetchCarrierResources}
          onAssign={handleAssign}
          onAssignResources={async (driverId, truckId) => {
            if (!selectedLoad) return;
            setSubmitLoading(true);
            try {
              const res = await loadService.assignResources(selectedLoad.id, { driverId, truckId });
              if (res.data && res.data.success !== false) {
                showToast('Recursos de viaje asignados con éxito', 'success');
                await refreshDetails();
                triggerRefresh();
              }
            } catch (err) {
              showToast(getErrorMessage(err, 'Error al asignar recursos.'), 'error');
            } finally {
              setSubmitLoading(false);
            }
          }}
          onUpdateLoad={async (id, data) => {
            setSubmitLoading(true);
            try {
              const res = await loadService.updateLoad(id, data);
              if (res.data && res.data.success !== false) {
                showToast('Viaje actualizado con éxito', 'success');
                await refreshDetails();
                triggerRefresh();
                return true;
              }
            } catch (err) {
              showToast(getErrorMessage(err, 'Error al actualizar el viaje.'), 'error');
            }
            setSubmitLoading(false);
            return false;
          }}
          submitLoading={submitLoading}
        />
      ) : showForm ? (
        <LoadForm 
          onSubmit={onSubmit} 
          onCancel={handleBack} 
          isLoading={submitLoading} 
        />
      ) : (
        <div className="space-y-4">
          {/* Kilos de descarga pendientes (CARRIER / LOGISTICS) */}
          <PendingUnloadedBanner />

          {/* Tab Filters Navigation */}
          <div className="flex items-center gap-1 border-b border-slate-200 dark:border-zinc-800 overflow-x-auto pb-0.5 no-scrollbar scroll-smooth w-full">
            {(isCarrier ? [
              { id: 'ACTIVE', label: 'Disponibles' },
              { id: 'ASSIGNED', label: 'Asignados' },
              { id: 'IN_PROGRESS', label: 'En Curso' },
              { id: 'COMPLETED', label: 'Completados' }
            ] : isEmployee ? [
              { id: 'ASSIGNED', label: 'Asignados' },
              { id: 'IN_PROGRESS', label: 'En Curso' },
              { id: 'COMPLETED', label: 'Completadas' },
              { id: 'CANCELLED', label: 'Canceladas' }
            ] : [
              { id: 'ACTIVE', label: 'Disponibles' },
              { id: 'ASSIGNED', label: 'Asignados' },
              { id: 'IN_PROGRESS', label: 'En Curso' },
              { id: 'COMPLETED', label: 'Completadas' },
              { id: 'CANCELLED', label: 'Canceladas' }
            ] as const).map((tab) => (
              <button
                key={tab.id}
                onClick={() => handleTabChange(tab.id as any)}
                className={`px-4 py-2.5 text-xs sm:text-sm font-bold border-b-2 transition-all whitespace-nowrap shrink-0 ${
                  activeTab === tab.id
                    ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400'
                    : 'border-transparent text-slate-400 dark:text-zinc-500 hover:text-slate-700 dark:hover:text-zinc-300'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Buscador + tabla en un mismo card, pegado sin espacio muerto
              (mismo patrón que Camiones/Grupos/Documentación — ver
              ui-style skill, "Buscadores y filtros pegados a la tabla").
              El buscador va en todas las pestañas salvo Disponibles para
              roles sin el endpoint dedicado (el backend no filtra ahí,
              solo en /loads). Pedido explícito: encontrar rápido un
              transportista para cargar CTG/kg sin scrollear la lista. */}
          <div className="bg-white dark:bg-zinc-900 rounded-md border border-slate-200 dark:border-zinc-800 shadow-sm overflow-hidden">
          {!isPlayero && !isCarrier && (isBalanceSearchRole || activeTab !== 'ACTIVE') && (
            <div className="p-4 border-b border-slate-100 dark:border-zinc-800 flex items-center gap-3">
              <SearchInput
                containerClassName="w-full sm:w-64"
                placeholder={isBalanceSearchRole ? "Buscar por transportista, logística, patente o chofer..." : "Buscar por transportista, patente o chofer..."}
                value={plateSearch}
                onChange={(e) => setPlateSearch(e.target.value)}
              />
              {showScaleTable ? (
                <span className="shrink-0 text-xs bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400 px-3 py-1 rounded-full font-bold">
                  Total: {scaleTabResults!.length}
                </span>
              ) : activeTab !== 'CANCELLED' && activeTab !== 'ACTIVE' ? (
                <span className="shrink-0 text-xs bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400 px-3 py-1 rounded-full font-bold">
                  Total: {loads.length}
                </span>
              ) : null}
            </div>
          )}

          {/* Tab Content Render */}
          {showScaleTable ? (
            <Table
              columns={[
                {
                  header: 'Patente',
                  render: (r: ScaleLoadSearchResult) => (
                    <span className="text-xs sm:text-sm font-bold font-mono text-slate-900 dark:text-white uppercase">
                      {r.plate || 'S/P'}
                    </span>
                  ),
                },
                {
                  header: 'Transportista',
                  render: (r: ScaleLoadSearchResult) => (
                    <span className="text-xs sm:text-sm font-bold text-slate-800 dark:text-zinc-200">
                      {r.carrierName || 'N/D'}
                    </span>
                  ),
                },
                {
                  header: 'Logística',
                  render: (r: ScaleLoadSearchResult) => {
                    const name = r.logisticsName;
                    return name ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm text-[10px] font-black uppercase tracking-wider bg-purple-100 text-purple-700 dark:bg-purple-950/50 dark:text-purple-300 border border-purple-200 dark:border-purple-800/60 whitespace-nowrap">
                        <Layers size={10} className="shrink-0" />
                        {name}
                      </span>
                    ) : (
                      <span className="text-xs text-slate-400 dark:text-zinc-500">Directo</span>
                    );
                  },
                },
                {
                  header: 'Chofer',
                  render: (r: ScaleLoadSearchResult) => (
                    <span className="text-xs sm:text-sm text-slate-700 dark:text-zinc-300">
                      {r.driverName || 'N/D'}
                    </span>
                  ),
                },
                {
                  header: 'Ruta',
                  render: (r: ScaleLoadSearchResult) => (
                    <div className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-zinc-100 text-xs sm:text-sm whitespace-nowrap">
                      <span>{r.origin || 'N/D'}</span>
                      <span className="text-emerald-500 font-black shrink-0">→</span>
                      <span>{r.destination || 'N/D'}</span>
                    </div>
                  ),
                },
                {
                  header: 'Cereal',
                  render: (r: ScaleLoadSearchResult) => (
                    <span className="text-xs sm:text-sm font-medium text-slate-700 dark:text-zinc-300">
                      {r.cereal || 'N/D'}
                    </span>
                  ),
                },
                {
                  header: 'Estado',
                  render: (r: ScaleLoadSearchResult) =>
                    isScaleLoadCancelled(r) ? (
                      <div className="flex flex-col items-start gap-1 max-w-xs">
                        <Badge variant="error">{r.statusLabel || 'Canceló carga'}</Badge>
                        {r.cancellationReason && (
                          <span className="text-xs text-rose-700 dark:text-rose-400 whitespace-normal">
                            Motivo: {r.cancellationReason}
                          </span>
                        )}
                      </div>
                    ) : (
                      <Badge
                        variant={
                          r.status === 'COMPLETED' ? 'success' : r.status === 'IN_PROGRESS' ? 'primary' : 'info'
                        }
                      >
                        {r.status === 'COMPLETED' ? 'DESCARGÓ' : r.status === 'IN_PROGRESS' ? 'EN VIAJE' : 'ASIGNADO'}
                      </Badge>
                    ),
                },
                {
                  header: 'CTG',
                  render: (r: ScaleLoadSearchResult) => (
                    <span className="text-xs font-mono font-bold text-slate-700 dark:text-zinc-300">
                      {r.ctg || 'S/D'}
                    </span>
                  ),
                },
                {
                  header: 'Cargado / Descargado (kg)',
                  render: (r: ScaleLoadSearchResult) => (
                    <span className="text-xs font-mono text-slate-700 dark:text-zinc-300">
                      {r.loadedWeight != null ? r.loadedWeight.toLocaleString('es-AR') : 'S/D'}
                      {' / '}
                      {r.unloadedWeight != null ? r.unloadedWeight.toLocaleString('es-AR') : 'S/D'}
                    </span>
                  ),
                },
              ]}
              data={scaleTabResults!}
              isLoading={scaleSearchLoading && scaleTabResults!.length === 0}
              emptyMessage={
                debouncedPlateSearch.trim()
                  ? 'No se encontraron viajes para esa búsqueda.'
                  : 'No hay viajes en este estado.'
              }
              // Un camión que canceló no se abre: en el detalle están los
              // botones de balanza (CTG / kilos) y no tienen que usarse.
              onRowClick={(r) => {
                if (isScaleLoadCancelled(r)) return;
                navigate(`/loads/${r.id}?type=load`);
              }}
              rowClassName={(r) =>
                isScaleLoadCancelled(r)
                  ? 'bg-rose-50/60 dark:bg-rose-950/20 cursor-not-allowed!'
                  : undefined
              }
            />
          ) : activeTab === 'CANCELLED' && !isPlayero ? (
            cancelledApps === null && !loading ? (
              <div className="bg-white dark:bg-zinc-900 rounded-md border border-slate-200 dark:border-zinc-800 shadow-sm p-8 text-center text-sm text-slate-500 dark:text-zinc-400 italic">
                Esta pestaña todavía no está disponible: falta que backend implemente
                el listado de postulaciones canceladas (GET /loads/applications/cancelled).
              </div>
            ) : (
              <Table
                columns={[
                  {
                    header: 'Fecha',
                    render: (a: Application) => (
                      <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white whitespace-nowrap">
                        {a.updatedAt ? new Date(a.updatedAt).toLocaleDateString('es-AR') : 'N/D'}
                      </span>
                    ),
                  },
                  {
                    header: 'Transportista',
                    render: (a: Application) => (
                      <span className="text-xs sm:text-sm font-bold text-slate-800 dark:text-zinc-200">
                        {a.carrier?.name || 'N/D'}
                      </span>
                    ),
                  },
                  {
                    header: 'Chofer / Camión',
                    render: (a: Application) => (
                      <div className="flex flex-col text-xs sm:text-sm">
                        <span className="font-bold text-slate-800 dark:text-zinc-200">{a.driver?.name || 'N/D'}</span>
                        <span className="text-slate-500 font-mono uppercase text-xs">
                          {a.truck?.chassisPlate || a.truck?.plate || 'S/P'}
                        </span>
                      </div>
                    ),
                  },
                  {
                    header: 'Ruta',
                    render: (a: Application) => (
                      <div className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-zinc-100 text-xs sm:text-sm whitespace-nowrap">
                        <span>{a.trip?.origin || 'N/D'}</span>
                        <span className="text-emerald-500 font-black shrink-0">→</span>
                        <span>{a.trip?.destination || 'N/D'}</span>
                      </div>
                    ),
                  },
                  {
                    header: 'Cereal',
                    render: (a: Application) => (
                      <span className="text-xs sm:text-sm font-medium text-slate-700 dark:text-zinc-300">
                        {a.trip?.cereal || 'N/D'}
                      </span>
                    ),
                  },
                  {
                    header: 'Motivo',
                    render: (a: Application) =>
                      isQuotaFullApplication(a) ? (
                        <div className="flex flex-col items-start gap-1">
                          <QuotaFullBadge />
                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            {a.statusMessage || QUOTA_FULL_MESSAGE}
                          </span>
                          {/* Backend marca "Cupos completos" a todo motivo que
                              diga "cupo", también los cargados a mano ("se
                              cayó el cupo por problemas en destino"): ese
                              texto se sigue mostrando para no perderlo. */}
                          {a.cancellationReason && !a.cancellationReason.startsWith(QUOTA_FULL_LABEL) && (
                            <span className="text-xs text-slate-600 dark:text-zinc-400 italic">
                              {a.cancellationReason}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs sm:text-sm text-slate-600 dark:text-zinc-400 italic">
                          {a.cancellationReason || 'Sin especificar'}
                        </span>
                      ),
                  },
                ]}
                data={cancelledApps ?? []}
                isLoading={loading}
                emptyMessage="No hay postulaciones canceladas."
                onRowClick={(a) => a.tripId && navigate(`/loads/${a.tripId}?type=trip`)}
              />
            )
          ) : (
            <LoadsTable
              loads={loads}
              isLoading={loading}
              onRowClick={handleRowClick}
              statusFilter={activeTab}
              isCarrier={isCarrier}
              isAdmin={user?.role === 'ADMIN'}
              isEmployee={isEmployee}
              myCarrierId={user?.carrierId}
              onEditTrip={handleEditFromTable}
            />
          )}
          </div>
        </div>
      )}
    </div>
  );
};
