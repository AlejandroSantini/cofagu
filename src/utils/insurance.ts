import { type Truck } from '../types';

/** Cuántos días antes del vencimiento se avisa al transportista que tiene
 * que renovar el seguro de carga (pedido 2026-11-20: "una semana antes"). */
export const INSURANCE_EXPIRY_WARNING_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Días (de calendario, hora local) que faltan para que venza el seguro de
 * carga: 0 = vence hoy, negativo = ya venció, null = sin fecha cargada. */
export function insuranceDaysLeft(expiration?: string | null, now: Date = new Date()): number | null {
  if (!expiration) return null;
  const exp = new Date(expiration);
  if (isNaN(exp.getTime())) return null;
  const expDay = new Date(exp.getFullYear(), exp.getMonth(), exp.getDate()).getTime();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((expDay - today) / DAY_MS);
}

export type TruckInsuranceState = 'EXPIRED' | 'REJECTED' | 'PENDING' | 'EXPIRING' | 'OK';

/** Estado del seguro de carga de un camión desde el punto de vista del
 * transportista: qué tiene que hacer (o no) con esa póliza. */
export function truckInsuranceState(truck: Truck, now: Date = new Date()): TruckInsuranceState {
  const days = insuranceDaysLeft(truck.cargoInsuranceExpiration, now);
  if (days === null || days < 0) return 'EXPIRED';
  if (truck.cargoInsuranceStatus === 'REJECTED') return 'REJECTED';
  if (truck.cargoInsuranceStatus !== 'APPROVED') return 'PENDING';
  if (days <= INSURANCE_EXPIRY_WARNING_DAYS) return 'EXPIRING';
  return 'OK';
}
