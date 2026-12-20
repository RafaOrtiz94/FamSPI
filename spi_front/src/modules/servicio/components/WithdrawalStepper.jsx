import React, { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  FiAlertTriangle, FiBriefcase, FiCalendar, FiCheck, FiCheckCircle, FiChevronDown, FiDroplet,
  FiExternalLink, FiFileText, FiFlag, FiPackage, FiTool, FiTruck,
} from "react-icons/fi";
import Button from "../../../core/ui/components/Button";
import { Field, Segmented, StatChip, formatDateTime } from "../workspace/forms/FormKit";

const STAGES = [
  { key: "withdrawal_requested", label: "Solicitado", Icon: FiFlag },
  { key: "withdrawal_coordinated", label: "Coordinado", Icon: FiCalendar },
  { key: "desinfectado", label: "Desinfectado", Icon: FiDroplet },
  { key: "embalado", label: "Embalado", Icon: FiPackage },
  { key: "retirado", label: "Retirado", Icon: FiTruck },
  { key: "cerrado", label: "Cerrado", Icon: FiCheckCircle },
];
const PROVIDER_STATUS = [
  ["opened", "Abierto"], ["in_progress", "En progreso"], ["resolved", "Resuelto"],
  ["closed", "Cerrado"], ["rejected", "Rechazado"], ["not_required", "No requerido"],
];

const BLOCK_LABELS = {
  COORDINATION_PENDING: "Falta coordinar la fecha del retiro",
  PROVIDER_CASE_DECISION_PENDING: "Falta decidir si aplica caso con proveedor",
  PROVIDER_CASE_PENDING: "El caso con el proveedor sigue abierto",
  PROVIDER_CASE_REFERENCE_REQUIRED: "Falta la referencia del caso con el proveedor",
  WITHDRAWAL_WORK_ORDER_PENDING: "Falta abrir o cerrar la WO de retiro",
  FST02_PENDING: "Falta registrar la desinfección",
  FST02_DOCUMENT_REQUIRED: "Falta el documento F.ST-02",
  PACKAGING_PENDING: "Falta registrar el embalaje",
  PACKAGING_BULTOS_REQUIRED: "Registra al menos un bulto",
  WITHDRAWAL_EXECUTION_PENDING: "Falta registrar el retiro ejecutado",
  FST11_PENDING: "Falta emitir el acta F.ST-11",
};

const dateValue = (v, len) => {
  if (!v) return "";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, len);
};

const StatusRail = ({ index, closed }) => {
  const reduce = useReducedMotion();
  return (
    <div className="-mx-1 overflow-x-auto px-1 pb-1">
      <ol className="flex min-w-max items-start">
        {STAGES.map((s, i) => {
          const done = closed || i < index;
          const current = !closed && i === index;
          return (
            <li key={s.key} className="flex items-start">
              <div className="flex w-[78px] flex-col items-center text-center">
                <span className="relative flex h-9 w-9 items-center justify-center rounded-full" style={{ background: done ? "var(--st-success)" : current ? "var(--st-accent)" : "var(--st-surface-sunken)", color: done || current ? "#fff" : "var(--st-text-faint)" }}>
                  {done ? <FiCheck size={16} /> : <s.Icon size={15} />}
                  {current && !reduce ? <motion.span className="absolute inset-0 rounded-full" style={{ border: "2px solid var(--st-accent)" }} animate={{ scale: [1, 1.4], opacity: [0.7, 0] }} transition={{ duration: 1.6, repeat: Infinity }} /> : null}
                </span>
                <span className="mt-1 text-[11px] font-semibold" style={{ color: current ? "var(--st-accent-strong)" : done ? "var(--st-success)" : "var(--st-text-faint)" }}>{s.label}</span>
              </div>
              {i < STAGES.length - 1 ? <span className="mt-[17px] h-0.5 w-5 rounded-full" style={{ background: done ? "var(--st-success)" : "var(--st-border)" }} /> : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
};

/** Paso plegable: número o check, título y resumen cuando está cerrado. */
const Step = ({ n, Icon, title, summary, done, open, onToggle, children }) => (
  <section className="overflow-hidden rounded-2xl border" style={{ borderColor: open ? "var(--st-accent)" : "var(--st-border)", background: "var(--st-surface)" }}>
    <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-3 p-3 text-left">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" style={{ background: done ? "var(--st-success-soft)" : "var(--st-accent-soft)", color: done ? "var(--st-success)" : "var(--st-accent)" }}>
        {done ? <FiCheck size={16} /> : <Icon size={16} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold" style={{ color: "var(--st-text)" }}>{n}. {title}</span>
        {summary ? <span className="block truncate text-xs" style={{ color: "var(--st-text-muted)" }}>{summary}</span> : null}
      </span>
      <motion.span animate={{ rotate: open ? 180 : 0 }} style={{ color: "var(--st-text-faint)" }}><FiChevronDown size={18} /></motion.span>
    </button>
    <AnimatePresence initial={false}>
      {open ? (
        <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }}>
          <div className="border-t p-4" style={{ borderColor: "var(--st-border)" }}>{children}</div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  </section>
);

const DocLink = ({ href, label, pending }) => (href
  ? <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-semibold" style={{ color: "var(--st-accent)" }}><FiExternalLink size={13} /> {label}</a>
  : <span className="text-sm" style={{ color: "var(--st-text-faint)" }}>{pending}</span>);

/** Retiro de equipo F.ST-21: coordinación, proveedor, WO, desinfección, retiro con acta F.ST-11 y cierre. */
const WithdrawalStepper = ({ workflow = null, onAction, onEmitFst11, busyAction = "", busyEmit = false }) => {
  const state = useMemo(() => workflow?.workflow_state || {}, [workflow?.workflow_state]);
  const status = workflow?.workflow_status || "withdrawal_requested";
  const closed = status === "cerrado";
  const stageIndex = Math.max(0, STAGES.findIndex((s) => s.key === status));

  const [coord, setCoord] = useState({});
  const [provider, setProvider] = useState({});
  const [wo, setWo] = useState({});
  const [disinf, setDisinf] = useState({});
  const [pickup, setPickup] = useState({});

  useEffect(() => {
    const c = state.coordination || {};
    const p = state.provider_case || {};
    const w = state.work_order || {};
    const d = state.disinfection || {};
    const l = state.logistics || {};
    setCoord({ scheduled_date: dateValue(c.scheduled_date, 10), contact_name: c.contact_name || "", contact_phone: c.contact_phone || "", notes: c.notes || "" });
    setProvider({ applies: typeof p.applies === "boolean" ? p.applies : null, provider_name: p.provider_name || "", case_reference: p.case_reference || "", platform: p.platform || "", status: p.status || "opened", notes: p.notes || "" });
    setWo({ work_order_number: w.work_order_number || "", assigned_to: w.assigned_to || "", assigned_email: w.assigned_email || "", notes: w.notes || "" });
    setDisinf({ use_latest_document: true, fst02_file_id: d.fst02_file_id || "", part_change_required: Boolean(d.part_change_required), part_change_notes: d.part_change_notes || "" });
    setPickup({ pickup_date: dateValue(l.pickup_date, 10), picked_up_at: dateValue(l.picked_up_at, 16), carrier_name: l.carrier_name || "", tracking_reference: l.tracking_reference || "", notes: l.notes || "" });
  }, [workflow?.id, state]);

  const act = state.withdrawal_act || {};
  const blocked = Array.isArray(workflow?.closure_blocked_reasons) ? workflow.closure_blocked_reasons : Array.isArray(state.closure?.blocked_reasons) ? state.closure.blocked_reasons : [];
  const done = {
    coord: Boolean(state.coordination?.scheduled_date),
    provider: typeof state.provider_case?.applies === "boolean",
    wo: Boolean(state.work_order?.work_order_number),
    disinf: Boolean(state.disinfection?.fst02_link || stageIndex >= 2),
    pickup: Boolean(state.logistics?.picked_up_at || act.fst11_link),
    close: closed,
  };
  const firstPending = ["coord", "provider", "wo", "disinf", "pickup", "close"].find((k) => !done[k]) || "close";
  const [open, setOpen] = useState(null);
  const openKey = open ?? firstPending;
  const toggle = (k) => setOpen(openKey === k ? "" : k);
  const bind = (setter, key) => (e) => setter((s) => ({ ...s, [key]: e.target.value }));
  const run = (action, payload) => onAction?.(action, payload);

  return (
    <div className="st-form space-y-3">
      <StatusRail index={stageIndex} closed={closed} />

      <Step n={1} Icon={FiCalendar} title="Coordinación del retiro" done={done.coord} open={openKey === "coord"} onToggle={() => toggle("coord")} summary={done.coord ? `${coord.scheduled_date} · ${coord.contact_name || "sin contacto"}` : "Fecha y contacto del cliente"}>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <Field label="Fecha coordinada"><input type="date" value={coord.scheduled_date || ""} onChange={bind(setCoord, "scheduled_date")} /></Field>
          <Field label="Contacto del cliente"><input value={coord.contact_name || ""} onChange={bind(setCoord, "contact_name")} /></Field>
          <Field label="Teléfono"><input type="tel" value={coord.contact_phone || ""} onChange={bind(setCoord, "contact_phone")} /></Field>
          <div className="md:col-span-3"><Field label="Notas"><textarea rows={2} value={coord.notes || ""} onChange={bind(setCoord, "notes")} /></Field></div>
        </div>
        <div className="mt-3 flex justify-end"><Button size="sm" leftIcon={FiCheck} loading={busyAction === "coordinate_withdrawal"} onClick={() => run("coordinate_withdrawal", coord)}>Guardar coordinación</Button></div>
      </Step>

      <Step n={2} Icon={FiBriefcase} title="Caso con proveedor" done={done.provider} open={openKey === "provider"} onToggle={() => toggle("provider")} summary={provider.applies === true ? `${provider.provider_name || "Proveedor"} · ${provider.case_reference || "sin referencia"}` : provider.applies === false ? "No aplica" : "¿Hay que abrir caso con el fabricante?"}>
        <Segmented value={provider.applies} onChange={(v) => setProvider((s) => ({ ...s, applies: v }))} options={[{ value: true, label: "Sí aplica", Icon: FiCheck, tone: "accent" }, { value: false, label: "No aplica", Icon: FiFlag, tone: "neutral" }]} />
        <AnimatePresence initial={false}>
          {provider.applies === true ? (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
              <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                <Field label="Proveedor"><input value={provider.provider_name} onChange={bind(setProvider, "provider_name")} /></Field>
                <Field label="Referencia del caso"><input value={provider.case_reference} onChange={bind(setProvider, "case_reference")} /></Field>
                <Field label="Plataforma o portal"><input value={provider.platform} onChange={bind(setProvider, "platform")} /></Field>
                <Field label="Estado del caso">
                  <select value={provider.status} onChange={bind(setProvider, "status")}>{PROVIDER_STATUS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                </Field>
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>
        <div className="mt-3 flex justify-end"><Button size="sm" leftIcon={FiCheck} loading={busyAction === "set_provider_case"} disabled={provider.applies === null} onClick={() => run("set_provider_case", provider)}>Guardar</Button></div>
      </Step>

      <Step n={3} Icon={FiTool} title="Orden de trabajo (WO)" done={done.wo} open={openKey === "wo"} onToggle={() => toggle("wo")} summary={done.wo ? `WO ${wo.work_order_number}${wo.assigned_to ? ` · ${wo.assigned_to}` : ""}` : "Número de WO y responsable"}>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Field label="Número de WO"><input value={wo.work_order_number || ""} onChange={bind(setWo, "work_order_number")} /></Field>
          <Field label="Asignada a"><input value={wo.assigned_to || ""} onChange={bind(setWo, "assigned_to")} /></Field>
        </div>
        <div className="mt-3 flex flex-wrap justify-end gap-2">
          <Button size="sm" variant="secondary" loading={busyAction === "close_work_order"} onClick={() => run("close_work_order", { notes: wo.notes })}>Cerrar WO</Button>
          <Button size="sm" leftIcon={FiCheck} loading={busyAction === "open_work_order"} onClick={() => run("open_work_order", wo)}>Abrir WO</Button>
        </div>
      </Step>

      <Step n={4} Icon={FiDroplet} title="Desinfección F.ST-02" done={done.disinf} open={openKey === "disinf"} onToggle={() => toggle("disinf")} summary={state.disinfection?.fst02_link ? "Documento F.ST-02 vinculado" : "Usa el último F.ST-02 emitido o indica uno"}>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <StatChip icon={FiDroplet} label="Estado" value={state.disinfection?.status || "Pendiente"} tone={state.disinfection?.fst02_link ? "success" : "neutral"} />
          <DocLink href={state.disinfection?.fst02_link} label="Ver F.ST-02" pending="F.ST-02 pendiente" />
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Field label="ID del F.ST-02" hint="Opcional: si se deja vacío se usa el último emitido."><input value={disinf.fst02_file_id || ""} onChange={bind(setDisinf, "fst02_file_id")} /></Field>
          <label className="flex items-center gap-2 self-center text-sm" style={{ color: "var(--st-text)" }}>
            <input type="checkbox" checked={Boolean(disinf.part_change_required)} onChange={(e) => setDisinf((s) => ({ ...s, part_change_required: e.target.checked }))} /> Hubo cambio de partes
          </label>
          {disinf.part_change_required ? <Field label="Detalle del cambio de partes" span><textarea rows={2} value={disinf.part_change_notes || ""} onChange={bind(setDisinf, "part_change_notes")} /></Field> : null}
        </div>
        <div className="mt-3 flex justify-end"><Button size="sm" leftIcon={FiCheck} loading={busyAction === "register_disinfection"} onClick={() => run("register_disinfection", disinf)}>Registrar desinfección</Button></div>
      </Step>

      <Step n={5} Icon={FiTruck} title="Retiro ejecutado y acta F.ST-11" done={done.pickup} open={openKey === "pickup"} onToggle={() => toggle("pickup")} summary={act.fst11_link ? `Acta emitida ${formatDateTime(act.generated_at)}` : "Transporte, guía y acta de retiro"}>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Field label="Fecha de retiro"><input type="date" value={pickup.pickup_date || ""} onChange={bind(setPickup, "pickup_date")} /></Field>
          <Field label="Retirado el (fecha y hora)"><input type="datetime-local" value={pickup.picked_up_at || ""} onChange={bind(setPickup, "picked_up_at")} /></Field>
          <Field label="Transportista"><input value={pickup.carrier_name || ""} onChange={bind(setPickup, "carrier_name")} /></Field>
          <Field label="Guía o tracking"><input value={pickup.tracking_reference || ""} onChange={bind(setPickup, "tracking_reference")} /></Field>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <DocLink href={act.fst11_link} label="Ver acta F.ST-11" pending="Acta F.ST-11 sin emitir" />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" leftIcon={FiTruck} loading={busyAction === "mark_withdrawn"} onClick={() => run("mark_withdrawn", pickup)}>Registrar retiro</Button>
            <Button size="sm" leftIcon={FiFileText} loading={busyEmit} onClick={() => onEmitFst11?.()}>Emitir F.ST-11</Button>
          </div>
        </div>
      </Step>

      <Step n={6} Icon={FiCheckCircle} title="Cierre técnico" done={done.close} open={openKey === "close"} onToggle={() => toggle("close")} summary={closed ? "Retiro cerrado" : blocked.length ? `${blocked.length} pendiente(s) para cerrar` : "Listo para cerrar"}>
        <div className="flex flex-wrap gap-1.5">
          <StatChip icon={act.signed_client ? FiCheck : FiAlertTriangle} label="Firma cliente" value={act.signed_client ? "Sí" : "No"} tone={act.signed_client ? "success" : "warning"} />
          <StatChip icon={act.signed_technical ? FiCheck : FiAlertTriangle} label="Firma técnico" value={act.signed_technical ? "Sí" : "No"} tone={act.signed_technical ? "success" : "warning"} />
        </div>
        {blocked.length ? (
          <ul className="mt-3 space-y-1 rounded-xl p-3 text-sm" style={{ background: "var(--st-warning-soft)", color: "var(--st-warning)" }}>
            {blocked.map((b) => <li key={b} className="flex items-start gap-2"><FiAlertTriangle size={13} className="mt-0.5 shrink-0" /> {BLOCK_LABELS[b] || b}</li>)}
          </ul>
        ) : (
          <p className="mt-3 rounded-xl p-3 text-sm font-semibold" style={{ background: "var(--st-success-soft)", color: "var(--st-success)" }}>Todo listo: el retiro se puede cerrar.</p>
        )}
        <div className="mt-3 flex justify-end"><Button size="sm" variant="success" leftIcon={FiCheckCircle} loading={busyAction === "close_withdrawal"} disabled={closed} onClick={() => run("close_withdrawal", {})}>Cerrar retiro</Button></div>
      </Step>
    </div>
  );
};

export default WithdrawalStepper;
