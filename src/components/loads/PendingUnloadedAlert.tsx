import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowRight, Scale } from 'lucide-react';
import { loadService } from '../../api/services';
import { getErrorMessage } from '../../api/errorUtils';
import { useAuthStore } from '../../store/useAuthStore';
import { usePendingUnloadedStore } from '../../store/usePendingUnloadedStore';
import { useToast } from '../../hooks/useToast';
import type { PendingUnloadedLoad } from '../../types';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { Input } from '../ui/Input';
import { Modal } from '../ui/Modal';
import { Toast } from '../ui/Toast';

/**
 * Aviso de "kilos de descarga pendientes" (pedido de backend, 2026-11-26).
 * Muchos transportistas/logísticas terminan el viaje y se olvidan de cargar
 * los kilos de descarga: la carga queda IN_PROGRESS/DELAYED y el camión y el
 * chofer siguen ocupados, así que después no pueden postularse a otro viaje.
 *
 * - `PendingUnloadedStartupModal`: modal una vez por sesión al abrir la app.
 * - `PendingUnloadedBanner`: cartel fijo en el Panel y en Cargas y Viajes.
 * Desde los dos se pueden cargar los kilos ahí mismo o ir al viaje.
 */

/** Solo transportistas y logísticas reciben el aviso (los dueños del viaje). */
const useCanSeePendingUnloaded = () => {
  const role = useAuthStore((s) => s.user?.role);
  return role === 'CARRIER' || role === 'LOGISTICS';
};

/**
 * Endpoint para enviar los kilos. Backend ya lo calcula en `actionEndpoint`
 * (viaje simple / combo tramo 1 / combo tramo 2); se mapea a los services
 * existentes en vez de pegarle a una URL armada desde la respuesta.
 */
const submitUnloadedWeight = (load: PendingUnloadedLoad, kg: number) => {
  const endpoint = load.actionEndpoint || '';
  const id = load.loadId ?? load.id;
  if (endpoint.endsWith('/combo/leg1-complete') || (load.isCombo && load.currentLeg === 1 && !endpoint)) {
    return loadService.completeComboLeg1(id, { unloadedWeight: kg });
  }
  if (endpoint.endsWith('/combo/complete') || (load.isCombo && load.currentLeg === 2 && !endpoint)) {
    return loadService.completeCombo(id, { unloadedWeight: kg });
  }
  return loadService.postCompletionData(id, { unloadedWeight: kg, kg_discharge: kg });
};

interface PendingUnloadedCardProps {
  load: PendingUnloadedLoad;
  showCarrier: boolean;
  onDone: (message: string, type: 'success' | 'error') => void;
  onNavigate?: () => void;
}

const PendingUnloadedCard: React.FC<PendingUnloadedCardProps> = ({ load, showCarrier, onDone, onNavigate }) => {
  const navigate = useNavigate();
  const refresh = usePendingUnloadedStore((s) => s.fetch);
  const [kg, setKg] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const plate = load.truck?.chassisPlate || load.truck?.plate || 'S/P';
  const isLeg2 = load.isCombo && load.currentLeg === 2;
  const reference = isLeg2
    ? load.leg2Remito ? `Remito ${load.leg2Remito}` : 'Remito S/D'
    : load.ctg ? `CTG ${load.ctg}` : 'CTG S/D';
  const days = load.daysSinceDeparture ?? 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = Number(kg);
    if (!value || value <= 0) {
      setError('Ingresá los kilos descargados.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await submitUnloadedWeight(load, value);
      onDone(`Kilos de descarga de ${plate} cargados. El camión ya queda libre.`, 'success');
      await refresh();
    } catch (err) {
      setError(getErrorMessage(err, 'No se pudieron cargar los kilos de descarga.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      data-testid="pending-unloaded-card"
      className="p-4 rounded-md border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-black text-slate-900 dark:text-white font-mono uppercase">
            {plate}
            {load.truck?.type && (
              <span className="ml-2 font-sans normal-case text-xs font-bold text-slate-500 dark:text-slate-400">
                {load.truck.type.replace(/_/g, ' ')}
              </span>
            )}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {load.driver?.name || 'Chofer S/D'}
            {showCarrier && load.carrier?.name ? ` · ${load.carrier.name}` : ''}
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {load.isCombo && <Badge variant="info" size="xs">Tramo {load.currentLeg}</Badge>}
          {days > 0 && (
            <Badge variant={days >= 3 ? 'error' : 'warning'} size="xs">
              {days === 1 ? 'Hace 1 día' : `Hace ${days} días`}
            </Badge>
          )}
        </div>
      </div>

      <div className="text-xs sm:text-sm space-y-0.5">
        <p className="font-bold text-slate-900 dark:text-slate-100">
          {load.origin} <span className="text-emerald-500">→</span> {load.destination}
          {load.cereal ? <span className="font-medium text-slate-500 dark:text-slate-400"> ({load.cereal.trim()})</span> : null}
        </p>
        <p className="text-slate-500 dark:text-slate-400 font-mono">
          Cargó {load.loadedWeight != null ? `${Number(load.loadedWeight).toLocaleString('es-AR')} kg` : 'S/D'} · {reference}
        </p>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row sm:items-start gap-2">
        <div className="flex-1">
          <Input
            type="number"
            inputMode="numeric"
            min={1}
            placeholder="Kilos descargados"
            aria-label={`Kilos descargados ${plate}`}
            value={kg}
            onChange={(e) => setKg(e.target.value)}
            error={error || undefined}
          />
        </div>
        <Button type="submit" icon={Scale} isLoading={saving} disabled={!kg}>
          Cargar kilos
        </Button>
        <Button
          type="button"
          variant="ghost"
          icon={ArrowRight}
          onClick={() => {
            onNavigate?.();
            navigate(`/loads/${load.tripId}?type=trip`);
          }}
        >
          Ir al viaje
        </Button>
      </form>
    </div>
  );
};

interface PendingUnloadedListProps {
  loads: PendingUnloadedLoad[];
  onDone: (message: string, type: 'success' | 'error') => void;
  onNavigate?: () => void;
}

const PendingUnloadedList: React.FC<PendingUnloadedListProps> = ({ loads, onDone, onNavigate }) => {
  const isLogistics = useAuthStore((s) => s.user?.role === 'LOGISTICS');
  return (
    <div className="space-y-3">
      {loads.map((l) => (
        <PendingUnloadedCard
          key={l.id}
          load={l}
          showCarrier={isLogistics}
          onDone={onDone}
          onNavigate={onNavigate}
        />
      ))}
    </div>
  );
};

/** Cartel fijo (Panel de Control y Cargas y Viajes). */
export const PendingUnloadedBanner: React.FC = () => {
  const canSee = useCanSeePendingUnloaded();
  const alert = usePendingUnloadedStore((s) => s.alert);
  const fetchPending = usePendingUnloadedStore((s) => s.fetch);
  const { toast, showToast, hideToast } = useToast();

  // Al entrar a la pantalla se refresca (el usuario puede haber cargado los
  // kilos desde el detalle del viaje en otro lado).
  useEffect(() => {
    if (canSee) fetchPending();
  }, [canSee, fetchPending]);

  const loads = alert?.hasPendingUnloadedLoads ? alert.loads : [];

  return (
    <>
      {canSee && loads.length > 0 && (
        <div
          data-testid="pending-unloaded-banner"
          className="p-4 md:p-6 rounded-md bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 space-y-4"
        >
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-sm bg-amber-100 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 shrink-0">
              <AlertTriangle size={20} />
            </div>
            <div>
              <h4 className="font-black text-amber-800 dark:text-amber-300">
                {alert?.alertTitle || 'Kilos de descarga pendientes'}
              </h4>
              <p className="text-xs sm:text-sm text-amber-700 dark:text-amber-400 font-medium leading-relaxed">
                {alert?.alertMessage ||
                  'Tenés viajes en curso sin cargar los kilos de descarga. Registralos para liberar el camión y el chofer.'}
              </p>
            </div>
          </div>
          <PendingUnloadedList loads={loads} onDone={showToast} />
        </div>
      )}
      <Toast message={toast.message} isVisible={toast.isVisible} onClose={hideToast} type={toast.type} />
    </>
  );
};

const SESSION_KEY = 'pending-unloaded-modal-shown';

// Por usuario: si en la misma pestaña se cierra sesión y entra otro, a ese
// otro también se le tiene que mostrar.
const wasShownThisSession = (userId?: number) => {
  try {
    return sessionStorage.getItem(`${SESSION_KEY}:${userId}`) === '1';
  } catch {
    return false;
  }
};

const markShownThisSession = (userId?: number) => {
  try {
    sessionStorage.setItem(`${SESSION_KEY}:${userId}`, '1');
  } catch {
    // sin storage: se vuelve a mostrar en la próxima apertura, no pasa nada
  }
};

/** Modal al abrir la app / iniciar sesión, una sola vez por sesión. */
export const PendingUnloadedStartupModal: React.FC = () => {
  const canSee = useCanSeePendingUnloaded();
  const userId = useAuthStore((s) => s.user?.id);
  const alert = usePendingUnloadedStore((s) => s.alert);
  const fetchPending = usePendingUnloadedStore((s) => s.fetch);
  const [open, setOpen] = useState(false);
  const [checked, setChecked] = useState(false);
  const { toast, showToast, hideToast } = useToast();

  useEffect(() => {
    if (!canSee || checked) return;
    let ignore = false;
    fetchPending().then(() => {
      if (ignore) return;
      setChecked(true);
      const current = usePendingUnloadedStore.getState().alert;
      if (current?.hasPendingUnloadedLoads && current.loads.length > 0 && !wasShownThisSession(userId)) {
        markShownThisSession(userId);
        setOpen(true);
      }
    });
    return () => { ignore = true; };
  }, [canSee, checked, fetchPending, userId]);

  const loads = alert?.hasPendingUnloadedLoads ? alert.loads : [];
  const close = () => setOpen(false);

  return (
    <>
      <Modal
        isOpen={canSee && open && loads.length > 0}
        onClose={close}
        type="info"
        title={alert?.alertTitle?.replace(/^⚠️\s*/, '') || 'Kilos de descarga pendientes'}
        description={alert?.alertMessage || undefined}
        cancelText="Más tarde"
      >
        <div className="max-h-[55vh] overflow-y-auto -mx-1 px-1">
          <PendingUnloadedList loads={loads} onDone={showToast} onNavigate={close} />
        </div>
      </Modal>
      <Toast message={toast.message} isVisible={toast.isVisible} onClose={hideToast} type={toast.type} />
    </>
  );
};
