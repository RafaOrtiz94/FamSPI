import React from "react";
import { FiAlertTriangle, FiCheckSquare, FiDroplet, FiHeart, FiUserCheck, FiUsers } from "react-icons/fi";
import QualityRecordsModule from "../components/QualityRecordsModule";
import { dateLabel } from "../components/QualityModuleWorkspace";

/*
 * CA-01-12 Prácticas de higiene personal (V04).
 * Verificaciones: el Responsable Técnico verifica el cumplimiento (7.1–7.2, 7.5–7.6).
 * Exámenes ocupacionales: una vez al año para todo el personal (7.3).
 * Lesiones y enfermedades: el Responsable Técnico decide la medida (7.4).
 */
const AREA = { bodega: "Bodega", camara: "Cámara de frío", oficina: "Oficina", banos: "Servicios higiénicos" };
const RESULT = { apto: "Apto", apto_restricciones: "Apto con restricciones", no_apto: "No apto" };
const KIND = { respiratoria: "Síntomas respiratorios", herida: "Herida o lesión", cutanea: "Infección cutánea", otra: "Otra" };
const MEASURE = { mascarilla: "Mascarilla", guantes: "Guantes", aposito: "Apósito impermeable", separacion: "Separación temporal", otra: "Otra medida" };
const today = () => new Date().toLocaleDateString("en-CA");
const daysSince = (iso) => Math.floor((new Date(`${today()}T00:00:00`) - new Date(`${iso}T00:00:00`)) / 86400000);
// Último examen de cada persona; vencido si pasó más de un año.
const latestByPerson = (list) => Object.values((list || []).reduce((acc, r) => {
  const key = String(r.persona || "").trim().toLowerCase();
  if (!acc[key] || r.fecha > acc[key].fecha) acc[key] = r;
  return acc;
}, {}));
const expired = (r) => daysSince(r.fecha) > 365;

const presentation = {
  eyebrow: "CA-01-12 · Calidad",
  title: "Higiene personal",
  subtitle: "La verificación de las prácticas de higiene en bodega y oficina, los exámenes ocupacionales anuales y las medidas por lesiones o enfermedades.",
  icon: FiDroplet,
  accents: [FiCheckSquare, FiHeart, FiUsers],
  chips: (d) => {
    const late = latestByPerson(d.examen).filter(expired).length;
    return [late ? { icon: FiAlertTriangle, label: late === 1 ? "1 persona con el examen vencido" : `${late} personas con el examen vencido` } : null];
  },
  indicators: (d) => {
    const month = today().slice(0, 7);
    const people = latestByPerson(d.examen);
    return [
      { label: "Verificaciones del mes", value: (d.verificacion || []).filter((r) => String(r.fecha).startsWith(month)).length, hint: "Bodega, cámara y oficina", icon: FiCheckSquare, tone: "bg-sky-50 text-sky-600", lane: "verificacion" },
      { label: "Por corregir", value: (d.verificacion || []).filter((r) => r.status === "por_corregir").length, hint: "Incumplimientos abiertos", icon: FiAlertTriangle, tone: "bg-amber-50 text-amber-600", lane: "verificacion" },
      { label: "Exámenes al día", value: `${people.filter((r) => !expired(r)).length} de ${people.length}`, hint: "Uno por persona cada año", icon: FiUserCheck, tone: people.some(expired) ? "bg-rose-50 text-rose-600" : "bg-emerald-50 text-emerald-600", lane: "examen" },
      { label: "Medidas vigentes", value: (d.novedad || []).filter((r) => r.status === "activa").length, hint: "Lesiones o enfermedades", icon: FiHeart, tone: "bg-indigo-50 text-indigo-600", lane: "novedad" },
    ];
  },
  kinds: {
    verificacion: {
      icon: FiCheckSquare,
      description: "Mandil, cabello, uñas, joyas, comida en bodega y lavado de manos",
      empty: "No hay verificaciones registradas",
      formIntro: "En bodega: cabello sujeto, uñas cortas, sin joyas ni piercings, mandil limpio y nada de comer, beber o fumar. Si todo cumple, la verificación se cierra sola.",
      row: (r) => ({
        title: `${AREA[r.area] || r.area} · ${dateLabel(r.fecha)}`,
        detail: [r.persona || "Verificación general", r.responsable].filter(Boolean).join(" · "),
        note: r.incumplimientos,
      }),
    },
    examen: {
      icon: FiUserCheck,
      description: "Exámenes médicos ocupacionales y vacunación",
      empty: "No hay exámenes registrados",
      formIntro: "Todo el personal se hace el examen ocupacional una vez al año y cumple el plan de vacunación cuando corresponda.",
      row: (r) => ({
        title: `${r.persona}${r.cargo ? ` · ${r.cargo}` : ""}`,
        detail: [`Examen del ${dateLabel(r.fecha)}`, r.vacunas ? `Vacunas: ${r.vacunas}` : ""].filter(Boolean).join(" · "),
        link: r.certificado_url,
        tags: [
          { label: RESULT[r.resultado] || r.resultado, tone: r.resultado === "apto" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700", alert: r.resultado === "no_apto" },
          expired(r) ? { label: "Vencido", tone: "bg-rose-50 text-rose-700", alert: true } : null,
        ],
      }),
    },
    novedad: {
      icon: FiHeart,
      description: "Medidas por enfermedades o lesiones que pueden contaminar",
      empty: "No hay novedades registradas",
      formIntro: "Quien tenga una enfermedad o lesión que pueda contaminar avisa al Responsable Técnico, que decide la medida. Con heridas abiertas no se toca el producto.",
      row: (r) => ({
        title: `${r.persona} · ${KIND[r.tipo] || r.tipo}`,
        detail: [`Desde el ${dateLabel(r.fecha)}`, r.hasta ? `hasta el ${dateLabel(r.hasta)}` : ""].filter(Boolean).join(" "),
        note: r.observaciones,
        tags: [{ label: MEASURE[r.medida] || r.medida, tone: r.medida === "separacion" ? "bg-rose-50 text-rose-700" : "bg-sky-50 text-sky-700" }],
      }),
    },
  },
};

export default function CA0112Workspace() {
  return <QualityRecordsModule module="CA0112" presentation={presentation} />;
}
