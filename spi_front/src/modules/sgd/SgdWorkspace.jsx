import React, { useCallback, useEffect, useMemo, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { useNavigate } from "react-router-dom";
import { FiBookOpen, FiCheckCircle, FiClock, FiEdit3, FiFileText, FiFolder, FiLayers, FiList, FiPlus, FiRefreshCw, FiSearch, FiShield, FiUploadCloud, FiZap } from "react-icons/fi";
import { AnimatedTabs, EmptyIllustrated, HeroButton, KpiTile, PageHero, fadeUp } from "../../core/ui/components/PageKit";
import { listSgdDocuments, sgdErrorMessage } from "../../core/api/sgdApi";
import SgdMasterList from "./SgdMasterList";
import SgdCompliance from "./SgdCompliance";
import { useAuth } from "../../core/auth/useAuth";
import SgdDocumentModal from "./SgdDocumentModal";
import SgdImportModal from "./SgdImportModal";
import { OPEN, canSeeAll, dueInfo, isQuality, responsibleName, statusOf } from "./sgdKit";

const FILTERS = {
  mine: (d) => d.my_turn || d.my_ack_pending,
  open: (d) => OPEN.has(d.status),
  vigente: (d) => d.status === "vigente",
  all: () => true,
};

export default function SgdWorkspace() {
  const reduce = useReducedMotion();
  const navigate = useNavigate();
  const { user } = useAuth();
  const quality = isQuality(user);
  const seeAll = canSeeAll(user);
  const [docs, setDocs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState(null);
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [tab, setTab] = useState("work");

  const load = useCallback(() => {
    setLoading(true);
    setError("");
    listSgdDocuments()
      .then((rows) => setDocs(Array.isArray(rows) ? rows : []))
      .catch((err) => setError(sgdErrorMessage(err, "No se pudieron cargar los documentos. Intenta con Actualizar.")))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => { load(); }, [load]);

  const counts = useMemo(() => Object.fromEntries(Object.entries(FILTERS).map(([k, fn]) => [k, docs.filter(fn).length])), [docs]);
  const activeFilter = filter || (counts.mine ? "mine" : "all");
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return docs
      .filter(FILTERS[activeFilter])
      .filter((d) => !q || `${d.code} ${d.title} ${d.author_name || ""}`.toLowerCase().includes(q))
      .sort((a, b) => Number(b.my_turn) - Number(a.my_turn) || new Date(a.stage_due_at || 8.64e15) - new Date(b.stage_due_at || 8.64e15));
  }, [docs, activeFilter, query]);

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 pb-24">
      <PageHero
        eyebrow="SGD · Gestión documental"
        title="Documentos del sistema de gestión"
        subtitle="Elabora en Google Docs, revisa, corrige, aprueba y firma en línea. Cada fase tiene su plazo y te avisamos por correo."
        icon={FiFolder}
        accents={[FiFileText, FiCheckCircle]}
        chips={[
          counts.mine ? { icon: FiZap, label: `${counts.mine} te toca${counts.mine === 1 ? "" : "n"}` } : null,
          { icon: FiClock, label: "Revisión 48 h · Corrección 24 h · Aprobación 48 h (laborables)" },
        ]}
        actions={(
          <>
            <HeroButton icon={FiRefreshCw} onClick={load}>Actualizar</HeroButton>
            {quality && <HeroButton icon={FiUploadCloud} onClick={() => setImporting(true)}>Subir existente</HeroButton>}
            <HeroButton icon={FiPlus} primary onClick={() => setCreating(true)}>Nuevo documento</HeroButton>
          </>
        )}
      />

      <AnimatedTabs layoutId="sgd-tabs" active={tab} onChange={setTab} tabs={[
        { key: "work", label: "Mis documentos", icon: FiFileText, count: counts.mine },
        { key: "master", label: "Lista maestra", icon: FiList },
        ...(seeAll ? [{ key: "compliance", label: "Cumplimiento", icon: FiShield }] : []),
      ]} />

      {tab === "master" ? <SgdMasterList /> : tab === "compliance" ? <SgdCompliance /> : (
      <>
      {error && <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiTile index={0} icon={FiZap} tone="bg-blue-50 text-blue-600" label="Te toca" value={counts.mine} active={activeFilter === "mine"} onClick={() => setFilter("mine")} />
        <KpiTile index={1} icon={FiEdit3} tone="bg-amber-50 text-amber-600" label="En curso" value={counts.open} active={activeFilter === "open"} onClick={() => setFilter("open")} />
        <KpiTile index={2} icon={FiCheckCircle} tone="bg-emerald-50 text-emerald-600" label="Vigentes" value={counts.vigente} active={activeFilter === "vigente"} onClick={() => setFilter("vigente")} />
        <KpiTile index={3} icon={FiLayers} tone="bg-sky-50 text-sky-600" label="Todos" value={counts.all} active={activeFilter === "all"} onClick={() => setFilter("all")} />
      </div>

      <div className="rounded-3xl border border-slate-200 bg-white p-4 sm:p-5">
        <label className="relative block">
          <span className="sr-only">Buscar documento</span>
          <FiSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={15} aria-hidden="true" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar por código, título o quien elabora"
            className="min-h-[40px] w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100" />
        </label>

        <div className="mt-4 flex flex-col gap-3">
          {loading && [0, 1, 2].map((i) => <div key={i} className="h-20 animate-pulse rounded-2xl bg-slate-100" />)}
          {!loading && !visible.length && (
            <EmptyIllustrated
              icon={FiFileText}
              accents={[FiFolder]}
              tone="sky"
              title={query || activeFilter !== "all" ? "No hay documentos con este filtro" : "Aún no hay documentos en el SGD"}
              description={query || activeFilter !== "all" ? "Quita la búsqueda o elige «Todos»." : quality ? "Crea uno con «Nuevo documento» o sube los que ya existen con «Subir existente»." : "Crea uno con «Nuevo documento». Los vigentes de toda la empresa están en «Lista maestra»."}
            />
          )}
          {!loading && visible.map((d, i) => {
            const st = statusOf(d.status);
            const due = OPEN.has(d.status) && d.status !== "firmas" ? dueInfo(d.stage_due_at) : null;
            const who = responsibleName(d);
            return (
              <motion.button
                type="button"
                key={d.id}
                {...fadeUp(reduce, Math.min(i, 6))}
                whileHover={reduce ? undefined : { y: -2 }}
                onClick={() => navigate(`/dashboard/sgd/${d.id}`)}
                className={`flex w-full items-start gap-3 rounded-2xl border bg-white p-4 text-left hover:shadow-md hover:shadow-sky-100 ${d.my_turn ? "border-blue-200" : "border-slate-200"}`}
              >
                <span className="flex h-11 w-11 flex-none items-center justify-center rounded-xl bg-indigo-50 text-indigo-600"><FiFileText size={19} aria-hidden="true" /></span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold tracking-wide text-slate-500">{d.code} · V{d.version_number}</span>
                    <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${st.chip}`}>{st.label}</span>
                    {d.my_turn && <span className="inline-flex items-center gap-1 rounded-full bg-blue-600 px-2.5 py-0.5 text-xs font-semibold text-white"><FiZap size={12} aria-hidden="true" /> Te toca</span>}
                    {!d.my_turn && d.my_ack_pending && <span className="inline-flex items-center gap-1 rounded-full bg-blue-600 px-2.5 py-0.5 text-xs font-semibold text-white"><FiBookOpen size={12} aria-hidden="true" /> Por leer</span>}
                  </span>
                  <span className="mt-1 block text-sm font-semibold text-slate-900 sm:text-base">{d.title}</span>
                  <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600">
                    {who && <span>Responsable: {who}</span>}
                    {due && <span className={due.overdue ? "font-semibold text-rose-700" : ""}>{due.text}</span>}
                    {d.status !== "vigente" && d.current_version_number && <span>Vigente: V{d.current_version_number}</span>}
                  </span>
                </span>
              </motion.button>
            );
          })}
        </div>
      </div>

      </>
      )}

      <SgdImportModal open={importing} onClose={() => setImporting(false)} onSaved={(doc) => { setImporting(false); navigate(`/dashboard/sgd/${doc.id}`); }} />
      <SgdDocumentModal open={creating} onClose={() => setCreating(false)} onSaved={(doc) => { setCreating(false); navigate(`/dashboard/sgd/${doc.id}`); }} />
    </div>
  );
}
