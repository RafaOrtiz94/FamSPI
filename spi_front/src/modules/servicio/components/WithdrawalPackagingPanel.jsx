import React, { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { FiCamera, FiPackage, FiPlus, FiSave, FiTrash2 } from "react-icons/fi";
import Button from "../../../core/ui/components/Button";
import { Field, FormSection, StatChip } from "../workspace/forms/FormKit";

const readAsDataUrl = (files = []) =>
  Promise.all(Array.from(files || []).map((file) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name: file.name, type: file.type, data: reader.result });
    reader.onerror = reject;
    reader.readAsDataURL(file);
  })));

const emptyDraft = { package_label: "", package_type: "", package_weight_kg: "", package_dimensions: "", items_summary: "", evidence_files: [] };
const toDraft = (packages = []) => (Array.isArray(packages) ? packages : []).map((pkg, i) => ({
  package_label: pkg.package_label || pkg.label || `BULTO-${i + 1}`,
  package_type: pkg.package_type || "",
  package_weight_kg: pkg.package_weight_kg ?? "",
  package_dimensions: pkg.package_dimensions || "",
  items_summary: Array.isArray(pkg.items_summary) ? pkg.items_summary.join("\n") : "",
  evidence: Array.isArray(pkg.evidence) ? pkg.evidence : [],
  evidence_files: [],
}));
const evidenceCount = (pkg) => (pkg.evidence?.length || 0) + (pkg.evidence_files?.length || 0);

/** Embalaje del retiro: cada bulto con etiqueta, peso, contenido y fotos. */
const WithdrawalPackagingPanel = ({ workflow = null, onSave, busy = false }) => {
  const packaging = workflow?.workflow_state?.packaging;
  const [draft, setDraft] = useState(emptyDraft);
  const [packages, setPackages] = useState([]);
  const [notes, setNotes] = useState("");
  const [fileKey, setFileKey] = useState(0);

  useEffect(() => {
    setPackages(toDraft(packaging?.packages));
    setNotes(packaging?.notes || "");
  }, [workflow?.id, packaging]);

  const totalEvidence = useMemo(() => packages.reduce((sum, p) => sum + evidenceCount(p), 0), [packages]);
  const set = (k) => (e) => setDraft((d) => ({ ...d, [k]: e.target.value }));

  const add = () => {
    const label = draft.package_label.trim();
    if (!label) return;
    setPackages((prev) => [...prev, { ...draft, package_label: label }]);
    setDraft(emptyDraft);
    setFileKey((k) => k + 1);
  };

  const save = () => onSave?.({
    packages: packages.map((p) => ({
      package_label: p.package_label,
      package_type: p.package_type || null,
      package_weight_kg: p.package_weight_kg !== "" ? Number(p.package_weight_kg) : null,
      package_dimensions: p.package_dimensions || null,
      items_summary: String(p.items_summary || "").split("\n").map((l) => l.trim()).filter(Boolean),
      evidence: p.evidence || [],
      evidence_files: p.evidence_files || [],
    })),
    notes: notes || null,
  });

  return (
    <FormSection
      icon={FiPackage}
      tone="info"
      title="Embalaje y bultos"
      description="Registra cada bulto con su etiqueta y fotos antes de que salga."
      action={<div className="flex flex-wrap gap-1.5"><StatChip icon={FiPackage} label="Bultos" value={packages.length} tone="info" /><StatChip icon={FiCamera} label="Fotos" value={totalEvidence} tone={totalEvidence ? "success" : "neutral"} /></div>}
    >
      <div className="st-form space-y-4">
        <AnimatePresence initial={false}>
          {packages.length ? (
            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {packages.map((p, i) => (
                <motion.li key={`${p.package_label}-${i}`} layout initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} className="flex items-start gap-3 rounded-xl border p-3" style={{ borderColor: "var(--st-border)", background: "var(--st-surface-sunken)" }}>
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg" style={{ background: "var(--st-info-soft)", color: "var(--st-info)" }}><FiPackage size={18} /></span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold" style={{ color: "var(--st-text)" }}>{p.package_label}</p>
                    <p className="text-xs" style={{ color: "var(--st-text-muted)" }}>
                      {[p.package_type, p.package_weight_kg !== "" ? `${p.package_weight_kg} kg` : null, p.package_dimensions].filter(Boolean).join(" · ") || "Sin detalle"}
                    </p>
                    <p className="mt-0.5 inline-flex items-center gap-1 text-xs" style={{ color: "var(--st-text-faint)" }}><FiCamera size={11} /> {evidenceCount(p)} foto(s)</p>
                  </div>
                  <button type="button" aria-label={`Quitar ${p.package_label}`} onClick={() => setPackages((prev) => prev.filter((_x, idx) => idx !== i))} className="rounded-lg p-1.5" style={{ color: "var(--st-danger)" }}><FiTrash2 size={15} /></button>
                </motion.li>
              ))}
            </ul>
          ) : (
            <p className="rounded-xl border border-dashed py-5 text-center text-sm" style={{ borderColor: "var(--st-border)", color: "var(--st-text-faint)" }}>Aún no hay bultos registrados.</p>
          )}
        </AnimatePresence>

        <div className="rounded-xl border p-3" style={{ borderColor: "var(--st-border)" }}>
          <p className="mb-3 text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--st-text-faint)" }}>Nuevo bulto</p>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <Field label="Etiqueta del bulto" required><input value={draft.package_label} onChange={set("package_label")} placeholder="BULTO-1" /></Field>
            <Field label="Tipo de empaque"><input value={draft.package_type} onChange={set("package_type")} /></Field>
            <Field label="Peso (kg)"><input type="number" min="0" step="0.01" value={draft.package_weight_kg} onChange={set("package_weight_kg")} /></Field>
            <Field label="Medidas"><input value={draft.package_dimensions} onChange={set("package_dimensions")} placeholder="60 × 40 × 40 cm" /></Field>
            <Field label="Contenido" hint="Un ítem por línea." span><textarea rows={2} value={draft.items_summary} onChange={set("items_summary")} /></Field>
            <Field label="Fotos del bulto" span>
              <input key={fileKey} type="file" accept="image/*" multiple onChange={async (e) => { const files = await readAsDataUrl(e.target.files); setDraft((d) => ({ ...d, evidence_files: files })); }} />
            </Field>
          </div>
          <div className="mt-3 flex justify-end"><Button size="sm" variant="secondary" leftIcon={FiPlus} disabled={!draft.package_label.trim()} onClick={add}>Agregar bulto</Button></div>
        </div>

        <Field label="Notas de embalaje"><textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <div className="flex justify-end"><Button leftIcon={FiSave} loading={busy} onClick={save}>Guardar embalaje</Button></div>
      </div>
    </FormSection>
  );
};

export default WithdrawalPackagingPanel;
