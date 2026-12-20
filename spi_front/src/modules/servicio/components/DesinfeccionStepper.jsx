import React, { useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { FiCamera, FiExternalLink, FiPenTool, FiRefreshCw, FiTrash2, FiUpload } from "react-icons/fi";
import Button from "../../../core/ui/components/Button";
import { generateDisinfectionPDF } from "../../../core/api/servicioApi";
import { useUI } from "../../../core/ui/UIContext";
import FirmaDigital from "./FirmaDigital";
import { StepperFrame, StepperDone } from "../workspace/forms/StepperFrame";
import { Field, StatChip } from "../workspace/forms/FormKit";
import "../design/tokens.css";

// Columnas de la plantilla F.ST-02 V05 por paso (mismo contrato que fst02Template.service.js).
const COLS = { general: "General", electricas: "Eléctricas y ópticas", otras: "Otras partes" };
const PROCEDURE = [
  { step: 1, text: "Colóquese una bata de laboratorio, gafas de seguridad y guantes.", cols: ["electricas"] },
  { step: 2, text: "Seleccione los componentes ópticos, electrónicos o sensibles para tratarlos por separado. No aplique cloro a estas partes.", cols: ["electricas"] },
  { step: 3, text: "Elimine el polvo, salpicaduras o residuos secos.", cols: ["electricas", "otras"] },
  { step: 4, text: "Enjuague todos los ductos hidráulicos antes de desensamblar. Asegúrese de que el líquido no quede en los ductos.", cols: ["general", "otras"] },
  { step: 5, text: "Si es posible, remueva los componentes cortopunzantes. Si deben cambiarse, deposítelos en los guardianes.", cols: ["general", "otras"] },
  { step: 6, text: "Limpie superficies y áreas con un paño sin pelusa humedecido en hipoclorito al 5%. No moje tarjetas con fuentes de tensión.", cols: ["general", "otras"] },
  { step: 7, text: "Elimine de inmediato el cloro con un paño sin pelusa humedecido en agua y luego seque con un paño seco.", cols: ["general", "otras"] },
  { step: 8, text: "Asegúrese de que las piezas estén completamente secas antes de enviar o encender el equipo.", cols: ["general", "electricas", "otras"] },
  { step: 9, text: "Traslade el instrumento al área de revisión y reparación.", cols: ["general", "electricas", "otras"] },
  { step: 10, text: "Verifique conexiones y tarjetas eléctricas y electrónicas antes del encendido.", cols: [null] },
  { step: 11, text: "Diligencie el formato de desinfección.", cols: ["general", "electricas", "otras"] },
  { step: 12, text: "Adjunte el certificado de desinfección a los documentos del instrumento.", cols: ["general", "electricas", "otras"] },
];
// Encabezados tal como aparecen en el documento (la etiqueta del Paso 1 se llama _Electricas pero su columna es GENERAL).
const colLabel = (step, col) => (step === 1 ? "General" : col ? COLS[col] : "Eléctricas y ópticas");
const keyOf = (step, col) => (col ? `paso_${step}_${col}` : `paso_${step}`);
const MAX_PHOTOS = 6;

const STEPS = [
  { id: "identification", title: "Identificación", short: "Datos", description: "Equipo, parte y responsable de la desinfección." },
  { id: "prep", title: "Pasos 1 a 3 · Preparación", short: "Pasos 1-3", description: "Protección personal, separación y limpieza en seco.", group: [1, 2, 3] },
  { id: "clean", title: "Pasos 4 a 7 · Limpieza y desinfección", short: "Pasos 4-7", description: "Enjuague, cortopunzantes, hipoclorito y retiro del cloro.", group: [4, 5, 6, 7] },
  { id: "dry", title: "Pasos 8 a 10 · Secado y traslado", short: "Pasos 8-10", description: "Secado total, traslado y verificación eléctrica.", group: [8, 9, 10] },
  { id: "docs", title: "Pasos 11 y 12 · Documentación", short: "Pasos 11-12", description: "Formato y certificado del instrumento.", group: [11, 12] },
  { id: "evidence", title: "Evidencia fotográfica", short: "Fotos", description: `Hasta ${MAX_PHOTOS} fotos, cada una con lo que muestra.` },
  { id: "sign", title: "Certificación y firma", short: "Firma", description: "El documento se genera con tu firma sobre la línea de firma." },
];

const readFile = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve({ name: file.name, type: file.type, data: reader.result, description: "" });
  reader.onerror = reject;
  reader.readAsDataURL(file);
});

const emptyForm = (prefill) => ({
  fecha: new Date().toISOString().slice(0, 10),
  equipo: prefill?.equipment_name || "",
  parte: "",
  serie: prefill?.equipment_serial || "",
  responsable: prefill?.responsable || "",
  cargo_responsable: prefill?.cargo_responsable || "",
  empresa: prefill?.empresa || "Fam Project",
});

/** Casilla grande de una columna del paso. */
const CheckTile = ({ checked, label, onChange }) => (
  <label className="flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium transition-colors" style={{ borderColor: checked ? "var(--st-success)" : "var(--st-border)", background: checked ? "var(--st-success-soft)" : "var(--st-surface)", color: "var(--st-text)" }}>
    <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    {label}
  </label>
);

// workflowContext/prefill llegan por props cuando se abre desde una actividad (modal); si no, de la URL.
const DesinfeccionStepper = ({ workflowContext: workflowContextProp = null, prefill = null, onCompleted = null, hideHeader = false }) => {
  const [searchParams] = useSearchParams();
  const { showToast } = useUI();
  const [form, setForm] = useState(() => emptyForm(prefill));
  const [checks, setChecks] = useState({});
  const [photos, setPhotos] = useState([]);
  const [signature, setSignature] = useState(null);
  const [currentStep, setCurrentStep] = useState(0);
  const [completedSteps, setCompletedSteps] = useState(new Set());
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);
  const fileRef = useRef(null);
  const signatureRef = useRef(null);

  const workflowContext = workflowContextProp || {
    source_type: searchParams.get("source_type") || undefined,
    source_id: searchParams.get("source_id") || undefined,
    request_id: searchParams.get("request_id") || undefined,
  };
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const stepDone = (step) => PROCEDURE.find((p) => p.step === step).cols.some((col) => checks[keyOf(step, col)]);

  /** Qué le falta al paso visible (vacío = puede avanzar). */
  const missingFor = (index) => {
    const meta = STEPS[index];
    if (meta.id === "identification") {
      const labels = { equipo: "equipo", serie: "serie", responsable: "responsable", cargo_responsable: "cargo", empresa: "empresa" };
      return Object.keys(labels).filter((k) => !String(form[k]).trim()).map((k) => labels[k]);
    }
    if (meta.group) return meta.group.filter((s) => !stepDone(s)).map((s) => `paso ${s}`);
    if (meta.id === "evidence") return photos.length ? [] : ["al menos una foto"];
    if (meta.id === "sign") return signature ? [] : ["tu firma"];
    return [];
  };

  const next = () => {
    const missing = missingFor(currentStep);
    if (missing.length) return showToast(`Completa: ${missing.join(", ")}.`, "error");
    setCompletedSteps((prev) => new Set([...prev, currentStep]));
    setCurrentStep((s) => Math.min(s + 1, STEPS.length - 1));
  };

  const addPhotos = async (event) => {
    const files = Array.from(event.target.files || []).filter((f) => f.type.startsWith("image/"));
    event.target.value = "";
    const room = MAX_PHOTOS - photos.length;
    if (files.length > room) showToast(`Solo caben ${MAX_PHOTOS} fotos; se agregaron ${room}.`, "info");
    const loaded = await Promise.all(files.slice(0, room).map(readFile));
    setPhotos((prev) => [...prev, ...loaded]);
  };

  const clearSignature = () => {
    signatureRef.current?.clear?.();
    setSignature(null);
  };

  const submit = async (event) => {
    event?.preventDefault?.();
    const pending = STEPS.map((_, i) => missingFor(i)).flat();
    if (pending.length) return showToast(`Falta: ${pending.join(", ")}.`, "error");
    setSubmitting(true);
    try {
      const response = await generateDisinfectionPDF({ ...form, checks, evidencias: photos, firma: signature }, workflowContext);
      if (!response?.ok) return showToast(response?.message || "No se pudo generar el F.ST-02.", "error");
      setResult(response);
      onCompleted?.(response);
      showToast("F.ST-02 firmado y guardado.", "success");
    } catch (error) {
      showToast(error?.response?.data?.message || "Error al generar el F.ST-02.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const restart = () => {
    setResult(null);
    setForm(emptyForm(prefill));
    setChecks({});
    setPhotos([]);
    setSignature(null);
    setCurrentStep(0);
    setCompletedSteps(new Set());
  };

  if (result) {
    return (
      <StepperDone
        title="F.ST-02 firmado"
        message="El documento de desinfección se generó con tu firma y quedó guardado en Drive."
        actionLabel="Nueva desinfección"
        actionIcon={FiRefreshCw}
        onAction={restart}
      >
        <div className="flex flex-wrap items-center gap-2">
          <StatChip icon={FiPenTool} value="Firmado" tone="success" />
          <StatChip icon={FiCamera} label="Fotos" value={result.imageCount ?? photos.length} tone="info" />
          {result.template_mode === "fallback_pdf" ? <StatChip value="Formato de respaldo (Google no disponible)" tone="warning" /> : null}
        </div>
        <p className="mt-3 text-sm" style={{ color: "var(--st-text-muted)" }}>{form.equipo} · serie {form.serie} · {form.responsable}</p>
        {result.pdfLink ? (
          <a href={result.pdfLink} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold" style={{ color: "var(--st-accent)" }}>
            <FiExternalLink size={14} /> Abrir el F.ST-02 firmado
          </a>
        ) : null}
      </StepperDone>
    );
  }

  const meta = STEPS[currentStep];
  let body = null;
  if (meta.id === "identification") {
    body = (
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Field label="Fecha" required><input type="date" value={form.fecha} onChange={set("fecha")} /></Field>
        <Field label="Equipo" required><input value={form.equipo} onChange={set("equipo")} placeholder="Nombre o identificación del equipo" /></Field>
        <Field label="Parte o repuesto" hint="Si se desinfecta una parte específica."><input value={form.parte} onChange={set("parte")} /></Field>
        <Field label="Serie" required><input value={form.serie} onChange={set("serie")} placeholder="Número de serie del equipo o componente" /></Field>
        <Field label="Responsable" required><input value={form.responsable} onChange={set("responsable")} /></Field>
        <Field label="Cargo del responsable" required hint="Aparece bajo la firma."><input value={form.cargo_responsable} onChange={set("cargo_responsable")} placeholder="Ej.: Ingeniero de servicio técnico" /></Field>
        <Field label="Empresa" required span><input value={form.empresa} onChange={set("empresa")} /></Field>
      </div>
    );
  } else if (meta.group) {
    body = (
      <div className="space-y-3">
        {PROCEDURE.filter((p) => meta.group.includes(p.step)).map((p) => {
          const done = stepDone(p.step);
          return (
            <div key={p.step} className="rounded-2xl border p-4" style={{ borderColor: done ? "var(--st-success)" : "var(--st-border)" }}>
              <p className="text-sm" style={{ color: "var(--st-text)" }}>
                <span className="mr-2 inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold" style={{ background: done ? "var(--st-success)" : "var(--st-accent-soft)", color: done ? "#fff" : "var(--st-accent)" }}>{p.step}</span>
                {p.text}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {p.cols.map((col) => (
                  <CheckTile key={col || "x"} label={colLabel(p.step, col)} checked={Boolean(checks[keyOf(p.step, col)])} onChange={(v) => setChecks((c) => ({ ...c, [keyOf(p.step, col)]: v }))} />
                ))}
              </div>
            </div>
          );
        })}
        <p className="text-xs" style={{ color: "var(--st-text-faint)" }}>Marca las columnas que aplican a este equipo; cada paso necesita al menos una.</p>
      </div>
    );
  } else if (meta.id === "evidence") {
    body = (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={addPhotos} />
          <Button variant="secondary" leftIcon={FiUpload} onClick={() => fileRef.current?.click()} disabled={photos.length >= MAX_PHOTOS}>Agregar fotos</Button>
          <span className="text-sm" style={{ color: "var(--st-text-muted)" }}>{photos.length} de {MAX_PHOTOS}</span>
        </div>
        <AnimatePresence>
          {photos.length ? (
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {photos.map((photo, i) => (
                <motion.li key={`${photo.name}-${i}`} layout initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} className="overflow-hidden rounded-2xl border" style={{ borderColor: "var(--st-border)" }}>
                  <div className="relative">
                    <img src={photo.data} alt={photo.description || `Evidencia ${i + 1}`} className="h-36 w-full object-cover" />
                    <span className="absolute left-2 top-2 rounded-full px-2 py-0.5 text-xs font-bold" style={{ background: "rgba(0,0,0,.6)", color: "#fff" }}>Imagen {i + 1}</span>
                    <button type="button" aria-label={`Quitar imagen ${i + 1}`} onClick={() => setPhotos((prev) => prev.filter((_x, idx) => idx !== i))} className="absolute right-2 top-2 rounded-full p-1.5" style={{ background: "rgba(0,0,0,.6)", color: "#fff" }}><FiTrash2 size={14} /></button>
                  </div>
                  <div className="p-3">
                    <Field label="Descripción del trabajo realizado">
                      <input value={photo.description} onChange={(e) => setPhotos((prev) => prev.map((p, idx) => (idx === i ? { ...p, description: e.target.value } : p)))} />
                    </Field>
                  </div>
                </motion.li>
              ))}
            </ul>
          ) : (
            <p className="rounded-2xl border border-dashed py-8 text-center text-sm" style={{ borderColor: "var(--st-border)", color: "var(--st-text-faint)" }}>Agrega al menos una foto del proceso.</p>
          )}
        </AnimatePresence>
      </div>
    );
  } else if (meta.id === "sign") {
    body = (
      <div className="space-y-4">
        <div className="rounded-2xl p-4 text-sm" style={{ background: "var(--st-accent-soft)", color: "var(--st-accent-strong)" }}>
          <p className="font-semibold">Con la presente certifico que:</p>
          <p className="mt-1">He completado los pasos de desinfección para el instrumento en mención. El instrumento se encuentra libre de fluidos corporales y material contaminante.</p>
        </div>
        <div>
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm font-semibold" style={{ color: "var(--st-text)" }}>Firma de {form.responsable || "el responsable"}</p>
            <button type="button" onClick={clearSignature} className="text-xs font-semibold" style={{ color: "var(--st-accent)" }}>Borrar firma</button>
          </div>
          <div className="overflow-hidden rounded-2xl border" style={{ borderColor: signature ? "var(--st-success)" : "var(--st-border)", background: "#fff" }}>
            <FirmaDigital ref={signatureRef} height={170} onSignatureCapture={setSignature} />
          </div>
          <p className="mt-2 text-xs" style={{ color: "var(--st-text-faint)" }}>
            {signature ? "Firma capturada. Irá sobre la línea de firma, con tu cargo y empresa debajo." : "Firma con el dedo o el mouse dentro del recuadro."}
          </p>
        </div>
      </div>
    );
  }

  return (
    <StepperFrame
      title="Desinfección de instrumentos y partes"
      subtitle="F.ST-02 · V05"
      showTitle={!hideHeader}
      steps={STEPS}
      currentStep={currentStep}
      completedSteps={completedSteps}
      onStepClick={setCurrentStep}
      onPrev={() => setCurrentStep((s) => Math.max(s - 1, 0))}
      onNext={next}
      onSubmit={submit}
      submitting={submitting}
      submitLabel="Firmar y generar F.ST-02"
    >
      {body}
    </StepperFrame>
  );
};

export default DesinfeccionStepper;
