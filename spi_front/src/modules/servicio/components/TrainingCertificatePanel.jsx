import React, { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { FiAward, FiCheckCircle, FiClock, FiSend } from "react-icons/fi";
import Button from "../../../core/ui/components/Button";
import { issueTrainingCertificate, deliverTrainingCertificate } from "../../../core/api/servicioApi";
import { useUI } from "../../../core/ui/UIContext";
import { Field, FormSection, StatChip, formatDateTime } from "../workspace/forms/FormKit";

const STATUS = {
  issued: { label: "Emitido", tone: "info", Icon: FiAward },
  delivered: { label: "Entregado", tone: "success", Icon: FiCheckCircle },
  pending: { label: "Pendiente", tone: "neutral", Icon: FiClock },
};
const statusOf = (s) => STATUS[String(s || "").toLowerCase()] || { label: s || "Pendiente", tone: "neutral", Icon: FiClock };

/** Certificado: emitir (30 días para entregarlo), registrar la entrega y ver el historial. */
const TrainingCertificatePanel = ({ workflowContext = null, workflow = null, onRefresh = null }) => {
  const { showToast } = useUI();
  const [issue, setIssue] = useState({ certificate_number: "", participant_name: "" });
  const [delivery, setDelivery] = useState({ certificate_id: "", delivery_evidence: "" });
  const [busy, setBusy] = useState("");
  const certificates = useMemo(() => (Array.isArray(workflow?.certificates) ? workflow.certificates : []), [workflow]);
  const hasContext = Boolean(workflowContext?.source_type && workflowContext?.source_id);

  const run = async (kind, call, payload, okMsg) => {
    if (!hasContext) return showToast("Vincula el entrenamiento a su origen primero.", "error");
    setBusy(kind);
    try {
      const response = await call(Object.fromEntries(Object.entries(payload).map(([k, v]) => [k, String(v).trim() || null])), workflowContext);
      if (!response?.ok) return showToast(response?.message || "No se pudo completar la acción.", "error");
      showToast(okMsg, "success");
      onRefresh?.();
    } catch (error) {
      showToast(error?.response?.data?.message || "Error con el certificado.", "error");
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="st-scope st-form space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <FormSection icon={FiAward} title="Emitir certificado" description="Desde la emisión hay 30 días para entregarlo.">
          <div className="space-y-3">
            <Field label="Número de certificado"><input value={issue.certificate_number} onChange={(e) => setIssue((s) => ({ ...s, certificate_number: e.target.value }))} /></Field>
            <Field label="Participante" hint="Opcional: déjalo vacío para el certificado general."><input value={issue.participant_name} onChange={(e) => setIssue((s) => ({ ...s, participant_name: e.target.value }))} /></Field>
            <Button leftIcon={FiAward} loading={busy === "issue"} onClick={() => run("issue", issueTrainingCertificate, issue, "Certificado emitido")}>Emitir certificado</Button>
          </div>
        </FormSection>
        <FormSection icon={FiSend} tone="success" title="Registrar entrega" description="Con la evidencia de que el cliente lo recibió.">
          <div className="space-y-3">
            <Field label="Certificado">
              <select value={delivery.certificate_id} onChange={(e) => setDelivery((s) => ({ ...s, certificate_id: e.target.value }))}>
                <option value="">Último emitido</option>
                {certificates.map((c) => <option key={c.id} value={c.id}>{c.certificate_number || `#${c.id}`} · {statusOf(c.status).label}</option>)}
              </select>
            </Field>
            <Field label="Evidencia de entrega" hint="Acta, enlace o archivo de Drive, u observación."><input value={delivery.delivery_evidence} onChange={(e) => setDelivery((s) => ({ ...s, delivery_evidence: e.target.value }))} /></Field>
            <Button variant="success" leftIcon={FiSend} loading={busy === "deliver"} onClick={() => run("deliver", deliverTrainingCertificate, delivery, "Entrega registrada")}>Registrar entrega</Button>
          </div>
        </FormSection>
      </div>

      <FormSection icon={FiClock} tone="neutral" title="Certificados del entrenamiento">
        {!certificates.length ? (
          <p className="py-3 text-center text-sm" style={{ color: "var(--st-text-faint)" }}>Aún no se emiten certificados.</p>
        ) : (
          <ul className="space-y-2">
            {certificates.slice(0, 8).map((c, i) => {
              const s = statusOf(c.status);
              return (
                <motion.li key={c.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3" style={{ borderColor: "var(--st-border)" }}>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold" style={{ color: "var(--st-text)" }}>{c.certificate_number || `Certificado #${c.id}`}</p>
                    <p className="text-xs" style={{ color: "var(--st-text-muted)" }}>Emitido {formatDateTime(c.issued_at)} · Entregado {formatDateTime(c.delivered_at)}</p>
                  </div>
                  <StatChip icon={s.Icon} value={s.label} tone={s.tone} />
                </motion.li>
              );
            })}
          </ul>
        )}
      </FormSection>
    </div>
  );
};

export default TrainingCertificatePanel;
