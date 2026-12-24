import React from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { loadSchema, type LoadFormValues } from "../../schemas/load.schema";
import { Input } from "../../components/ui/Input";
import { Button } from "../../components/ui/Button";
import { Skeleton } from "../../components/ui/Skeleton";
import { MapPin, Calendar, DollarSign, Save, Truck, Users, Repeat, AlertTriangle } from "lucide-react";
import { carrierService, groupService } from "../../api/services";
import { type CarrierGroup, type Load } from "../../types";
import { isoToDateOnly } from "../../utils/dateOnly";

interface LoadFormProps {
  onSubmit: (data: LoadFormValues) => void;
  onCancel: () => void;
  isLoading: boolean;
  /** Si viene, el formulario edita ese viaje (precargado) en vez de crear uno. */
  initialTrip?: Load | null;
  /** Error de cupo devuelto por el backend al editar ("no puede ser menor a…"). */
  maxTrucksError?: string;
}

function tripToFormValues(trip: Load): Partial<LoadFormValues> {
  return {
    origin: trip.origin || "",
    destination: trip.destination || "",
    loadingDate: isoToDateOnly(trip.loadingDate || trip.date),
    quotaDate: isoToDateOnly(trip.quotaDate),
    loadingTimeStart: trip.loadingTimeStart || "",
    loadingTimeEnd: trip.loadingTimeEnd || "",
    cereal: trip.cereal || "",
    maxTrucks: String(trip.maxTrucks ?? 1),
    notes: trip.notes || "",
    isCombo: !!trip.isCombo,
    leg2Origin: trip.leg2Origin || "",
    leg2Destination: trip.leg2Destination || "",
    leg2Cargo: trip.leg2Cargo || "",
    leg2LoadingDate: isoToDateOnly(trip.leg2LoadingDate),
    leg2Notes: trip.leg2Notes || "",
  };
}

interface GroupCarrier {
  id: number;
  name: string;
  /** 'logistics': excluirla destilda, puntualmente en este viaje, a TODOS
   * los transportistas que maneja esa logística (se resuelve recién al
   * armar el payload — acá solo es un id de usuario, no de transportista). */
  type: "carrier" | "logistics";
}

/** Normaliza los miembros de un grupo (formato mixto `members` o legacy
 * `carriers`) a transportistas Y logísticas directas del grupo — ambos se
 * pueden destildar puntualmente para este viaje. */
function extractGroupCarriers(group: CarrierGroup): GroupCarrier[] {
  if (group.members) {
    return group.members
      .filter((m) => m.member_type === "carrier" || m.member_type === "logistics")
      .map((m) => ({ id: m.id, name: m.name, type: m.member_type }));
  }
  return (group.carriers || []).map((c) => ({ id: c.carrierId, name: c.carrier.name, type: "carrier" as const }));
}

export const LoadForm: React.FC<LoadFormProps> = ({
  onSubmit,
  onCancel,
  isLoading,
  initialTrip,
  maxTrucksError,
}) => {
  const isEditing = !!initialTrip;
  const [groups, setGroups] = React.useState<CarrierGroup[]>([]);
  const [selectedGroups, setSelectedGroups] = React.useState<
    Record<number, { checked: boolean; rate: string }>
  >({});
  const [groupErrors, setGroupErrors] = React.useState<Record<number, string>>({});

  // Exclusión de transportistas puntual para este viaje (no afecta al
  // grupo original). Se cachean los miembros de cada grupo apenas se
  // tilda, y se arma un listado combinado (deduplicado) de todos los
  // grupos actualmente tildados.
  const [groupCarriers, setGroupCarriers] = React.useState<Record<number, GroupCarrier[]>>({});
  const [loadingGroupCarriers, setLoadingGroupCarriers] = React.useState<Record<number, boolean>>({});
  const [excludedCarrierIds, setExcludedCarrierIds] = React.useState<Record<number, true>>(() => {
    const initial: Record<number, true> = {};
    (initialTrip?.excludedCarriers || []).forEach((e) => {
      initial[typeof e === "number" ? e : e.carrierId] = true;
    });
    return initial;
  });
  const [excludedLogisticsIds, setExcludedLogisticsIds] = React.useState<Record<number, true>>({});
  // Transportistas manejados por una logística destildada que el usuario
  // volvió a tildar a mano: quedan incluidos aunque su logística no.
  const [forcedIncludedCarrierIds, setForcedIncludedCarrierIds] = React.useState<Record<number, true>>({});

  // Padrón de transportistas (GET /carriers sin page/limit trae todos): de acá
  // sale qué transportistas maneja cada logística (managedById + la relación
  // N:M logisticsManagers, ver el tipo Carrier) y el nombre
  // de los excluidos que no figuran sueltos en el listado. Se trae una sola
  // vez, perezoso: recién cuando aparece alguna logística en el listado o el
  // viaje que se edita ya tenía excluidos.
  const [carrierDirectory, setCarrierDirectory] = React.useState<{ id: number; name: string; managerIds: number[] }[] | null>(null);
  const [loadingManagedCarriers, setLoadingManagedCarriers] = React.useState(false);
  const managedCarriersByLogistics = React.useMemo(() => {
    if (!carrierDirectory) return null;
    const map: Record<number, number[]> = {};
    carrierDirectory.forEach((carrier) => {
      carrier.managerIds.forEach((logisticsId) => (map[logisticsId] ||= []).push(carrier.id));
    });
    return map;
  }, [carrierDirectory]);

  const ensureGroupCarriersLoaded = React.useCallback((groupId: number) => {
    setGroupCarriers((prev) => {
      if (prev[groupId]) return prev;
      setLoadingGroupCarriers((l) => ({ ...l, [groupId]: true }));
      groupService
        .getGroup(groupId)
        .then((res) => {
          if (res.data.success && res.data.data) {
            setGroupCarriers((cur) => ({ ...cur, [groupId]: extractGroupCarriers(res.data.data) }));
          }
        })
        .catch(() => {})
        .finally(() => setLoadingGroupCarriers((l) => ({ ...l, [groupId]: false })));
      return prev;
    });
  }, []);

  const combinedCarriers = React.useMemo(() => {
    // Clave compuesta: el id de una logística (user) y el id de un
    // transportista son secuencias distintas, pueden coincidir numéricamente.
    const byKey = new Map<string, GroupCarrier>();
    Object.entries(selectedGroups).forEach(([groupId, state]) => {
      if (!state.checked) return;
      (groupCarriers[Number(groupId)] || []).forEach((c) => byKey.set(`${c.type}:${c.id}`, c));
    });
    return Array.from(byKey.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [selectedGroups, groupCarriers]);

  // Trae los transportistas de TODAS las logísticas en un solo pedido
  // (ADMIN/OPERATOR ven el padrón completo) apenas aparece la primera
  // logística en el listado combinado — para poder resolver su exclusión.
  const initialExcludedIds = React.useMemo(
    () => (initialTrip?.excludedCarriers || []).map((e) => (typeof e === "number" ? e : e.carrierId)),
    [initialTrip],
  );

  React.useEffect(() => {
    const hasLogistics = combinedCarriers.some((c) => c.type === "logistics");
    const needsNames = combinedCarriers.length > 0 && initialExcludedIds.length > 0;
    if ((!hasLogistics && !needsNames) || carrierDirectory !== null || loadingManagedCarriers) return;
    setLoadingManagedCarriers(true);
    carrierService
      .getCarriers()
      .then((res) => {
        if (!res.data.success || !res.data.data) return;
        setCarrierDirectory(
          res.data.data.map((c) => ({
            id: c.id,
            name: c.name,
            // Sin repetir: un transportista puede tener a la misma logística
            // como creadora (managedById) y también en logisticsManagers.
            managerIds: [...new Set([
              ...(c.managedById != null ? [c.managedById] : []),
              ...(c.logisticsManagers || []).map((lm) => lm.id),
            ])],
          })),
        );
      })
      .catch(() => {})
      .finally(() => setLoadingManagedCarriers(false));
  }, [combinedCarriers, carrierDirectory, loadingManagedCarriers, initialExcludedIds]);

  // Quién queda REALMENTE afuera de este viaje — lo mismo que se manda en
  // `excludedCarriers`. Antes, destildar una logística excluía a todos sus
  // transportistas pero en el listado seguían apareciendo tildados: el admin
  // no veía que estaba dejando afuera a ~20 transportistas (reporte
  // 2026-12-15, un productor dejó de recibir los viajes sin que nadie lo
  // supiera). Ahora el listado y el resumen salen de este mismo cálculo.
  const exclusion = React.useMemo(() => {
    const listedCarrierIds = new Set(
      combinedCarriers.filter((c) => c.type === "carrier").map((c) => c.id),
    );
    // Al editar, las exclusiones que se habían resuelto desde una logística
    // son ids de transportistas que no figuran sueltos en el listado: se
    // conservan tal cual (si no, el viaje se los volvería a mandar).
    const keptInitial = initialExcludedIds.filter((id) => !listedCarrierIds.has(id));
    const byLogistics = new Map<number, string>();
    combinedCarriers
      .filter((c) => c.type === "logistics" && excludedLogisticsIds[c.id])
      .forEach((logistics) => {
        (managedCarriersByLogistics?.[logistics.id] || []).forEach((carrierId) => {
          if (!forcedIncludedCarrierIds[carrierId] && !byLogistics.has(carrierId)) {
            byLogistics.set(carrierId, logistics.name);
          }
        });
      });
    const ids = new Set<number>([
      ...keptInitial,
      ...combinedCarriers
        .filter((c) => c.type === "carrier" && excludedCarrierIds[c.id])
        .map((c) => c.id),
      ...byLogistics.keys(),
    ]);
    return { ids, byLogistics };
  }, [
    combinedCarriers,
    initialExcludedIds,
    excludedCarrierIds,
    excludedLogisticsIds,
    forcedIncludedCarrierIds,
    managedCarriersByLogistics,
  ]);

  const excludedNames = React.useMemo(() => {
    const names = new Map<number, string>();
    carrierDirectory?.forEach((c) => names.set(c.id, c.name));
    combinedCarriers.filter((c) => c.type === "carrier").forEach((c) => names.set(c.id, c.name));
    return [...exclusion.ids]
      .map((id) => names.get(id) || `Transportista #${id}`)
      .sort((a, b) => a.localeCompare(b));
  }, [exclusion, carrierDirectory, combinedCarriers]);

  // Logísticas destildadas que no tienen ningún transportista a cargo (ningún
  // carrier con su managedById): destildarlas no deja a nadie afuera. Antes el
  // resumen seguía diciendo "Todos los transportistas … reciben este viaje" y
  // parecía que destildar no había hecho nada (reporte 2026-12-22, logística
  // "Michel Leonardo Larroque", 0 transportistas en el padrón).
  const excludedEmptyLogistics = React.useMemo(() => {
    if (!managedCarriersByLogistics) return [];
    return combinedCarriers
      .filter((c) => c.type === "logistics" && excludedLogisticsIds[c.id])
      .filter((c) => (managedCarriersByLogistics[c.id] || []).length === 0)
      .map((c) => c.name);
  }, [combinedCarriers, excludedLogisticsIds, managedCarriersByLogistics]);

  const anyCheckedGroupStillLoading = Object.entries(selectedGroups).some(
    ([groupId, state]) => state.checked && loadingGroupCarriers[Number(groupId)],
  );

  React.useEffect(() => {
    let active = true;
    groupService
      .getGroups()
      .then((res) => {
        if (active && res.data.success && res.data.data) {
          const fetchedGroups = res.data.data;
          fetchedGroups.sort((a: CarrierGroup, b: CarrierGroup) => {
            if (a.isGeneral) return -1;
            if (b.isGeneral) return 1;
            return a.name.localeCompare(b.name);
          });
          setGroups(fetchedGroups);
          
          // Al crear se pre-tilda el grupo general; al editar, los grupos
          // y tarifas que ya tiene el viaje.
          const initialSelections: Record<number, { checked: boolean; rate: string }> = {};
          if (initialTrip?.targetGroups?.length) {
            initialTrip.targetGroups.forEach((tg) => {
              initialSelections[tg.groupId] = { checked: true, rate: String(Number(tg.rate)) };
            });
          } else {
            fetchedGroups.forEach((g: CarrierGroup) => {
              if (g.isGeneral) {
                initialSelections[g.id] = { checked: true, rate: "" };
              }
            });
          }
          setSelectedGroups(initialSelections);
          Object.keys(initialSelections).forEach((groupId) => ensureGroupCarriersLoaded(Number(groupId)));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo en el montaje
  }, []);

  const {
    register,
    handleSubmit,
    control,
    formState: { errors, isValid },
  } = useForm<LoadFormValues>({
    resolver: zodResolver(loadSchema),
    mode: "onChange",
    defaultValues: initialTrip ? tripToFormValues(initialTrip) : { maxTrucks: "1", isCombo: false },
  });
  const isCombo = useWatch({ control, name: "isCombo" });

  const handleFormSubmit = (data: LoadFormValues) => {
    const errors: Record<number, string> = {};
    let hasError = false;

    const targetGroupsPayload = Object.entries(selectedGroups)
      .filter(([, val]) => val.checked)
      .map(([groupId, val]) => {
        const rate = Number(val.rate);
        if (!val.rate || isNaN(rate) || rate <= 0) {
          errors[Number(groupId)] = "La tarifa es inválida o requerida";
          hasError = true;
        }
        return {
          groupId: Number(groupId),
          rate,
        };
      });

    setGroupErrors(errors);

    if (hasError) return;
    if (targetGroupsPayload.length === 0) return; // Should not happen if general is required

    // Solo transportistas/logísticas que siguen apareciendo en el listado
    // combinado (de los grupos actualmente tildados) — evita arrastrar
    // exclusiones "fantasma" de un grupo que se destildó después. Una
    // logística excluida se resuelve a los ids de carrier de TODOS los
    // transportistas que maneja (el payload del backend es por carrierId),
    // salvo los que se volvieron a tildar a mano. Ver `exclusion`.
    onSubmit({
      ...data,
      targetGroups: targetGroupsPayload,
      excludedCarriers: [...exclusion.ids],
    });
  };

  return (
    <div className="bg-white dark:bg-zinc-900 rounded-md p-6 border border-slate-200 dark:border-zinc-800 shadow-sm">
      <form onSubmit={handleSubmit(handleFormSubmit)} className="space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <Input
            label="Origen"
            placeholder="Ej: Buenos Aires"
            icon={MapPin}
            {...register("origin")}
            error={errors.origin?.message}
          />
          <Input
            label="Destino"
            placeholder="Ej: Rosario"
            icon={MapPin}
            {...register("destination")}
            error={errors.destination?.message}
          />
          <Input
            label="Fecha de Carga"
            type="date"
            icon={Calendar}
            {...register("loadingDate")}
            error={errors.loadingDate?.message}
          />
          <Input
            label="Fecha de Cupo"
            type="date"
            icon={Calendar}
            {...register("quotaDate")}
            error={errors.quotaDate?.message}
          />
          <Input
            label="Horario Inicio Carga"
            type="time"
            {...register("loadingTimeStart")}
            error={errors.loadingTimeStart?.message}
          />
          <Input
            label="Horario Límite Carga"
            type="time"
            {...register("loadingTimeEnd")}
            error={errors.loadingTimeEnd?.message}
          />
          <Input
            label="Cereal / Producto"
            placeholder="Ej: Soja, Maíz"
            {...register("cereal")}
            error={errors.cereal?.message}
          />
          <Input
            label="Cantidad de camiones necesarios"
            type="number"
            min="1"
            placeholder="Ej: 1"
            icon={Truck}
            {...register("maxTrucks")}
            error={errors.maxTrucks?.message || maxTrucksError}
          />
          <div className="md:col-span-2">
            <label className="block text-sm font-bold text-slate-700 dark:text-zinc-300 mb-2">
              Observaciones
            </label>
            <textarea
              className="w-full bg-white dark:bg-zinc-900 border-2 rounded-md px-4 py-3 text-sm text-slate-900 dark:text-white border-slate-100 dark:border-zinc-800 focus:border-emerald-500 focus:outline-none transition-all resize-none h-24"
              placeholder="Ej: Carga frágil, requiere lona..."
              {...register("notes")}
            />
          </div>
        </div>

        {/* Combo ida y vuelta: mismo camión hace los 2 tramos por una sola
            tarifa plana. Al editar no se puede convertir un viaje común en
            combo (ni al revés): los camiones ya asignados quedarían a mitad
            de un circuito distinto. */}
        <div className="border-t border-slate-100 dark:border-zinc-800 pt-6 space-y-4">
          <label
            className={`flex items-start gap-3 select-none p-4 rounded-md border transition-all ${
              isCombo
                ? "bg-white dark:bg-zinc-900 border-emerald-500/30 shadow-sm"
                : "border-slate-200 dark:border-zinc-800"
            } ${isEditing ? "cursor-default" : "cursor-pointer"}`}
          >
            <input
              type="checkbox"
              disabled={isEditing}
              {...register("isCombo")}
              className="rounded-sm h-4 w-4 mt-0.5 shrink-0 text-emerald-600 border-slate-300 focus:ring-emerald-500 disabled:cursor-not-allowed"
            />
            <div className="flex items-start gap-3">
              <Repeat size={18} className="text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <span className="text-sm font-bold text-slate-800 dark:text-zinc-200">
                  Combo ida y vuelta (2 tramos)
                </span>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                  El mismo camión lleva el cereal a destino y vuelve cargado (ej. fertilizante).
                  La tarifa de cada grupo es la tarifa plana total por el combo completo.
                  {isEditing && " No se puede cambiar en un viaje ya publicado."}
                </p>
              </div>
            </div>
          </label>

          {isCombo && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6" data-testid="combo-leg2-fields">
              <Input
                label="Origen de la vuelta"
                placeholder="Ej: Rosario"
                icon={MapPin}
                {...register("leg2Origin")}
                error={errors.leg2Origin?.message}
              />
              <Input
                label="Destino de la vuelta"
                placeholder="Ej: Cooperativa Urdinarrain"
                icon={MapPin}
                {...register("leg2Destination")}
                error={errors.leg2Destination?.message}
              />
              <Input
                label="Carga de la vuelta"
                placeholder="Ej: Fertilizante"
                {...register("leg2Cargo")}
                error={errors.leg2Cargo?.message}
              />
              <Input
                label="Fecha de carga de la vuelta"
                type="date"
                icon={Calendar}
                {...register("leg2LoadingDate")}
                error={errors.leg2LoadingDate?.message}
              />
              <div className="md:col-span-2">
                <label className="block text-sm font-bold text-slate-700 dark:text-zinc-300 mb-2">
                  Observaciones de la vuelta
                </label>
                <textarea
                  className="w-full bg-white dark:bg-zinc-900 border-2 rounded-md px-4 py-3 text-sm text-slate-900 dark:text-white border-slate-100 dark:border-zinc-800 focus:border-emerald-500 focus:outline-none transition-all resize-none h-20"
                  placeholder="Ej: Carga en planta de 08:00 a 14:00"
                  {...register("leg2Notes")}
                />
              </div>
            </div>
          )}
        </div>

        {/* Groups Selection */}
        <div className="border-t border-slate-100 dark:border-zinc-800 pt-6 space-y-4">
          <div className="bg-slate-50 dark:bg-zinc-800/40 p-4 rounded-md border border-slate-200/70 dark:border-zinc-800 flex items-center gap-3">
            <div className="p-2.5 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-md shrink-0">
              <DollarSign size={20} />
            </div>
            <div>
              <h4 className="text-sm font-bold text-slate-800 dark:text-zinc-200">
                Tarifas por Grupo
              </h4>
              <p className="text-xs text-slate-400 dark:text-zinc-500">
                {isCombo
                  ? "Tarifa plana total por el combo completo (ida y vuelta) para cada grupo."
                  : "Asigne la tarifa correspondiente para cada grupo de transportistas."}
              </p>
            </div>
          </div>

          {groups.length === 0 ? (
            <div className="bg-slate-50 dark:bg-zinc-900/50 rounded-md p-4 sm:p-5 border border-slate-100 dark:border-zinc-800 space-y-3">
              {Array.from({ length: 2 }).map((_, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between p-4 rounded-md border border-slate-200/60 dark:border-zinc-800"
                >
                  <div className="flex items-center gap-3">
                    <Skeleton radius="sm" className="h-4 w-4 shrink-0" />
                    <Skeleton className="h-4 w-40" />
                  </div>
                  <Skeleton className="h-8 w-1/3" />
                </div>
              ))}
            </div>
          ) : (
            <div className="bg-slate-50 dark:bg-zinc-900/50 rounded-md p-4 sm:p-5 border border-slate-100 dark:border-zinc-800 space-y-4">
              <div className="flex flex-col gap-3">
                {groups.map((group) => {
                  const checkedGroupsCount = Object.values(selectedGroups).filter(s => s.checked).length;
                  const isGeneral = group.isGeneral;
                  const groupState = selectedGroups[group.id] || {
                    checked: isGeneral,
                    rate: "",
                  };
                  const isCheckboxDisabled = groupState.checked && checkedGroupsCount <= 1;
                  const errorMsg = groupErrors[group.id];

                  return (
                    <div
                      key={group.id}
                      className={`flex flex-col sm:flex-row sm:items-center justify-between p-4 rounded-md border transition-all ${
                        groupState.checked
                          ? "bg-white dark:bg-zinc-900 border-emerald-500/30 shadow-sm"
                          : "border-slate-200/60 dark:border-zinc-850 hover:bg-slate-100/40 dark:hover:bg-zinc-800/30"
                      }`}
                    >
                      <label className={`flex items-center gap-3 select-none flex-1 ${isCheckboxDisabled ? "cursor-default" : "cursor-pointer"}`}>
                        <input
                          type="checkbox"
                          checked={groupState.checked}
                          disabled={isCheckboxDisabled}
                          onChange={(e) => {
                            setSelectedGroups((prev) => ({
                              ...prev,
                              [group.id]: {
                                ...groupState,
                                checked: e.target.checked,
                              },
                            }));
                            if (e.target.checked) ensureGroupCarriersLoaded(group.id);
                          }}
                          className={`rounded h-4 w-4 shrink-0 ${
                            isCheckboxDisabled
                              ? "text-slate-400 border-slate-300 bg-slate-100 cursor-not-allowed"
                              : "text-emerald-600 border-slate-300 focus:ring-emerald-500"
                          }`}
                        />
                        <div>
                          <span className="font-bold text-slate-800 dark:text-zinc-200">
                            {group.name} {isGeneral && <span className="text-[10px] bg-slate-200 text-slate-600 px-1.5 py-0.5 rounded ml-2 uppercase">General</span>}
                          </span>
                          {group.description && (
                            <p className="text-xs text-slate-400 dark:text-zinc-500 mt-0.5">
                              {group.description}
                            </p>
                          )}
                        </div>
                      </label>

                      {groupState.checked && (
                        <div className="mt-4 sm:mt-0 sm:ml-4 sm:w-1/3 shrink-0">
                          <div className="relative">
                            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm">
                              $
                            </span>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              placeholder={"Ej: 500000"}
                              value={groupState.rate}
                              onChange={(e) => {
                                setSelectedGroups((prev) => ({
                                  ...prev,
                                  [group.id]: {
                                    ...groupState,
                                    rate: e.target.value,
                                  },
                                }));
                                if (groupErrors[group.id]) {
                                  setGroupErrors(prev => {
                                    const next = { ...prev };
                                    delete next[group.id];
                                    return next;
                                  });
                                }
                              }}
                              className={`w-full bg-slate-50 dark:bg-zinc-800/60 border rounded-sm pl-7 pr-3 py-1.5 text-sm text-slate-800 dark:text-white font-medium focus:ring-2 focus:outline-none transition-all ${
                                errorMsg
                                  ? "border-red-300 focus:ring-red-500"
                                  : "border-slate-200 dark:border-zinc-700 focus:ring-emerald-500"
                              }`}
                            />
                          </div>
                          {errorMsg && (
                            <p className="text-red-500 text-[11px] mt-1 font-medium">{errorMsg}</p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Exclusión de transportistas puntual: por defecto todos los
            transportistas de los grupos tildados reciben el viaje; acá se
            puede destildar a los que no correspondan solo para esta
            publicación (no afecta al grupo). */}
        {(combinedCarriers.length > 0 || anyCheckedGroupStillLoading) && (
          <div className="border-t border-slate-100 dark:border-zinc-800 pt-6 space-y-4">
            <div className="bg-slate-50 dark:bg-zinc-800/40 p-4 rounded-md border border-slate-200/70 dark:border-zinc-800 flex items-center gap-3">
              <div className="p-2.5 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-md shrink-0">
                <Users size={20} />
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-800 dark:text-zinc-200">
                  Transportistas y Logísticas Incluidas en este Viaje
                </h4>
                <p className="text-xs text-slate-400 dark:text-zinc-500">
                  Destildá a quien no quieras que reciba esta publicación puntual — el grupo original no se modifica. Destildar una logística deja afuera también a todos los transportistas que maneja.
                </p>
              </div>
            </div>

            {combinedCarriers.length > 0 && (
              exclusion.ids.size > 0 || excludedEmptyLogistics.length > 0 ? (
                <div
                  data-testid="excluded-carriers-summary"
                  className="p-4 rounded-md bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 flex items-start gap-3"
                >
                  <AlertTriangle size={20} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-1 min-w-0">
                    <p className="text-sm font-bold text-amber-800 dark:text-amber-300">
                      {exclusion.ids.size === 0
                        ? "Ningún transportista queda afuera de este viaje"
                        : exclusion.ids.size === 1
                          ? "1 transportista queda afuera de este viaje"
                          : `${exclusion.ids.size} transportistas quedan afuera de este viaje`}
                    </p>
                    {exclusion.ids.size > 0 && (
                      <p className="text-xs text-amber-800/90 dark:text-amber-300/90 break-words">
                        No les llega la notificación ni lo ven en Disponibles: {excludedNames.join(", ")}.
                      </p>
                    )}
                    {excludedEmptyLogistics.length > 0 && (
                      <p className="text-xs text-amber-800/90 dark:text-amber-300/90 break-words">
                        {excludedEmptyLogistics.length === 1
                          ? `Destildaste a ${excludedEmptyLogistics[0]}, pero no tiene transportistas a cargo en el sistema: destildarla no deja a nadie afuera.`
                          : `Destildaste a ${excludedEmptyLogistics.join(", ")}, pero no tienen transportistas a cargo en el sistema: destildarlas no deja a nadie afuera.`}
                      </p>
                    )}
                  </div>
                </div>
              ) : (
                <p data-testid="excluded-carriers-summary" className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                  Todos los transportistas de los grupos tildados reciben este viaje.
                </p>
              )
            )}

            {anyCheckedGroupStillLoading && combinedCarriers.length === 0 ? (
              <div className="bg-slate-50 dark:bg-zinc-900/50 rounded-md p-4 sm:p-5 border border-slate-100 dark:border-zinc-800 space-y-3">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-3 p-2">
                    <Skeleton radius="sm" className="h-4 w-4 shrink-0" />
                    <Skeleton className="h-4 w-48" />
                  </div>
                ))}
              </div>
            ) : (
              <div className="bg-slate-50 dark:bg-zinc-900/50 rounded-md p-4 sm:p-5 border border-slate-100 dark:border-zinc-800">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {combinedCarriers.map((carrier) => {
                    const isLogistics = carrier.type === "logistics";
                    const excludedByLogistics = isLogistics ? undefined : exclusion.byLogistics.get(carrier.id);
                    const excluded = isLogistics
                      ? !!excludedLogisticsIds[carrier.id]
                      : !!excludedCarrierIds[carrier.id] || !!excludedByLogistics;
                    const pendingManagedCarriers = isLogistics && managedCarriersByLogistics === null;
                    return (
                      <label
                        key={`${carrier.type}:${carrier.id}`}
                        title={pendingManagedCarriers ? "Cargando sus transportistas…" : undefined}
                        className={`flex items-center gap-3 select-none p-2 rounded-sm hover:bg-slate-100/60 dark:hover:bg-zinc-800/40 ${pendingManagedCarriers ? "cursor-wait opacity-60" : "cursor-pointer"}`}
                      >
                        <input
                          type="checkbox"
                          checked={!excluded}
                          disabled={pendingManagedCarriers}
                          onChange={(e) => {
                            const include = e.target.checked;
                            if (isLogistics) {
                              setExcludedLogisticsIds((prev) => {
                                const next = { ...prev };
                                if (include) delete next[carrier.id];
                                else next[carrier.id] = true;
                                return next;
                              });
                              // Destildar/retildar la logística vuelve a aplicar
                              // a todos sus transportistas (descarta re-inclusiones
                              // manuales anteriores).
                              const managed = managedCarriersByLogistics?.[carrier.id] || [];
                              setForcedIncludedCarrierIds((prev) => {
                                const next = { ...prev };
                                managed.forEach((id) => delete next[id]);
                                return next;
                              });
                              return;
                            }
                            setExcludedCarrierIds((prev) => {
                              const next = { ...prev };
                              if (include) delete next[carrier.id];
                              else next[carrier.id] = true;
                              return next;
                            });
                            setForcedIncludedCarrierIds((prev) => {
                              const next = { ...prev };
                              if (include && excludedByLogistics) next[carrier.id] = true;
                              else delete next[carrier.id];
                              return next;
                            });
                          }}
                          className="rounded h-4 w-4 shrink-0 text-emerald-600 border-slate-300 focus:ring-emerald-500"
                        />
                        <span className="min-w-0 flex flex-col">
                          <span
                            className={`text-sm font-medium truncate ${
                              excluded
                                ? "text-slate-400 dark:text-zinc-500 line-through"
                                : "text-slate-700 dark:text-zinc-300"
                            }`}
                          >
                            {carrier.name}
                          </span>
                          {isLogistics && managedCarriersByLogistics && (
                            <span className="text-[11px] font-semibold text-slate-400 dark:text-zinc-500 truncate">
                              {(() => {
                                const n = (managedCarriersByLogistics[carrier.id] || []).length;
                                return n === 0 ? "Sin transportistas a cargo" : n === 1 ? "1 transportista a cargo" : `${n} transportistas a cargo`;
                              })()}
                            </span>
                          )}
                          {excludedByLogistics && !excludedCarrierIds[carrier.id] && (
                            <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 truncate">
                              Afuera junto con {excludedByLogistics}
                            </span>
                          )}
                        </span>
                        {isLogistics && (
                          <span className="shrink-0 text-[10px] font-black uppercase tracking-wider bg-blue-500/10 text-blue-600 dark:text-blue-400 px-1.5 py-0.5 rounded-sm">
                            Logística
                          </span>
                        )}
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        <div className="flex flex-col sm:flex-row justify-end gap-3 pt-4 border-t border-slate-100 dark:border-zinc-800">
          <Button type="button" variant="secondary" onClick={onCancel} className="w-full sm:w-auto">
            Cancelar
          </Button>
          <Button
            type="submit"
            isLoading={isLoading}
            disabled={!isValid}
            icon={Save}
            className="w-full sm:w-auto"
          >
            {isEditing ? "Guardar cambios" : "Publicar"}
          </Button>
        </div>
      </form>
    </div>
  );
};
