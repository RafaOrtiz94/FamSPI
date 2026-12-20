import React from "react";
import { FiActivity, FiAlertTriangle, FiClock, FiRadio, FiShield, FiUsers } from "react-icons/fi";
import QualityRecordsModule from "../components/QualityRecordsModule";
import { dateLabel } from "../components/QualityModuleWorkspace";

/*
 * CA-01-17 Tecnovigilancia (V05).
 * Eventos adversos: el comité (primer filtro) descarta mal uso; si es reportable se notifica al CNTV
 *   en 48 h (amenaza a la salud pública), 10 días (muerte o deterioro grave) o 30 días (otros);
 *   reporte final en máximo 6 meses.
 * Acciones de campo (FSCA): el fabricante emite una FSN y se envía a los clientes.
 * Comité: reunión ordinaria cada mes.
 */
const SEVERITY = { salud_publica: { label: "Salud pública", days: 2 }, grave: { label: "Grave", days: 10 }, reportable: { label: "Reportable", days: 30 }, no_reportable: { label: "No reportable" } };
const MEASURE = { modificacion: "Modificación", etiquetado: "Etiquetado", software: "Software", retiro: "Retiro", otra: "Otra" };
const today = () => new Date().toLocaleDateString("en-CA");
const addDays = (iso, n) => { const d = new Date(`${iso}T00:00:00`); d.setDate(d.getDate() + n); return d.toLocaleDateString("en-CA"); };
const addMonths = (iso, n) => { const d = new Date(`${iso}T00:00:00`); d.setMonth(d.getMonth() + n); return d.toLocaleDateString("en-CA"); };
// Plazo para notificar al CNTV desde la confirmación (o desde que se supo, si aún no se confirma).
const notifyBy = (r) => (r.status === "recibido" && SEVERITY[r.gravedad]?.days ? addDays(r.fecha_confirmacion || r.fecha_conocimiento, SEVERITY[r.gravedad].days) : null);
const overdue = (r) => notifyBy(r) && notifyBy(r) < today();
const finalBy = (r) => (r.status === "notificado" ? addMonths(r.fecha_confirmacion || r.fecha_conocimiento, 6) : null);

const presentation = {
  eyebrow: "CA-01-17 · Calidad",
  title: "Tecnovigilancia",
  subtitle: "Los eventos adversos con dispositivos médicos y reactivos, su notificación al CNTV, las acciones de campo de los fabricantes y las reuniones del comité.",
  icon: FiShield,
  accents: [FiActivity, FiRadio, FiUsers],
  chips: (d) => {
    const late = (d.evento || []).filter(overdue).length;
    const month = today().slice(0, 7);
    const met = (d.reunion || []).some((r) => String(r.fecha).startsWith(month));
    return [
      late ? { icon: FiAlertTriangle, label: late === 1 ? "1 evento pasó el plazo para notificar" : `${late} eventos pasaron el plazo para notificar` } : null,
      met ? null : { icon: FiUsers, label: "Falta la reunión del comité de este mes" },
    ];
  },
  indicators: (d) => {
    const ev = d.evento || [];
    const month = today().slice(0, 7);
    return [
      { label: "Por analizar", value: ev.filter((r) => r.status === "recibido").length, hint: `${ev.filter(overdue).length} fuera de plazo`, icon: FiActivity, tone: "bg-amber-50 text-amber-600", lane: "evento" },
      { label: "Falta reporte final", value: ev.filter((r) => r.status === "notificado").length, hint: "Máximo 6 meses", icon: FiClock, tone: "bg-indigo-50 text-indigo-600", lane: "evento" },
      { label: "Acciones de campo abiertas", value: (d.fsca || []).filter((r) => r.status !== "cerrada").length, hint: "FSN de los fabricantes", icon: FiRadio, tone: "bg-rose-50 text-rose-600", lane: "fsca" },
      { label: "Reunión del mes", value: (d.reunion || []).some((r) => String(r.fecha).startsWith(month)) ? "Hecha" : "Pendiente", hint: "Ordinaria, cada mes", icon: FiUsers, tone: (d.reunion || []).some((r) => String(r.fecha).startsWith(month)) ? "bg-emerald-50 text-emerald-600" : "bg-amber-50 text-amber-600", lane: "reunion" },
    ];
  },
  kinds: {
    evento: {
      icon: FiActivity,
      description: "Reporte de eventos adversos (Anexo 2 y formatos ARCSA)",
      empty: "No hay eventos adversos registrados",
      formIntro: "El comité revisa primero que no sea un mal uso. Si cumple los criterios, el Responsable Técnico lo notifica al CNTV y al titular del registro sanitario dentro del plazo según la gravedad.",
      row: (r) => {
        const by = notifyBy(r);
        const fin = finalBy(r);
        return {
          title: `${r.producto}${r.lote ? ` · lote ${r.lote}` : ""}`,
          detail: [r.reportado_por, `se supo el ${dateLabel(r.fecha_conocimiento)}`, r.registro_sanitario ? `RS ${r.registro_sanitario}` : ""].filter(Boolean).join(" · "),
          note: r.descripcion,
          link: r.reporte_url,
          tags: [
            { label: SEVERITY[r.gravedad]?.label || r.gravedad, tone: ["salud_publica", "grave"].includes(r.gravedad) ? "bg-rose-50 text-rose-700" : "bg-slate-100 text-slate-700" },
            by ? { label: overdue(r) ? `Debió notificarse el ${dateLabel(by)}` : `Notificar hasta el ${dateLabel(by)}`, tone: overdue(r) ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-700", alert: overdue(r) } : null,
            fin ? { label: `Reporte final hasta el ${dateLabel(fin)}`, tone: fin < today() ? "bg-rose-50 text-rose-700" : "bg-indigo-50 text-indigo-700", alert: fin < today() } : null,
          ],
        };
      },
    },
    fsca: {
      icon: FiRadio,
      description: "Acciones correctivas de seguridad de campo y sus FSN",
      empty: "No hay acciones de campo registradas",
      formIntro: "Cuando el fabricante emite una acción de campo, envía la nota de seguridad (FSN) en castellano a cada cliente con el dispositivo y comunica la FSCA a tecno.vigilancia@controlsanitario.gob.ec.",
      row: (r) => ({
        title: `${r.producto} · ${r.fabricante}`,
        detail: [dateLabel(r.fecha), r.referencia, r.lotes].filter(Boolean).join(" · "),
        note: r.descripcion,
        link: r.fsn_url,
        tags: [MEASURE[r.medida] ? { label: MEASURE[r.medida], tone: "bg-indigo-50 text-indigo-700" } : null],
      }),
    },
    reunion: {
      icon: FiUsers,
      description: "Reuniones ordinarias y extraordinarias del comité",
      empty: "No hay reuniones registradas",
      formIntro: "Preside el Responsable Técnico; participan los licenciados en laboratorio clínico y los asesores comerciales como vocales.",
      row: (r) => ({
        title: `Reunión ${r.tipo === "extraordinaria" ? "extraordinaria" : "ordinaria"} · ${dateLabel(r.fecha)}`,
        detail: r.asistentes,
        note: r.temas,
        link: r.acta_url,
      }),
    },
  },
};

export default function CA0117Workspace() {
  return <QualityRecordsModule module="CA0117" presentation={presentation} />;
}
