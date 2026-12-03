export type UserRole = 'ADMIN' | 'OPERATOR' | 'EMPLOYEE' | 'CARRIER' | 'PLAYERO' | 'GAS_STATION' | 'LOGISTICS' | 'TECHNICAL_CENTER' | 'CONTROL_VIAJES';



export interface User {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  carrierId?: number | null;
  mustChangePassword?: boolean;
  /** Opcional. Se usa sobre todo para logísticas / intermediarios (orden de carga). */
  cuit?: string | null;
}

export interface Carrier {
  id: number;
  name: string;
  cuit: string;
  contactEmail: string;
  contactPhone: string;
  user?: User;
  drivers?: Driver[];
  trucks?: Truck[];
  users?: User[];
  /** Id del usuario LOGISTICS que lo maneja como cliente propio, o null si no está gestionado por ninguna. */
  managedById?: number | null;
  /** Si está en true, sus postulaciones se aceptan solas sin revisión manual. */
  autoAccept?: boolean;
}

export interface Driver {
  id: number;
  name: string;
  dni: string;
  /** Opcional (sale en la orden de carga). */
  cuit?: string | null;
  phone: string;
  carrierId: number;
  carrier?: Carrier;
  suspendedUntil?: string | null;
  absenceCount?: number;
  isSuspended?: boolean;
}

export interface Truck {
  id: number;
  plate?: string;
  chassisPlate?: string;
  trailerPlate?: string;
  type: string;
  capacity: number;
  carrierId: number;
  carrier?: Carrier;
  habilitado?: boolean;
  insurancePolicy?: string;
  insuranceCompany?: string;
  insuranceExpiration?: string;
  insurancePolicyPhotoUrl?: string;
  insuranceStatus?: 'PENDING' | 'APPROVED' | 'REJECTED';
  cargoInsurancePolicy?: string;
  cargoInsuranceCompany?: string;
  cargoInsuranceExpiration?: string;
  cargoInsurancePhotoUrl?: string;
  cargoInsuranceStatus?: 'PENDING' | 'APPROVED' | 'REJECTED';
  suspendedUntil?: string | null;
  absenceCount?: number;
  isSuspended?: boolean;
}

export interface Notification {
  id: string;
  userId: string;
  type: string;
  title: string;
  message: string;
  read: boolean;
  link?: string;
  createdAt: string;
}

export type LoadStatus = 'PENDING' | 'PUBLISHED' | 'ACCEPTED' | 'ASSIGNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED' | 'DELAYED' | 'REJECTED' | 'ACTIVE';

export interface Application {
  id: number;
  loadId?: number;
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'CANCELLED';
  tripStatus?: 'ASSIGNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
  carrierId: number;
  carrier?: Carrier;
  notes?: string;
  driverId?: number;
  truckId?: number;
  driver?: Driver;
  truck?: Truck;
  ctg?: string;
  loadedWeight?: number;
  unloadedWeight?: number;
  waybillUrl?: string;
  fuelConsumption?: number;
  mileage?: number;
  rate?: number; // Tarifa resuelta para ESTE camión/logística puntual (pendiente de que backend la envíe).
  resolvedRate?: number;
  createdByUser?: User;
  appliedBy?: User | string | any;
  logisticsUser?: User;
  appliedByLogistics?: boolean;
  logisticsId?: number | null;
  logistics?: {
    id: number;
    name: string;
    email: string;
  } | null;
  // Pendiente de backend: GET /loads/applications/cancelled (ver prompt).
  tripId?: number;
  cancellationReason?: string;
  // Helpers que arma el backend en GET /trips, /trips/:id y
  // /loads/applications/cancelled. OJO: en /trips `isQuotaFull` es el estado
  // del VIAJE (viene true también en las ACCEPTED); para saber si ESTA
  // postulación quedó afuera por cupos usar `isQuotaFullApplication`.
  statusLabel?: string;
  statusMessage?: string | null;
  isQuotaFull?: boolean;
  createdAt?: string;
  updatedAt?: string;
  trip?: {
    origin?: string;
    destination?: string;
    cereal?: string;
    date?: string;
  };
}


export interface Contingency {
  id: number;
  description: string;
  reportedBy: string;
  createdAt: string;
}

export interface ScaleLoadSearchResult {
  id: number;
  plate: string;
  carrierName: string;
  driverName: string;
  cereal: string;
  origin: string;
  destination: string;
  // CANCELLED/REJECTED solo vienen al buscar con `?search=` (sin búsqueda el
  // backend ya los saca: balanza no tiene que esperar ese camión).
  status: 'ASSIGNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED' | 'REJECTED';
  statusLabel?: string;
  isCancelled?: boolean;
  cancellationReason?: string | null;
  ctg: string | null;
  loadedWeight: number | null;
  unloadedWeight: number | null;
  /** Logística que postuló al camión (null si se postuló el transportista
   * solo). Confirmado contra el backend real 2026-11-20; `?search=` también
   * busca por nombre de logística. */
  logisticsName?: string | null;
}

/** Carga en curso/demorada sin kilos de descarga (GET /loads/pending-unloaded,
 * y `pendingUnloadedAlert` en login y /users/me). Mientras siga así, el
 * camión y el chofer figuran ocupados y no se pueden postular de nuevo. */
export interface PendingUnloadedLoad {
  id: number;
  loadId: number;
  tripId: number;
  status: 'IN_PROGRESS' | 'DELAYED' | string;
  statusLabel?: string;
  isCombo: boolean;
  currentLeg: number;
  comboStage?: string | null;
  origin: string;
  destination: string;
  cereal: string;
  ctg: string | null;
  leg2Remito?: string | null;
  loadedWeight: number | null;
  unloadedWeight: number | null;
  loadingDate?: string | null;
  startedAt?: string | null;
  daysSinceDeparture?: number | null;
  truck?: { id: number; plate?: string; chassisPlate?: string; trailerPlate?: string; type?: string } | null;
  driver?: { id: number; name: string; dni?: string; phone?: string } | null;
  carrier?: { id: number; name: string; cuit?: string } | null;
  /** Calculado por backend según viaje simple / combo tramo 1 / tramo 2. */
  actionEndpoint?: string;
  link?: string;
}

export interface PendingUnloadedAlert {
  hasPendingUnloadedLoads: boolean;
  count: number;
  alertTitle: string | null;
  alertMessage: string | null;
  loads: PendingUnloadedLoad[];
}

export interface TechnicalCenterSearchResult {
  id: number;
  plate: string;
  truckType: string;
  carrierName: string;
  /** Pendiente de backend (ver prompt): hoy no viene en la respuesta. */
  carrierPhone?: string | null;
  driverName: string;
  driverPhone: string;
  destination: string;
  status: string;
  ctg: string | null;
}

export interface Load {
  id: number | string;
  loadId?: number;
  applicationId?: number | null;
  cupoType?: 'OCCUPIED' | 'EMPTY';
  origin: string;
  destination: string;
  date: string;
  rate?: number; // Pre-calculated for carriers, might be null if none matches.
  resolvedRate?: number; // Algunos endpoints devuelven la tarifa específica de grupo bajo este nombre.
  status: 'ACTIVE' | 'ASSIGNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
  notes?: string;
  targetGroups?: { groupId: number; rate: number; group?: CarrierGroup }[];
  maxTrucks?: number;
  cuposPendientes?: number;
  carrierId?: number | null;
  driverId?: number | null;
  truckId?: number | null;
  carrier?: Carrier;
  driver?: Driver;
  truck?: Truck;
  applications?: Application[];
  contingencies?: Contingency[];
  tripId?: number;
  loads?: Load[];
  ctg?: string;
  loadedWeight?: number;
  unloadedWeight?: number;
  fuelConsumption?: number;
  mileage?: number;
  invoiceUrl?: string;
  waybillUrl?: string;
  cereal?: string;
  loadingDate?: string;
  loadingTimeStart?: string;
  loadingTimeEnd?: string;
  quotaDate?: string;
  invoiceId?: number | null;
  fuelAuthorized?: boolean;
  differenceAdjusted?: boolean;
  // Presentes cuando `load` viene de GET /loads/:id (sub-load individual,
  // navegación vía buscador de balanza) — la postulación "padre" no está
  // disponible ahí (`applications` no viene), así que esto es lo único que
  // permite saber si lo postuló una logística en nombre del transportista.
  logisticsId?: number | null;
  logistics?: {
    id: number;
    name: string;
    email?: string;
  } | null;
  // Autoría (GET /trips y /trips/:id). Solo el creador puede editar el viaje
  // (PUT /trips/:id devuelve 403 a cualquier otro).
  createdById?: number | null;
  createdBy?: { id: number; name: string; email?: string } | null;
  isCreator?: boolean;
  canEdit?: boolean;
  /** IDs de transportistas excluidos de este viaje puntual. */
  excludedCarriers?: ({ carrierId: number } | number)[];
  // Combo ida y vuelta: tramo 1 = origin→destination (cereal, sale con CTG
  // por balanza); tramo 2 = leg2Origin→leg2Destination (leg2Cargo, sale con
  // remito y se pesa en balanza al volver). La tarifa es plana por el combo.
  isCombo?: boolean;
  leg2Origin?: string | null;
  leg2Destination?: string | null;
  leg2Cargo?: string | null;
  leg2LoadingDate?: string | null;
  leg2Notes?: string | null;
  // Solo en cargas (sub-load) de un combo.
  currentLeg?: 1 | 2;
  comboStage?: ComboStage | null;
  leg2Remito?: string | null;
  leg2RemitoUrl?: string | null;
  leg2LoadedWeight?: number | string | null;
  leg2UnloadedWeight?: number | string | null;
}

export type ComboStage =
  | 'PENDING'
  | 'LEG1_ASSIGNED'
  | 'LEG1_IN_PROGRESS'
  | 'LEG1_COMPLETED'
  | 'LEG2_IN_PROGRESS'
  | 'COMPLETED';

export interface ApiResponse<T> {
  success: boolean;
  message?: string;
  data: T;
  pagination?: {
    total: number;
    page?: number;
    limit?: number;
  };
}

export interface CreateCarrierPayload {
  name: string;
  cuit: string;
  contactEmail?: string;
  contactPhone: string;
  password?: string;
}


export interface CreateDriverPayload {
  name: string;
  dni: string;
  cuit?: string | null;
  phone: string;
  carrierId?: number;
}

export interface CreateTruckPayload {
  plate?: string;
  chassisPlate?: string;
  trailerPlate?: string;
  type: string;
  capacity: number;
  carrierId?: number;
  insurancePolicy?: string;
  insuranceCompany?: string;
  insuranceExpiration?: string;
  insurancePolicyPhotoUrl?: string;
  insuranceStatus?: 'PENDING' | 'APPROVED' | 'REJECTED';
  cargoInsurancePolicy?: string;
  cargoInsuranceCompany?: string;
  cargoInsuranceExpiration?: string;
  cargoInsurancePhotoUrl?: string;
  cargoInsuranceStatus?: 'PENDING' | 'APPROVED' | 'REJECTED';
}

export interface CreateLoadPayload {
  origin: string;
  destination: string;
  date: string;
  maxTrucks?: number;
  notes?: string;
  loadingDate: string;
  loadingTimeStart: string;
  loadingTimeEnd: string;
  quotaDate: string;
  cereal: string;
  targetGroups?: { groupId: number; rate: number }[];
  /** IDs de transportistas de los grupos destinatarios excluidos de este viaje puntual. */
  excludedCarriers?: number[];
  isCombo?: boolean;
  leg2Origin?: string | null;
  leg2Destination?: string | null;
  leg2Cargo?: string | null;
  leg2LoadingDate?: string | null;
  leg2Notes?: string | null;
  ctg?: string;
  loadedWeight?: number;
  unloadedWeight?: number;
  mileage?: number;
  invoiceUrl?: string;
  waybillUrl?: string;
  status?: string;
}

export interface AssignLoadResponse {
  id: number;
  status: string;
  maxTrucks: number;
  acceptedCount: number;
  cupoCompleto: boolean;
}

export interface ReportArrivalResponse {
  id: number;
  status: string;
  maxTrucks: number;
  arrivedTrucks: number;
  hayFaltantes: boolean;
  faltantes: number;
}

export interface CarrierDocument {
  id: number;
  carrierId: number;
  carrier?: Carrier;
  truck?: Truck;
  type: string;
  fileUrl: string;
  expirationDate: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'EXPIRED';
  createdAt: string;
  updatedAt: string;
}

export interface CarrierGroupMember {
  carrierId: number;
  groupId: number;
  carrier: {
    id: number;
    name: string;
    cuit: string;
    contactEmail?: string;
    contactPhone?: string;
  };
}

export type GroupMemberType = 'carrier' | 'logistics';

export interface GroupMember {
  id: number;
  member_type: GroupMemberType;
  name: string;
  cuit?: string;
  email?: string;
}

export interface CarrierGroup {
  id: number;
  name: string;
  isGeneral?: boolean;
  description?: string;
  createdAt?: string;
  _count?: {
    carriers: number;
    logisticsUsers?: number;
    members?: number;
    loads: number;
  };
  carriers?: CarrierGroupMember[];
  members?: GroupMember[];
}

export interface Invoice {
  id: number;
  invoiceNumber?: string;
  invoicePhotoUrl?: string;
  loadIds: number[];
  carrierId: number;
  createdAt: string;
}

export interface CreateInvoicePayload {
  number?: string;
  fileUrl?: string;
  invoiceNumber?: string;
  invoicePhotoUrl?: string;
  loadIds: number[];
}


/**
 * GET /loads/:id/loading-order. `text` ya viene formateado por el backend
 * para copiar o mandar por WhatsApp; los datos faltantes llegan como "".
 */
export interface LoadingOrder {
  loadId: number;
  hasLogistics: boolean;
  logistics: { name: string; cuit: string } | null;
  carrier: { name: string; cuit: string };
  driver: { name: string; cuit: string };
  truck: { chassisPlate: string; trailerPlate: string };
  text: string;
}
