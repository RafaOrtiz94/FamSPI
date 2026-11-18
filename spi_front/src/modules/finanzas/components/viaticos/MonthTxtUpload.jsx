import React, { useRef, useState } from "react";
import { FiCheckCircle, FiUpload } from "react-icons/fi";
import { uploadViaticosMonthTxt } from "../../../../core/api/viaticosApi";
import { useUI } from "../../../../core/ui/UIContext";
import { BTN_PRIMARY, BTN_SECONDARY, Spinner } from "./viaticosShared";

// Un solo TXT de "comprobantes recibidos" del SRI para todo el mes: el backend (ingestMonthTxt) coloca cada
// factura en la salida de su fecha, descarta sola las de dias sin salida e ignora las que ya estaban.
// Reemplaza la carga anterior salida por salida (previsualizar y clasificar fila por fila).
export default function MonthTxtUpload({ compact = false, onIngested }) {
  const { showToast } = useUI();
  const fileRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState(null);

  const onFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setSummary(null);
    setBusy(true);
    try {
      const result = await uploadViaticosMonthTxt(await file.text());
      setSummary(result);
      onIngested?.(result);
    } catch (err) {
      showToast?.(err?.response?.data?.message || "No se pudo leer el TXT", "error");
    } finally {
      setBusy(false);
    }
  };

  const trips = summary ? Object.keys(summary.por_viatico || {}).length : 0;

  return (
    <div className="rounded-xl border border-dashed border-fam-control bg-fam-subtle px-4 py-4">
      <input
        ref={fileRef}
        type="file"
        accept=".txt,text/plain"
        aria-label="Archivo TXT mensual"
        className="hidden"
        onChange={onFile}
      />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-fam-text">{compact ? "¿Falta alguna factura? Sube el TXT del mes" : "Sube el TXT del mes"}</p>
          <p className="mt-0.5 text-xs leading-5 text-fam-muted">
            Descarga en el SRI los <span className="font-semibold">comprobantes recibidos</span> del mes (RUC_Recibidos.txt) y súbelo una sola vez:
            cada factura se coloca sola en la salida de su fecha. Las de días sin salida se descartan y las repetidas se ignoran.
          </p>
        </div>
        <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} className={`${compact ? BTN_SECONDARY : BTN_PRIMARY} shrink-0`}>
          {busy ? <Spinner size={13} /> : <FiUpload size={14} />} {busy ? "Organizando facturas…" : "Subir TXT del mes"}
        </button>
      </div>

      {summary && (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-fam-border pt-3 text-xs" role="status">
          <FiCheckCircle size={14} className="text-fam-success" aria-hidden="true" />
          <span className="rounded-full bg-fam-success-bg px-2 py-0.5 font-semibold text-fam-success">
            {summary.asignadas} en {trips} salida{trips !== 1 ? "s" : ""}
          </span>
          {summary.duplicadas > 0 && <span className="rounded-full bg-fam-surface px-2 py-0.5 text-fam-muted">{summary.duplicadas} ya estaban</span>}
          {summary.descartadas > 0 && <span className="rounded-full bg-fam-surface px-2 py-0.5 text-fam-muted">{summary.descartadas} sin salida (descartadas)</span>}
          {summary.pendientes > 0 && <span className="rounded-full bg-fam-warning-bg px-2 py-0.5 font-semibold text-fam-warning">{summary.pendientes} sin colocar</span>}
          {summary.ignoradas > 0 && <span className="rounded-full bg-fam-surface px-2 py-0.5 text-fam-muted">{summary.ignoradas} no son facturas</span>}
          {summary.pendientes > 0 && (
            <p className="w-full text-[11px] text-fam-muted">
              Las "sin colocar" no entraron a ninguna salida; en la pantalla de viaticos, en "Facturas automaticas", ves el motivo de cada una y eliges la salida o la descartas.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
