import React, { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  FiCalendar,
  FiChevronLeft,
  FiClipboard,
  FiExternalLink,
  FiFileText,
  FiMapPin,
  FiPackage,
  FiTruck,
  FiUser,
  FiCheck,
  FiUploadCloud,
  FiX,
} from "react-icons/fi";
import Modal from "../../../../core/ui/components/Modal";
import Button from "../../../../core/ui/components/Button";
import { useUI } from "../../../../core/ui/UIContext";
import { getRequestById, uploadSignedFst07 } from "../../../../core/api/requestsApi";
import { getTechnicalScheduleFeed } from "../../../../core/api/availabilityApi";
import {
  generateWithdrawalActPDF,
  getWithdrawalWorkflow,
  listWorkflowDocuments,
  updateWithdrawalWorkflowAction,
} from "../../../../core/api/servicioApi";
import AssignInspectionPanel from "../../components/solicitudes/AssignInspectionPanel";
import Fst07ResultPanel from "../../components/solicitudes/Fst07ResultPanel";
import WithdrawalStepper from "../../components/WithdrawalStepper";
import WithdrawalPackagingPanel from "../../components/WithdrawalPackagingPanel";
import { ServiceFormBody, FormTile } from "../ServiceForms";
import { SERVICE_FORMS } from "../formRegistry";
import { TONE_STYLE } from "../activityModel";
import { SOURCE_LABEL, STAGES, WITHDRAWAL_STATUS, formatShortDate } from "./requestsModel";

const STAGE_TONE = { decide: "warning", active: "info", reinspection: "danger", signature: "accent", closed: "success" };
const inputClass = "mt-1 w-full rounded-xl border px-3 py-2 text-sm outline-none focus:ring-2";
const inputStyle = { borderColor: "var(--st-border)", color: "var(--st-text)", background: "var(--st-surface)" };

const Fact = ({ icon: Icon, label, value }) =>
  value ? (
    <div className="flex items-start gap-3 rounded-[var(--st-radius-md)] px-3 py-2.5" style={{ background: "var(--st-surface-sunken)" }}>
      <Icon size={15} className="mt-0.5 shrink-0" style={{ color: "var(--st-text-faint)" }} />
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em]" style={{ color: "var(--st-text-faint)" }}>{label}</p>
        <p className="mt-0.5 break-words text-sm" style={{ color: "var(--st-text)" }}>{value}</p>
      </div>
    </div>
  ) : null;

const SectionTitle = ({ children }) => (
  <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em]" style={{ color: "var(--st-text-faint)" }}>{children}</p>
);

const RequestModal = ({ card, open, onClose, lead, technicians = [], serviceEngineers = [], actions, onChanged }) => {
  const { showToast } = useUI();
  const [step, setStep] = useState("detail");
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState({ technicianId: "", date: "", notes: "", reason: "" });
  const [signedFile, setSignedFile] = useState(null);
  const [conflict, setConflict] = useState(null);
  const [documents, setDocuments] = useState([]);
  const [workflow, setWorkflow] = useState(null);
  const [busyAction, setBusyAction] = useState("");
  const [busyEmit, setBusyEmit] = useState(false);
  const [busyPackaging, setBusyPackaging] = useState(false);

  const isWithdrawal = card?.kind === "withdrawal";
  const canAct = Boolean(lead || card?.mine);

  // Documentos y, para retiros en curso, el workflow técnico.
  const loadDetail = useCallback(async () => {
    if (!card) return;
    if (isWithdrawal) {
      if (card.stage === "decide") return;
      try {
        const detail = await getWithdrawalWorkflow({ request_id: card.requestId });
        setWorkflow(detail);
        if (detail?.source_type && detail?.source_id) {
          const docs = await listWorkflowDocuments({ source_type: detail.source_type, source_id: detail.source_id });
          setDocuments((Array.isArray(docs) ? docs : []).map((d) => ({ id: d.id, title: d.document_code, link: d.drive_file_id ? `https://drive.google.com/file/d/${d.drive_file_id}/view` : null })));
        }
      } catch {
        setWorkflow(null);
      }
    } else if (card.requestId) {
      try {
        const detail = await getRequestById(card.requestId);
        const attachments = Array.isArray(detail?.attachments) ? detail.attachments : [];
        setDocuments(attachments.map((d) => ({ id: d.id, title: d.title || "Documento", link: d.drive_link || (d.drive_file_id ? `https://drive.google.com/file/d/${d.drive_file_id}/view` : null) })));
      } catch {
        setDocuments([]);
      }
    }
  }, [card, isWithdrawal]);

  useEffect(() => {
    setStep("detail");
    setDraft({ technicianId: "", date: "", notes: "", reason: "" });
    setSignedFile(null);
    setDocuments([]);
    setWorkflow(null);
    if (open) loadDetail();
  }, [open, card?.id, loadDetail]);

  // Aviso de choque en el cronograma del técnico elegido para esa fecha.
  useEffect(() => {
    if (!draft.technicianId || !draft.date) {
      setConflict(null);
      return undefined;
    }
    let cancelled = false;
    getTechnicalScheduleFeed({ from: draft.date, to: draft.date, scope: "team" })
      .then((feed) => {
        if (cancelled) return;
        const rows = (feed?.rows || []).filter((row) => String(row.user_id) === String(draft.technicianId) && row.activity_date === draft.date);
        setConflict(rows.length ? { date: draft.date, rows } : null);
      })
      .catch(() => !cancelled && setConflict(null));
    return () => {
      cancelled = true;
    };
  }, [draft.technicianId, draft.date]);

  if (!card) return null;

  const stage = STAGES.find((s) => s.key === card.stage);
  const tone = TONE_STYLE[STAGE_TONE[card.stage]] || TONE_STYLE.neutral;
  const Icon = isWithdrawal ? FiTruck : FiClipboard;
  const set = (key) => (value) => setDraft((prev) => ({ ...prev, [key]: value?.target ? value.target.value : value }));

  const act = async (fn, message, { close = true } = {}) => {
    setSaving(true);
    try {
      await fn();
      showToast(message, "success");
      onChanged?.();
      if (close) onClose?.();
    } catch (err) {
      showToast(err?.response?.data?.message || err?.response?.data?.error || err?.message || "No se pudo completar la acción", "error");
    } finally {
      setSaving(false);
    }
  };

  // ---- Flujo de retiro (mismas llamadas que la bandeja anterior) ----
  const context = {
    source_type: workflow?.source_type || "commercial_request",
    source_id: workflow?.source_id || String(card.requestId),
    request_id: workflow?.request_id || card.requestId,
  };
  const runWorkflowAction = async (action, payload = {}) => {
    setBusyAction(action);
    try {
      const next = await updateWithdrawalWorkflowAction({ action, ...payload, request_id: card.requestId, source_type: context.source_type, source_id: context.source_id }, context);
      setWorkflow(next);
      await loadDetail();
      onChanged?.();
      showToast("Retiro actualizado", "success");
    } catch (err) {
      showToast(err?.response?.data?.error || "No se pudo actualizar el retiro", "error");
    } finally {
      setBusyAction("");
    }
  };
  const emitFst11 = async () => {
    setBusyEmit(true);
    try {
      const response = await generateWithdrawalActPDF({ request_id: card.requestId, source_type: context.source_type, source_id: context.source_id }, context);
      if (response?.workflow) setWorkflow(response.workflow);
      await loadDetail();
      onChanged?.();
      showToast("F.ST-11 emitido", "success");
    } catch (err) {
      showToast(err?.response?.data?.error || "No se pudo emitir el F.ST-11", "error");
    } finally {
      setBusyEmit(false);
    }
  };

  // ---- Bloque de acción según tipo, fuente, etapa y rol ----
  let actionBlock = null;
  if (!isWithdrawal && card.stage === "decide" && lead) {
    if (card.sourceType === "compras" && String(card.status).toLowerCase() === "pending_review") {
      actionBlock = (
        <div className="space-y-3 rounded-[var(--st-radius-md)] border p-4" style={{ borderColor: "var(--st-border)" }}>
          <p className="text-sm font-semibold" style={{ color: "var(--st-text)" }}>
            Fecha propuesta por Compras: {card.proposedDate ? formatShortDate(card.proposedDate) : "no registrada"}
          </p>
          <textarea rows={3} value={draft.notes} onChange={set("notes")} placeholder="Observaciones de revisión" className={inputClass} style={inputStyle} />
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button leftIcon={FiCheck} loading={saving} className="w-full justify-center" onClick={() => act(() => actions.reviewPurchaseDate(card, "accept", draft.notes), "Fecha aceptada")}>Aceptar fecha</Button>
            <Button variant="danger" leftIcon={FiX} disabled={saving} className="w-full justify-center" onClick={() => act(() => actions.reviewPurchaseDate(card, "reject", draft.notes), "Fecha rechazada")}>Rechazar fecha</Button>
          </div>
        </div>
      );
    } else {
      const canReject = ["bc", "independientes"].includes(card.sourceType);
      actionBlock = (
        <AssignInspectionPanel
          minDate={card.minDate}
          maxDate={card.maxDate}
          technicians={card.sourceType === "bc" ? serviceEngineers : technicians}
          technicianRequired={card.sourceType !== "compras"}
          technicianValue={draft.technicianId}
          onTechnicianChange={set("technicianId")}
          dateValue={draft.date}
          onDateChange={set("date")}
          notesValue={draft.notes}
          onNotesChange={set("notes")}
          scheduleConflict={conflict}
          saving={saving}
          onAssign={() => {
            if (card.sourceType !== "compras" && !draft.technicianId) return showToast("Selecciona el técnico", "warning");
            if (!draft.date) return showToast("Selecciona la fecha de inspección", "warning");
            return act(() => actions.assignInspection(card, draft), "Inspección asignada y en el cronograma");
          }}
          onReject={canReject ? () => {
            if (card.sourceType === "bc" && !draft.reason.trim()) return showToast("Ingresa el motivo del rechazo", "warning");
            return act(() => actions.rejectInspection(card, draft.reason.trim()), "Solicitud rechazada");
          } : undefined}
          rejectValue={draft.reason}
          onRejectChange={set("reason")}
          rejectPlaceholder={card.sourceType === "bc" ? "Motivo de rechazo" : "Motivo de rechazo (opcional)"}
          rejectRequired={card.sourceType === "bc"}
        />
      );
    }
  } else if (!isWithdrawal && card.stage === "reinspection" && card.sourceType === "compras" && !card.clientSignedLink && canAct) {
    // No conforme: el F.ST-07 lo firman cliente e ingeniero y se sube antes de la re-inspección.
    actionBlock = (
      <div className="space-y-3 rounded-[var(--st-radius-md)] border p-4" style={{ borderColor: "var(--st-border)" }}>
        <p className="text-sm" style={{ color: "var(--st-text-muted)" }}>
          Sitio no conforme. Descarga el F.ST-07, hazlo firmar por el cliente y el ingeniero y súbelo. Después podrás registrar la re-inspección
          {card.followUpDate ? ` del ${formatShortDate(card.followUpDate)}` : ""}.
        </p>
        {card.reportLink ? (
          <a href={card.reportLink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-xs font-semibold" style={{ color: "var(--st-info)" }}>
            <FiFileText size={12} /> Descargar F.ST-07 para firmar <FiExternalLink size={11} />
          </a>
        ) : null}
        <input type="file" accept="application/pdf,image/jpeg,image/png" onChange={(event) => setSignedFile(event.target.files?.[0] || null)} className="block w-full text-sm" />
        <Button
          leftIcon={FiUploadCloud}
          loading={saving}
          disabled={!signedFile}
          className="w-full justify-center"
          onClick={() => act(() => uploadSignedFst07(card.purchaseType, card.sourceId, signedFile), "F.ST-07 no conforme firmado cargado")}
        >
          Subir F.ST-07 firmado
        </Button>
      </div>
    );
  } else if (!isWithdrawal && ["active", "reinspection"].includes(card.stage) && canAct) {
    actionBlock = (
      <div className="flex flex-col gap-2 rounded-[var(--st-radius-md)] border p-4 sm:flex-row sm:items-center sm:justify-between" style={{ borderColor: "var(--st-border)" }}>
        <p className="text-sm" style={{ color: "var(--st-text-muted)" }}>
          {card.stage === "reinspection"
            ? `Sitio no conforme. Re-inspección el ${formatShortDate(card.scheduledDate || card.followUpDate) || "día reagendado"}.`
            : `Visita ${card.scheduledDate ? `el ${formatShortDate(card.scheduledDate)}` : "coordinada"}. Registra el resultado tras la visita.`}
        </p>
        <Button leftIcon={FiClipboard} onClick={() => setStep("result")} className="justify-center">
          {card.stage === "reinspection" ? "Registrar re-inspección" : "Registrar resultado F.ST-07"}
        </Button>
      </div>
    );
  } else if (!isWithdrawal && card.stage === "signature" && canAct) {
    // F.ST-07 conforme ya generado: el cliente lo firma y se sube para cerrar la inspección y habilitar la instalación.
    actionBlock = (
      <div className="space-y-3 rounded-[var(--st-radius-md)] border p-4" style={{ borderColor: "var(--st-border)" }}>
        <p className="text-sm" style={{ color: "var(--st-text-muted)" }}>
          Inspección conforme. Sube el F.ST-07 firmado por el cliente para cerrarla y habilitar la instalación.
        </p>
        {card.reportLink ? (
          <a href={card.reportLink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-xs font-semibold" style={{ color: "var(--st-info)" }}>
            <FiFileText size={12} /> Ver F.ST-07 generado para imprimir <FiExternalLink size={11} />
          </a>
        ) : null}
        <input type="file" accept="application/pdf,image/jpeg,image/png" onChange={(event) => setSignedFile(event.target.files?.[0] || null)} className="block w-full text-sm" />
        <Button
          leftIcon={FiUploadCloud}
          loading={saving}
          disabled={!signedFile}
          className="w-full justify-center"
          onClick={() => act(() => uploadSignedFst07(card.sourceType === "compras" ? card.purchaseType : card.sourceType, card.sourceId, signedFile), "F.ST-07 firmado cargado: inspección cerrada")}
        >
          Subir F.ST-07 firmado
        </Button>
      </div>
    );
  } else if (isWithdrawal && card.stage === "decide" && lead) {
    actionBlock = (
      <div className="space-y-3 rounded-[var(--st-radius-md)] border p-4" style={{ borderColor: "var(--st-border)" }}>
        <p className="text-sm" style={{ color: "var(--st-text-muted)" }}>Al aprobar, el retiro pasa a coordinación y ejecución técnica.</p>
        <textarea rows={2} value={draft.reason} onChange={set("reason")} placeholder="Motivo de rechazo (solo si rechazas)" className={inputClass} style={inputStyle} />
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button leftIcon={FiCheck} loading={saving} className="w-full justify-center" onClick={() => act(() => actions.approveWithdrawal(card), "Retiro aprobado")}>Aprobar retiro</Button>
          <Button variant="danger" leftIcon={FiX} disabled={saving} className="w-full justify-center" onClick={() => act(() => actions.rejectWithdrawal(card, draft.reason.trim()), "Retiro rechazado")}>Rechazar</Button>
        </div>
      </div>
    );
  } else if (isWithdrawal && card.stage === "active" && canAct) {
    actionBlock = (
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <FormTile formKey="desinfeccion" compact onOpen={() => setStep("form:desinfeccion")} />
        </div>
        <WithdrawalStepper workflow={workflow} onAction={runWorkflowAction} onEmitFst11={emitFst11} busyAction={busyAction} busyEmit={busyEmit} />
        <WithdrawalPackagingPanel
          workflow={workflow}
          busy={busyPackaging}
          onSave={async (payload) => {
            setBusyPackaging(true);
            try {
              await runWorkflowAction("register_packaging", payload);
            } finally {
              setBusyPackaging(false);
            }
          }}
        />
      </div>
    );
  }

  const form = step.startsWith("form:") ? SERVICE_FORMS[step.slice(5)] : null;
  // Asignar técnico + calendario y el flujo de retiro necesitan más ancho que el detalle simple.
  const width = form
    ? form.maxWidth
    : isWithdrawal && card.stage === "active"
      ? "max-w-5xl"
      : !isWithdrawal && card.stage === "decide" && lead
        ? "max-w-4xl"
        : "max-w-2xl";
  const back = (
    <button type="button" onClick={() => setStep("detail")} disabled={saving} className="inline-flex items-center gap-1 text-sm font-medium" style={{ color: "var(--st-text-muted)" }}>
      <FiChevronLeft size={15} /> {card.clientName}
    </button>
  );
  const equipments = Array.isArray(card.payload?.equipos) ? card.payload.equipos : [];

  return (
    <Modal open={open} onClose={() => !saving && onClose?.()} disableClose={saving} title={form ? `${form.code} · ${form.label}` : isWithdrawal ? "Retiro de equipo · F.ST-21" : "Inspección de ambiente · F.ST-20"} maxWidth={width}>
      <div className="st-scope">
        <AnimatePresence mode="wait">
          {step === "detail" ? (
            <motion.div key="detail" initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} className="space-y-5">
              <div className="flex items-start gap-4">
                <motion.span
                  initial={{ scale: 0.6, rotate: -10 }}
                  animate={{ scale: 1, rotate: 0 }}
                  transition={{ type: "spring", stiffness: 300, damping: 16 }}
                  className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl"
                  style={{ background: tone.soft, color: tone.color }}
                >
                  <Icon size={22} />
                </motion.span>
                <div className="min-w-0">
                  <h3 className="text-lg font-semibold leading-snug" style={{ color: "var(--st-text)" }}>{card.clientName}</h3>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="rounded-full px-2 py-0.5 font-semibold" style={{ background: tone.soft, color: tone.color }}>{lead ? stage?.label : stage?.mineLabel}</span>
                    <span className="rounded-full px-2 py-0.5 font-semibold" style={{ background: "var(--st-surface-sunken)", color: "var(--st-text-muted)" }}>{SOURCE_LABEL[card.sourceKey]}</span>
                    <span style={{ color: "var(--st-text-faint)" }}>Solicitud #{card.requestId || "—"}</span>
                    {isWithdrawal && card.stage !== "decide" ? <span style={{ color: "var(--st-text-muted)" }}>· {WITHDRAWAL_STATUS[card.workflowStatus] || card.workflowStatus}</span> : null}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <Fact icon={FiCalendar} label={isWithdrawal ? "Fecha de retiro" : card.scheduledDate ? "Fecha coordinada" : "Ventana solicitada"} value={isWithdrawal ? formatShortDate(card.dueDate) : card.scheduledDate ? formatShortDate(card.scheduledDate) : card.minDate ? `${formatShortDate(card.minDate)} – ${formatShortDate(card.maxDate) || "…"}` : null} />
                <Fact icon={FiUser} label="Técnico" value={card.assigneeName || (card.stage === "decide" ? "Por asignar" : null)} />
                <Fact icon={FiMapPin} label="Ubicación" value={card.city} />
                <Fact icon={FiFileText} label="Solicitada" value={[formatShortDate(card.requestedAt), card.requester].filter(Boolean).join(" · ")} />
              </div>
              {card.notes || card.payload?.observaciones ? <Fact icon={FiFileText} label="Observaciones" value={card.notes || card.payload?.observaciones} /> : null}
              {card.reason ? <Fact icon={FiX} label="Motivo de rechazo" value={card.reason} /> : null}

              {isWithdrawal && equipments.length ? (
                <div>
                  <SectionTitle>Equipos a retirar</SectionTitle>
                  <div className="flex flex-wrap gap-2">
                    {equipments.map((eq, i) => (
                      <span key={`${eq.serial || i}`} className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs" style={{ borderColor: "var(--st-border)", color: "var(--st-text)" }}>
                        <FiPackage size={12} /> {eq.nombre_equipo || "Equipo"} · {eq.serial_pendiente ? "serie pendiente" : eq.serial || "s/n"}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}

              {actionBlock ? (
                <div>
                  <SectionTitle>{card.stage === "decide" ? "Tu decisión" : "Ejecución"}</SectionTitle>
                  {actionBlock}
                </div>
              ) : card.stage !== "closed" ? (
                <p className="text-xs" style={{ color: "var(--st-text-faint)" }}>
                  {lead ? "Sin acción pendiente para ti en esta etapa." : "Solo el técnico asignado o la jefatura de servicio actúan sobre esta solicitud."}
                </p>
              ) : null}

              {documents.length ? (
                <div>
                  <SectionTitle>Documentos</SectionTitle>
                  <div className="flex flex-wrap gap-2">
                    {documents.map((doc) =>
                      doc.link ? (
                        <a key={doc.id} href={doc.link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold" style={{ borderColor: "var(--st-border)", color: "var(--st-text)" }}>
                          <FiFileText size={12} /> {doc.title} <FiExternalLink size={11} />
                        </a>
                      ) : null,
                    )}
                  </div>
                </div>
              ) : null}
            </motion.div>
          ) : form ? (
            <motion.div key={step} initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 12 }} className="space-y-3">
              {back}
              <ServiceFormBody formKey={step.slice(5)} workflowContext={context} prefill={{ client_name: card.clientName, equipment_name: equipments[0]?.nombre_equipo || "" }} onCompleted={loadDetail} />
            </motion.div>
          ) : (
            <motion.div key="result" initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 12 }} className="space-y-3">
              {back}
              <Fst07ResultPanel
                minDate={(card.stage === "reinspection" && card.followUpDate) || card.scheduledDate || card.minDate}
                saving={saving}
                allowUpload={["bc", "independientes"].includes(card.sourceType)}
                reinspection={card.stage === "reinspection" && card.sourceType === "compras"}
                onSubmit={(payload) =>
                  act(() => actions.registerResult(card, payload), card.sourceType === "compras"
                    ? "F.ST-07 generado: descárgalo, hazlo firmar y súbelo"
                    : payload.result === "compliant" ? "Inspección conforme registrada" : "Re-inspección reagendada: se generó el F.ST-07")
                }
              />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </Modal>
  );
};

export default RequestModal;
