import React, { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { AnimatePresence, LayoutGroup, motion } from "framer-motion";
import { FiAlertCircle, FiClipboard, FiRefreshCw, FiSearch, FiTruck } from "react-icons/fi";
import useServiceRequests from "./useServiceRequests";
import RequestModal from "./RequestModal";
import { SOURCE_LABEL, STAGES, formatShortDate } from "./requestsModel";
import { IncomingRequestsIllustration, ClearDayIllustration } from "../ServiceIllustrations";
import { LoadingState, Panel } from "../WorkspaceUi";
import { TONE_STYLE } from "../activityModel";

const STAGE_TONE = { decide: "warning", active: "info", reinspection: "danger", signature: "accent", closed: "success" };
const KIND_FILTERS = [
  { key: "all", label: "Todas" },
  { key: "inspection", label: "Inspecciones", Icon: FiClipboard },
  { key: "withdrawal", label: "Retiros", Icon: FiTruck },
];
const SOURCE_FILTERS = ["bc", "compras_public", "compras_private", "independientes"];

// Enlaces existentes (cronograma, cola de acciones): ?tab=inspeccion|retiro&subtab=bc|compras|independientes&requestId=
const initialFilters = (params) => {
  const tab = params.get("tab");
  const subtab = params.get("subtab");
  const kind = tab === "retiro" ? "withdrawal" : tab === "inspeccion" ? "inspection" : "all";
  const source = kind === "inspection" && ["bc", "independientes"].includes(subtab) ? subtab : kind === "inspection" && subtab === "compras" ? "compras" : "all";
  return { kind, source };
};

const initials = (name = "") =>
  String(name).split(" ").filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase();

const RequestCard = ({ card, onOpen, index }) => {
  const tone = TONE_STYLE[STAGE_TONE[card.stage]];
  const Icon = card.kind === "withdrawal" ? FiTruck : FiClipboard;
  return (
    <motion.button
      layout
      type="button"
      onClick={() => onOpen(card)}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.96 }}
      transition={{ delay: Math.min(index, 10) * 0.03 }}
      whileHover={{ y: -2 }}
      whileTap={{ scale: 0.985 }}
      className="group w-full rounded-[var(--st-radius-md)] border p-3 text-left"
      style={{ borderColor: card.urgent ? "var(--st-danger)" : "var(--st-border)", background: "var(--st-surface)", boxShadow: "var(--st-shadow-card)" }}
    >
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" style={{ background: tone.soft, color: tone.color }}>
          <Icon size={15} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 text-sm font-semibold leading-snug" style={{ color: "var(--st-text)" }}>{card.clientName}</p>
          <p className="mt-0.5 truncate text-xs" style={{ color: "var(--st-text-muted)" }}>
            {SOURCE_LABEL[card.sourceKey]}
            {card.dueDate ? ` · ${formatShortDate(card.dueDate)}` : ""}
          </p>
        </div>
      </div>
      <div className="mt-2.5 flex items-center justify-between gap-2">
        {card.assigneeName ? (
          <span className="inline-flex min-w-0 items-center gap-1.5 text-xs" style={{ color: "var(--st-text-muted)" }}>
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[9px] font-bold" style={{ background: "var(--st-surface-sunken)", color: "var(--st-text)" }}>
              {initials(card.assigneeName)}
            </span>
            <span className="truncate">{card.assigneeName.split(" ").slice(0, 2).join(" ")}</span>
          </span>
        ) : (
          <span className="text-xs" style={{ color: "var(--st-text-faint)" }}>{card.stage === "decide" ? "Sin técnico" : ""}</span>
        )}
        {card.urgent ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase" style={{ background: "var(--st-danger-soft)", color: "var(--st-danger)" }}>
            <FiAlertCircle size={10} /> Urgente
          </span>
        ) : card.mine ? (
          <span className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase" style={{ background: "var(--st-success-soft)", color: "var(--st-success)" }}>Mía</span>
        ) : null}
      </div>
    </motion.button>
  );
};

const Column = ({ stage, cards, lead, onOpen, highlight }) => {
  const tone = TONE_STYLE[STAGE_TONE[stage.key]];
  return (
    <section className="flex min-w-0 flex-col rounded-[var(--st-radius-lg)] border" style={{ borderColor: "var(--st-border)", background: "var(--st-surface-sunken)" }}>
      <header className="rounded-t-[var(--st-radius-lg)] border-b px-3 py-2.5" style={{ borderColor: "var(--st-border)", borderTop: `3px solid ${tone.color}` }}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold" style={{ color: "var(--st-text)" }}>{lead ? stage.label : stage.mineLabel}</h2>
          <motion.span
            key={cards.length}
            initial={{ scale: 1.4 }}
            animate={{ scale: 1 }}
            className="rounded-full px-2 py-0.5 text-xs font-bold"
            style={{ background: tone.soft, color: tone.color }}
          >
            {cards.length}
          </motion.span>
        </div>
        <p className="mt-0.5 text-[11px]" style={{ color: "var(--st-text-faint)" }}>{stage.hint}</p>
      </header>
      <div className="flex max-h-[62vh] min-h-[160px] flex-col gap-2 overflow-y-auto p-2.5">
        <AnimatePresence>
          {cards.map((card, i) => (
            <RequestCard key={card.id} card={card} index={i} onOpen={onOpen} />
          ))}
        </AnimatePresence>
        {!cards.length ? (
          <div className="flex flex-1 flex-col items-center justify-center py-6 text-center">
            {highlight ? <ClearDayIllustration className="h-16 w-16" /> : null}
            <p className="mt-1 text-xs" style={{ color: "var(--st-text-faint)" }}>Nada aquí</p>
          </div>
        ) : null}
      </div>
    </section>
  );
};

const ServiceRequestsBoard = () => {
  const [params] = useSearchParams();
  const { lead, cards, loading, error, reload, technicians, serviceEngineers, actions } = useServiceRequests();
  const [filters, setFilters] = useState(() => ({ ...initialFilters(params), query: "" }));
  const [mobileStage, setMobileStage] = useState(lead ? "decide" : "active");
  const [selectedId, setSelectedId] = useState(null);

  // El ingeniero solo ve lo asignado a él (y no decide: esa columna es de jefatura).
  const stages = useMemo(() => (lead ? STAGES : STAGES.filter((s) => s.key !== "decide")), [lead]);
  const visible = useMemo(() => {
    const q = filters.query.trim().toLowerCase();
    return cards.filter((card) => {
      if (!lead && !card.mine) return false;
      if (filters.kind !== "all" && card.kind !== filters.kind) return false;
      if (filters.source !== "all" && !card.sourceKey.startsWith(filters.source)) return false;
      if (q && ![card.clientName, card.city, card.requestId, card.assigneeName].filter(Boolean).some((v) => String(v).toLowerCase().includes(q))) return false;
      return true;
    });
  }, [cards, filters, lead]);
  const byStage = useMemo(() => Object.fromEntries(stages.map((s) => [s.key, visible.filter((c) => c.stage === s.key)])), [stages, visible]);

  // ?requestId= abre directamente esa solicitud.
  useEffect(() => {
    const wanted = params.get("requestId");
    if (!wanted || selectedId) return;
    const match = cards.find((c) => String(c.requestId) === String(wanted));
    if (match) setSelectedId(match.id);
  }, [cards, params, selectedId]);

  const selected = cards.find((c) => c.id === selectedId) || null;
  const pendingDecisions = byStage.decide?.length || 0;
  const setFilter = (key, value) => setFilters((prev) => ({ ...prev, [key]: value, ...(key === "kind" && value !== "inspection" ? { source: "all" } : {}) }));

  if (loading && !cards.length) return <LoadingState label="Trayendo las solicitudes de Comercial…" />;

  return (
    <div className="st-scope space-y-4">
      <Panel className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em]" style={{ color: "var(--st-accent)" }}>Servicio técnico · Solicitudes</p>
            <h1 className="mt-1 text-2xl font-semibold sm:text-3xl" style={{ color: "var(--st-text)" }}>{lead ? "Solicitudes de servicio" : "Mis solicitudes"}</h1>
            <p className="mt-1 max-w-xl text-sm" style={{ color: "var(--st-text-muted)" }}>
              {lead
                ? pendingDecisions
                  ? `Comercial envió ${pendingDecisions} ${pendingDecisions === 1 ? "solicitud que espera" : "solicitudes que esperan"} tu decisión. Asigna técnico y fecha, o rechaza con motivo.`
                  : "Inspecciones de ambiente y retiros que llegan desde Comercial. No hay nada esperando tu decisión."
                : "Las inspecciones y retiros asignados a ti. Abre una tarjeta para registrar el resultado o avanzar el retiro."}
            </p>
            {error ? <p className="mt-2 text-xs" style={{ color: "var(--st-danger)" }}>{error}</p> : null}
          </div>
          <IncomingRequestsIllustration className="hidden h-28 w-40 sm:block" />
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <LayoutGroup id="kind-filter">
            <div className="flex rounded-full border p-1" style={{ borderColor: "var(--st-border)" }}>
              {KIND_FILTERS.map(({ key, label, Icon }) => (
                <button key={key} type="button" onClick={() => setFilter("kind", key)} className="relative inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-semibold" style={{ color: filters.kind === key ? "#fff" : "var(--st-text-muted)" }}>
                  {filters.kind === key ? <motion.span layoutId="kind-pill" className="absolute inset-0 rounded-full" style={{ background: "var(--st-text)" }} /> : null}
                  {Icon ? <Icon size={13} className="relative" /> : null}
                  <span className="relative">{label}</span>
                </button>
              ))}
            </div>
          </LayoutGroup>
          {filters.kind === "inspection" ? (
            <div className="flex flex-wrap gap-1.5">
              {["all", ...SOURCE_FILTERS].map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter("source", key)}
                  className="rounded-full border px-3 py-1 text-xs font-semibold"
                  style={{
                    borderColor: filters.source === key ? "var(--st-accent)" : "var(--st-border)",
                    background: filters.source === key ? "var(--st-accent-soft)" : "transparent",
                    color: filters.source === key ? "var(--st-accent-strong)" : "var(--st-text-muted)",
                  }}
                >
                  {key === "all" ? "Todas las fuentes" : SOURCE_LABEL[key]}
                </button>
              ))}
            </div>
          ) : null}
          <label className="ml-auto flex min-w-[200px] flex-1 items-center gap-2 rounded-full border px-3 py-1.5 sm:max-w-xs" style={{ borderColor: "var(--st-border)" }}>
            <FiSearch size={14} style={{ color: "var(--st-text-faint)" }} />
            <input value={filters.query} onChange={(e) => setFilter("query", e.target.value)} placeholder="Cliente, ciudad, técnico o #" className="w-full bg-transparent text-sm outline-none" style={{ color: "var(--st-text)" }} />
          </label>
          <button type="button" onClick={reload} aria-label="Actualizar" className="rounded-full p-2 hover:bg-[var(--st-surface-sunken)]">
            <FiRefreshCw size={15} className={loading ? "animate-spin" : ""} style={{ color: "var(--st-text-muted)" }} />
          </button>
        </div>
      </Panel>

      {/* Celular: una etapa a la vez */}
      <div className="flex gap-1.5 overflow-x-auto lg:hidden">
        {stages.map((stage) => {
          const tone = TONE_STYLE[STAGE_TONE[stage.key]];
          const active = mobileStage === stage.key;
          return (
            <button
              key={stage.key}
              type="button"
              onClick={() => setMobileStage(stage.key)}
              className="shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold"
              style={{ borderColor: active ? tone.color : "var(--st-border)", background: active ? tone.soft : "var(--st-surface)", color: active ? tone.color : "var(--st-text-muted)" }}
            >
              {lead ? stage.label : stage.mineLabel} · {byStage[stage.key]?.length || 0}
            </button>
          );
        })}
      </div>
      <div className="lg:hidden">
        <Column stage={stages.find((s) => s.key === mobileStage) || stages[0]} cards={byStage[mobileStage] || []} lead={lead} onOpen={(c) => setSelectedId(c.id)} highlight />
      </div>

      {/* Escritorio: tablero completo */}
      <LayoutGroup id="request-board">
        <div className={`hidden gap-3 lg:grid ${stages.length === 5 ? "lg:grid-cols-5" : "lg:grid-cols-4"}`}>
          {stages.map((stage) => (
            <Column key={stage.key} stage={stage} cards={byStage[stage.key] || []} lead={lead} onOpen={(c) => setSelectedId(c.id)} highlight={stage.key === "decide"} />
          ))}
        </div>
      </LayoutGroup>

      <RequestModal
        open={Boolean(selected)}
        card={selected}
        onClose={() => setSelectedId(null)}
        lead={lead}
        technicians={technicians}
        serviceEngineers={serviceEngineers}
        actions={actions}
        onChanged={reload}
      />
    </div>
  );
};

export default ServiceRequestsBoard;
