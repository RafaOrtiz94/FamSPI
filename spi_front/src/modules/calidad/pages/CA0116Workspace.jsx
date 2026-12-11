import React from "react";
import { FiCheckCircle, FiPackage, FiPercent, FiSearch, FiXCircle } from "react-icons/fi";
import QualityRecordsModule from "../components/QualityRecordsModule";
import { dateLabel } from "../components/QualityModuleWorkspace";

/*
 * CA-01-16 Muestreo y aprobación de la mercadería (V02).
 * Nivel de inspección especial S-4 (ISO 2859-1). Cualquier defecto crítico o mayor rechaza el lote;
 * los menores se aceptan hasta el número de aceptación de AQL 4,0. El dictamen lo calcula el backend.
 */
const S4 = [[15, "A", 2], [25, "B", 3], [90, "C", 5], [150, "D", 8], [500, "E", 13], [1200, "F", 20], [10000, "G", 32], [150000, "H", 50], [500000, "J", 80], [Infinity, "K", 125]];
const sample = (lot) => { const [, letter, n] = S4.find(([max]) => Number(lot) <= max); return { letter, n }; };
const today = () => new Date().toLocaleDateString("en-CA");
const count = (n, one, many) => (Number(n) ? `${n} ${Number(n) === 1 ? one : many}` : "");
const defects = (r) => [
  count(r.criticos, "crítico", "críticos"),
  count(r.mayores, "mayor", "mayores"),
  count(r.menores, "menor", "menores"),
].filter(Boolean).join(", ");

const presentation = {
  eyebrow: "CA-01-16 · Calidad",
  title: "Muestreo y aprobación de la mercadería",
  subtitle: "La revisión de cada lote que ingresa a bodega: cuántas unidades se revisan, qué defectos se encontraron y si se aprueba o se rechaza.",
  icon: FiSearch,
  accents: [FiPackage, FiCheckCircle, FiPercent],
  chips: (d) => {
    const pending = (d.muestreo || []).filter((r) => r.status === "rechazado").length;
    return [pending ? { icon: FiXCircle, label: pending === 1 ? "1 lote rechazado por gestionar" : `${pending} lotes rechazados por gestionar` } : null];
  },
  indicators: (d) => {
    const list = d.muestreo || [];
    const month = list.filter((r) => String(r.fecha).startsWith(today().slice(0, 7)));
    const rejected = list.filter((r) => r.status !== "aprobado").length;
    return [
      { label: "Lotes del mes", value: month.length, hint: `${month.filter((r) => r.status === "aprobado").length} aprobados`, icon: FiPackage, tone: "bg-sky-50 text-sky-600", lane: "muestreo" },
      { label: "Rechazos por gestionar", value: list.filter((r) => r.status === "rechazado").length, hint: "Devolución o reposición", icon: FiXCircle, tone: "bg-rose-50 text-rose-600", lane: "muestreo" },
      { label: "Tasa de rechazo", value: list.length ? `${Math.round((rejected / list.length) * 100)} %` : "—", hint: `${rejected} de ${list.length} lotes`, icon: FiPercent, tone: "bg-amber-50 text-amber-600", lane: "muestreo" },
      { label: "Aprobados en total", value: list.filter((r) => r.status === "aprobado").length, hint: "Pasan a despacho", icon: FiCheckCircle, tone: "bg-emerald-50 text-emerald-600", lane: "muestreo" },
    ];
  },
  kinds: {
    muestreo: {
      icon: FiSearch,
      description: "Muestreo de cada lote al ingresar (nivel S-4)",
      empty: "No hay muestreos registrados",
      formIntro: "Toma las unidades al azar, de distintas posiciones. Con cualquier defecto crítico o mayor el lote se rechaza; los menores se aceptan hasta el límite de AQL 4,0. El sistema decide el resultado con lo que registres.",
      row: (r) => {
        const s = sample(r.tamano_lote || 1);
        return {
          title: `${r.producto} · lote ${r.lote}`,
          detail: [dateLabel(r.fecha), r.proveedor, r.factura, r.responsable].filter(Boolean).join(" · "),
          note: r.observaciones,
          tags: [
            { label: `Muestra ${s.letter}: ${s.n} de ${Number(r.tamano_lote).toLocaleString("es-EC")}`, tone: "bg-sky-50 text-sky-700" },
            defects(r) ? { label: defects(r), tone: r.status === "aprobado" ? "bg-amber-50 text-amber-700" : "bg-rose-50 text-rose-700", alert: r.status === "rechazado" } : { label: "Sin defectos", tone: "bg-emerald-50 text-emerald-700" },
          ],
        };
      },
    },
  },
};

export default function CA0116Workspace() {
  return <QualityRecordsModule module="CA0116" presentation={presentation} />;
}
