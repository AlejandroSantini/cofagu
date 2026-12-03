import { type UserRole } from '../types';

/** Roles que el backend deja pedir GET /loads/:id/loading-order. */
const LOADING_ORDER_ROLES: UserRole[] = [
  'ADMIN',
  'OPERATOR',
  'CARRIER',
  'EMPLOYEE',
  'PLAYERO',
  'LOGISTICS',
  'CONTROL_VIAJES',
];

export const canSeeLoadingOrder = (role?: UserRole) =>
  !!role && LOADING_ORDER_ROLES.includes(role);
