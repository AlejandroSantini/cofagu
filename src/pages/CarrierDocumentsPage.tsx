import React, { useState, useEffect } from "react";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  carrierDocumentSchema,
  type CarrierDocumentFormValues,
} from "../schemas/carrier-document.schema";
import { carrierService, truckService } from '../api/services';
import { type CarrierDocument, type Carrier } from "../types";

import { getErrorMessage } from "../api/errorUtils";
import { useAuthStore } from "../store/useAuthStore";
import { useToast } from "../hooks/useToast";
import { useConfirm } from "../hooks/useConfirm";
import { Toast } from "../components/ui/Toast";
import { PageHeader } from "../components/ui/PageHeader";
import { Button } from "../components/ui/Button";
import { Table } from "../components/ui/Table";
import { Badge } from "../components/ui/Badge";
import { ErrorMessage } from "../components/ui/ErrorMessage";
import {
  FileText,
  Check,
  X,
  Calendar,
  AlertCircle,
  Clock,
  Building,
  CheckCircle2,
  AlertTriangle,
  Eye,
  ZoomIn,
  ZoomOut,
  ShieldOff,
  ShieldCheck,
} from "lucide-react";
import { ImageUpload, SecureImage } from "../components/ui/ImageUpload";
import { Modal } from "../components/ui/Modal";
import { SearchInput } from "../components/ui/SearchInput";

const CURRENT_TIME = Date.now();

export const CarrierDocumentsPage: React.FC = () => {
  const isAdmin = useAuthStore((state) => state.isAdmin());

  const [documents, setDocuments] = useState<CarrierDocument[]>([]);
  const [carriers, setCarriers] = useState<Carrier[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitLoading, setSubmitLoading] = useState(false);
  const [error, setError] = useState("");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewZoomed, setPreviewZoomed] = useState(false);
  const [carrierSearch, setCarrierSearch] = useState("");

  // Deshabilitar/rehabilitar un camión ya auditado — antes, una vez
  // aprobado, no había forma de volver atrás (pedido explícito de ADMIN).
  const {
    isOpen: isToggleOpen,
    data: toggleTarget,
    ask: askToggle,
    confirm: closeToggleModal,
    cancel: cancelToggle,
  } = useConfirm<{ id: number; nextStatus: "APPROVED" | "REJECTED"; carrierName: string }>();
  const [toggleLoading, setToggleLoading] = useState(false);

  const { toast, showToast, hideToast } = useToast();

  const {
    register,
    handleSubmit,
    control,
    formState: { errors, isValid },
  } = useForm<CarrierDocumentFormValues>({

    resolver: zodResolver(carrierDocumentSchema),
    mode: "onChange",
    defaultValues: {
      expirationDate: "",
      fileUrl: "",
    },
  });

  // `search` sólo tiene efecto para isAdmin: filtra por nombre de
  // transportista del lado del backend (GET /trucks?search=...), no en el
  // cliente — con muchas pólizas cargadas, traer todo y filtrar acá no
  // escala. Ver docs/api/trucks.md.
  const loadData = async (search?: string) => {
    try {
      // GET /trucks pagina en 20 por defecto cuando no se manda `limit`
      // (cambio de comportamiento del backend, confirmado contra el
      // backend real 2026-10-07: antes devolvía todo). Esta pantalla
      // necesita ver TODOS los camiones con póliza para no perder pólizas
      // pendientes de revisión — sin este `limit` alto, admin dejaba de
      // ver cualquier póliza pendiente que no cayera en los primeros 20
      // camiones (confirmado: 0 de 19 pendientes visibles).
      const trucksRes = await truckService.getTrucks(
        isAdmin && search ? { search } : { limit: 1000 },
      );
      if (trucksRes.data.success) {
        // Only map trucks that actually have a policy photo or insurance policy data uploaded
        const trucksWithInsurance = trucksRes.data.data.filter(
          (t) => t.cargoInsurancePhotoUrl || t.insurancePolicyPhotoUrl || t.cargoInsurancePolicy || t.insurancePolicy
        );
        const mappedDocs: CarrierDocument[] = trucksWithInsurance.map((t) => ({
          id: t.id,
          carrierId: t.carrierId || 0,
          carrier: t.carrier,
          truck: t,
          type: "SEGURO_CARGA",
          fileUrl: t.cargoInsurancePhotoUrl || t.insurancePolicyPhotoUrl || "",
          expirationDate: t.cargoInsuranceExpiration || t.insuranceExpiration || new Date().toISOString(),
          status: (t.cargoInsuranceStatus || t.insuranceStatus || "PENDING") as any,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          deletedAt: null
        }));
        setDocuments(mappedDocs);
      }
      if (isAdmin) {
        const carriersRes = await carrierService.getCarriers();
        if (carriersRes.data.success) {
          setCarriers(carriersRes.data.data);
        }
      }
    } catch (err) {
      console.error(err);
      setError("Error al cargar la información de documentos.");
    } finally {
      setLoading(false);
    }
  };

  // Primera carga (sin búsqueda).
  useEffect(() => {
    setLoading(true);
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sólo en mount/cambio de rol; la búsqueda tiene su propio efecto debounced
  }, [isAdmin]);

  // Búsqueda: debounce de 300ms antes de pegarle al backend, y sin volver a
  // mostrar skeleton (los datos viejos quedan visibles hasta que llega la
  // respuesta nueva). Se salta la primera corrida: la carga inicial (sin
  // búsqueda) ya la hace el efecto de arriba.
  const isFirstSearchRun = React.useRef(true);
  useEffect(() => {
    if (!isAdmin) return;
    if (isFirstSearchRun.current) {
      isFirstSearchRun.current = false;
      return;
    }
    let ignore = false;
    const timer = setTimeout(() => {
      if (!ignore) loadData(carrierSearch);
    }, 300);
    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [isAdmin, carrierSearch]);

  const onSubmit = async (_data: CarrierDocumentFormValues) => {
    setSubmitLoading(true);
    setError("");
    try {
      showToast("La carga de póliza se realiza a través de la sección de Camiones.", "error");
    } catch (err) {
      setError(getErrorMessage(err, "Error al subir el documento."));
    } finally {
      setSubmitLoading(false);
    }
  };



  const handleAudit = async (id: number, status: "APPROVED" | "REJECTED") => {
    try {
      const res = await truckService.updateTruck(id, {
        cargoInsuranceStatus: status,
        insuranceStatus: status,
      } as any);
      if (res.data.success) {
        showToast(
          status === "APPROVED" ? "Póliza aprobada" : "Póliza rechazada",
          "success",
        );
        loadData(carrierSearch);
      }
    } catch (err) {
      console.error(err);
      showToast("Error al actualizar el estado de la póliza.", "error");
    }
  };

  const handleConfirmToggle = async () => {
    if (!toggleTarget) return;
    setToggleLoading(true);
    try {
      const res = await truckService.updateTruck(toggleTarget.id, {
        cargoInsuranceStatus: toggleTarget.nextStatus,
        insuranceStatus: toggleTarget.nextStatus,
      } as any);
      if (res.data.success) {
        showToast(
          toggleTarget.nextStatus === "REJECTED"
            ? "Camión deshabilitado: ya no puede postularse hasta volver a habilitarlo."
            : "Camión habilitado nuevamente.",
          "success",
        );
        closeToggleModal();
        loadData(carrierSearch);
      }
    } catch (err) {
      console.error(err);
      showToast(getErrorMessage(err, "Error al actualizar el estado del camión."), "error");
    } finally {
      setToggleLoading(false);
    }
  };


  const getStatusLabelAndColor = (status: string) => {
    switch (status) {
      case "APPROVED":
        return {
          label: "Aprobado",
          bg: "bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900",
          badge: "success" as const,
        };
      case "PENDING":
        return {
          label: "Pendiente",
          bg: "bg-amber-100 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-900",
          badge: "warning" as const,
        };
      case "REJECTED":
        return {
          label: "Rechazado",
          bg: "bg-rose-100 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-900",
          badge: "error" as const,
        };
      case "EXPIRED":
        return {
          label: "Vencido",
          bg: "bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-400 border border-zinc-200 dark:border-zinc-700",
          badge: "neutral" as const,
        };
      default:
        return {
          label: "Desconocido",
          bg: "bg-slate-100 text-slate-700",
          badge: "neutral" as const,
        };
    }
  };

  // Admin: las pólizas que esperan revisión van primero y se avisan con un
  // cartel, para que no se pasen entre cientos de pólizas ya aprobadas
  // (pedido 2026-11-20). Orden estable: el resto queda como vino.
  const pendingReviewCount = documents.filter((d) => d.status === "PENDING").length;
  const adminSortedDocuments = [...documents].sort(
    (a, b) => Number(b.status === "PENDING") - Number(a.status === "PENDING"),
  );

  // Filter carrier documents to show latest policy status
  const carrierDocs = documents.filter((d) => d.type === "SEGURO_CARGA");
  const latestDoc =
    carrierDocs.length > 0
      ? [...carrierDocs].sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
        )[0]
      : null;

  const isExpired =
    latestDoc && new Date(latestDoc.expirationDate).getTime() <= CURRENT_TIME;
  const policyStatus = latestDoc
    ? isExpired
      ? "EXPIRED"
      : latestDoc.status
    : "MISSING";

  const getCarrierName = (doc: CarrierDocument) =>
    doc.carrier?.name ||
    carriers.find((c) => c.id === doc.carrierId)?.name ||
    `ID: ${doc.carrierId}`;

  // Admin columns
  const adminColumns = [
    {
      header: "Transportista",
      render: (doc: CarrierDocument) => {
        const carrierName = getCarrierName(doc);
        return (
          <span className="font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Building size={16} className="text-slate-400" />
            {carrierName}
          </span>
        );
      },
    },
    {
      header: "Camión (Patente / Tipo)",
      render: (doc: CarrierDocument) => {
        const t = doc.truck;
        if (!t) return <span className="text-xs text-slate-400 font-mono">N/D</span>;
        const plateStr = t.chassisPlate || t.plate || "Sin chasis";
        const trailerStr = t.trailerPlate ? ` / Acoplado: ${t.trailerPlate}` : "";
        return (
          <div className="flex flex-col">
            <span className="font-bold font-mono text-slate-900 dark:text-white text-xs uppercase">
              {plateStr}{trailerStr}
            </span>
            <span className="text-[11px] text-slate-500 font-semibold">
              {t.type} ({t.capacity ? `${Number(t.capacity).toLocaleString()} kg` : ''})
            </span>
          </div>
        );
      },
    },

    {
      header: "Vencimiento",
      render: (doc: CarrierDocument) => {
        const isDocExpired =
          new Date(doc.expirationDate).getTime() <= CURRENT_TIME;
        return (
          <span
            className={`font-semibold flex items-center gap-1.5 ${isDocExpired ? "text-rose-500 font-bold" : "text-slate-700 dark:text-zinc-300"}`}
          >
            <Calendar size={14} className="opacity-60" />
            {new Date(doc.expirationDate).toLocaleDateString("es-AR")}
            {isDocExpired && (
              <span className="text-[10px] bg-rose-500/10 text-rose-500 px-1.5 py-0.5 rounded-sm font-black uppercase">
                Vencido
              </span>
            )}
          </span>
        );
      },
    },
    {
      header: "Estado",
      render: (doc: CarrierDocument) => {
        const isDocExpired =
          new Date(doc.expirationDate).getTime() <= CURRENT_TIME;
        const stat = isDocExpired ? "EXPIRED" : doc.status;
        const details = getStatusLabelAndColor(stat);
        return (
          <Badge variant={details.badge}>{details.label.toUpperCase()}</Badge>
        );
      },
    },
    {
      header: "Documento",
      render: (doc: CarrierDocument) => (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); setPreviewUrl(doc.fileUrl); }}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-50 text-blue-700 hover:bg-blue-100 dark:bg-blue-900/30 dark:text-blue-400 dark:hover:bg-blue-900/50 rounded-sm text-xs font-bold transition-colors"
                >
                  <Eye size={14} />
                  Ver Documento
                </button>
              </div>),
    },
    {
      header: "Acciones de Auditoría",
      className: "w-48 text-right",
      render: (doc: CarrierDocument) => {
        const isDocExpired =
          new Date(doc.expirationDate).getTime() <= CURRENT_TIME;
        if (isDocExpired)
          return (
            <span className="text-xs text-slate-400 italic">Vencido</span>
          );
        if (doc.status === "PENDING") {
          return (
            <div
              className="flex justify-end gap-2"
              onClick={(e) => e.stopPropagation()}
            >
              <Button
                variant="outline"
                size="sm"
                icon={Check}
                className="text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900 font-bold"
                onClick={() => handleAudit(doc.id, "APPROVED")}
              >
                Aprobar
              </Button>
              <Button
                variant="outline"
                size="sm"
                icon={X}
                className="text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/20 border-rose-200 dark:border-rose-900 font-bold"
                onClick={() => handleAudit(doc.id, "REJECTED")}
              >
                Rechazar
              </Button>
            </div>
          );
        }
        // Auditado (APPROVED o REJECTED): antes no había forma de volver
        // atrás una vez habilitado — ahora se puede deshabilitar/rehabilitar
        // (confirmado contra el backend real: PUT /trucks/:id lo acepta sin
        // problema aunque ya esté auditado, el candado era solo del front).
        return (
          <div
            className="flex justify-end"
            onClick={(e) => e.stopPropagation()}
          >
            {doc.status === "APPROVED" ? (
              <Button
                variant="outline"
                size="sm"
                icon={ShieldOff}
                className="text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/20 border-rose-200 dark:border-rose-900 font-bold"
                onClick={() =>
                  askToggle({
                    id: doc.id,
                    nextStatus: "REJECTED",
                    carrierName: getCarrierName(doc),
                  })
                }
              >
                Deshabilitar
              </Button>
            ) : (
              <Button
                variant="outline"
                size="sm"
                icon={ShieldCheck}
                className="text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900 font-bold"
                onClick={() =>
                  askToggle({
                    id: doc.id,
                    nextStatus: "APPROVED",
                    carrierName: getCarrierName(doc),
                  })
                }
              >
                Habilitar
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  // Carrier history columns
  const carrierColumns = [
    {
      header: "Fecha de Carga",
      render: (doc: CarrierDocument) => (
        <span className="text-slate-600 dark:text-zinc-400 font-semibold">
          {new Date(doc.createdAt).toLocaleDateString("es-AR")}
        </span>
      ),
    },
    {
      header: "Vencimiento de Póliza",
      render: (doc: CarrierDocument) => {
        const isDocExpired =
          new Date(doc.expirationDate).getTime() <= CURRENT_TIME;
        return (
          <span
            className={`font-semibold flex items-center gap-1.5 ${isDocExpired ? "text-rose-500 font-bold" : "text-slate-700 dark:text-zinc-300"}`}
          >
            <Calendar size={14} className="opacity-60" />
            {new Date(doc.expirationDate).toLocaleDateString("es-AR")}
          </span>
        );
      },
    },
    {
      header: "Estado de Aprobación",
      render: (doc: CarrierDocument) => {
        const isDocExpired =
          new Date(doc.expirationDate).getTime() <= CURRENT_TIME;
        const stat = isDocExpired ? "EXPIRED" : doc.status;
        const details = getStatusLabelAndColor(stat);
        return (
          <Badge variant={details.badge}>{details.label.toUpperCase()}</Badge>
        );
      },
    },
    {
      header: "Archivo",
      render: (doc: CarrierDocument) => (
        <button
          onClick={() => setPreviewUrl(doc.fileUrl)}
          className="text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 hover:underline flex items-center gap-1 text-sm font-bold cursor-pointer"
        >
          <Eye size={14} />
          Ver Archivo
        </button>
      ),
    },
  ];

  return (
    <div className="max-w-6xl mx-auto space-y-8">
      <Toast
        message={toast.message}
        isVisible={toast.isVisible}
        onClose={hideToast}
        type={toast.type}
      />

      <div className="flex flex-col gap-6 mb-8">
        <PageHeader
          title={isAdmin ? "Auditoría de Seguros" : "Seguro de Carga"}
          description={
            isAdmin
              ? "Revisa y audita las pólizas de seguro de carga presentadas por las empresas transportistas."
              : "Administra y actualiza la póliza de seguro de tu empresa para mantener habilitadas tus postulaciones."
          }
          icon={FileText}
        />
      </div>

      <ErrorMessage message={error} className="mb-4" />

      <Modal
        isOpen={!!previewUrl}
        onClose={() => {
          setPreviewUrl(null);
          setPreviewZoomed(false);
        }}
        title="Ver Documento"
        cancelText="Cerrar"
        imageOnly
      >
        <div className="flex flex-col items-center gap-2">
          {/* El zoom nativo del navegador está deshabilitado en toda la app
              (viewport user-scalable=no), así que hace falta este toggle a
              mano para poder agrandar la foto y leer los datos de la
              póliza — pedido explícito, la imagen tal cual llega del
              transportista a veces no se lee bien. */}
          <div
            className={
              previewZoomed
                ? "max-w-[95vw] max-h-[80vh] overflow-auto rounded-md cursor-zoom-out"
                : "flex justify-center items-center cursor-zoom-in"
            }
            onClick={() => setPreviewZoomed((z) => !z)}
          >
            {previewUrl && (
              <SecureImage
                src={previewUrl}
                alt="Documento"
                className={
                  previewZoomed
                    ? "max-w-none w-auto h-auto rounded-md shadow-2xl"
                    : "max-w-[95vw] max-h-[80vh] w-auto h-auto rounded-md shadow-2xl object-contain"
                }
              />
            )}
          </div>
          <span className="flex items-center gap-1.5 text-xs text-white/80 font-bold">
            {previewZoomed ? <ZoomOut size={14} /> : <ZoomIn size={14} />}
            {previewZoomed ? "Tocá la imagen para achicar" : "Tocá la imagen para agrandarla al máximo"}
          </span>
        </div>
      </Modal>

      <Modal
        isOpen={isToggleOpen}
        onClose={cancelToggle}
        onConfirm={handleConfirmToggle}
        title={
          toggleTarget?.nextStatus === "REJECTED"
            ? "Deshabilitar Camión"
            : "Habilitar Camión"
        }
        description={
          toggleTarget?.nextStatus === "REJECTED"
            ? `${toggleTarget?.carrierName} no va a poder postularse con este camión hasta que lo vuelvas a habilitar. ¿Confirmás?`
            : `${toggleTarget?.carrierName} vuelve a poder postularse con este camión. ¿Confirmás?`
        }
        type={toggleTarget?.nextStatus === "REJECTED" ? "danger" : "success"}
        confirmText={
          toggleTarget?.nextStatus === "REJECTED" ? "Deshabilitar" : "Habilitar"
        }
        isLoading={toggleLoading}
      />

      {isAdmin && pendingReviewCount > 0 && (
        <div
          data-testid="documents-pending-alert"
          className="p-4 rounded-md bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 flex items-center gap-3"
        >
          <AlertTriangle size={20} className="text-amber-600 dark:text-amber-400 shrink-0" />
          <p className="text-sm font-bold text-amber-800 dark:text-amber-300">
            {pendingReviewCount === 1
              ? 'Hay 1 póliza nueva esperando tu revisión.'
              : `Hay ${pendingReviewCount} pólizas nuevas esperando tu revisión.`}{' '}
            <span className="font-medium">Aparecen primero en la lista.</span>
          </p>
        </div>
      )}

      {isAdmin ? (
        // ================= ADMIN AUDIT VIEW =================
        <div className="bg-white dark:bg-zinc-900 rounded-md border border-slate-200 dark:border-zinc-800 shadow-sm overflow-hidden">
          <div className="p-6 border-b border-slate-100 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <h3 className="text-lg font-black text-slate-900 dark:text-white">
              Pólizas Presentadas
            </h3>
            <div className="flex items-center gap-3">
              <SearchInput
                containerClassName="w-full sm:w-64"
                placeholder="Buscar transportista..."
                value={carrierSearch}
                onChange={(e) => setCarrierSearch(e.target.value)}
              />
              <span className="shrink-0 text-xs bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400 px-3 py-1 rounded-full font-bold">
                Total: {documents.length}
              </span>
            </div>
          </div>
          <Table
            columns={adminColumns}
            data={adminSortedDocuments}
            isLoading={loading}
            emptyMessage={
              carrierSearch.trim()
                ? "No se encontraron pólizas para ese transportista."
                : undefined
            }
          />
        </div>
      ) : (
        // ================= CARRIER MANAGEMENT VIEW =================
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Status Policy Info & Upload Form */}
          <div className="lg:col-span-1 space-y-6">
            {/* Status Card */}
            <div className="bg-white dark:bg-zinc-900 rounded-md p-6 border border-slate-200 dark:border-zinc-800 shadow-sm">
              <h3 className="text-lg font-black text-slate-900 dark:text-white mb-4">
                Estado del Seguro
              </h3>

              {policyStatus === "MISSING" && (
                <div className="p-4 rounded-md bg-rose-50 dark:bg-rose-950/20 border border-rose-100 dark:border-rose-900 text-center">
                  <AlertTriangle
                    className="text-rose-500 mx-auto mb-2"
                    size={32}
                  />
                  <p className="font-bold text-rose-800 dark:text-rose-400 text-sm">
                    Sin póliza cargada
                  </p>
                  <p className="text-xs text-rose-600 dark:text-rose-500 mt-1">
                    Carga tu comprobante de seguro para poder postularte a
                    viajes.
                  </p>
                </div>
              )}

              {policyStatus === "PENDING" && (
                <div className="p-4 rounded-md bg-amber-50 dark:bg-amber-950/20 border border-amber-100 dark:border-amber-900 text-center">
                  <Clock className="text-amber-500 mx-auto mb-2" size={32} />
                  <p className="font-bold text-amber-800 dark:text-amber-400 text-sm">
                    Pendiente de Aprobación
                  </p>
                  <p className="text-xs text-amber-600 dark:text-amber-500 mt-1">
                    Un operador de la cooperativa está revisando tu póliza.
                  </p>
                </div>
              )}

              {policyStatus === "APPROVED" && (
                <div className="p-4 rounded-md bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-100 dark:border-emerald-900 text-center">
                  <CheckCircle2
                    className="text-emerald-500 mx-auto mb-2"
                    size={32}
                  />
                  <p className="font-bold text-emerald-800 dark:text-emerald-400 text-sm">
                    Seguro Vigente y Aprobado
                  </p>
                  <p className="text-xs text-emerald-600 dark:text-emerald-500 mt-1">
                    Vence el:{" "}
                    {latestDoc
                      ? new Date(latestDoc.expirationDate).toLocaleDateString(
                          "es-AR",
                        )
                      : ""}
                  </p>
                </div>
              )}

              {policyStatus === "REJECTED" && (
                <div className="p-4 rounded-md bg-rose-50 dark:bg-rose-950/20 border border-rose-100 dark:border-rose-900 text-center">
                  <X
                    className="text-rose-500 bg-rose-100 dark:bg-rose-900/50 p-1.5 rounded-full mx-auto mb-2"
                    size={32}
                  />
                  <p className="font-bold text-rose-800 dark:text-rose-400 text-sm">
                    Seguro Rechazado
                  </p>
                  <p className="text-xs text-rose-600 dark:text-rose-500 mt-1">
                    Tu póliza anterior fue rechazada. Por favor, sube una
                    correcta.
                  </p>
                </div>
              )}

              {policyStatus === "EXPIRED" && (
                <div className="p-4 rounded-md bg-rose-50 dark:bg-rose-950/20 border border-rose-100 dark:border-rose-900 text-center">
                  <AlertCircle
                    className="text-rose-500 mx-auto mb-2"
                    size={32}
                  />
                  <p className="font-bold text-rose-800 dark:text-rose-400 text-sm">
                    Seguro Vencido
                  </p>
                  <p className="text-xs text-rose-600 dark:text-rose-500 mt-1">
                    Tu póliza venció el:{" "}
                    {latestDoc
                      ? new Date(latestDoc.expirationDate).toLocaleDateString(
                          "es-AR",
                        )
                      : ""}
                  </p>
                </div>
              )}
            </div>

            {/* Upload Form */}
            <div className="bg-white dark:bg-zinc-900 rounded-md p-6 border border-slate-200 dark:border-zinc-800 shadow-sm">
              <h3 className="text-lg font-black text-slate-900 dark:text-white mb-4">
                Actualizar Póliza
              </h3>
              <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
                <div>
                  <label className="block text-sm font-bold text-slate-700 dark:text-zinc-300 mb-1.5">
                    Fecha de Vencimiento de la Póliza
                  </label>
                  <div className="relative">
                    <input
                      type="date"
                      className="w-full bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-md px-4 py-2.5 text-slate-800 dark:text-white font-medium focus:ring-2 focus:ring-emerald-500 focus:outline-none transition-all"
                      {...register("expirationDate")}
                    />
                  </div>
                  {errors.expirationDate && (
                    <p className="text-xs text-rose-500 mt-1">
                      {errors.expirationDate.message}
                    </p>
                  )}
                </div>

                <div>
                  <Controller
                    control={control}
                    name="fileUrl"
                    render={({ field: { value, onChange } }) => (
                      <ImageUpload
                        label="Comprobante de Póliza (Img)"
                        value={value}
                        onChange={onChange}
                        error={errors.fileUrl?.message}
                      />
                    )}
                  />
                </div>

                <Button
                  type="submit"
                  className="w-full mt-4"
                  isLoading={submitLoading}
                  disabled={!isValid}
                >
                  Enviar a Revisión
                </Button>
              </form>
            </div>
          </div>

          {/* History Uploads Table */}
          <div className="lg:col-span-2 bg-white dark:bg-zinc-900 rounded-md border border-slate-200 dark:border-zinc-800 shadow-sm overflow-hidden h-fit">
            <div className="p-6 border-b border-slate-100 dark:border-zinc-800">
              <h3 className="text-lg font-black text-slate-900 dark:text-white">
                Historial de Cargas
              </h3>
            </div>
            <Table
              columns={carrierColumns}
              data={documents}
              isLoading={loading}
              emptyMessage="No has subido ningún documento de póliza de seguro todavía."
            />
          </div>
        </div>
      )}
    </div>
  );
};
