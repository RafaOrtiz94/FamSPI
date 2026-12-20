import React from "react";
import { FiAlertTriangle, FiCalendar, FiDownload, FiMap, FiThermometer, FiWind } from "react-icons/fi";
import QualityRecordsModule from "../components/QualityRecordsModule";
import { dateLabel } from "../components/QualityModuleWorkspace";

/*
 * CA-01-14 Calificación de áreas de ambiente controlado (V04).
 * Mapeos (F.CA-19/20/24): mínimo 9 sensores, 7 días seguidos; recalificación cada 3 años o tras modificar el área.
 * Descarga mensual (7.3.4): en los 5 primeros días hábiles, revisada y firmada por el Responsable Técnico.
 * Desviaciones (F.CA-21): excursiones de más de 30 minutos.
 */
const AREA = { bodega: "Bodega", camara: "Cámara de frío", refrigerador_r3: "Refrigerador R3", oficina: "Oficina" };
const TYPE = { calificacion: "Calificación", recalificacion: "Recalificación", modificacion: "Por modificación" };
const DEV = { temp_alta: "Temperatura alta", temp_baja: "Temperatura baja", hr_alta: "Humedad alta", hr_baja: "Humedad baja" };
const today = () => new Date().toLocaleDateString("en-CA");
const plusYears = (iso, n) => `${Number(iso.slice(0, 4)) + n}${iso.slice(4)}`;
// Vigencia de cada área: la última calificación aprobada + 3 años.
const validity = (list) => Object.keys(AREA).map((area) => {
  const last = (list || []).filter((r) => r.area === area && r.status === "aprobado").map((r) => r.fecha_fin || r.fecha_programada).sort().pop();
  return { area, last, until: last ? plusYears(last, 3) : null };
}).filter((v) => v.last);
const lateMaps = (list) => validity(list).filter((v) => v.until < today());
const late = (r) => r.status === "programado" && r.fecha_programada < today();

const presentation = {
  eyebrow: "CA-01-14 · Calidad",
  title: "Áreas de ambiente controlado",
  subtitle: "El mapeo de temperatura y humedad de cada área, la descarga mensual de los registradores y las desviaciones fuera de rango.",
  icon: FiThermometer,
  accents: [FiMap, FiDownload, FiWind],
  chips: (d) => {
    const expiredAreas = lateMaps(d.mapeo);
    const month = today().slice(0, 7);
    const downloaded = (d.revision || []).some((r) => String(r.fecha).startsWith(month));
    return [
      expiredAreas.length ? { icon: FiAlertTriangle, label: `Calificación vencida: ${expiredAreas.map((v) => AREA[v.area]).join(", ")}` } : null,
      downloaded ? null : { icon: FiDownload, label: "Falta la descarga de este mes" },
    ];
  },
  indicators: (d) => {
    const valid = validity(d.mapeo);
    const month = today().slice(0, 7);
    const downloaded = (d.revision || []).filter((r) => String(r.fecha).startsWith(month));
    return [
      { label: "Áreas calificadas", value: valid.filter((v) => v.until >= today()).length, hint: valid.length ? `Próxima: ${dateLabel(valid.map((v) => v.until).sort()[0])}` : "Sin calificaciones aprobadas", icon: FiMap, tone: lateMaps(d.mapeo).length ? "bg-rose-50 text-rose-600" : "bg-emerald-50 text-emerald-600", lane: "mapeo" },
      { label: "Descargas del mes", value: downloaded.length, hint: `${downloaded.filter((r) => r.status === "descargada").length} sin verificar`, icon: FiDownload, tone: downloaded.length ? "bg-sky-50 text-sky-600" : "bg-amber-50 text-amber-600", lane: "revision" },
      { label: "Desviaciones abiertas", value: (d.desviacion || []).filter((r) => r.status === "abierta").length, hint: "En análisis", icon: FiAlertTriangle, tone: "bg-rose-50 text-rose-600", lane: "desviacion" },
      { label: "Mapeos atrasados", value: (d.mapeo || []).filter(late).length, hint: "Pasó la fecha programada", icon: FiCalendar, tone: "bg-indigo-50 text-indigo-600", lane: "mapeo" },
    ];
  },
  kinds: {
    mapeo: {
      icon: FiMap,
      description: "Calificación y recalificación de cada área (cronograma F.CA-24)",
      empty: "No hay mapeos programados",
      formIntro: "Mínimo 9 sensores (cada esquina arriba y abajo y uno al centro) durante 7 días seguidos, leyendo cada 15 minutos. Al terminar, los monitores fijos van al punto más frío y al más caliente.",
      row: (r) => {
        const until = r.status === "aprobado" ? plusYears(r.fecha_fin || r.fecha_programada, 3) : null;
        return {
          title: `${TYPE[r.tipo] || r.tipo} · ${AREA[r.area] || r.area}`,
          detail: [`Programada para el ${dateLabel(r.fecha_programada)}`, r.proveedor, r.sensores ? `${r.sensores} sensores` : ""].filter(Boolean).join(" · "),
          note: [r.rango, r.punto_frio ? `Frío: ${r.punto_frio}` : "", r.punto_caliente ? `Caliente: ${r.punto_caliente}` : ""].filter(Boolean).join(" · "),
          link: r.reporte_url,
          tags: [
            late(r) ? { label: "Atrasado", tone: "bg-rose-50 text-rose-700", alert: true } : null,
            r.sensores !== undefined && Number(r.sensores) < 9 ? { label: "Menos de 9 sensores", tone: "bg-amber-50 text-amber-700", alert: true } : null,
            until ? { label: `Vigente hasta el ${dateLabel(until)}`, tone: until < today() ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700", alert: until < today() } : null,
          ],
        };
      },
    },
    revision: {
      icon: FiDownload,
      description: "Descarga y revisión mensual de los registradores",
      empty: "No hay descargas registradas",
      formIntro: "Descarga las lecturas en los 5 primeros días hábiles del mes, busca excursiones y compara los promedios con el rango. El Responsable Técnico verifica y firma.",
      row: (r) => ({
        title: `${AREA[r.area] || r.area} · ${dateLabel(r.fecha)}`,
        detail: [r.temp_promedio !== undefined ? `${String(r.temp_promedio).replace(".", ",")} °C` : "", r.hr_promedio !== undefined ? `${r.hr_promedio} % HR` : "", r.responsable].filter(Boolean).join(" · "),
        note: r.observaciones,
        link: r.archivo_url,
        tags: [{ label: Number(r.excursiones) ? `${r.excursiones} excursiones` : "Sin excursiones", tone: Number(r.excursiones) ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700" }],
      }),
    },
    desviacion: {
      icon: FiWind,
      description: "Reporte de desviaciones (F.CA-21)",
      empty: "No hay desviaciones registradas",
      formIntro: "Cuando la temperatura o la humedad salen del rango por más tiempo del permitido, analiza el área de inmediato y responde: hora, alta o baja, duración, si volvió al rango y qué se hizo.",
      row: (r) => ({
        title: `${DEV[r.tipo] || r.tipo} · ${AREA[r.area] || r.area}`,
        detail: [`${dateLabel(r.fecha)} ${r.hora || ""}`.trim(), r.responsable].filter(Boolean).join(" · "),
        note: r.acciones,
        tags: [
          { label: `${r.duracion} min`, tone: Number(r.duracion) > 30 ? "bg-rose-50 text-rose-700" : "bg-slate-100 text-slate-700", alert: Number(r.duracion) > 30 },
          r.regreso === "no" ? { label: "No regresó al rango", tone: "bg-rose-50 text-rose-700", alert: true } : null,
        ],
      }),
    },
  },
};

export default function CA0114Workspace() {
  return <QualityRecordsModule module="CA0114" presentation={presentation} />;
}
