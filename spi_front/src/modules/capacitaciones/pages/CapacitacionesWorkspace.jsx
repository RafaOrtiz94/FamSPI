import React, { useCallback, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import {
  FiAlertCircle,
  FiBookOpen,
  FiCalendar,
  FiCheckCircle,
  FiChevronRight,
  FiClock,
  FiEdit3,
  FiLayers,
  FiMapPin,
  FiPlus,
  FiRefreshCw,
  FiSearch,
  FiUsers,
  FiVideo,
  FiZap,
} from "react-icons/fi";
import { useTrainings, useTrainingActions } from "../hooks/useTrainings";
import TrainingCreateModal from "../components/TrainingCreateModal";
import { TrainingStatusBadge, TRAINING_MODALITY, TRAINING_TYPE } from "../components/TrainingStatusBadge";
import { useUI } from "../../../core/ui/useUI";
import { useAuth } from "../../../core/auth/AuthContext";
import {
  AnimatedTabs,
  EmptyIllustrated,
  HeroButton,
  KpiTile,
  PageHero,
  fadeUp,
} from "../../../core/ui/components/PageKit";

const EXT_ROLES = new Set(["ing_servicio_ext", "esp_app_ext"]);

const isSigned = (t) => t.signature_workflow_status === "completed" || t.has_manual_signed === true;

// Filtros de los tiles (sobre los estados reales del backend).
const KPI_FILTERS = {
  toSign:   (t) => t.my_signature_pending === true,
  upcoming: (t) => t.status === "scheduled" || t.status === "draft",
  closing:  (t) => ["in_progress", "completed"].includes(t.status) && !isSigned(t),
  signed:   (t) => t.status !== "cancelled" && isSigned(t),
  all:      () => true,
};

function formatDate(d) {
  if (!d) return "Sin fecha";
  return new Date(d).toLocaleDateString("es-EC", { weekday: "short", day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
}

// Fecha local AAAA-MM-DD (scheduled_date llega como fecha o ISO).
const dayKey = (d) => (d ? String(d).slice(0, 10) : "");
const todayKey = () => {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
};

// Hoy → próximas (la más cercana primero) → sin fecha → anteriores (la más reciente primero).
function groupByDate(list) {
  const today = todayKey();
  const byStart = (a, b) => `${dayKey(a.scheduled_date)}${a.scheduled_time_start || ""}`.localeCompare(`${dayKey(b.scheduled_date)}${b.scheduled_time_start || ""}`);
  const groups = [
    { key: "today", title: "Hoy", items: list.filter((t) => dayKey(t.scheduled_date) === today).sort(byStart) },
    { key: "next", title: "Próximas", items: list.filter((t) => dayKey(t.scheduled_date) > today).sort(byStart) },
    { key: "nodate", title: "Sin fecha", items: list.filter((t) => !t.scheduled_date) },
    { key: "past", title: "Anteriores", items: list.filter((t) => t.scheduled_date && dayKey(t.scheduled_date) < today).sort((a, b) => byStart(b, a)) },
  ];
  return groups.filter((g) => g.items.length);
}

function TrainingCard({ t, index, onOpen }) {
  const reduce = useReducedMotion();
  const total = Number(t.total_attendees) || 0;
  const signers = Number(t.total_attended) || total;
  const signed = Number(t.total_signed) || 0;
  const time = String(t.scheduled_time_start || "").slice(0, 5);
  const canJoin = !!t.meet_link && dayKey(t.scheduled_date) === todayKey() && ["scheduled", "in_progress"].includes(t.status);
  return (
    <motion.div
      {...fadeUp(reduce, Math.min(index, 8))}
      whileHover={reduce ? undefined : { y: -2 }}
      className="overflow-hidden rounded-2xl border border-slate-200 bg-white transition-shadow hover:shadow-md hover:shadow-sky-100"
    >
    <button type="button" onClick={onOpen} className="flex w-full items-start gap-3 p-4 text-left">
      <span className={`flex h-11 w-11 flex-none items-center justify-center rounded-xl ${isSigned(t) ? "bg-emerald-50 text-emerald-600" : "bg-sky-50 text-sky-600"}`}>
        {isSigned(t) ? <FiCheckCircle size={19} /> : <FiBookOpen size={19} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-1.5">
          {t.my_signature_pending && (
            <span className="inline-flex items-center gap-1 rounded-full bg-blue-600 px-2.5 py-0.5 text-xs font-semibold text-white">
              <FiZap size={12} aria-hidden="true" /> Te toca firmar
            </span>
          )}
          <TrainingStatusBadge status={t.status} />
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${t.is_owner ? "bg-blue-50 text-blue-700" : "bg-slate-100 text-slate-600"}`}>
            {t.is_owner ? "Organizas" : "Te convocaron"}
          </span>
        </span>
        <span className="mt-1.5 block text-sm font-semibold text-slate-900 sm:text-base">{t.title}</span>
        <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1"><FiCalendar size={12} /> {formatDate(t.scheduled_date)}{time && ` · ${time}`}</span>
          <span className="inline-flex items-center gap-1"><FiMapPin size={12} /> {TRAINING_MODALITY[t.modality] || "Sin modalidad"}</span>
          <span className="inline-flex items-center gap-1"><FiUsers size={12} /> {total} {total === 1 ? "persona" : "personas"}</span>
          <span className="hidden sm:inline">{TRAINING_TYPE[t.type] || ""}{t.area ? ` · ${t.area}` : ""}</span>
        </span>
        {t.requires_famsign && t.signature_workflow_status && signers > 0 && (
          <span className="mt-2.5 block">
            <span className="mb-1 flex justify-between text-xs text-slate-600">
              <span>Firmas</span>
              <span className="font-semibold">{signed} de {signers}</span>
            </span>
            <span className="block h-1.5 overflow-hidden rounded-full bg-slate-100">
              <span className="block h-full rounded-full bg-blue-500" style={{ width: `${Math.min(100, Math.round((signed / signers) * 100))}%` }} />
            </span>
          </span>
        )}
      </span>
      <FiChevronRight size={18} className="mt-3 flex-none text-slate-400" aria-hidden="true" />
    </button>
    {canJoin && (
      <div className="flex justify-end border-t border-slate-100 bg-sky-50/40 px-4 py-2.5">
        <a href={t.meet_link} target="_blank" rel="noopener noreferrer"
          className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 active:scale-[0.97] sm:min-h-[36px] sm:w-auto">
          <FiVideo size={14} /> Unirse por Meet{time ? ` · ${time}` : ""}
        </a>
      </div>
    )}
    </motion.div>
  );
}

export default function CapacitacionesWorkspace() {
  const navigate = useNavigate();
  const { showToast } = useUI?.() ?? {};
  const { user } = useAuth();
  const isExtUser = EXT_ROLES.has(String(user?.role || user?.scope || "").toLowerCase());

  const [showCreate, setShowCreate] = useState(false);
  const [search, setSearch] = useState("");
  const [kpi, setKpi] = useState("all");
  const [scope, setScope] = useState("all");
  const [type, setType] = useState("");

  const { trainings, loading, error, reload } = useTrainings({ limit: 200 });

  const { busy, create } = useTrainingActions(useCallback(() => {
    setShowCreate(false);
    reload();
    showToast?.("Capacitación agendada: se envió la invitación a los participantes", "success");
  }, [reload, showToast]));

  const active = useMemo(() => trainings.filter((t) => t.status !== "cancelled"), [trainings]);
  const counts = useMemo(() => ({
    toSign: active.filter(KPI_FILTERS.toSign).length,
    upcoming: active.filter(KPI_FILTERS.upcoming).length,
    closing: active.filter(KPI_FILTERS.closing).length,
    signed: active.filter(KPI_FILTERS.signed).length,
    all: trainings.length,
  }), [active, trainings]);

  const list = useMemo(() => {
    const q = search.trim().toLowerCase();
    return trainings
      .filter(KPI_FILTERS[kpi])
      .filter((t) => (scope === "mine" ? t.is_owner : scope === "invited" ? !t.is_owner : true))
      .filter((t) => !type || t.type === type)
      .filter((t) => !q || [t.title, t.code, t.area, t.trainer_name].some((v) => String(v || "").toLowerCase().includes(q)));
  }, [trainings, kpi, scope, type, search]);

  const hasFilters = kpi !== "all" || scope !== "all" || type || search.trim();
  const clearFilters = () => { setKpi("all"); setScope("all"); setType(""); setSearch(""); };

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 pb-24">
      <PageHero
        eyebrow="Formación del equipo"
        title="Capacitaciones"
        subtitle="Agenda la capacitación con su tema, objetivo, alcance y agenda; cada participante recibe la invitación, un correo y un aviso en el celular."
        icon={FiBookOpen}
        accents={[FiCalendar, FiUsers, FiCheckCircle]}
        chips={[
          counts.toSign ? { icon: FiZap, label: `${counts.toSign} por firmar` } : null,
          counts.upcoming ? { icon: FiCalendar, label: `${counts.upcoming} por realizar` } : null,
          counts.toSign ? null : counts.closing ? { icon: FiClock, label: `${counts.closing} por cerrar` } : null,
        ]}
        actions={(
          <>
            <HeroButton icon={FiRefreshCw} onClick={reload} disabled={loading}>Actualizar</HeroButton>
            {!isExtUser && (
              <HeroButton icon={FiPlus} primary onClick={() => setShowCreate(true)}>Registrar capacitación</HeroButton>
            )}
          </>
        )}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiTile index={0} icon={FiZap} tone="bg-blue-50 text-blue-600" label="Te toca firmar" value={counts.toSign}
          hint="Actas esperando tu firma" active={kpi === "toSign"} onClick={() => setKpi(kpi === "toSign" ? "all" : "toSign")} />
        <KpiTile index={1} icon={FiCalendar} tone="bg-sky-50 text-sky-600" label="Por realizar" value={counts.upcoming}
          hint="Agendadas o en borrador" active={kpi === "upcoming"} onClick={() => setKpi(kpi === "upcoming" ? "all" : "upcoming")} />
        <KpiTile index={2} icon={FiClock} tone="bg-amber-50 text-amber-600" label="Por cerrar" value={counts.closing}
          hint="Falta acta o firmas" active={kpi === "closing"} onClick={() => setKpi(kpi === "closing" ? "all" : "closing")} />
        <KpiTile index={3} icon={FiCheckCircle} tone="bg-emerald-50 text-emerald-600" label="Firmadas" value={counts.signed}
          hint="Registro completo" active={kpi === "signed"} onClick={() => setKpi(kpi === "signed" ? "all" : "signed")} />
      </div>

      <section className="rounded-3xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-100 px-4 py-4 sm:px-5">
          <AnimatedTabs
            layoutId="trainings-scope-tabs"
            active={scope}
            onChange={setScope}
            tabs={[
              { key: "all", label: "Todas", icon: FiLayers },
              { key: "mine", label: "Organizo", icon: FiEdit3 },
              { key: "invited", label: "Me convocaron", icon: FiUsers },
            ]}
          />
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <FiSearch size={14} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                className="min-h-[40px] w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
                placeholder="Buscar por tema, código, área o instructor…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <select
              aria-label="Tipo de capacitación"
              className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
              value={type}
              onChange={(e) => setType(e.target.value)}
            >
              <option value="">Cualquier tipo</option>
              {Object.entries(TRAINING_TYPE).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </div>
        </div>

        <div className="space-y-3 p-4 sm:p-5">
          {error && (
            <div role="alert" className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
              <FiAlertCircle size={16} className="mt-0.5 flex-none" />
              No pudimos cargar las capacitaciones. Intenta con Actualizar.
            </div>
          )}

          {loading && !trainings.length ? (
            [0, 1, 2].map((i) => <div key={i} className="h-24 animate-pulse rounded-2xl bg-slate-100" />)
          ) : !error && list.length === 0 ? (
            hasFilters ? (
              <EmptyIllustrated
                icon={FiSearch}
                tone="slate"
                title="Nada coincide con los filtros"
                description="Quita los filtros para ver todas las capacitaciones."
                action={<button type="button" onClick={clearFilters} className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Quitar filtros</button>}
              />
            ) : (
              <EmptyIllustrated
                icon={FiBookOpen}
                accents={[FiCalendar, FiUsers]}
                tone="sky"
                title="Todavía no hay capacitaciones"
                description={isExtUser ? "Cuando te convoquen a una capacitación aparecerá aquí." : "Registra la primera con Registrar capacitación."}
              />
            )
          ) : (
            groupByDate(list).map((g) => (
              <div key={g.key} className="space-y-3">
                <p className="flex items-center gap-2 pt-1 text-xs font-semibold uppercase tracking-[0.14em] text-sky-700">
                  {g.title} <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{g.items.length}</span>
                </p>
                {g.items.map((t, i) => (
                  <TrainingCard key={t.id} t={t} index={i} onOpen={() => navigate(`/dashboard/capacitaciones/${t.id}`)} />
                ))}
              </div>
            ))
          )}

          {list.length > 0 && (
            <p className="pt-1 text-xs text-slate-600">
              {list.length} {list.length === 1 ? "capacitación" : "capacitaciones"}
            </p>
          )}
        </div>
      </section>

      <TrainingCreateModal open={showCreate} onClose={() => setShowCreate(false)} onSubmit={create} busy={busy} />
    </div>
  );
}
