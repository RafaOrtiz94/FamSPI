import React from "react";
import { FiAlertTriangle, FiBattery, FiCalendar, FiClock, FiThermometer, FiTool, FiZap } from "react-icons/fi";
import QualityRecordsModule from "../components/QualityRecordsModule";
import { dateLabel } from "../components/QualityModuleWorkspace";

/*
 * CA-01-08 Plan de contingencia de productos refrigerados (V08).
 * Contingencias: alarma de Sitrad fuera de 2,5–7,5 °C, corte de energía o falla de comunicación.
 *   Actuar en máx. 19 min (calificación PQ); si no se recupera, evacuar a R3 o a coolers (máx. 24 h);
 *   el producto vuelve tras 30 min de la cámara en rango.
 * Generador (F.BO-11): prueba de encendido semanal.
 * Preventivas (7.2): mantenimiento, calibración de registradores y PQ cada 3 años.
 */
const TYPE = { descenso: "Bajo 2,5 °C", aumento: "Sobre 7,5 °C", corte_energia: "Corte de energía", falla_sitrad: "Falla de Sitrad" };
const EQUIP = { camara: "Cámara de frío", refrigerador_r3: "Refrigerador R3", registradores: "Registradores", generador: "Generador", otro: "Otro equipo" };
const ACTIVITY = { mantenimiento: "Mantenimiento preventivo", calibracion: "Calibración", pq: "Calificación de desempeño (PQ)" };
const DEST = { refrigerador_r3: "evacuado a R3", coolers: "evacuado a coolers" };
const MAX_RESPONSE = 19;
const today = () => new Date().toLocaleDateString("en-CA"); // AAAA-MM-DD local
const daysSince = (iso) => Math.floor((new Date(`${today()}T00:00:00`) - new Date(`${iso}T00:00:00`)) / 86400000);
const lastTest = (list) => (list || []).map((r) => r.fecha).filter(Boolean).sort().pop();
const slow = (r) => Number(r.minutos_respuesta) > MAX_RESPONSE;
const late = (r) => r.status === "programada" && r.fecha_programada < today();

const presentation = {
  eyebrow: "CA-01-08 · Calidad",
  title: "Contingencia de productos refrigerados",
  subtitle: "Alarmas de la cámara de frío, evacuación del producto y su regreso, la prueba semanal del generador y los mantenimientos, calibraciones y calificaciones.",
  icon: FiThermometer,
  accents: [FiZap, FiBattery, FiTool],
  chips: (d) => {
    const coolers = (d.evento || []).filter((r) => r.status === "evacuado" && r.destino === "coolers").length;
    const last = lastTest(d.generador);
    return [
      coolers ? { icon: FiAlertTriangle, label: "Producto en coolers: máximo 24 h" } : null,
      !last || daysSince(last) > 7 ? { icon: FiBattery, label: last ? `Generador sin probar hace ${daysSince(last)} días` : "Generador sin pruebas registradas" } : null,
    ];
  },
  indicators: (d) => {
    const ev = d.evento || [];
    const last = lastTest(d.generador);
    const year = today().slice(0, 4);
    return [
      { label: "Contingencias abiertas", value: ev.filter((r) => r.status !== "cerrada").length, hint: `${ev.filter((r) => String(r.fecha).startsWith(year)).length} en el año`, icon: FiThermometer, tone: "bg-rose-50 text-rose-600", lane: "evento" },
      { label: "Respuesta lenta", value: ev.filter(slow).length, hint: `Más de ${MAX_RESPONSE} min en actuar`, icon: FiClock, tone: "bg-amber-50 text-amber-600", lane: "evento" },
      { label: "Última prueba del generador", value: last ? (daysSince(last) === 0 ? "Hoy" : `Hace ${daysSince(last)} d`) : "—", hint: "Se prueba cada semana", icon: FiBattery, tone: !last || daysSince(last) > 7 ? "bg-amber-50 text-amber-600" : "bg-emerald-50 text-emerald-600", lane: "generador" },
      { label: "Preventivas vencidas", value: (d.preventiva || []).filter(late).length, hint: "Pasó la fecha programada", icon: FiCalendar, tone: "bg-indigo-50 text-indigo-600", lane: "preventiva" },
    ];
  },
  kinds: {
    evento: {
      icon: FiThermometer,
      description: "Cada alarma: cuándo, qué se hizo y cómo quedó el producto",
      empty: "No hay contingencias registradas",
      formIntro: "Actúa apenas suene la alarma: en horas laborables ve a la bodega con el responsable de bodega; fuera de oficina sigue la cadena de llamadas (máximo 10 min para llegar). Si la temperatura no se sostiene, evacua a R3.",
      row: (r) => ({
        title: `${TYPE[r.tipo] || r.tipo} · ${EQUIP[r.equipo] || r.equipo}`,
        detail: [`${dateLabel(r.fecha)} ${r.hora || ""}`.trim(), r.horario === "fuera" ? "Fuera de oficina" : "Horas laborables", r.responsable].filter(Boolean).join(" · "),
        note: r.descripcion,
        link: r.evidencia_url,
        tags: [
          r.temperatura !== undefined && r.temperatura !== null ? { label: `${String(r.temperatura).replace(".", ",")} °C`, tone: "bg-sky-50 text-sky-700" } : null,
          r.minutos_respuesta !== undefined ? { label: `${r.minutos_respuesta} min en actuar`, tone: slow(r) ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700", alert: slow(r) } : null,
          DEST[r.destino] ? { label: DEST[r.destino], tone: r.destino === "coolers" ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-700", alert: r.destino === "coolers" && r.status === "evacuado" } : null,
          r.generador ? { label: "Generador encendido", tone: "bg-indigo-50 text-indigo-700" } : null,
        ],
      }),
    },
    generador: {
      icon: FiBattery,
      description: "Prueba semanal de encendido (F.BO-11)",
      empty: "No hay pruebas del generador",
      formIntro: "Encendido: Start, conectar el servidor de temperaturas y conmutador en 3. Apagado: esperar el compresor, conmutador en 1, desconectar el servidor y cerrar el combustible.",
      row: (r) => ({
        title: `Prueba del ${dateLabel(r.fecha)}`,
        detail: [r.responsable, r.minutos ? `${r.minutos} min encendido` : ""].filter(Boolean).join(" · "),
        note: r.observaciones,
        tags: [
          { label: r.arranco === "si" ? "Arrancó" : "No arrancó", tone: r.arranco === "si" ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700", alert: r.arranco !== "si" },
          r.combustible === "bajo" ? { label: "Combustible bajo", tone: "bg-amber-50 text-amber-700", alert: true } : null,
        ],
      }),
    },
    preventiva: {
      icon: FiTool,
      description: "Mantenimiento, calibración y calificación de los equipos de frío",
      empty: "No hay actividades programadas",
      formIntro: "Calidad programa los mantenimientos preventivos y las calibraciones; la calificación de desempeño (PQ) se repite cada 3 años e incluye pruebas de falla.",
      row: (r) => ({
        title: `${ACTIVITY[r.actividad] || r.actividad} · ${EQUIP[r.equipo] || r.equipo}`,
        detail: [`Programada para el ${dateLabel(r.fecha_programada)}`, r.proveedor].filter(Boolean).join(" · "),
        link: r.certificado_url,
        tags: [late(r) ? { label: "Vencida", tone: "bg-rose-50 text-rose-700", alert: true } : null],
      }),
    },
  },
};

export default function CA0108Workspace() {
  return <QualityRecordsModule module="CA0108" presentation={presentation} />;
}
