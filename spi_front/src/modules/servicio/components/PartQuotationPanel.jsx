import React, { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { FiCheck, FiCheckCircle, FiDollarSign, FiPackage, FiPlus, FiShield, FiThumbsDown, FiThumbsUp, FiTool, FiX, FiXCircle } from "react-icons/fi";
import Button from "../../../core/ui/components/Button";
import { Field, Segmented, StatChip } from "../workspace/forms/FormKit";

const WARRANTY = {
  in_warranty: { label: "En garantía", tone: "success" },
  out_of_warranty: { label: "Fuera de garantía", tone: "warning" },
};
const STATUS = {
  not_required: "Sin cotización",
  pending: "Por cotizar",
  requested: "Cotización solicitada",
  issued: "Cotización emitida",
  approved: "Aprobada",
  ordered: "Pedido",
  installed: "Instalado",
  rejected: "Rechazada",
  cancelled: "Cancelada",
};
// Avance del repuesto: los repuestos en garantía saltan directo de requerido a instalado.
const TRACK = ["requested", "issued", "approved", "installed"];
const TRACK_LABELS = ["Solicitada", "Emitida", "Aprobada", "Instalado"];
const trackIndex = (s) => (s === "ordered" ? 2 : TRACK.indexOf(s));

const emptyPart = { part_code: "", part_description: "", quantity: 1, warranty_status: "out_of_warranty", removed_part_requires_disinfection: false, notes: "" };

const Track = ({ status }) => {
  const idx = trackIndex(status);
  return (
    <div className="mt-3 flex items-center gap-1" aria-label={`Avance: ${STATUS[status] || status}`}>
      {TRACK_LABELS.map((label, i) => {
        const on = i <= idx;
        return (
          <div key={label} className="flex-1">
            <motion.div className="h-1.5 rounded-full" initial={false} animate={{ background: on ? "var(--st-success)" : "var(--st-surface-sunken)" }} transition={{ delay: i * 0.08 }} />
            <p className="mt-1 truncate text-[10px] font-semibold" style={{ color: on ? "var(--st-success)" : "var(--st-text-faint)" }}>{label}</p>
          </div>
        );
      })}
    </div>
  );
};

/** Formulario en línea de una acción sobre un repuesto (reemplaza los prompt/confirm del navegador). */
const PartAction = ({ kind, part, busy, onCancel, onDone }) => {
  const [v, setV] = useState({ total: "", reference: "", decision: "approved", notes: "", disinfection: Boolean(part.removed_part_requires_disinfection) });
  const set = (k) => (e) => setV((s) => ({ ...s, [k]: e.target.value }));
  const total = Number(v.total);
  const invalid = kind === "issue" && (!String(v.total).trim() || !Number.isFinite(total) || total < 0);

  const submit = (e) => {
    e.preventDefault();
    if (invalid) return;
    if (kind === "issue") {
      onDone("issue_commercial_quote", { spare_part_id: part.id, total_price: total, pricing_currency: "USD", quotation_reference: v.reference.trim() });
    } else if (kind === "decide") {
      const approved = v.decision === "approved";
      onDone("record_client_quote_decision", { spare_part_id: part.id, decision: v.decision, notes: v.notes.trim() || (approved ? "Cliente aprobó cotización" : "Cliente rechazó cotización") });
    } else {
      onDone("record_part_replacement", { spare_part_id: part.id, removed_part_requires_disinfection: v.disinfection, notes: v.notes.trim() || (v.disinfection ? "Cambio con desinfección obligatoria" : "Cambio sin desinfección adicional") });
    }
  };

  return (
    <motion.form onSubmit={submit} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
      <div className="mt-3 space-y-3 rounded-xl border p-3" style={{ borderColor: "var(--st-accent)", background: "var(--st-accent-soft)" }}>
        {kind === "issue" ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Monto total (USD)" required><input type="number" min="0" step="0.01" value={v.total} onChange={set("total")} /></Field>
            <Field label="Referencia de la cotización"><input value={v.reference} onChange={set("reference")} /></Field>
          </div>
        ) : null}
        {kind === "decide" ? (
          <>
            <Segmented value={v.decision} onChange={(d) => setV((s) => ({ ...s, decision: d }))} options={[
              { value: "approved", label: "Cliente aprueba", Icon: FiThumbsUp, tone: "success" },
              { value: "rejected", label: "Cliente rechaza", Icon: FiThumbsDown, tone: "danger" },
            ]} />
            <Field label="Notas"><input value={v.notes} onChange={set("notes")} /></Field>
          </>
        ) : null}
        {kind === "install" ? (
          <>
            <label className="flex items-center gap-2 text-sm" style={{ color: "var(--st-text)" }}>
              <input type="checkbox" checked={v.disinfection} onChange={(e) => setV((s) => ({ ...s, disinfection: e.target.checked }))} />
              La parte retirada requiere desinfección y trazabilidad F.ST-02
            </label>
            <Field label="Notas del cambio"><input value={v.notes} onChange={set("notes")} /></Field>
          </>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="secondary" leftIcon={FiX} onClick={onCancel}>Cancelar</Button>
          <Button size="sm" type="submit" leftIcon={FiCheck} loading={busy} disabled={invalid}>Confirmar</Button>
        </div>
      </div>
    </motion.form>
  );
};

/** Repuestos del caso: garantía, cotización comercial, decisión del cliente y cambio. */
const PartQuotationPanel = ({ caseItem, busy = false, onAction, canRegisterParts = true, canRequestQuote = true, canIssueQuote = true, canDecideQuote = true, canMarkInstalled = true }) => {
  const [form, setForm] = useState(emptyPart);
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState(null);
  const parts = useMemo(() => caseItem?.spare_parts || [], [caseItem?.spare_parts]);
  const setF = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const addPart = async (e) => {
    e.preventDefault();
    if (!form.part_description.trim()) return;
    await onAction?.("register_spare_part_requirement", { ...form, quantity: Number(form.quantity) || 1 });
    setForm(emptyPart);
    setAdding(false);
  };
  const done = async (action, payload) => {
    await onAction?.(action, payload);
    setOpen(null);
  };

  return (
    <div className="st-form space-y-3">
      {canRegisterParts ? (
        <AnimatePresence mode="wait">
          {adding ? (
            <motion.form key="form" onSubmit={addPart} initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="space-y-3 rounded-2xl border p-4" style={{ borderColor: "var(--st-border)", background: "var(--st-surface-sunken)" }}>
              <p className="flex items-center gap-2 text-sm font-semibold" style={{ color: "var(--st-text)" }}><FiPackage size={14} /> Nuevo repuesto requerido</p>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <Field label="Descripción" required><input value={form.part_description} onChange={setF("part_description")} /></Field>
                <Field label="Código de parte"><input value={form.part_code} onChange={setF("part_code")} /></Field>
                <Field label="Cantidad"><input type="number" min={1} value={form.quantity} onChange={setF("quantity")} /></Field>
                <Field label="Garantía">
                  <select value={form.warranty_status} onChange={setF("warranty_status")}>
                    <option value="in_warranty">En garantía</option>
                    <option value="out_of_warranty">Fuera de garantía</option>
                    <option value="unknown">No definida</option>
                  </select>
                </Field>
                <Field label="Notas técnicas" span><textarea rows={2} value={form.notes} onChange={setF("notes")} /></Field>
              </div>
              <label className="flex items-center gap-2 text-sm" style={{ color: "var(--st-text)" }}>
                <input type="checkbox" checked={form.removed_part_requires_disinfection} onChange={(e) => setForm((f) => ({ ...f, removed_part_requires_disinfection: e.target.checked }))} />
                La parte retirada requiere F.ST-02
              </label>
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="secondary" onClick={() => setAdding(false)}>Cancelar</Button>
                <Button size="sm" type="submit" leftIcon={FiPlus} loading={busy} disabled={!form.part_description.trim()}>Agregar repuesto</Button>
              </div>
            </motion.form>
          ) : (
            <motion.div key="btn" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <Button size="sm" variant="secondary" leftIcon={FiPlus} onClick={() => setAdding(true)}>Registrar repuesto requerido</Button>
            </motion.div>
          )}
        </AnimatePresence>
      ) : null}

      {!parts.length ? (
        <p className="py-6 text-center text-sm" style={{ color: "var(--st-text-faint)" }}>Este caso todavía no tiene repuestos registrados.</p>
      ) : (
        <ul className="space-y-2">
          {parts.map((part, i) => {
            const s = part.quotation_status;
            const w = WARRANTY[part.warranty_status] || { label: "Garantía no definida", tone: "neutral" };
            const actions = [
              canRequestQuote && part.warranty_status === "out_of_warranty" && !["requested", "issued", "approved", "rejected", "ordered", "installed"].includes(s)
                && { key: "request", label: "Solicitar cotización", Icon: FiDollarSign, run: () => onAction?.("request_commercial_quote", { spare_part_id: part.id, notes: `Solicitud de cotización para ${part.part_description}` }) },
              canIssueQuote && s === "requested" && { key: "issue", label: "Emitir cotización", Icon: FiDollarSign },
              canDecideQuote && s === "issued" && { key: "decide", label: "Decisión del cliente", Icon: FiCheckCircle },
              canMarkInstalled && ["approved", "ordered"].includes(s) && { key: "install", label: "Registrar cambio", Icon: FiTool },
            ].filter(Boolean);
            const isOpen = open?.id === part.id;
            return (
              <motion.li key={part.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }} className="rounded-2xl border p-3" style={{ borderColor: s === "rejected" ? "var(--st-danger)" : "var(--st-border)", background: "var(--st-surface)" }}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg" style={{ background: "var(--st-accent-soft)", color: "var(--st-accent)" }}><FiPackage size={16} /></span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold" style={{ color: "var(--st-text)" }}>{part.part_description}</p>
                      <p className="text-xs" style={{ color: "var(--st-text-muted)" }}>
                        {part.part_code || "Sin código"} · {part.quantity} u.
                        {part.total_price !== null && part.total_price !== undefined ? ` · ${part.pricing_currency || "USD"} ${part.total_price}` : ""}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <StatChip icon={FiShield} value={w.label} tone={w.tone} />
                    {s === "rejected" ? <StatChip icon={FiXCircle} value="Rechazada por el cliente" tone="danger" /> : <StatChip value={STATUS[s] || s || "Registrado"} tone={s === "installed" ? "success" : "info"} />}
                  </div>
                </div>
                {part.warranty_status === "out_of_warranty" && s !== "rejected" ? <Track status={s} /> : null}
                {actions.length && !isOpen ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {actions.map((a) => (
                      <Button key={a.key} size="sm" variant="secondary" leftIcon={a.Icon} loading={Boolean(busy && a.run)} onClick={a.run || (() => setOpen({ id: part.id, kind: a.key }))}>{a.label}</Button>
                    ))}
                  </div>
                ) : null}
                <AnimatePresence>
                  {isOpen ? <PartAction key={open.kind} kind={open.kind} part={part} busy={busy} onCancel={() => setOpen(null)} onDone={done} /> : null}
                </AnimatePresence>
              </motion.li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

export default PartQuotationPanel;
