import React, { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { FiCalendar, FiCheckCircle, FiCpu, FiDollarSign, FiFileText, FiPackage, FiRepeat, FiTool, FiUser } from "react-icons/fi";
import Button from "../../../../core/ui/components/Button";
import Modal from "../../../../core/ui/components/Modal";
import PreventiveOfferModal from "../../components/PreventiveOfferModal";
import ReprogrammingNoticeModal from "../../components/ReprogrammingNoticeModal";
import { EmptyState, FilterPill, Panel, SearchField, SectionHeader } from "../WorkspaceUi";
import { ClearDayIllustration } from "../ServiceIllustrations";
import { TONE_STYLE } from "../activityModel";

const inputClass = "mt-1 w-full rounded-xl border px-3 py-2 text-sm outline-none focus:ring-2";
const inputStyle = { borderColor: "var(--st-border)", color: "var(--st-text)", background: "var(--st-surface)" };

export const ITEM_STATUS = {
  planned: { label: "Planificado", tone: "neutral" },
  coordinated: { label: "Coordinado", tone: "info" },
  offer_pending: { label: "Oferta pendiente", tone: "warning" },
  offer_rejected: { label: "Oferta rechazada", tone: "danger" },
  kit_requested: { label: "Kit solicitado", tone: "accent" },
  kit_ready: { label: "Kit listo", tone: "accent" },
  in_execution: { label: "En ejecución", tone: "info" },
  completed: { label: "Completado", tone: "success" },
  cancelled: { label: "Cancelado", tone: "danger" },
};
const statusOf = (item) => ITEM_STATUS[String(item?.status || "planned").toLowerCase()] || { label: item?.status || "Sin estado", tone: "neutral" };
const splitLines = (value) => String(value || "").split("\n").map((l) => l.trim()).filter(Boolean);
const formatDay = (value) => {
  const d = value ? new Date(`${String(value).slice(0, 10)}T00:00:00`) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString("es-EC", { day: "numeric", month: "short", year: "numeric" }) : "Sin fecha";
};

const Block = ({ icon: Icon, title, children }) => (
  <section className="rounded-[var(--st-radius-md)] border p-4" style={{ borderColor: "var(--st-border)" }}>
    <p className="mb-3 flex items-center gap-2 text-sm font-semibold" style={{ color: "var(--st-text)" }}><Icon size={15} style={{ color: "var(--st-accent)" }} /> {title}</p>
    {children}
  </section>
);

const EMPTY_EXECUTION = { executed_at: "", duration_minutes: "", activities: "", parts_replaced: "", consumables: "", evidence: "", notes: "" };

/** Modal de un equipo del plan: lo que se hace con él según el rol. */
const PreventiveItemModal = ({ item, open, onClose, busy, actions, lead }) => {
  const [coordination, setCoordination] = useState("");
  const [workOrder, setWorkOrder] = useState("");
  const [kitNotes, setKitNotes] = useState("");
  const [execution, setExecution] = useState(EMPTY_EXECUTION);
  const [offerOpen, setOfferOpen] = useState(false);
  const [reprogramOpen, setReprogramOpen] = useState(false);

  useEffect(() => {
    setCoordination(item?.coordination_window || "");
    setWorkOrder(item?.work_order_number || "");
    setKitNotes("");
    setExecution(EMPTY_EXECUTION);
  }, [item?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!item) return null;
  const status = statusOf(item);
  const tone = TONE_STYLE[status.tone];
  const setEx = (key) => (e) => setExecution((prev) => ({ ...prev, [key]: e.target.value }));
  const exField = (label, key, props = {}) => (
    <label className="block text-xs font-medium" style={{ color: "var(--st-text-muted)" }}>
      {label}
      {props.rows ? <textarea className={inputClass} style={inputStyle} value={execution[key]} onChange={setEx(key)} {...props} /> : <input className={inputClass} style={inputStyle} value={execution[key]} onChange={setEx(key)} {...props} />}
    </label>
  );

  return (
    <>
      <Modal open={open} onClose={() => !busy && onClose()} title={`Preventivo · ${item.equipment_name || `Equipo #${item.equipment_id}`}`} maxWidth="max-w-3xl">
        <div className="st-scope space-y-4">
          <div className="flex items-start gap-4">
            <motion.span initial={{ scale: 0.6, rotate: -10 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: "spring", stiffness: 300, damping: 16 }} className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl" style={{ background: tone.soft, color: tone.color }}>
              <FiCpu size={22} />
            </motion.span>
            <div className="min-w-0">
              <h3 className="text-lg font-semibold" style={{ color: "var(--st-text)" }}>{item.equipment_name || `Equipo #${item.equipment_id}`}</h3>
              <p className="mt-0.5 text-sm" style={{ color: "var(--st-text-muted)" }}>
                {item.client_name || "Cliente sin registrar"} · Plan {formatDay(item.planned_date)} · Garantía: {item.warranty_status || "N/D"}
              </p>
              <span className="mt-1 inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: tone.soft, color: tone.color }}>{status.label}</span>
            </div>
          </div>

          {lead ? (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" leftIcon={FiDollarSign} disabled={busy} onClick={() => setOfferOpen(true)}>Oferta Anexo 4</Button>
              <Button size="sm" variant="secondary" leftIcon={FiRepeat} disabled={busy} onClick={() => setReprogramOpen(true)}>Reprogramar (Anexo 5)</Button>
              <Button size="sm" variant="secondary" leftIcon={FiFileText} disabled={busy} onClick={() => actions.onIssueFst17(item)}>Emitir F.ST-17</Button>
            </div>
          ) : null}

          {lead ? (
            <Block icon={FiCalendar} title="Coordinación con el cliente">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <label className="block flex-1 text-xs font-medium" style={{ color: "var(--st-text-muted)" }}>
                  Ventana acordada
                  <input className={inputClass} style={inputStyle} value={coordination} onChange={(e) => setCoordination(e.target.value)} placeholder="Ej. semana del 8 al 12 de diciembre, mañanas" />
                </label>
                <Button variant="secondary" disabled={busy} onClick={() => actions.onCoordinate(item, { coordination_window: coordination || null })}>Registrar</Button>
              </div>
            </Block>
          ) : null}

          <Block icon={FiPackage} title="Orden de trabajo y kit">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block text-xs font-medium" style={{ color: "var(--st-text-muted)" }}>
                Número de WO
                <input className={inputClass} style={inputStyle} value={workOrder} onChange={(e) => setWorkOrder(e.target.value)} placeholder="Vacío = se genera automática" />
              </label>
              <label className="block text-xs font-medium" style={{ color: "var(--st-text-muted)" }}>
                Observaciones del kit
                <input className={inputClass} style={inputStyle} value={kitNotes} onChange={(e) => setKitNotes(e.target.value)} />
              </label>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => actions.onWorkOrder(item, { work_order_number: workOrder || null, auto_create: !workOrder })}>Guardar WO</Button>
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => actions.onRequestKit(item, { observations: kitNotes || null, work_order_number: workOrder || item.work_order_number || null })}>Solicitar kit</Button>
              <Button size="sm" variant="secondary" disabled={busy || !item.latest_kit_id} onClick={() => actions.onWarehouseExit(item, { kit_id: item.latest_kit_id, warehouse_exit_reference: `SAL-${item.latest_kit_id}` })}>Registrar salida de bodega</Button>
            </div>
          </Block>

          <Block icon={FiCheckCircle} title="Cierre del preventivo (WO + F.ST-17 + Anexo 6)">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {exField("Fecha y hora de ejecución", "executed_at", { type: "datetime-local" })}
              {exField("Duración (minutos)", "duration_minutes", { type: "number", min: 1 })}
              {exField("Actividades (una por línea)", "activities", { rows: 3 })}
              {exField("Partes reemplazadas (una por línea)", "parts_replaced", { rows: 3 })}
              {exField("Repuestos y consumibles (uno por línea)", "consumables", { rows: 2 })}
              {exField("Evidencia: enlace o referencia por línea", "evidence", { rows: 2 })}
            </div>
            <div className="mt-3">{exField("Observaciones del cierre", "notes", { rows: 2 })}</div>
            <Button
              className="mt-3 w-full justify-center"
              leftIcon={FiCheckCircle}
              loading={busy}
              onClick={() =>
                actions.onCloseExecution(item, {
                  executed_at: execution.executed_at || null,
                  duration_minutes: execution.duration_minutes ? Number(execution.duration_minutes) : null,
                  work_order_number: workOrder || item.work_order_number || null,
                  activities: splitLines(execution.activities),
                  parts_replaced: splitLines(execution.parts_replaced),
                  consumables: splitLines(execution.consumables),
                  evidence: splitLines(execution.evidence).map((reference, i) => ({ id: `EVI-${i + 1}`, reference })),
                  report_payload: { anexo_code: "Anexo 6", structured: true },
                  notes: execution.notes || null,
                })
              }
            >
              Cerrar preventivo
            </Button>
          </Block>
        </div>
      </Modal>
      {lead ? (
        <>
          <PreventiveOfferModal open={offerOpen} onClose={() => setOfferOpen(false)} item={item} busy={busy} onIssueOffer={(payload) => actions.onIssueOffer(item, payload)} onDecision={(payload) => actions.onOfferDecision(item, payload)} />
          <ReprogrammingNoticeModal open={reprogramOpen} onClose={() => setReprogramOpen(false)} item={item} busy={busy} onSave={(payload) => actions.onReprogram(item, payload)} />
        </>
      ) : null}
    </>
  );
};

/** Equipos del plan vigente: tarjetas por estado; cada una abre su modal de trabajo. */
const PreventiveItemsBoard = ({ plan, compliance, capacity, busy, lead, actions }) => {
  const items = useMemo(() => (Array.isArray(plan?.items) ? plan.items : []), [plan?.items]);
  const [status, setStatus] = useState("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState(null);
  const counts = useMemo(() => items.reduce((acc, it) => ({ ...acc, [String(it.status || "planned").toLowerCase()]: (acc[String(it.status || "planned").toLowerCase()] || 0) + 1 }), {}), [items]);
  const visible = items.filter((it) => {
    if (status !== "all" && String(it.status || "planned").toLowerCase() !== status) return false;
    const q = query.trim().toLowerCase();
    return !q || [it.equipment_name, it.client_name, it.work_order_number].filter(Boolean).some((v) => String(v).toLowerCase().includes(q));
  });
  const selected = items.find((it) => Number(it.id) === Number(selectedId)) || null;
  const rate = compliance?.summary?.compliance_rate || 0;
  const overloaded = Array.isArray(capacity?.months) ? capacity.months.filter((m) => m.over_capacity).length : 0;

  return (
    <Panel>
      <SectionHeader eyebrow={plan ? `Plan ${plan.plan_year || ""} v${plan.version || ""}` : "Sin plan vigente"} title={lead ? "Equipos del plan (F.ST-17)" : "Mis preventivos"} count={items.length} />
      <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
        {[
          ["Cumplimiento a tiempo", `${rate}%`, rate >= 90 ? "success" : rate >= 70 ? "warning" : "danger"],
          ["Ofertas pendientes", counts.offer_pending || 0, (counts.offer_pending || 0) ? "warning" : "neutral"],
          ["Meses sobre capacidad", overloaded, overloaded ? "danger" : "neutral"],
        ].map(([label, value, toneKey], i) => (
          <motion.div key={label} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }} className="rounded-[var(--st-radius-md)] border px-4 py-3" style={{ borderColor: "var(--st-border)" }}>
            <p className="text-2xl font-semibold" style={{ color: TONE_STYLE[toneKey].color }}>{value}</p>
            <p className="text-xs" style={{ color: "var(--st-text-muted)" }}>{label}</p>
          </motion.div>
        ))}
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <FilterPill active={status === "all"} onClick={() => setStatus("all")} count={items.length}>Todos</FilterPill>
        {Object.entries(ITEM_STATUS).filter(([key]) => counts[key]).map(([key, meta]) => (
          <FilterPill key={key} tone={meta.tone === "neutral" ? "accent" : meta.tone} active={status === key} onClick={() => setStatus(key)} count={counts[key]}>{meta.label}</FilterPill>
        ))}
        <SearchField value={query} onChange={setQuery} placeholder="Equipo, cliente o WO" />
      </div>
      {visible.length ? (
        <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
          {visible.map((it, i) => {
            const st = statusOf(it);
            const tone = TONE_STYLE[st.tone];
            return (
              <motion.button
                key={it.id}
                type="button"
                onClick={() => setSelectedId(it.id)}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(i, 12) * 0.03 }}
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.985 }}
                className="group flex items-start gap-3 rounded-[var(--st-radius-md)] border p-3 text-left"
                style={{ borderColor: "var(--st-border)", background: "var(--st-surface)" }}
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" style={{ background: tone.soft, color: tone.color }}><FiTool size={16} /></span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 block text-sm font-semibold leading-snug" style={{ color: "var(--st-text)" }}>{it.equipment_name || `Equipo #${it.equipment_id}`}</span>
                  <span className="mt-0.5 flex items-center gap-1 truncate text-xs" style={{ color: "var(--st-text-muted)" }}><FiUser size={11} /> {it.client_name || "Sin cliente"}</span>
                  <span className="mt-0.5 block truncate text-xs" style={{ color: "var(--st-text-faint)" }}>{formatDay(it.planned_date)}{it.work_order_number ? ` · WO ${it.work_order_number}` : ""}</span>
                </span>
                <span className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase" style={{ background: tone.soft, color: tone.color }}>{st.label}</span>
              </motion.button>
            );
          })}
        </div>
      ) : (
        <EmptyState illustration={<ClearDayIllustration className="h-20 w-20" />} title={items.length ? "Ningún equipo coincide" : "Este plan no tiene equipos"} text={items.length ? "Prueba otro estado o búsqueda." : lead ? "Genera o abre un plan anual para ver sus equipos." : "Cuando el plan vigente tenga equipos, aparecerán aquí."} />
      )}
      <PreventiveItemModal item={selected} open={Boolean(selected)} onClose={() => setSelectedId(null)} busy={busy} actions={actions} lead={lead} />
    </Panel>
  );
};

export default PreventiveItemsBoard;
