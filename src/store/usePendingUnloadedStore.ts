import { create } from 'zustand';
import { loadService } from '../api/services';
import type { PendingUnloadedAlert } from '../types';

/**
 * Cargas con kilos de descarga pendientes (GET /loads/pending-unloaded).
 * Compartido entre el modal al abrir la app (AppLayout) y los carteles del
 * Panel y de Cargas y Viajes: al cargar los kilos desde cualquiera, se
 * refresca una sola vez y todos se actualizan juntos.
 */
interface PendingUnloadedState {
  alert: PendingUnloadedAlert | null;
  fetch: () => Promise<void>;
  reset: () => void;
}

export const usePendingUnloadedStore = create<PendingUnloadedState>((set) => ({
  alert: null,
  fetch: async () => {
    try {
      const res = await loadService.getPendingUnloaded();
      const data = res.data?.data;
      if (data && Array.isArray(data.loads)) set({ alert: data });
    } catch (err) {
      // Solo es un aviso: si falla, no se muestra nada.
      console.warn('GET /loads/pending-unloaded falló:', err);
    }
  },
  reset: () => set({ alert: null }),
}));
