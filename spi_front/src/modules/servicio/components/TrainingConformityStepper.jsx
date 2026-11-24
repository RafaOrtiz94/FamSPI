import React, { useState } from "react";
import { FiCheckCircle, FiThumbsDown, FiThumbsUp, FiUserCheck } from "react-icons/fi";
import Button from "../../../core/ui/components/Button";
import { generateTrainingConformityPDF } from "../../../core/api/servicioApi";
import { useUI } from "../../../core/ui/UIContext";
import { Field, FormSection, ResultBanner, Segmented, driveLink } from "../workspace/forms/FormKit";

const lines = (text) => String(text || "").split("\n").map((l) => l.trim()).filter(Boolean);

/** F.ST-12: el cliente declara conforme o no conforme, con acciones pendientes antes del certificado. */
const TrainingConformityStepper = ({ workflowContext = null, onCompleted = null }) => {
  const { showToast } = useUI();
  const [form, setForm] = useState({ client_name: "", equipment_name: "", client_signer_name: "", signer_role: "", notes: "", actions: "" });
  const [conformant, setConformant] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async () => {
    if (!workflowContext?.source_type || !workflowContext?.source_id) return showToast("Vincula el entrenamiento a su origen antes de registrar.", "error");
    if (!form.client_signer_name.trim()) return showToast("Indica quién firma por el cliente.", "error");
    setSubmitting(true);
    try {
      const response = await generateTrainingConformityPDF({
        client_name: form.client_name.trim() || null,
        equipment_name: form.equipment_name.trim() || null,
        client_signer_name: form.client_signer_name.trim(),
        signer_role: form.signer_role.trim() || null,
        is_conformant: conformant,
        notes: form.notes.trim() || null,
        pending_actions: lines(form.actions),
      }, workflowContext);
      if (!response?.ok) return showToast(response?.message || "No se pudo registrar F.ST-12.", "error");
      setResult(response);
      showToast("Conformidad final registrada (F.ST-12)", "success");
      onCompleted?.(response);
    } catch (error) {
      showToast(error?.response?.data?.message || "Error registrando la conformidad.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="st-scope st-form space-y-4">
      <FormSection icon={FiUserCheck} title="F.ST-12 · Conformidad final" description="Resultado del cliente y acciones que quedan antes de emitir el certificado.">
        <div className="space-y-4">
          <Segmented
            value={conformant}
            onChange={setConformant}
            options={[
              { value: true, label: "Conforme", Icon: FiThumbsUp, tone: "success" },
              { value: false, label: "No conforme", Icon: FiThumbsDown, tone: "danger" },
            ]}
          />
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <Field label="Cliente"><input value={form.client_name} onChange={set("client_name")} /></Field>
            <Field label="Equipo"><input value={form.equipment_name} onChange={set("equipment_name")} /></Field>
            <Field label="Firma por el cliente" required><input value={form.client_signer_name} onChange={set("client_signer_name")} /></Field>
            <Field label="Cargo de quien firma"><input value={form.signer_role} onChange={set("signer_role")} /></Field>
            <Field label="Observaciones" span><textarea rows={3} value={form.notes} onChange={set("notes")} /></Field>
            <Field label="Acciones pendientes" hint="Una por línea." span><textarea rows={3} value={form.actions} onChange={set("actions")} /></Field>
          </div>
          <div className="flex justify-end">
            <Button leftIcon={FiCheckCircle} onClick={submit} loading={submitting}>Registrar F.ST-12</Button>
          </div>
        </div>
      </FormSection>
      {result?.ok ? <ResultBanner title="Conformidad registrada en el expediente" detail={conformant ? "El entrenamiento puede pasar a certificado." : "Quedan acciones pendientes antes del certificado."} link={driveLink(result.pdfId)} /> : null}
    </div>
  );
};

export default TrainingConformityStepper;
