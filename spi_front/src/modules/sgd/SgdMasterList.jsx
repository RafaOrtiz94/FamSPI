import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { FiDownload, FiExternalLink, FiFileText, FiList, FiSearch } from "react-icons/fi";
import { AnimatedTabs, EmptyIllustrated, SectionCard } from "../../core/ui/components/PageKit";
import { downloadSgdMasterListXlsx, getSgdMasterList, openSgdSignedPdf, sgdErrorMessage } from "../../core/api/sgdApi";
import { AREAS, DOC_TYPES, REVIEW_CHIP, formatDate, reviewInfo } from "./sgdKit";

const TYPES = [
  { key: "all", label: "Todos" },
  { key: "procedimiento", label: "Procedimientos (F.CA-06)" },
  { key: "registro", label: "Registros (F.CA-07)" },
  { key: "externo", label: "Externos" },
];
const areaLabel = (code) => AREAS.find((a) => a.value === code)?.label || code;
const typeLabel = (v) => DOC_TYPES.find((t) => t.value === v)?.label || v;

export default function SgdMasterList() {
  const [type, setType] = useState("all");
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [area, setArea] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await getSgdMasterList(type === "all" ? undefined : type);
      setRows(Array.isArray(data) ? data : data?.items || []);
    } catch (err) {
      setError(sgdErrorMessage(err, "No se pudo cargar la lista maestra. Intenta de nuevo."));
    } finally {
      setLoading(false);
    }
  }, [type]);

  useEffect(() => { load(); }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => (!area || r.area_code === area)
      && (!q || `${r.code} ${r.title} ${r.area_code} ${r.external_issuer || ""}`.toLowerCase().includes(q)));
  }, [rows, query, area]);
  const groups = useMemo(() => {
    const map = new Map();
    filtered.forEach((r) => map.set(r.area_code, [...(map.get(r.area_code) || []), r]));
    return [...map.entries()];
  }, [filtered]);
  const areasPresent = useMemo(() => [...new Set(rows.map((r) => r.area_code))], [rows]);

  const run = async (fn) => {
    setBusy(true);
    setError("");
    try { await fn(); } catch (err) { setError(sgdErrorMessage(err, "No se pudo descargar. Intenta de nuevo.")); } finally { setBusy(false); }
  };

  return (
    <SectionCard
      index={1}
      icon={FiList}
      tone="bg-sky-50 text-sky-600"
      title="Lista maestra de documentos vigentes"
      subtitle="Versión vigente de cada documento, desde cuándo rige y cuántos confirmaron su lectura."
      actions={(
        <button type="button" disabled={busy || loading || !rows.length} onClick={() => run(() => downloadSgdMasterListXlsx(type === "all" ? undefined : type))}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 sm:min-h-[36px]">
          <FiDownload size={15} aria-hidden="true" /> Descargar Excel
        </button>
      )}
    >
      <div className="flex flex-col gap-3 p-4 sm:p-5">
        <AnimatedTabs layoutId="sgd-master-tabs" tabs={TYPES} active={type} onChange={setType} />
        <div className="grid gap-2 sm:grid-cols-[1fr_220px]">
        <label className="relative block">
          <span className="sr-only">Buscar en la lista maestra</span>
          <FiSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={15} aria-hidden="true" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar por código, título o área"
            className="min-h-[40px] w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100" />
        </label>
        <label className="block">
          <span className="sr-only">Filtrar por área</span>
          <select value={area} onChange={(e) => setArea(e.target.value)}
            className="min-h-[40px] w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100">
            <option value="">Todas las áreas</option>
            {areasPresent.map((a) => <option key={a} value={a}>{areaLabel(a)}</option>)}
          </select>
        </label>
        </div>
        {error && <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}
        {loading ? (
          <div className="flex flex-col gap-2">{[0, 1, 2].map((i) => <div key={i} className="h-20 animate-pulse rounded-2xl bg-slate-100" />)}</div>
        ) : !filtered.length ? (
          <EmptyIllustrated icon={FiFileText} tone="sky"
            title={query ? `Nada coincide con «${query}»` : "Aún no hay documentos vigentes"}
            description={query ? "Prueba con otro código o quita la búsqueda." : "Cuando un documento termine sus firmas aparecerá aquí."} />
        ) : (
          <div className="flex flex-col gap-3">
          {groups.map(([code, items]) => (
          <details key={code} open className="group rounded-2xl border border-slate-200 bg-slate-50/50">
            <summary className="flex min-h-[44px] cursor-pointer items-center justify-between gap-2 px-4 text-sm font-semibold text-slate-800">
              {areaLabel(code)}
              <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-slate-600 ring-1 ring-slate-200">{items.length}</span>
            </summary>
          <ul className="flex flex-col gap-2 p-2 sm:p-3">
            {items.map((r) => {
              const pct = r.ack_total ? Math.round((r.ack_done / r.ack_total) * 100) : null;
              const rev = reviewInfo(r.review_due_at);
              return (
                <li key={r.id} className="rounded-2xl border border-slate-200 bg-white p-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="whitespace-nowrap font-mono text-xs font-semibold text-slate-700">{r.code}</span>
                        <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">V{r.version_number}</span>
                        {r.update_in_progress && <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-700">En actualización</span>}
                        {rev && rev.tone !== "emerald" && <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${REVIEW_CHIP[rev.tone]}`}>{rev.label}</span>}
                      </div>
                      <Link to={`/dashboard/sgd/${r.id}`} className="mt-1 block text-sm font-semibold text-slate-900 hover:text-blue-700">{r.title}</Link>
                      <p className="mt-0.5 text-xs text-slate-600">
                        {typeLabel(r.doc_type)}{r.external_issuer ? ` · ${r.external_issuer}${r.external_edition ? ` ${r.external_edition}` : ""}` : ""} · Vigente desde {formatDate(r.effective_at) || "—"}
                        {pct !== null && ` · Lectura ${r.ack_done}/${r.ack_total} (${pct} %)`}
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:flex">
                      <button type="button" disabled={busy} onClick={() => run(() => openSgdSignedPdf(r.version_id))}
                        className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 sm:min-h-[36px]">
                        <FiFileText size={15} aria-hidden="true" /> PDF
                      </button>
                      <Link to={`/dashboard/sgd/${r.id}`}
                        className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 sm:min-h-[36px]">
                        <FiExternalLink size={15} aria-hidden="true" /> Abrir
                      </Link>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
          </details>
          ))}
          </div>
        )}
      </div>
    </SectionCard>
  );
}
