import React, { useEffect, useState } from "react";
import axios from "axios";
import { useParams } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import IconIllustration from "../../../core/ui/components/IconIllustration";
import {
  FiAlertTriangle, FiArrowLeft, FiArrowRight, FiBookOpen, FiBriefcase, FiCheck, FiFileText,
  FiHeart, FiLoader, FiMapPin, FiSend, FiUploadCloud, FiUser, FiUsers,
} from "react-icons/fi";

/*
 * Postulacion publica por vacante (/postular/:token). Reemplaza el Google Form:
 * los nombres de campo son los mismos que leia el import de postulantes, asi el
 * postulante entra directo al pipeline de la vacante.
 */
const DEFAULT_PROD_API_ORIGIN = "https://spi-backend-983537733948.us-central1.run.app";
const apiOrigin = () => {
  const raw = process.env.REACT_APP_API_ABSOLUTE_URL || process.env.REACT_APP_API_URL || process.env.REACT_APP_API_BASE_URL || "";
  const value = String(raw).trim().replace(/\/+$/, "");
  return (value || DEFAULT_PROD_API_ORIGIN).replace(/\/api\/v1$/i, "").replace(/\/api$/i, "");
};
const client = axios.create({ baseURL: `${apiOrigin()}/api/v1/applicants/public`, timeout: 120000 });

const MAX_FILE_MB = 5;
const YES_NO = ["Sí", "No"];

// type: text | email | tel | date | number | textarea | select ; req: obligatorio ; when: solo si otro campo = "Sí"
const STEPS = [
  {
    key: "personal", title: "Datos personales", icon: FiUser, hint: "Cuéntanos quién eres.",
    fields: [
      { k: "nombres", l: "Nombres", req: true },
      { k: "apellidos", l: "Apellidos", req: true },
      { k: "email", l: "Correo electrónico", type: "email", req: true },
      { k: "celular", l: "Celular", type: "tel", req: true },
      { k: "cedula", l: "Cédula de ciudadanía", req: true },
      { k: "pasaporte_no", l: "Pasaporte (si aplica)" },
      { k: "nacionalidad", l: "Nacionalidad", req: true },
      { k: "fecha_de_nacimiento", l: "Fecha de nacimiento", type: "date", req: true },
      { k: "lugar_de_nacimiento", l: "Lugar de nacimiento (provincia / ciudad)" },
      { k: "lugar_de_residencia", l: "Lugar de residencia (provincia / ciudad)", req: true },
      { k: "estado_civil", l: "Estado civil", type: "select", options: ["Soltero/a", "Casado/a", "Unión de hecho", "Divorciado/a", "Viudo/a"] },
      { k: "genero", l: "Género", type: "select", options: ["Femenino", "Masculino", "Otro", "Prefiero no decirlo"] },
      { k: "tipo_de_sangre", l: "Tipo de sangre", type: "select", options: ["O+", "O-", "A+", "A-", "B+", "B-", "AB+", "AB-"] },
      { k: "auto_identificacion", l: "Autoidentificación étnica", type: "select", options: ["Mestizo/a", "Indígena", "Afroecuatoriano/a", "Montubio/a", "Blanco/a", "Otro"] },
    ],
  },
  {
    key: "familia", title: "Familia y salud", icon: FiHeart, hint: "Esta información es confidencial y solo la ve Talento Humano.",
    fields: [
      { k: "vive_con", l: "¿Con quién vive?" },
      { k: "personas_que_dependen_de_usted", l: "Personas que dependen de usted", type: "number" },
      { k: "numero_de_hijos", l: "Número de hijos", type: "number" },
      { k: "nombre_conyuge", l: "Nombre del cónyuge (si aplica)" },
      { k: "padece_actualmente_alguna_enfermedad_persistente", l: "¿Padece alguna enfermedad persistente?", type: "select", options: YES_NO },
      { k: "describa_la_enfermedad_persistente", l: "Descríbala", when: "padece_actualmente_alguna_enfermedad_persistente" },
      { k: "padece_o_ha_padecido_alguna_enfermedad_laboral", l: "¿Padece o ha padecido una enfermedad laboral?", type: "select", options: YES_NO },
      { k: "describa_la_enfermedad_laboral", l: "Descríbala", when: "padece_o_ha_padecido_alguna_enfermedad_laboral" },
      { k: "toma_actualmente_alguna_medicacion_de_uso_continuo", l: "¿Toma medicación de uso continuo?", type: "select", options: YES_NO },
      { k: "ha_sido_sometido_a_alguna_cirugia_en_los_ultimos_seis_meses", l: "¿Cirugía en los últimos seis meses?", type: "select", options: YES_NO },
      { k: "tiene_alguna_discapacidad", l: "¿Tiene alguna discapacidad?", type: "select", options: YES_NO },
      { k: "tipo_de_discapacidad", l: "Tipo de discapacidad", when: "tiene_alguna_discapacidad" },
      { k: "porcentaje_de_discapacidad", l: "Porcentaje", type: "number", when: "tiene_alguna_discapacidad" },
      { k: "no_carnet", l: "N.º de carné", when: "tiene_alguna_discapacidad" },
      { k: "tiene_seguro_de_vida_o_salud", l: "¿Tiene seguro de vida o salud?", type: "select", options: YES_NO },
    ],
  },
  {
    key: "formacion", title: "Formación", icon: FiBookOpen, hint: "Tus estudios y capacitaciones más relevantes.",
    fields: [
      { k: "nivel_instruccion", l: "Nivel de instrucción", type: "select", req: true, options: ["Bachillerato", "Tecnología", "Tercer nivel", "Cuarto nivel"] },
      { k: "institucion_educativa_colegio", l: "Colegio" },
      { k: "titulo_recibido_colegio", l: "Título del colegio" },
      { k: "institucion_educativa_universidad", l: "Universidad / instituto" },
      { k: "titulo_recibido_universidad", l: "Título de tercer nivel" },
      { k: "institucion_educativa_cuarto_nivel", l: "Institución de cuarto nivel" },
      { k: "titulo_recibido_cuarto_nivel", l: "Título de cuarto nivel" },
      { k: "tema_capacitacion_1", l: "Capacitación 1: tema" },
      { k: "institucion_capacitacion_1", l: "Capacitación 1: institución" },
      { k: "numero_horas_capacitacion_1", l: "Capacitación 1: horas", type: "number" },
      { k: "tema_capacitacion_2", l: "Capacitación 2: tema" },
      { k: "institucion_capacitacion_2", l: "Capacitación 2: institución" },
      { k: "numero_horas_capacitacion_2", l: "Capacitación 2: horas", type: "number" },
    ],
  },
  {
    key: "experiencia", title: "Experiencia y referencias", icon: FiBriefcase, hint: "Tus dos últimos empleos y personas que te conocen.",
    fields: [
      { k: "nombre_empresa_1", l: "Último empleo: empresa" },
      { k: "cargo_empresa_1", l: "Cargo" },
      { k: "tiempo_empresa_1", l: "Tiempo (años)" },
      { k: "funciones_empresa_1", l: "Funciones principales", type: "textarea" },
      { k: "nombre_empresa_2", l: "Empleo anterior: empresa" },
      { k: "cargo_empresa_2", l: "Cargo" },
      { k: "tiempo_empresa_2", l: "Tiempo (años)" },
      { k: "funciones_empresa_2", l: "Funciones principales", type: "textarea" },
      { k: "nombre_contacto_1", l: "Referencia laboral 1: nombre" },
      { k: "empresa_contacto_1", l: "Empresa" },
      { k: "cargo_contacto_1", l: "Cargo" },
      { k: "celular_contacto_1", l: "Celular", type: "tel" },
      { k: "nombres_persona_1", l: "Referencia personal 1: nombre" },
      { k: "ocupacion_persona_1", l: "Ocupación" },
      { k: "celular_persona_1", l: "Celular", type: "tel" },
      { k: "tiempo_de_conocerlo_persona_1", l: "Años de conocerle" },
    ],
  },
  {
    key: "cierre", title: "Disponibilidad y documentos", icon: FiFileText, hint: "Último paso: adjunta tu hoja de vida.",
    fields: [
      { k: "aspiracion_salarial", l: "Aspiración salarial (USD)", type: "number" },
      { k: "en_cuanto_tiempo_podria_incorporarse", l: "¿En cuánto tiempo podría incorporarse?" },
      { k: "estaria_dispuesto_a_cambiar_de_lugar_de_residencia", l: "¿Cambiaría de residencia?", type: "select", options: YES_NO },
      { k: "aceptaria_viajar_eventualmente_fuera_y_dentro_de_la_ciudad", l: "¿Aceptaría viajar eventualmente?", type: "select", options: YES_NO },
      { k: "posee_movilizacion_propia", l: "¿Tiene movilización propia?", type: "select", options: YES_NO },
      { k: "tiene_licencia_de_manejo", l: "¿Tiene licencia de manejo?", type: "select", options: YES_NO },
      { k: "escoja_tipo_licencia", l: "Tipo de licencia", when: "tiene_licencia_de_manejo" },
      { k: "medio_por_el_que_conocio_de_la_vacante", l: "¿Cómo conoció la vacante?", type: "select", options: ["LinkedIn", "Redes sociales", "Bolsa de empleo", "Referido", "Otro"] },
    ],
  },
];

const inputClass =
  "h-11 w-full rounded-xl border border-fam-control bg-fam-surface px-3 text-sm text-fam-text outline-none transition focus:border-fam-action focus:ring-2 focus:ring-fam-action/20";

const isVisible = (field, values) => !field.when || values[field.when] === "Sí";
const missingRequired = (step, values) =>
  step.fields.filter((f) => f.req && isVisible(f, values) && !String(values[f.k] || "").trim());

const readFile = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

function FileDrop({ label, required, file, onFile }) {
  return (
    <label className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-fam-control bg-fam-subtle px-4 py-6 text-center transition hover:border-fam-action hover:bg-fam-info-bg">
      <FiUploadCloud size={26} className={file ? "text-fam-success" : "text-fam-muted"} />
      <span className="text-sm font-semibold text-fam-text">
        {label} {required && <span className="text-fam-danger">*</span>}
      </span>
      <span className="text-xs text-fam-muted">{file ? file.name : `PDF o Word, máximo ${MAX_FILE_MB} MB`}</span>
      <input
        type="file"
        accept=".pdf,.doc,.docx"
        className="sr-only"
        onChange={(e) => onFile(e.target.files?.[0] || null)}
      />
    </label>
  );
}

export default function ApplicantPublicFormPage() {
  const { token } = useParams();
  const reduce = useReducedMotion();
  const [vacancy, setVacancy] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [stepIndex, setStepIndex] = useState(-1); // -1 = bienvenida
  const [values, setValues] = useState({});
  const [cv, setCv] = useState(null);
  const [letter, setLetter] = useState(null);
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(null);

  useEffect(() => {
    client
      .get(`/${token}`)
      .then((res) => setVacancy(res.data.data))
      .catch((e) => setLoadError(e?.response?.data?.message || "Este enlace no es válido."));
  }, [token]);

  const step = STEPS[stepIndex];
  const isLast = stepIndex === STEPS.length - 1;
  const setValue = (k, v) => setValues((prev) => ({ ...prev, [k]: v }));
  const go = (next) => {
    setError(null);
    setStepIndex(next);
    window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
  };

  const pickFile = (setter) => (file) => {
    if (file && file.size > MAX_FILE_MB * 1024 * 1024) {
      setError(`El archivo supera ${MAX_FILE_MB} MB.`);
      return;
    }
    setError(null);
    setter(file);
  };

  const next = () => {
    const missing = missingRequired(step, values);
    if (missing.length) {
      setError(`Completa: ${missing.map((f) => f.l).join(", ")}.`);
      return;
    }
    if (step.key === "personal" && !/^\S+@\S+\.\S+$/.test(values.email || "")) {
      setError("Revisa el correo electrónico.");
      return;
    }
    go(stepIndex + 1);
  };

  const submit = async () => {
    const missing = missingRequired(step, values);
    if (missing.length) return setError(`Completa: ${missing.map((f) => f.l).join(", ")}.`);
    if (!cv) return setError("Adjunta tu hoja de vida.");
    if (!consent) return setError("Debes aceptar el tratamiento de tus datos personales.");
    setSending(true);
    setError(null);
    try {
      const body = { ...values, acepta_tratamiento_datos: true };
      body.curriculum_vitae_base64 = await readFile(cv);
      body.curriculum_vitae_file_name = cv.name;
      body.curriculum_vitae_mime = cv.type || "application/pdf";
      if (letter) {
        body.carta_de_motivacion_base64 = await readFile(letter);
        body.carta_de_motivacion_file_name = letter.name;
        body.carta_de_motivacion_mime = letter.type || "application/pdf";
      }
      const res = await client.post(`/${token}`, body);
      setDone(res.data.data);
      window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
    } catch (e) {
      setError(e?.response?.data?.message || "No se pudo enviar tu postulación. Intenta nuevamente.");
    } finally {
      setSending(false);
    }
  };

  const shell = (children) => (
    <main className="min-h-dvh bg-gradient-to-b from-fam-info-bg via-fam-canvas to-fam-canvas px-4 py-8 sm:py-12">
      <div className="mx-auto max-w-2xl">{children}</div>
    </main>
  );

  if (loadError) {
    return shell(
      <section className="flex flex-col items-center gap-4 rounded-3xl bg-fam-surface p-8 text-center shadow-sm">
        <FiAlertTriangle size={32} className="text-fam-warning" />
        <p className="text-base font-semibold text-fam-text">{loadError}</p>
        <p className="text-sm text-fam-muted">Pide a Talento Humano un enlace actualizado.</p>
      </section>
    );
  }
  if (!vacancy) {
    return shell(<FiLoader className="mx-auto mt-24 animate-spin text-fam-muted" size={28} />);
  }

  if (done) {
    return shell(
      <motion.section
        initial={reduce ? false : { opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        className="flex flex-col items-center gap-4 rounded-3xl bg-fam-surface p-8 text-center shadow-sm"
      >
        <IconIllustration icon={FiCheck} accents={[FiSend, FiFileText, FiBriefcase]} tone="emerald" size="lg" />
        <h1 className="text-2xl font-semibold text-fam-text">¡Gracias, {done.fullname}!</h1>
        <p className="max-w-md text-sm text-fam-muted">
          Recibimos tu postulación para <strong className="text-fam-text">{vacancy.position_title}</strong>.
          Talento Humano revisará tu perfil y te contactará por correo o teléfono.
        </p>
      </motion.section>
    );
  }

  if (!vacancy.open) {
    return shell(
      <section className="flex flex-col items-center gap-4 rounded-3xl bg-fam-surface p-8 text-center shadow-sm">
        <IconIllustration icon={FiBriefcase} accents={[FiCheck]} tone="slate" size="md" />
        <h1 className="text-xl font-semibold text-fam-text">{vacancy.position_title}</h1>
        <p className="text-sm text-fam-muted">Esta vacante ya no recibe postulaciones. ¡Gracias por tu interés!</p>
      </section>
    );
  }

  if (stepIndex < 0) {
    return shell(
      <motion.section
        initial={reduce ? false : { opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        className="overflow-hidden rounded-3xl bg-fam-surface shadow-sm"
      >
        <div className="flex flex-col items-center gap-3 bg-gradient-to-br from-sky-50 via-white to-indigo-50 px-6 pb-8 pt-10 text-center text-slate-800">
          <IconIllustration icon={FiBriefcase} accents={[FiUser, FiBookOpen, FiFileText]} tone="sky" size="lg" />
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-sky-700">Trabaja con nosotros</p>
          <h1 className="text-2xl font-semibold text-slate-900 sm:text-3xl">{vacancy.position_title}</h1>
          <div className="flex flex-wrap justify-center gap-2 text-xs">
            {vacancy.department_name && (
              <span className="inline-flex items-center gap-1 rounded-full border border-sky-100 bg-white px-3 py-1 text-slate-700"><FiUsers size={12} />{vacancy.department_name}</span>
            )}
            {vacancy.position_type && (
              <span className="inline-flex items-center gap-1 rounded-full border border-sky-100 bg-white px-3 py-1 text-slate-700"><FiBriefcase size={12} />{vacancy.position_type}</span>
            )}
            {vacancy.education_level && (
              <span className="inline-flex items-center gap-1 rounded-full border border-sky-100 bg-white px-3 py-1 text-slate-700"><FiBookOpen size={12} />{vacancy.education_level}</span>
            )}
          </div>
        </div>
        <div className="space-y-5 p-6 sm:p-8">
          {vacancy.main_responsibilities && (
            <div>
              <h2 className="mb-1 text-sm font-semibold text-fam-text">Qué harás</h2>
              <p className="whitespace-pre-line text-sm text-fam-muted">{vacancy.main_responsibilities}</p>
            </div>
          )}
          <ol className="grid gap-2 sm:grid-cols-5">
            {STEPS.map((s, i) => (
              <li key={s.key} className="flex items-center gap-2 rounded-xl bg-fam-subtle px-3 py-2 text-xs text-fam-muted sm:flex-col sm:text-center">
                <s.icon size={16} className="text-fam-action" />
                <span>{i + 1}. {s.title}</span>
              </li>
            ))}
          </ol>
          <p className="flex items-center gap-2 text-xs text-fam-muted"><FiMapPin size={12} />Toma unos 10 minutos. Ten a mano tu hoja de vida en PDF.</p>
          <button
            type="button"
            onClick={() => go(0)}
            className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-fam-action text-sm font-semibold text-fam-on-action transition hover:bg-fam-action-hover active:scale-[0.98]"
          >
            Empezar postulación <FiArrowRight />
          </button>
        </div>
      </motion.section>
    );
  }

  const progress = ((stepIndex + 1) / STEPS.length) * 100;

  return shell(
    <>
      <header className="mb-5 flex items-center gap-4">
        <IconIllustration icon={step.icon} tone="sky" size="sm" className="hidden sm:block" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-semibold uppercase tracking-wider text-fam-muted">{vacancy.position_title}</p>
          <p className="text-sm text-fam-text">Paso {stepIndex + 1} de {STEPS.length}</p>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-fam-subtle" role="progressbar" aria-valuenow={Math.round(progress)} aria-valuemin={0} aria-valuemax={100}>
            <motion.div className="h-full rounded-full bg-fam-action" animate={{ width: `${progress}%` }} transition={{ duration: reduce ? 0 : 0.4 }} />
          </div>
        </div>
      </header>

      <AnimatePresence mode="wait">
        <motion.section
          key={step.key}
          initial={reduce ? false : { opacity: 0, x: 24 }}
          animate={{ opacity: 1, x: 0 }}
          exit={reduce ? undefined : { opacity: 0, x: -24 }}
          transition={{ duration: 0.25 }}
          className="rounded-3xl bg-fam-surface p-5 shadow-sm sm:p-8"
        >
          <div className="mb-5 flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-fam-info-bg text-fam-info"><step.icon size={20} /></span>
            <div>
              <h1 className="text-lg font-semibold text-fam-text">{step.title}</h1>
              <p className="text-xs text-fam-muted">{step.hint}</p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {step.fields.filter((f) => isVisible(f, values)).map((f) => (
              <label key={f.k} className={`flex flex-col gap-1.5 ${f.type === "textarea" ? "sm:col-span-2" : ""}`}>
                <span className="text-xs font-semibold text-fam-text">
                  {f.l} {f.req && <span className="text-fam-danger">*</span>}
                </span>
                {f.type === "select" ? (
                  <select className={inputClass} value={values[f.k] || ""} onChange={(e) => setValue(f.k, e.target.value)}>
                    <option value="">Selecciona…</option>
                    {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                ) : f.type === "textarea" ? (
                  <textarea rows={3} className={`${inputClass} h-auto py-2`} value={values[f.k] || ""} onChange={(e) => setValue(f.k, e.target.value)} />
                ) : (
                  <input
                    type={f.type || "text"}
                    inputMode={f.type === "number" ? "numeric" : undefined}
                    className={inputClass}
                    value={values[f.k] || ""}
                    onChange={(e) => setValue(f.k, e.target.value)}
                  />
                )}
              </label>
            ))}
          </div>

          {isLast && (
            <div className="mt-6 space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <FileDrop label="Hoja de vida" required file={cv} onFile={pickFile(setCv)} />
                <FileDrop label="Carta de motivación" file={letter} onFile={pickFile(setLetter)} />
              </div>
              <label className="flex items-start gap-3 rounded-2xl bg-fam-subtle p-4 text-xs text-fam-muted">
                <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 h-4 w-4" />
                <span>
                  Autorizo a la empresa a tratar mis datos personales, incluidos los de salud, únicamente para este proceso de
                  selección, conforme a la Ley Orgánica de Protección de Datos Personales.
                </span>
              </label>
            </div>
          )}

          <AnimatePresence>
            {error && (
              <motion.p
                initial={reduce ? false : { opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                role="alert"
                className="mt-5 flex items-start gap-2 rounded-xl bg-fam-danger-bg px-3 py-2 text-sm text-fam-danger"
              >
                <FiAlertTriangle className="mt-0.5 shrink-0" />{error}
              </motion.p>
            )}
          </AnimatePresence>

          <div className="mt-6 flex gap-3">
            <button
              type="button"
              onClick={() => go(stepIndex - 1)}
              disabled={sending}
              className="inline-flex h-12 items-center gap-2 rounded-xl border border-fam-border px-4 text-sm font-semibold text-fam-text transition hover:bg-fam-subtle"
            >
              <FiArrowLeft /> Atrás
            </button>
            <button
              type="button"
              onClick={isLast ? submit : next}
              disabled={sending}
              className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-fam-action text-sm font-semibold text-fam-on-action transition hover:bg-fam-action-hover active:scale-[0.98] disabled:opacity-60"
            >
              {sending ? <><FiLoader className="animate-spin" /> Enviando…</> : isLast ? <><FiSend /> Enviar postulación</> : <>Continuar <FiArrowRight /></>}
            </button>
          </div>
        </motion.section>
      </AnimatePresence>

      <ol className="mt-5 flex justify-center gap-2" aria-hidden="true">
        {STEPS.map((s, i) => (
          <li key={s.key} className={`flex h-7 w-7 items-center justify-center rounded-full text-[11px] transition ${i < stepIndex ? "bg-fam-success-bg text-fam-success" : i === stepIndex ? "bg-fam-action text-fam-on-action" : "bg-fam-subtle text-fam-muted"}`}>
            {i < stepIndex ? <FiCheck size={12} /> : i + 1}
          </li>
        ))}
      </ol>
    </>
  );
}
