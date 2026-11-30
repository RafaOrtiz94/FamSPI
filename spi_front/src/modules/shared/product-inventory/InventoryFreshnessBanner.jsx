import React from "react";
import { Link } from "react-router-dom";
import { FiAlertTriangle, FiCheckCircle, FiUpload } from "react-icons/fi";

const fmtDateTime = (value) => (value ? new Date(value).toLocaleString("es-EC", { dateStyle: "short", timeStyle: "short" }) : "");

/**
 * Pide la carga diaria del CSV del ERP. La foto vale solo para el dia en que se subio:
 * si no es de hoy, las existencias pueden estar mal y se avisa a quien puede cargarla.
 * onUpload (boton) o uploadHref (enlace) llevan a la pestana de cargas.
 */
const InventoryFreshnessBanner = ({ status, onUpload, uploadHref, compact = false, readOnly = false }) => {
  if (!status) return null;
  if (!status.stale) {
    if (compact) return null;
    return (
      <p className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800">
        <FiCheckCircle size={14} />
        Inventario actualizado hoy ({fmtDateTime(status.uploaded_at)} · {status.uploaded_by_name || "—"}).
      </p>
    );
  }
  const detail = status.has_import
    ? `Ultima carga hace ${status.age_days} dia(s): ${fmtDateTime(status.uploaded_at)} por ${status.uploaded_by_name || "—"}. Las existencias pueden no coincidir con la bodega.`
    : "Todavia no se ha cargado el inventario del ERP.";
  const action = "inline-flex min-h-10 items-center gap-2 self-start rounded-2xl bg-amber-600 px-4 text-sm font-semibold text-white hover:bg-amber-700";
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-2 text-sm text-amber-900">
        <FiAlertTriangle className="mt-0.5 shrink-0" size={16} />
        <div>
          <p className="font-semibold">{readOnly ? "El inventario no está actualizado hoy" : "Sube el inventario del ERP de hoy"}</p>
          <p className="text-xs">{detail}</p>
        </div>
      </div>
      {onUpload && (
        <button type="button" onClick={onUpload} className={action}>
          <FiUpload size={14} /> Subir CSV
        </button>
      )}
      {!onUpload && uploadHref && (
        <Link to={uploadHref} className={action}>
          <FiUpload size={14} /> Subir CSV
        </Link>
      )}
    </div>
  );
};

export default InventoryFreshnessBanner;
