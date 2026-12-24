import React, { useEffect, useRef, useState } from 'react';
import { BarChart3, X } from 'lucide-react';
import { carrierService } from '../api/services';
import { getErrorMessage } from '../api/errorUtils';
import { type CarrierApplicationsSummary } from '../types';
import { PageHeader } from '../components/ui/PageHeader';
import { Table } from '../components/ui/Table';
import { SearchInput } from '../components/ui/SearchInput';
import { Input } from '../components/ui/Input';
import { Button } from '../components/ui/Button';
import { Toast } from '../components/ui/Toast';
import { useToast } from '../hooks/useToast';

const PAGE_SIZE = 20;

/** Celda numérica: en gris cuando es 0 para que resalten los que tienen algo. */
const Count: React.FC<{ value: number; tone?: string }> = ({ value, tone = 'text-slate-900 dark:text-white' }) => (
  <span className={`font-bold text-xs sm:text-sm tabular-nums ${value === 0 ? 'text-slate-300 dark:text-zinc-600' : tone}`}>
    {value}
  </span>
);

/**
 * Resumen de postulaciones por transportista (pedido de Tano, 2026-12-23):
 * cuántas veces se postuló cada uno y cuántas se aceptaron / rechazaron /
 * cancelaron. Los totales los calcula el backend
 * (`GET /carriers/applications-summary`); búsqueda, fechas y paginación son
 * server-side — ver CLAUDE.md, "Buscadores y filtros".
 */
export const ApplicationsSummaryPage: React.FC = () => {
  const [rows, setRows] = useState<CarrierApplicationsSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const { toast, showToast, hideToast } = useToast();

  // Las fechas son "YYYY-MM-DD", así que compararlas como string alcanza.
  const invalidRange = from !== '' && to !== '' && from > to;

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearchTerm(searchTerm), 300);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  // Al cambiar un filtro se vuelve a la página 1. Se compara contra el valor
  // anterior (no un flag de "primera corrida") por la doble ejecución de
  // StrictMode — mismo patrón que CarriersPage.
  const filtersKey = `${debouncedSearchTerm.trim()}|${from}|${to}`;
  const prevFiltersRef = useRef(filtersKey);
  useEffect(() => {
    if (prevFiltersRef.current === filtersKey) return;
    prevFiltersRef.current = filtersKey;
    setPage(1);
    setRefreshTrigger((n) => n + 1);
  }, [filtersKey]);

  useEffect(() => {
    // Con "desde" posterior a "hasta" no se pide nada: se avisa en el campo.
    if (invalidRange) return;
    let ignore = false;
    (async () => {
      try {
        const res = await carrierService.getApplicationsSummary({
          page,
          limit: PAGE_SIZE,
          search: debouncedSearchTerm.trim() || undefined,
          from: from || undefined,
          to: to || undefined,
        });
        if (ignore) return;
        const data = res.data.data ?? [];
        setRows(data);
        setTotal(res.data.pagination?.total ?? data.length);
      } catch (err) {
        if (!ignore) showToast(getErrorMessage(err, 'Error al cargar el resumen de postulaciones.'), 'error');
      } finally {
        if (!ignore) setLoading(false);
      }
    })();
    return () => {
      ignore = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, refreshTrigger, invalidRange]);

  const hasDates = from !== '' || to !== '';
  const emptyMessage = debouncedSearchTerm.trim() || hasDates
    ? 'Ningún transportista con postulaciones para esa búsqueda.'
    : 'Todavía no hay postulaciones.';

  return (
    <div className="max-w-6xl mx-auto pb-20">
      <Toast message={toast.message} isVisible={toast.isVisible} onClose={hideToast} type={toast.type} />

      <div className="mb-8">
        <PageHeader title="Postulaciones por Transportista" icon={BarChart3} />
        <p className="mt-2 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
          Cuántas veces se postuló cada transportista y cómo terminó cada postulación.
          Filtrá por fecha de postulación para ver un período.
        </p>
      </div>

      <div className="bg-white dark:bg-zinc-900 rounded-md border border-slate-200 dark:border-zinc-800 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-100 dark:border-zinc-800 flex flex-col lg:flex-row lg:items-start justify-between gap-3">
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-start gap-3 flex-1">
            <SearchInput
              containerClassName="w-full sm:w-64"
              placeholder="Buscar transportista..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            <div className="flex items-start gap-2">
              <div className="w-full sm:w-44">
                <Input
                  type="date"
                  aria-label="Desde"
                  title="Desde"
                  value={from}
                  max={to || undefined}
                  onChange={(e) => setFrom(e.target.value)}
                  error={invalidRange ? '"Desde" no puede ser posterior a "Hasta".' : undefined}
                />
              </div>
              <span className="h-12 flex items-center text-xs font-bold text-slate-400 dark:text-zinc-500">a</span>
              <div className="w-full sm:w-44">
                <Input
                  type="date"
                  aria-label="Hasta"
                  title="Hasta"
                  value={to}
                  min={from || undefined}
                  onChange={(e) => setTo(e.target.value)}
                />
              </div>
              {hasDates && (
                <div className="h-12 flex items-center">
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={X}
                    aria-label="Limpiar fechas"
                    onClick={() => {
                      setFrom('');
                      setTo('');
                    }}
                  />
                </div>
              )}
            </div>
          </div>
          <span className="self-start lg:mt-3 shrink-0 text-xs bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400 px-3 py-1 rounded-full font-bold whitespace-nowrap">
            Total: {invalidRange ? 0 : total}
          </span>
        </div>

        <Table
          columns={[
            {
              header: 'Transportista',
              render: (r: CarrierApplicationsSummary) => (
                <span className="block min-w-[180px] font-bold text-xs sm:text-sm text-slate-900 dark:text-white">{r.carrierName.trim()}</span>
              ),
            },
            {
              header: 'Postulaciones',
              className: 'text-right',
              render: (r: CarrierApplicationsSummary) => <Count value={r.total} />,
            },
            {
              header: 'Aceptadas',
              className: 'text-right',
              // El % va en la misma celda (no en una columna aparte) para que
              // la tabla entre sin scroll horizontal en una notebook.
              render: (r: CarrierApplicationsSummary) => (
                <span className="inline-flex items-baseline gap-1.5 whitespace-nowrap">
                  <Count value={r.accepted} tone="text-emerald-600 dark:text-emerald-500" />
                  <span className="text-[11px] font-bold tabular-nums text-slate-400 dark:text-zinc-500">
                    {r.total > 0 ? `${Math.round((r.accepted / r.total) * 100)}%` : '—'}
                  </span>
                </span>
              ),
            },
            {
              header: 'Rechazadas',
              className: 'text-right',
              render: (r: CarrierApplicationsSummary) => <Count value={r.rejected} tone="text-rose-500" />,
            },
            {
              header: 'Canceladas',
              className: 'text-right',
              render: (r: CarrierApplicationsSummary) => (
                <Count value={r.cancelled} tone="text-slate-500 dark:text-slate-400" />
              ),
            },
            {
              header: 'Pendientes',
              className: 'text-right',
              render: (r: CarrierApplicationsSummary) => (
                <Count value={r.pending} tone="text-amber-600 dark:text-amber-500" />
              ),
            },
          ]}
          data={invalidRange ? [] : rows}
          isLoading={loading && rows.length === 0 && !invalidRange}
          emptyMessage={invalidRange ? 'Corregí el rango de fechas.' : emptyMessage}
          pagination={{ total: invalidRange ? 0 : total, page, onPageChange: (p) => setPage(p) }}
          itemsPerPage={PAGE_SIZE}
        />
      </div>
    </div>
  );
};
