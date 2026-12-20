import React, { useCallback, useEffect, useState } from "react";
import {
  FiAlertCircle,
  FiCheckCircle,
  FiChevronLeft,
  FiChevronRight,
  FiClock,
  FiInbox,
  FiRefreshCw,
  FiSearch,
  FiUserPlus,
  FiX,
  FiZap,
} from "react-icons/fi";
import { DATA_UPDATE_SCOPES, useScopedAutoUpdate } from "../../../core/api";
import { getClientRequests, getClientRequestsSummary, getMyClientRequests } from "../../../core/api/requestsApi";
import { useDebounce } from "../../../core/hooks/useDebounce";
import { EmptyIllustrated, HeroButton, KpiTile, SectionCard } from "../../../core/ui/components/PageKit";
import ClientRequestReview from "../../backoffice/pages/ClientRequestReview";

/*
 * Pestaña "Solicitudes" de Gestión de clientes (skill diseno-ui-spi, esqueleto B + C).
 * Es el ÚNICO lugar donde se piden, siguen, revisan, aprueban y rechazan los clientes nuevos:
 * reemplaza al menú "Solicitudes Cliente", a la lista del hub "Solicitudes" y a las tarjetas sueltas.
 *
 * - reviewer: Backoffice comercial / Calidad / Gerencia / TI ven TODAS las solicitudes.
 * - el resto (comercial, jefe, ACP) ve solo las que pidió.
 * - La revisión (consentimiento, checklist de calidad, aprobar/rechazar) se abre aquí mismo.
 */

const STATUS = {
  pending_consent: { label: "Esperando consentimiento del cliente", tone: "bg-amber-50 text-amber-700", icon: FiClock },
  pending_approval: { label: "Por aprobar", tone: "bg-sky-50 text-sky-700", icon: FiClock },
  approved: { label: "Aprobada", tone: "bg-emerald-50 text-emerald-700", icon: FiCheckCircle },
  rejected: { label: "Rechazada", tone: "bg-rose-50 text-rose-700", icon: FiAlertCircle },
};

const PAGE_SIZE = 20;
const dateLabel = (v) => (v ? new Date(v).toLocaleDateString("es-EC", { day: "2-digit", month: "short", year: "numeric" }) : "");

export default function ClientRequestsTab({ reviewer = false, canOpenDetail = false, onNew = null, refreshKey = 0 }) {
  const [filter, setFilter] = useState(reviewer ? "pending_approval" : "all");
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search, 350);
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState(null);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState({});
  const [error, setError] = useState(false);
  const [selectedId, setSelectedId] = useState(null);

  const load = useCallback(async () => {
    setError(false);
    const params = { page, pageSize: PAGE_SIZE, status: filter === "all" ? undefined : filter, q: debouncedSearch.trim() || undefined };
    try {
      const data = reviewer ? await getClientRequests(params) : await getMyClientRequests(params);
      setRows(Array.isArray(data?.rows) ? data.rows : []);
      setTotal(Number(data?.count ?? data?.total ?? 0));
    } catch {
      setError(true);
      setRows([]);
      setTotal(0);
    }
    getClientRequestsSummary().then((s) => setSummary(s || {})).catch(() => {});
  }, [page, filter, debouncedSearch, reviewer]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  useEffect(() => {
    setPage(1);
  }, [filter, debouncedSearch]);

  useScopedAutoUpdate(DATA_UPDATE_SCOPES.CLIENT_REQUESTS, () => load(), [load]);

  if (selectedId) {
    return (
      <ClientRequestReview
        requestId={selectedId}
        onClose={(changed) => {
          setSelectedId(null);
          if (changed) load();
        }}
      />
    );
  }

  const count = (key) => (summary?.[key] ?? 0);
  const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const hasFilters = Boolean(search.trim()) || (reviewer ? filter !== "pending_approval" : filter !== "all");

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiTile
          index={0}
          icon={FiZap}
          tone="bg-blue-50 text-blue-600"
          label={reviewer ? "Te toca" : "En revisión"}
          value={count("pending_approval")}
          hint={reviewer ? "Por aprobar o rechazar" : "Esperan a Backoffice"}
          active={filter === "pending_approval"}
          onClick={() => setFilter("pending_approval")}
        />
        <KpiTile index={1} icon={FiCheckCircle} tone="bg-emerald-50 text-emerald-600" label="Aprobadas" value={count("approved")} hint="Ya son clientes" active={filter === "approved"} onClick={() => setFilter("approved")} />
        <KpiTile index={2} icon={FiAlertCircle} tone="bg-rose-50 text-rose-600" label="Rechazadas" value={count("rejected")} hint="Requieren corrección" active={filter === "rejected"} onClick={() => setFilter("rejected")} />
        <KpiTile index={3} icon={FiInbox} tone="bg-sky-50 text-sky-600" label="Total" value={summary?.total ?? 0} hint={reviewer ? "Todas las solicitudes" : "Las que has pedido"} active={filter === "all"} onClick={() => setFilter("all")} />
      </div>

      <SectionCard
        index={2}
        icon={FiUserPlus}
        tone="bg-indigo-50 text-indigo-600"
        title="Solicitudes de clientes nuevos"
        subtitle={reviewer ? "Aquí se revisan, aprueban y rechazan. La revisión de calidad también se hace aquí." : "Pide un cliente nuevo y sigue su estado. Backoffice comercial lo aprueba y lo asigna."}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={load} aria-label="Actualizar solicitudes" title="Actualizar" className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 active:scale-[0.97]">
              <FiRefreshCw size={13} />
            </button>
            {onNew ? <HeroButton icon={FiUserPlus} primary onClick={onNew}>Solicitar cliente nuevo</HeroButton> : null}
          </div>
        }
      >
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-5 py-3">
          <div className="relative min-w-[220px] flex-1">
            <FiSearch size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" aria-hidden="true" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por cliente o RUC"
              aria-label="Buscar solicitudes"
              className="min-h-[36px] w-full rounded-full border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-sm text-slate-800 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
            />
          </div>
          {hasFilters ? (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setFilter(reviewer ? "pending_approval" : "all");
              }}
              className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 active:scale-[0.97]"
            >
              <FiX size={12} /> Quitar filtros
            </button>
          ) : null}
        </div>

        {error ? (
          <div role="alert" className="m-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            No se pudieron cargar las solicitudes. Intenta con Actualizar.
          </div>
        ) : null}

        {rows === null ? (
          <div className="space-y-2 p-4" aria-busy="true">
            {[0, 1, 2, 3].map((i) => <div key={i} className="h-14 animate-pulse rounded-2xl bg-slate-100" />)}
          </div>
        ) : rows.length === 0 && !error ? (
          <EmptyIllustrated
            icon={hasFilters ? FiSearch : FiCheckCircle}
            accents={[FiUserPlus]}
            tone={hasFilters ? "slate" : "emerald"}
            title={hasFilters ? "Ninguna solicitud coincide" : reviewer ? "No hay solicitudes por revisar" : "Aún no has pedido clientes nuevos"}
            description={hasFilters ? "Quita los filtros para ver todas." : reviewer ? "Cuando un asesor pida un cliente nuevo, aparecerá aquí." : "Si un cliente no aparece en la cartera, solicita su registro y Backoffice lo revisará."}
            action={!hasFilters && onNew && !reviewer ? <HeroButton icon={FiUserPlus} primary onClick={onNew}>Solicitar cliente nuevo</HeroButton> : null}
          />
        ) : (
          <ul className="divide-y divide-slate-100">
            {rows.map((r) => {
              const meta = STATUS[r.status] || { label: r.status || "En curso", tone: "bg-slate-100 text-slate-600", icon: FiClock };
              const Icon = meta.icon;
              const mine = reviewer && r.status === "pending_approval";
              return (
                <li key={r.id} className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-800">{r.commercial_name || "Cliente sin nombre"}</p>
                    <p className="truncate text-xs text-slate-600">
                      {r.ruc_cedula || "Sin RUC"}
                      {reviewer && r.created_by ? ` · pedido por ${r.created_by}` : ""}
                      {r.created_at ? ` · ${dateLabel(r.created_at)}` : ""}
                    </p>
                    {r.status === "rejected" && r.rejection_reason ? <p className="mt-0.5 text-xs text-rose-700">Motivo: {r.rejection_reason}</p> : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${meta.tone}`}>
                      <Icon size={12} aria-hidden="true" /> {reviewer && r.status === "pending_approval" ? "Por aprobar" : r.status === "pending_approval" ? "En revisión de Backoffice" : meta.label}
                    </span>
                    {canOpenDetail ? (
                      <button
                        type="button"
                        onClick={() => setSelectedId(r.id)}
                        className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition active:scale-[0.97] ${
                          mine ? "bg-blue-600 text-white hover:bg-blue-700" : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        {mine ? "Revisar" : "Ver"}
                      </button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {total > PAGE_SIZE ? (
          <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3 text-xs text-slate-600">
            <span>Página {page} de {lastPage} · {total} solicitudes</span>
            <div className="flex gap-2">
              <button type="button" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} aria-label="Página anterior" className="rounded-xl border border-slate-200 bg-white p-2.5 transition hover:bg-slate-50 active:scale-[0.97] disabled:opacity-40"><FiChevronLeft size={14} /></button>
              <button type="button" disabled={page >= lastPage} onClick={() => setPage((p) => Math.min(lastPage, p + 1))} aria-label="Página siguiente" className="rounded-xl border border-slate-200 bg-white p-2.5 transition hover:bg-slate-50 active:scale-[0.97] disabled:opacity-40"><FiChevronRight size={14} /></button>
            </div>
          </div>
        ) : null}
      </SectionCard>
    </div>
  );
}
