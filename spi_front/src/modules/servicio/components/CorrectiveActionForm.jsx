import React, { useState } from "react";
import { FiCheck, FiEdit3, FiX } from "react-icons/fi";
import Button from "../../../core/ui/components/Button";
import { Field } from "../workspace/forms/FormKit";

// Formulario en línea de cada acción del caso (diagnóstico, clasificación, cierre…).
// `fields` describe la acción activa; `when` oculta campos según lo ya capturado.
const CONTROL = {
  text: (f, v, set) => <input value={v || ""} onChange={(e) => set(e.target.value)} placeholder={f.placeholder} />,
  textarea: (f, v, set) => <textarea rows={f.rows || 3} value={v || ""} onChange={(e) => set(e.target.value)} placeholder={f.placeholder} />,
  datetime: (f, v, set) => <input type="datetime-local" value={v || ""} onChange={(e) => set(e.target.value)} />,
  number: (f, v, set) => <input type="number" value={v || ""} onChange={(e) => set(e.target.value)} placeholder={f.placeholder} />,
};

const CorrectiveActionForm = ({ title, fields = [], staticValues = {}, busy, onCancel, onSubmit }) => {
  const [values, setValues] = useState({});
  const visible = fields.filter((f) => !f.when || f.when(values));
  const missing = visible.some((f) => f.required && !String(values[f.key] || "").trim());

  const submit = (e) => {
    e.preventDefault();
    if (missing) return;
    const payload = { ...staticValues };
    visible.forEach((f) => {
      const raw = values[f.key];
      if (raw !== undefined && raw !== "") payload[f.key] = f.type === "number" ? Number(raw) : raw;
    });
    onSubmit(payload);
  };

  return (
    <form onSubmit={submit} className="st-form mt-1 rounded-2xl border p-4" style={{ borderColor: "var(--st-accent)", background: "var(--st-accent-soft)" }}>
      <p className="mb-3 flex items-center gap-2 text-sm font-semibold" style={{ color: "var(--st-accent-strong)" }}>
        <FiEdit3 size={14} /> {title}
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {visible.map((f) => (
          <Field key={f.key} label={f.label} required={f.required} span={f.wide}>
            {(CONTROL[f.type] || CONTROL.text)(f, values[f.key], (v) => setValues((prev) => ({ ...prev, [f.key]: v })))}
          </Field>
        ))}
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Button size="sm" variant="secondary" leftIcon={FiX} onClick={onCancel}>Cancelar</Button>
        <Button size="sm" type="submit" leftIcon={FiCheck} loading={busy} disabled={missing}>Confirmar</Button>
      </div>
    </form>
  );
};

export default CorrectiveActionForm;
