import React from "react";
import { Link } from "react-router-dom";
import { FiAlertTriangle, FiCheckCircle, FiRadio, FiUpload } from "react-icons/fi";

const fmtDateTime = (value) => (value ? new Date(value).toLocaleString("es-EC", { dateStyle: "short", timeStyle: "short" }) : "");
const fmtAge = (minutes) => {
  if (minutes === null || minutes === undefined || minutes < 1) return "hace menos de 1 min";
  if (minutes < 60) return `hace ${minutes} min`;
  return `hace ${Math.floor(minutes / 60)} h ${minutes % 60} min`;
};

/**
 * Vigencia del inventario de producto.
 * - Silver (en vivo): el agente lo sincroniza cada pocos minutos; si deja de hacerlo o envia una foto
 *   sospechosa, se pide el CSV del dia como plan B.
 * - CSV: la foto vale solo para el dia en que se subio.
 * onUpload (boton) o uploadHref (enlace) llevan a la pestana de cargas.
 */
const InventoryFreshnessBanner = ({ status, onUpload, uploadHref, compact = false, readOnly = false }) => {
  if (!status) return null;
  const live = status.source === "oracle_sync";
  const rejected = status.sync?.last_result === "rejected";

  if (!status.stale && !rejected) {
    if (compact) return null;
    return (
      <p className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800">
        {live ? <FiRadio size={14} /> : <FiCheckCircle size={14} />}
        {live
          ? `Inventario en vivo desde Silver · actualizado ${fmtAge(status.age_minutes)}.`
          : `Inventario actualizado hoy (${fmtDateTime(status.uploaded_at)} · ${status.uploaded_by_name || "—"}).`}
      </p>
    );
  }

  let title;
  let detail;
  if (rejected) {
    title = "Silver envió un inventario sospechoso";
    detail = `${status.sync.last_message || ""} Se mantiene la foto del ${fmtDateTime(status.uploaded_at)}; si el cambio es correcto, sube el CSV de hoy.`;
  } else if (live) {
    title = readOnly ? "El inventario en vivo está detenido" : "Sin conexión con Silver";
    detail = `Datos del ${fmtDateTime(status.uploaded_at)}; mientras se restablece la sincronización, sube el CSV de hoy.`;
  } else {
    title = readOnly ? "El inventario no está actualizado hoy" : "Sube el inventario del ERP de hoy";
    detail = status.has_import
      ? `Ultima carga hace ${status.age_days} dia(s): ${fmtDateTime(status.uploaded_at)} por ${status.uploaded_by_name || "—"}. Las existencias pueden no coincidir con la bodega.`
      : "Todavia no se ha cargado el inventario del ERP.";
  }
  const action = "inline-flex min-h-10 items-center gap-2 self-start rounded-xl bg-amber-600 px-4 text-sm font-semibold text-white hover:bg-amber-700 active:scale-[0.97]";
  const canUpload = !readOnly;
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-2 text-sm text-amber-900">
        <FiAlertTriangle className="mt-0.5 shrink-0" size={16} />
        <div>
          <p className="font-semibold">{title}</p>
          <p className="text-xs">{detail}</p>
        </div>
      </div>
      {canUpload && onUpload && (
        <button type="button" onClick={onUpload} className={action}>
          <FiUpload size={14} /> Subir CSV
        </button>
      )}
      {canUpload && !onUpload && uploadHref && (
        <Link to={uploadHref} className={action}>
          <FiUpload size={14} /> Subir CSV
        </Link>
      )}
    </div>
  );
};

export default InventoryFreshnessBanner;
