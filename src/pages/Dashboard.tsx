import { useCallback, useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../store/useAuthStore';
import { loadService, truckService } from '../api/services';
import { useAutoRefresh } from '../hooks/useAutoRefresh';

import { type Load, type Truck as TruckType } from '../types';
import { truckInsuranceState, insuranceDaysLeft } from '../utils/insurance';
import { PageHeader } from '../components/ui/PageHeader';
import { PendingUnloadedBanner } from '../components/loads/PendingUnloadedAlert';
import { StatCard } from '../components/StatCard';
import { Button } from '../components/ui/Button';
import { Table } from '../components/ui/Table';
import { Badge } from '../components/ui/Badge';
import { Skeleton } from '../components/ui/Skeleton';
import { Box, Truck, AlertTriangle, CheckCircle, FilePlus, Users } from 'lucide-react';

export const Dashboard: React.FC = () => {
  const navigate = useNavigate();
  const isStaff = useAuthStore((state) => state.isStaff());
  const canWrite = useAuthStore((state) => state.canWrite());
  const user = useAuthStore((state) => state.user);
  const isAdmin = useAuthStore((state) => state.isAdmin());
  const isPlayero = user?.role === 'PLAYERO' || user?.role === 'GAS_STATION';
  const isEmployee = user?.role === 'EMPLOYEE';
  const isLogistics = user?.role === 'LOGISTICS';

  const [loads, setLoads] = useState<Load[]>([]);
  // Viajes publicados que todavía esperan camiones — los mismos que la
  // pestaña "Disponibles" de Cargas y Viajes (GET /trips?status=ACTIVE).
  const [pendingAssignments, setPendingAssignments] = useState(0);
  const [loading, setLoading] = useState(true);
  // Camiones del transportista (para los avisos de seguro de carga). null =
  // todavía no se cargaron (no mostrar ningún aviso mientras tanto).
  const [carrierTrucks, setCarrierTrucks] = useState<TruckType[] | null>(null);

  const fetchDashboardData = useCallback(async () => {
    try {
      const res = await loadService.getLoads();
      if (res.data.success) {
        setLoads(res.data.data);
      }
    } catch (err) {
      console.error('Error fetching dashboard data:', err);
    }

    // "Pendientes Asignación" antes contaba las cargas de GET /loads con
    // status ACTIVE, pero esas cargas son por camión (ASSIGNED en adelante)
    // y nunca vienen ACTIVE: el contador quedaba siempre en 0 (reclamo
    // 2026-11-20). ACTIVE es un estado del VIAJE.
    try {
      const tripsRes = await loadService.getTrips({ status: 'ACTIVE' });
      if (tripsRes.data.success !== false && Array.isArray(tripsRes.data.data)) {
        setPendingAssignments(
          tripsRes.data.data.filter((t) => t.status === 'ACTIVE').length,
        );
      }
    } catch (err) {
      console.error('Error fetching active trips:', err);
    }
    
    // If user is a CARRIER, fetch their trucks to check insurance status
    if (user?.role === 'CARRIER') {
      try {
        // GET /trucks pagina en 20 por defecto sin `limit` — un
        // transportista con más de 20 camiones (hay casos reales) quedaba
        // con el estado de seguro mal calculado, mirando solo una parte
        // de su flota. Ver nota igual en CarrierDocumentsPage.tsx.
        const trkRes = await truckService.getTrucks({ limit: 1000 });
        if (trkRes.data.success) {
          setCarrierTrucks(trkRes.data.data);
        }
      } catch (err) {
        console.error('Error fetching carrier trucks:', err);
      }
    }
    
    setLoading(false);
  }, [user]);

  useEffect(() => {
    fetchDashboardData();
  }, [fetchDashboardData]);

  useAutoRefresh(fetchDashboardData);


  // Avisos de seguro de carga del transportista. Antes cualquier póliza
  // vencida o pendiente se marcaba como 'PENDING' y el cartel rojo (que solo
  // salía con MISSING/EXPIRED/REJECTED) nunca aparecía con el seguro vencido.
  // Además se avisa INSURANCE_EXPIRY_WARNING_DAYS antes del vencimiento
  // (pedido 2026-11-20: los transportistas no se dan cuenta y quedan trabados).
  const plateOf = (t: TruckType) => t.chassisPlate || t.plate || `#${t.id}`;
  const blockedTrucks = (carrierTrucks || []).filter((t) => {
    const st = truckInsuranceState(t);
    return st === 'EXPIRED' || st === 'REJECTED';
  });
  const expiringTrucks = (carrierTrucks || []).filter((t) => truckInsuranceState(t) === 'EXPIRING');
  const hasNoTrucks = carrierTrucks !== null && carrierTrucks.length === 0;
  const describeExpiring = (t: TruckType) => {
    const days = insuranceDaysLeft(t.cargoInsuranceExpiration) ?? 0;
    const when = days === 0 ? 'vence hoy' : days === 1 ? 'vence mañana' : `vence en ${days} días`;
    return `${plateOf(t)} (${when}, ${new Date(t.cargoInsuranceExpiration!).toLocaleDateString('es-AR')})`;
  };

  // Compute logistics metrics
  const activeTrips = loads.filter((l) => l.status === 'ASSIGNED' || l.status === 'IN_PROGRESS').length;
  const completedTrips = loads.filter((l) => l.status === 'COMPLETED').length;
  
  // Count total contingencies reported
  const activeContingenciesCount = loads.reduce((acc, curr) => acc + (curr.contingencies?.length || 0), 0);

  // Latest loads to show in a table
  const recentLoads = loads.slice(0, 5);

  const getStatusBadgeVariant = (status: string) => {
    switch (status) {
      case 'PUBLISHED': return 'warning';
      case 'ACTIVE': return 'success';
      case 'PENDING': return 'warning';
      case 'ASSIGNED': return 'info';
      case 'ACCEPTED': return 'info';
      case 'IN_PROGRESS': return 'primary';
      case 'COMPLETED': return 'success';
      case 'CANCELLED': return 'neutral';
      default: return 'neutral';
    }
  };

  const columns = [
    {
      header: 'Fecha',
      render: (l: Load) => (
        <span className="font-bold text-slate-900 dark:text-white">
          {new Date(l.date).toLocaleDateString('es-AR')}
        </span>
      )
    },
    {
      header: 'Ruta',
      render: (l: Load) => (
        <span className="text-slate-700 dark:text-zinc-300 font-semibold">
          {l.origin} → {l.destination}
        </span>
      )
    },
    {
      header: 'Tarifa',
      render: (l: Load) => (
        <span className="text-emerald-600 dark:text-emerald-400 font-black">
          ${Number(l.resolvedRate ?? l.rate).toLocaleString('es-AR')}
        </span>
      )
    },
    {
      header: 'Estado',
      render: (l: Load) => (
        <Badge variant={getStatusBadgeVariant(l.status)}>
          {l.status === 'ACTIVE' ? 'DISPONIBLE' : 
           l.status === 'ASSIGNED' ? 'ASIGNADO' : 
           l.status === 'IN_PROGRESS' ? 'EN VIAJE' : 
           l.status === 'COMPLETED' ? 'COMPLETADO' : 'CANCELADO'}
        </Badge>
      )
    }
  ];

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto space-y-8">
        <Skeleton radius="md" className="h-9 w-56" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {Array.from({ length: 4 }).map((_, i) => (
            <StatCard key={i} loading title="" value="" icon={Box} color="bg-slate-300" />
          ))}
        </div>
        <div className="space-y-4">
          <Skeleton radius="md" className="h-6 w-40" />
          <Table columns={columns} data={[]} isLoading />
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto space-y-8">
      <div className="flex flex-col md:flex-row md:items-start justify-between gap-6">
        <PageHeader
          title="Panel de Control"
          description={`Bienvenido, ${user?.name}. Consulta el estado de la operación logística.`}
        />
        {canWrite && !isEmployee && !isPlayero && !isLogistics && (
          <Button variant="primary" icon={FilePlus} onClick={() => navigate('/loads')}>
            Publicar Nueva Carga
          </Button>
        )}
      </div>

      {/* Kilos de descarga pendientes (CARRIER / LOGISTICS) */}
      <PendingUnloadedBanner />

      {/* Alerta de Seguro de Carga para Transportistas */}
      {!isStaff && user?.role === 'CARRIER' && (hasNoTrucks || blockedTrucks.length > 0) && (
        <div data-testid="insurance-blocked-alert" className="p-4 md:p-6 rounded-lg bg-rose-50 dark:bg-rose-950/20 border border-rose-100 dark:border-rose-900/50 flex flex-col md:flex-row items-center md:justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-3 rounded-md bg-rose-100 dark:bg-rose-900/30 text-rose-600 dark:text-rose-400 shrink-0">
              <AlertTriangle size={24} />
            </div>
            <div>
              <h4 className="font-black text-rose-800 dark:text-rose-400">Póliza de seguro ausente o vencida</h4>
              <p className="text-xs text-rose-600 dark:text-rose-500 font-medium">
                {hasNoTrucks
                  ? 'Debes registrar un camión con su póliza de seguro de carga para poder postularte a viajes.'
                  : `No podés postular estos camiones hasta renovar o corregir el seguro de carga: ${blockedTrucks.map(plateOf).join(', ')}.`}
              </p>
            </div>
          </div>
          <Button 
            variant="primary" 
            className="bg-rose-600 hover:bg-rose-700 text-white font-bold w-full md:w-fit shrink-0 border-none shadow-lg shadow-rose-600/20"
            onClick={() => navigate('/trucks')}
          >
            Actualizar Camiones / Seguro
          </Button>
        </div>
      )}

      {/* Aviso previo: seguro de carga por vencer */}
      {!isStaff && user?.role === 'CARRIER' && expiringTrucks.length > 0 && (
        <div data-testid="insurance-expiring-alert" className="p-4 md:p-6 rounded-lg bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 flex flex-col md:flex-row items-center md:justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-3 rounded-md bg-amber-100 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 shrink-0">
              <AlertTriangle size={24} />
            </div>
            <div>
              <h4 className="font-black text-amber-800 dark:text-amber-400">Seguro de carga por vencer</h4>
              <p className="text-xs text-amber-700 dark:text-amber-500 font-medium">
                Renovalo antes de que venza para no quedar inhabilitado: {expiringTrucks.map(describeExpiring).join(' · ')}.
              </p>
            </div>
          </div>
          <Button
            variant="outline"
            className="w-full md:w-fit shrink-0"
            onClick={() => navigate('/trucks')}
          >
            Renovar Seguro
          </Button>
        </div>
      )}

      {/* KPI Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        <StatCard
          title="Pendientes Asignación"
          value={pendingAssignments}
          icon={Box}
          color="bg-amber-500"
          onClick={() => navigate('/loads')}
        />
        <StatCard
          title="Viajes en Curso"
          value={activeTrips}
          icon={Truck}
          color="bg-blue-600"
          onClick={() => navigate('/loads')}
        />
        <StatCard
          title="Viajes Completados"
          value={completedTrips}
          icon={CheckCircle}
          color="bg-emerald-600"
          onClick={() => navigate('/loads')}
        />
        <StatCard
          title="Contingencias Activas"
          value={activeContingenciesCount}
          icon={AlertTriangle}
          color="bg-rose-600"
          onClick={() => navigate('/loads')}
        />
      </div>

      {/* Quick Links Section for Staff */}
      {isStaff && !isEmployee && (
        <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-md p-6 shadow-sm">
          <h3 className="text-lg font-black text-slate-900 dark:text-white mb-4">Accesos Rápidos de Administración</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Button variant="outline" icon={Truck} onClick={() => navigate('/carriers')} className="justify-start py-3">
              Administrar Transportistas
            </Button>
            {isAdmin && (
              <Button variant="outline" icon={Users} onClick={() => navigate('/users')} className="justify-start py-3">
                Administrar Cuentas / Personal
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Recent Activity Table */}
      <div className="space-y-4">
        <h3 className="text-xl font-black text-slate-900 dark:text-white">Cargas Recientes</h3>
        <Table
          columns={columns}
          data={recentLoads}
          isLoading={false}
          onRowClick={(l) => {
            // Navegar a la carga puntual, no al listado genérico — si no,
            // una carga que ya no está en "Disponibles" (Asignada,
            // Completada, etc.) parece "no encontrarse".
            const targetId = l.tripId || l.id;
            navigate(`/loads/${targetId}?type=trip`);
          }}
        />
      </div>
    </div>
  );
};
