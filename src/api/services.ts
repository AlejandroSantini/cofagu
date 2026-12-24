import { api } from "./axios";
import {
  type ApiResponse,
  type User,
  type Carrier,
  type Driver,
  type Truck,
  type Load,
  type CreateCarrierPayload,
  type CreateDriverPayload,
  type CreateTruckPayload,
  type CreateLoadPayload,
  type AssignLoadResponse,
  type CarrierDocument,
  type CarrierGroup,
  type Application,
  type CarrierApplicationsSummary,
  type Invoice,
  type Notification,
  type GroupMemberType,
  type TechnicalCenterSearchResult,
  type ScaleLoadSearchResult,
  type PendingUnloadedAlert,
} from "../types";

// --- AUTH & USERS ---
export const authService = {
  login: (email: string, password: string) =>
    api.post<ApiResponse<{ user: User; token: string }>>("/users/login", {
      email,
      password,
    }),

  getMe: () => api.get<ApiResponse<User>>("/users/me"),

  /** Lista COMPLETA, sin paginar: el backend ignora page/limit/search/role (confirmado 2026-12-22). */
  getUsers: () => api.get<ApiResponse<User[]>>("/users"),

  getUser: (id: number) => api.get<ApiResponse<User>>(`/users/${id}`),

  register: (data: unknown) =>
    api.post<ApiResponse<User>>("/users/register", data),

  updateUser: (id: number, data: Partial<User>) =>
    api.put<ApiResponse<User>>(`/users/${id}`, data),

  deleteUser: (id: number) => api.delete<ApiResponse<void>>(`/users/${id}`),

  /** Solo ADMIN. Pone una clave temporal y deja al usuario con `mustChangePassword: true`. */
  adminResetPassword: (id: number, password: string) =>
    api.post<ApiResponse<User>>(`/users/${id}/reset-password`, { password }),

  changePassword: (newPassword: string) =>
    api.post<ApiResponse<void>>("/users/change-password", { newPassword }),

  forgotPassword: (email: string) =>
    api.post<ApiResponse<void>>("/users/forgot-password", { email }),

  resetPassword: (token: string, newPassword: string) =>
    api.post<ApiResponse<void>>("/users/reset-password", {
      token,
      newPassword,
    }),

  registerFcmToken: (fcmToken: string) =>
    api.post<ApiResponse<void>>("/users/fcm-token", { fcmToken }),
};

// --- CARRIERS ---
export const carrierService = {
  getCarriers: (params?: {
    /** Búsqueda server-side (nombre, CUIT, email, teléfono). */
    search?: string;
    /** Paginación server-side. Sin page/limit devuelve todos. */
    page?: number;
    limit?: number;
    /** Filtra solo auto-aceptados (true) o manuales (false). Omitir trae todos. */
    autoAccept?: boolean;
  }) => api.get<ApiResponse<Carrier[]>>("/carriers", { params }),
  /**
   * Postulaciones por transportista (total / aceptadas / rechazadas /
   * canceladas / pendientes). Búsqueda y paginación server-side; `from`/`to`
   * (YYYY-MM-DD) filtran por fecha de postulación. ADMIN/OPERATOR ven todos;
   * LOGISTICS solo los que tiene a cargo.
   */
  getApplicationsSummary: (params: {
    search?: string;
    page?: number;
    limit?: number;
    from?: string;
    to?: string;
  }) =>
    api.get<ApiResponse<CarrierApplicationsSummary[]>>("/carriers/applications-summary", { params }),
  getCarrier: (id: number) => api.get<ApiResponse<Carrier>>(`/carriers/${id}`),
  createCarrier: (data: CreateCarrierPayload) =>
    api.post<ApiResponse<Carrier>>("/carriers", data),
  updateCarrier: (id: number, data: Partial<CreateCarrierPayload>) =>
    api.put<ApiResponse<Carrier>>(`/carriers/${id}`, data),
  deleteCarrier: (id: number) =>
    api.delete<ApiResponse<void>>(`/carriers/${id}`),
  setAutoAccept: (id: number, autoAccept: boolean) =>
    api.patch<ApiResponse<Carrier>>(`/carriers/${id}/auto-accept`, { autoAccept }),
  setAutoAcceptBatch: (carrierIds: number[], autoAccept: boolean) =>
    api.patch<ApiResponse<{ updatedCount: number; autoAccept: boolean }>>(
      "/carriers/auto-accept/batch",
      { carrierIds, autoAccept },
    ),
  getCarrierHistory: (id: number) =>
    api.get<ApiResponse<Application[]>>(`/carriers/${id}/history`),
  getCarrierDrivers: (carrierId: number) =>
    api.get<ApiResponse<Driver[]>>(`/carriers/${carrierId}/drivers`),
  getCarrierTrucks: (carrierId: number) =>
    api.get<ApiResponse<Truck[]>>(`/carriers/${carrierId}/trucks`),
};

// --- DRIVERS ---
export const driverService = {
  getDrivers: (params?: {
    carrierId?: number;
    available?: boolean;
    tripId?: number;
  }) => api.get<ApiResponse<Driver[]>>("/drivers", { params }),
  getDriver: (id: number) => api.get<ApiResponse<Driver>>(`/drivers/${id}`),
  createDriver: (data: CreateDriverPayload) =>
    api.post<ApiResponse<Driver>>("/drivers", data),
  updateDriver: (id: number, data: Partial<CreateDriverPayload>) =>
    api.put<ApiResponse<Driver>>(`/drivers/${id}`, data),
  deleteDriver: (id: number) => api.delete<ApiResponse<void>>(`/drivers/${id}`),
};

// --- TRUCKS ---
export const truckService = {
  getTrucks: (params?: {
    carrierId?: number;
    available?: boolean;
    tripId?: number;
    /** Filtra por nombre de transportista/patente (server-side, ya confirmado contra el backend). */
    search?: string;
    /** Filtra por tipo(s) de camión, coma-separado (ej: "TOLVA,SEMI_TOLVA"). Pendiente de backend. */
    type?: string;
    /** Capacidad mínima en kg (capacity >= minCapacity). Pendiente de backend. */
    minCapacity?: number;
    /** Capacidad máxima en kg (capacity <= maxCapacity). Pendiente de backend. */
    maxCapacity?: number;
    /**
     * Paginación server-side — `page` ya lo respeta el backend (confirmado
     * 2026-10-07). OJO: si no se manda `limit`, el backend corta en 20 por
     * defecto (cambió de comportamiento — antes devolvía todo sin filtro).
     * Cualquier pantalla que necesite "todos los camiones" (no una página
     * puntual) tiene que mandar un `limit` explícito y alto.
     */
    page?: number;
    limit?: number;
    /** Filtra por estado del seguro (confirmado contra el backend real
     * 2026-11-20 — `cargoInsuranceStatus` como query param NO filtra). Con
     * `limit: 1` sirve para contar pendientes vía `pagination.total`. */
    insuranceStatus?: 'PENDING' | 'APPROVED' | 'REJECTED';
  }) => api.get<ApiResponse<Truck[]>>("/trucks", { params }),
  getTruck: (id: number) => api.get<ApiResponse<Truck>>(`/trucks/${id}`),
  createTruck: (data: CreateTruckPayload) =>
    api.post<ApiResponse<Truck>>("/trucks", data),
  updateTruck: (id: number, data: Partial<CreateTruckPayload>) =>
    api.put<ApiResponse<Truck>>(`/trucks/${id}`, data),
  deleteTruck: (id: number) => api.delete<ApiResponse<void>>(`/trucks/${id}`),
};

// --- LOADS & APPLICATIONS ---
export const loadService = {
  /** `search`: filtra por patente, chofer o transportista (server-side). Ver: docs/api/loads.md */
  getLoads: (params?: { status?: string; carrierId?: number; search?: string }) =>
    api.get<ApiResponse<Load[]>>("/loads", { params }),
  searchTechnicalCenterLoads: (search?: string) =>
    api.get<ApiResponse<TechnicalCenterSearchResult[]>>("/loads/technical-center/loads/search", { params: { search } }),
  /** Balanza (EMPLOYEE) y ADMIN: busca por transportista/patente/chofer entre
   * ASSIGNED, IN_PROGRESS y COMPLETED a la vez, con status/ctg/pesos por
   * registro — no hace falta cambiar de pestaña para ver la situación.
   * Sin `search` el backend devuelve solo ASSIGNED + IN_PROGRESS; `status`
   * (uno o varios separados por coma) pide un estado puntual. */
  searchScaleLoads: (search: string, status?: string) =>
    api.get<ApiResponse<ScaleLoadSearchResult[]>>("/loads/scale/loads/search", { params: { search, status } }),
  /** Cargas IN_PROGRESS/DELAYED sin kilos de descarga (CARRIER: las propias,
   * sin las de logística; LOGISTICS/ADMIN: opcional `carrierId`). */
  getPendingUnloaded: (params?: { carrierId?: number }) =>
    api.get<ApiResponse<PendingUnloadedAlert>>("/loads/pending-unloaded", { params }),
  getTrips: (params?: { status?: string; carrierId?: number }) =>
    api.get<ApiResponse<Load[]>>("/trips", { params }),
  getTrip: (id: number | string) => api.get<ApiResponse<Load>>(`/trips/${id}`),
  getLoad: (id: number | string) => api.get<ApiResponse<Load>>(`/loads/${id}`),
  deleteTrip: (id: number | string) =>
    api.delete<ApiResponse<void>>(`/trips/${id}`),
  /** Actualización parcial (solo los campos enviados). Solo el creador del
   * viaje puede editarlo (403 si no); devuelve el viaje completo actualizado. */
  updateTrip: (id: number | string, data: Partial<CreateLoadPayload>) =>
    api.put<ApiResponse<Load>>(`/trips/${id}`, data),
  getApplication: (id: number) =>
    api.get<ApiResponse<Application>>(`/loads/applications/${id}`),
  getContingency: (id: number) =>
    api.get<ApiResponse<any>>(`/loads/contingencies/${id}`),
  getNoShow: (id: number) => api.get<ApiResponse<any>>(`/noshows/${id}`),
  createTrip: (data: CreateLoadPayload) =>
    api.post<ApiResponse<Load>>("/trips", data),
  updateLoad: (
    id: number | string,
    data: Partial<CreateLoadPayload> & {
      differenceAdjusted?: boolean;
      fuelConsumption?: number;
    },
  ) => api.put<ApiResponse<Load>>(`/loads/${id}`, data),
  deleteLoad: (id: number | string) =>
    api.delete<ApiResponse<void>>(`/loads/${id}`),
  patchLoadStatus: (id: number | string, status: string) =>
    api.patch<ApiResponse<void>>(`/loads/${id}/status`, { status }),
  // Combo ida y vuelta (ver docs/api/loads.md del backend). `id` es el del
  // sub-load (load.loads[].id), no el del viaje.
  completeComboLeg1: (id: number | string, data: { unloadedWeight: number; notes?: string }) =>
    api.post<ApiResponse<Load>>(`/loads/${id}/combo/leg1-complete`, data),
  startComboLeg2: (
    id: number | string,
    data: { remito: string; loadedWeight?: number; notes?: string },
  ) => api.post<ApiResponse<Load>>(`/loads/${id}/combo/start-leg2`, data),
  completeCombo: (
    id: number | string,
    data: { unloadedWeight: number; mileage?: number; fuelConsumption?: number; notes?: string },
  ) => api.post<ApiResponse<Load>>(`/loads/${id}/combo/complete`, data),
  confirmDeparture: (
    id: number | string,
    data: { ctg: string; loadedWeight: number },
  ) => api.post<ApiResponse<void>>(`/loads/${id}/confirm-departure`, data),
  confirmDepartureByApp: (
    appId: number,
    data: { ctg: string; loadedWeight: number },
  ) =>
    api.post<ApiResponse<Application>>(
      `/loads/applications/${appId}/confirm-departure`,
      data,
    ),
  applyToTrip: (
    id: number | string,
    data: {
      carrierId: number;
      notes?: string;
      driverId: number;
      truckId: number;
    },
  ) => api.post<ApiResponse<void>>(`/trips/${id}/apply`, data),
  acceptTripApplication: (
    appId: number | string,
    data: { driverId: number; truckId: number },
  ) =>
    api.post<ApiResponse<AssignLoadResponse>>(
      `/trips/applications/${appId}/accept`,
      data,
    ),
  assignResources: (
    id: number | string,
    data: { driverId: number; truckId: number },
  ) => api.patch<ApiResponse<void>>(`/loads/${id}/resources`, data),
  reportContingency: (
    id: number | string,
    data: { description: string; reportedBy: string },
  ) => api.post<ApiResponse<void>>(`/loads/${id}/contingencies`, data),
  postCompletionData: (id: number | string, data: unknown) =>
    api.post<ApiResponse<void>>(`/loads/${id}/completion-data`, data),
  postCompletionDataByApp: (
    appId: number,
    data: {
      unloadedWeight: number;
      waybillUrl?: string;
      fuelConsumption?: number;
      mileage?: number;
    },
  ) =>
    api.post<ApiResponse<Application>>(
      `/loads/applications/${appId}/complete-data`,
      data,
    ),
  reportNoShow: (id: number | string, payload?: { applicationId?: number }) =>
    api.post<ApiResponse<void>>(`/loads/${id}/no-show`, payload || {}),
  cancelApplication: (appId: number, reason: string) =>
    api.post<ApiResponse<void>>(`/loads/applications/${appId}/cancel`, {
      reason,
    }),
  startTrip: (appId: number, data?: { ctg?: string }) =>
    api.post<ApiResponse<Application>>(
      `/loads/applications/${appId}/start-trip`,
      data || {},
    ),
  getCancelledApplications: () =>
    api.get<ApiResponse<Application[]>>("/loads/applications/cancelled"),
  // --- YARD (Playa de Camiones) ---
  getYardLoads: (params?: {
    search?: string;
    license_plate?: string;
    carrier?: string;
    driver?: string;
  }) => api.get<ApiResponse<Load[]>>("/loads/yard/loads", { params }),
  searchFuelLoads: (search: string) =>
    api.get<ApiResponse<Load[]>>("/loads/fuel/loads/search", { params: { search } }),
  searchYardLoads: (search: string) =>
    api.get<ApiResponse<Load[]>>("/loads/yard/loads/search", { params: { search } }),
  cancelYardAssignment: (id: number | string) =>
    api.post<ApiResponse<void>>(`/loads/yard/${id}/cancel-assignment`),
  rejectLoad: (id: number | string, reason: string) =>
    api.post<ApiResponse<void>>(`/loads/${id}/reject`, { reason }),
  // --- CTG Search (Control de Viajes) ---
  getLoadByCTG: (ctgNumber: string) =>
    api.get<ApiResponse<Load>>(`/loads/ctg/${ctgNumber}`),
};

// --- CARRIER DOCUMENTS ---
export const carrierDocumentService = {
  getDocuments: (params?: { carrierId?: number }) =>
    api.get<ApiResponse<CarrierDocument[]>>("/carrier-documents", { params }),
  getDocument: (id: number) =>
    api.get<ApiResponse<CarrierDocument>>(`/carrier-documents/${id}`),
  createDocument: (data: {
    type: "SEGURO_CARGA";
    fileUrl: string;
    expirationDate: string;
    carrierId?: number;
    status?: "PENDING" | "APPROVED" | "REJECTED";
  }) => api.post<ApiResponse<CarrierDocument>>("/carrier-documents", data),
  updateDocument: (id: number, data: Partial<CarrierDocument>) =>
    api.put<ApiResponse<CarrierDocument>>(`/carrier-documents/${id}`, data),
  deleteDocument: (id: number) =>
    api.delete<ApiResponse<void>>(`/carrier-documents/${id}`),
};

// --- FILE UPLOADS ---

export interface UploadResponse {
  success: boolean;
  data: {
    fileUrl: string;
    filename: string;
    originalName: string;
    size: number;
  };
}

export const uploadService = {
  uploadFile: (file: File) => {
    const formData = new FormData();
    formData.append("file", file);
    return api.post<UploadResponse>("/uploads", formData, {
      headers: {
        "Content-Type": "multipart/form-data",
      },
    });
  },
};

export const groupService = {
  /** `search`: filtra por nombre o descripción (server-side). Ver: docs/api/groups.md */
  getGroups: (params?: { search?: string }) =>
    api.get<ApiResponse<CarrierGroup[]>>("/groups", { params }),
  getGroup: (id: number) => api.get<ApiResponse<CarrierGroup>>(`/groups/${id}`),
  createGroup: (data: { name: string; description?: string }) =>
    api.post<ApiResponse<CarrierGroup>>("/groups", data),
  updateGroup: (id: number, data: { name: string; description?: string }) =>
    api.put<ApiResponse<CarrierGroup>>(`/groups/${id}`, data),
  deleteGroup: (id: number) => api.delete<ApiResponse<void>>(`/groups/${id}`),
  // Legacy carrier-only endpoints
  addCarrierToGroup: (groupId: number, carrierId: number) =>
    api.post<ApiResponse<void>>(`/groups/${groupId}/carriers`, { carrierId }),
  removeCarrierFromGroup: (groupId: number, carrierId: number) =>
    api.delete<ApiResponse<{ success: boolean; message: string }>>(
      `/groups/${groupId}/carriers/${carrierId}`,
    ),
  // Mixed member endpoints
  addMemberToGroup: (
    groupId: number,
    memberId: number,
    memberType: GroupMemberType,
  ) =>
    api.post<ApiResponse<void>>(`/groups/${groupId}/members`, {
      memberId,
      memberType,
    }),
  removeMemberFromGroup: (
    groupId: number,
    memberId: number,
    memberType: GroupMemberType,
  ) =>
    api.delete<ApiResponse<{ success: boolean; message: string }>>(
      `/groups/${groupId}/members/${memberId}?memberType=${memberType}`,
    ),
};

export const invoiceService = {
  createInvoice: (data: {
    number?: string;
    fileUrl?: string;
    invoiceNumber?: string;
    invoicePhotoUrl?: string;
    loadIds: (number | string)[];
  }) => api.post<ApiResponse<Invoice>>("/invoices", data),
  getInvoices: () => api.get<ApiResponse<Invoice[]>>("/invoices"),
  getInvoice: (id: number) => api.get<ApiResponse<Invoice>>(`/invoices/${id}`),
  downloadInvoice: (invoiceId: number) =>
    api.get<ApiResponse<{ success: boolean; downloadUrl: string }>>(
      `/invoices/${invoiceId}/download`,
    ),
};

export const notificationService = {
  getNotifications: () =>
    api.get<ApiResponse<Notification[]>>("/notifications"),
  markAsRead: (id: string) =>
    api.patch<ApiResponse<Notification>>(`/notifications/${id}/read`),
  markAllAsRead: () =>
    api.patch<ApiResponse<{ count: number }>>("/notifications/read-all"),
  getUnreadCount: () =>
    api.get<ApiResponse<{ count: number }>>("/notifications/unread-count"),
};

export const openSecureUrl = async (
  url: string,
  showToast?: (msg: string, type: "success" | "error" | "info") => void,
) => {
  if (!url) return;
  if (
    !url.startsWith("/api") &&
    !url.startsWith(import.meta.env.VITE_API_URL)
  ) {
    window.open(url, "_blank");
    return;
  }

  const newWindow = window.open("", "_blank");
  if (newWindow) {
    newWindow.document.write(
      '<div style="font-family: sans-serif; padding: 20px;">Cargando documento...</div>',
    );
  }

  try {
    const response = await api.get(url, { responseType: "blob" });
    const blobUrl = URL.createObjectURL(response.data);
    if (newWindow) {
      newWindow.location.href = blobUrl;
    } else {
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = url.split("/").pop() || "documento";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }
  } catch (error) {
    if (newWindow) newWindow.close();
    console.error("Error opening secure url:", error);
    if (showToast)
      showToast(
        "Error al cargar el documento (puede que no tengas permisos o ya no exista).",
        "error",
      );
  }
};
