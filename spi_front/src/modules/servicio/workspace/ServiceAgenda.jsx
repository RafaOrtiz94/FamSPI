import React, { useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { FiChevronLeft, FiChevronRight, FiPlus, FiRefreshCw } from "react-icons/fi";
import { useAuth } from "../../../core/auth/AuthContext";
import { useUI } from "../../../core/ui/UIContext";
import Modal from "../../../core/ui/components/Modal";
import Button from "../../../core/ui/components/Button";
import { createTechnicalActivity } from "../../../core/api/availabilityApi";
import useServiceWorkspace, { isServiceChief, isServiceLead } from "./useServiceWorkspace";
import ActivityModal, { activityFromEvent } from "./ActivityModal";
import { ClearDayIllustration } from "./ServiceIllustrations";
import { ActivityCard, EmptyState, Panel, SectionHeader } from "./WorkspaceUi";
import { CATEGORY_META, TONE_STYLE, addDays, categoryOf, dateKey, formatDayLong, groupByDay, todayKey } from "./activityModel";

const WEEKDAYS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const MONTH_FMT = new Intl.DateTimeFormat("es-EC", { month: "long", year: "numeric" });

const TEAM_COLORS = [
  { color: "#2563EB", soft: "#DBEAFE" }, { color: "#DB2777", soft: "#FCE7F3" },
  { color: "#16A34A", soft: "#DCFCE7" }, { color: "#D97706", soft: "#FEF3C7" },
  { color: "#7C3AED", soft: "#EDE9FE" }, { color: "#0891B2", soft: "#CFFAFE" },
];

const teamColor = (event) => {
  const key = String(event?.ownerId || event?.user_id || event?.user_email || event?.user_name || "unassigned");
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  return TEAM_COLORS[hash % TEAM_COLORS.length];
};

// Cuadrícula de 6 semanas que empieza el lunes anterior (o igual) al día 1 del mes.
const gridStartOf = (month) => {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  return addDays(first, -((first.getDay() + 6) % 7));
};

const inputClass = "mt-1 w-full rounded-xl border px-3 py-2 text-sm outline-none focus:ring-2";
const inputStyle = { borderColor: "var(--st-border)", color: "var(--st-text)", background: "var(--st-surface)" };

/** Modal para bloquear un día o agendar una actividad manual (servicio.cronograma_actividades_tecnicas). */
// Resultado registrado por el técnico: marca visible en el calendario.
const EXECUTION_MARK = {
  realizada: { symbol: "✓", label: "Realizada" },
  no_realizada: { symbol: "!", label: "No realizada" },
  reprogramada: { symbol: "↻", label: "Reprogramada" },
  cancelada: { symbol: "✕", label: "Cancelada" },
};
const executionMark = (event) =>
  event?.reschedule_target
    ? { symbol: "↻", label: "Reprogramada para este día · pendiente de aprobación" }
    : EXECUTION_MARK[String(event?.execution_status || "").toLowerCase()] || null;

const NewActivityModal = ({ open, onClose, onCreated, team, isLead, defaultDate, userId }) => {
  const { showToast } = useUI();
  const [form, setForm] = useState({ activity_date: defaultDate, title: "", notes: "", user_id: "" });
  const [saving, setSaving] = useState(false);
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      await createTechnicalActivity({
        activity_date: form.activity_date,
        title: form.title.trim(),
        notes: form.notes.trim(),
        user_id: isLead && form.user_id ? Number(form.user_id) : userId,
      });
      showToast("Actividad agendada", "success");
      onCreated?.();
      onClose();
    } catch (err) {
      showToast(err?.response?.data?.message || "No se pudo agendar la actividad", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={() => !saving && onClose()} title="Nueva actividad o bloqueo">
      <form onSubmit={submit} className="space-y-3">
        <label className="block text-xs font-medium" style={{ color: "var(--st-text-muted)" }}>
          Fecha
          <input type="date" required value={form.activity_date} onChange={set("activity_date")} className={inputClass} style={inputStyle} />
        </label>
        <label className="block text-xs font-medium" style={{ color: "var(--st-text-muted)" }}>
          Título
          <input required maxLength={120} value={form.title} onChange={set("title")} placeholder="Ej. Vacaciones, visita a cliente, capacitación interna" className={inputClass} style={inputStyle} />
        </label>
        {isLead ? (
          <label className="block text-xs font-medium" style={{ color: "var(--st-text-muted)" }}>
            Técnico
            <select value={form.user_id} onChange={set("user_id")} className={inputClass} style={inputStyle}>
              <option value="">Yo</option>
              {team.map((row) => (
                <option key={row.user_id} value={row.user_id}>{row.fullname || row.name || row.email}</option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="block text-xs font-medium" style={{ color: "var(--st-text-muted)" }}>
          Notas
          <textarea rows={2} value={form.notes} onChange={set("notes")} className={inputClass} style={inputStyle} />
        </label>
        <Button type="submit" loading={saving} disabled={!form.title.trim() || !form.activity_date} className="w-full justify-center">
          Agendar
        </Button>
      </form>
    </Modal>
  );
};

const ServiceAgenda = () => {
  const { user } = useAuth();
  const isLead = isServiceLead(user);
  const canEdit = isServiceChief(user);
  const [scope, setScope] = useState(isLead ? "team" : "mine");
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [hidden, setHidden] = useState(() => new Set());
  const [selectedDay, setSelectedDay] = useState(todayKey());
  const [selected, setSelected] = useState(null);
  const [creating, setCreating] = useState(false);

  const gridStart = useMemo(() => gridStartOf(month), [month]);
  const { feed, team, loading, error, reload } = useServiceWorkspace({ scope, days: 41, from: gridStart });

  const events = useMemo(() => feed.rows.filter((event) => !hidden.has(event.category)), [feed.rows, hidden]);
  const byDay = useMemo(() => Object.fromEntries(groupByDay(events)), [events]);
  const cells = useMemo(() => Array.from({ length: 42 }, (_, i) => addDays(gridStart, i)), [gridStart]);
  const dayEvents = byDay[selectedDay] || [];
  const today = todayKey();

  const toggleCategory = (key) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const shiftMonth = (delta) => setMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() + delta, 1));
  const goToday = () => {
    setMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
    setSelectedDay(today);
  };
  const canActOn = (activity) => isLead || !activity?.ownerId || Number(activity.ownerId) === Number(user?.id);
  const teamLegend = useMemo(() => {
    if (scope !== "team") return [];
    const seen = new Map();
    events.forEach((event) => {
      const name = event.user_name || "Sin asignar";
      if (!seen.has(name)) seen.set(name, teamColor(event));
    });
    return [...seen.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [events, scope]);

  return (
    <div className="st-scope space-y-5">
      <Panel>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em]" style={{ color: "var(--st-accent)" }}>
              {isLead ? "Jefatura · Cronograma" : "Mi agenda"}
            </p>
            <h1 className="mt-1 text-2xl font-semibold" style={{ color: "var(--st-text)" }}>
              {scope === "team" ? "Cronograma del equipo" : "Mis actividades"}
            </h1>
            <p className="mt-1 text-sm" style={{ color: "var(--st-text-muted)" }}>
              Inspecciones, mantenimientos, correctivos, retiros y capacitaciones en un solo calendario. Toca una actividad para atenderla.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isLead ? (
              <div className="flex rounded-full border p-1" style={{ borderColor: "var(--st-border)" }}>
                {[["team", "Equipo"], ["mine", "Mío"]].map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setScope(key)}
                    className="relative rounded-full px-4 py-1.5 text-sm font-semibold"
                    style={{ color: scope === key ? "#fff" : "var(--st-text-muted)" }}
                  >
                    {scope === key ? <motion.span layoutId="agenda-scope" className="absolute inset-0 rounded-full" style={{ background: "var(--st-text)" }} /> : null}
                    <span className="relative">{label}</span>
                  </button>
                ))}
              </div>
            ) : null}
            <Button leftIcon={FiPlus} onClick={() => setCreating(true)}>
              Nueva actividad
            </Button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {Object.entries(CATEGORY_META).map(([key, meta]) => {
            const off = hidden.has(key);
            const tone = TONE_STYLE[meta.tone];
            const Icon = meta.Icon;
            return (
              <button
                key={key}
                type="button"
                aria-pressed={!off}
                onClick={() => toggleCategory(key)}
                className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-opacity"
                style={{ borderColor: off ? "var(--st-border)" : tone.color, background: off ? "transparent" : tone.soft, color: off ? "var(--st-text-faint)" : tone.color, opacity: off ? 0.7 : 1 }}
              >
                <Icon size={12} /> {meta.short}
              </button>
            );
          })}
        </div>
        {teamLegend.length ? (
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-t pt-3" style={{ borderColor: "var(--st-border)" }}>
            <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: "var(--st-text-faint)" }}>Responsable</span>
            {teamLegend.map(([name, tone]) => (
              <span key={name} className="inline-flex items-center gap-1.5 text-xs" style={{ color: "var(--st-text-muted)" }}>
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: tone.color }} />{name}
              </span>
            ))}
          </div>
        ) : null}
      </Panel>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Panel>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold first-letter:uppercase" style={{ color: "var(--st-text)" }}>{MONTH_FMT.format(month)}</h2>
            <div className="flex items-center gap-1">
              <button type="button" aria-label="Mes anterior" onClick={() => shiftMonth(-1)} className="rounded-lg p-2 hover:bg-[var(--st-surface-sunken)]"><FiChevronLeft /></button>
              <button type="button" onClick={goToday} className="rounded-lg px-3 py-1.5 text-sm font-semibold hover:bg-[var(--st-surface-sunken)]" style={{ color: "var(--st-text)" }}>Hoy</button>
              <button type="button" aria-label="Mes siguiente" onClick={() => shiftMonth(1)} className="rounded-lg p-2 hover:bg-[var(--st-surface-sunken)]"><FiChevronRight /></button>
              <button type="button" aria-label="Actualizar" onClick={reload} className="rounded-lg p-2 hover:bg-[var(--st-surface-sunken)]"><FiRefreshCw className={loading ? "animate-spin" : ""} /></button>
            </div>
          </div>
          {error ? <p className="mb-2 text-xs" style={{ color: "var(--st-danger)" }}>{error}</p> : null}

          {/* Escritorio: mes completo */}
          <div className="hidden md:block">
            <div className="grid grid-cols-7 gap-1 pb-1">
              {WEEKDAYS.map((day) => (
                <span key={day} className="text-center text-[11px] font-semibold uppercase" style={{ color: "var(--st-text-faint)" }}>{day}</span>
              ))}
            </div>
            <AnimatePresence mode="wait">
              <motion.div key={dateKey(month)} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="grid grid-cols-7 gap-1">
                {cells.map((date) => {
                  const key = dateKey(date);
                  const list = byDay[key] || [];
                  const outside = date.getMonth() !== month.getMonth();
                  const isSelected = key === selectedDay;
                  return (
                    <div
                      key={key}
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedDay(key)}
                      onKeyDown={(e) => (e.key === "Enter" ? setSelectedDay(key) : null)}
                      className="flex min-h-[96px] cursor-pointer flex-col gap-1 rounded-xl border p-1.5 transition-colors"
                      style={{
                        borderColor: isSelected ? "var(--st-accent)" : "var(--st-border)",
                        background: isSelected ? "var(--st-accent-soft)" : "var(--st-surface)",
                        opacity: outside ? 0.45 : 1,
                      }}
                    >
                      <span
                        className="flex h-6 w-6 items-center justify-center self-end rounded-full text-xs font-semibold"
                        style={key === today ? { background: "var(--st-accent)", color: "#fff" } : { color: "var(--st-text)" }}
                      >
                        {date.getDate()}
                      </span>
                      {list.slice(0, 3).map((event) => {
                        const meta = categoryOf(event);
                        const tone = scope === "team" ? teamColor(event) : TONE_STYLE[meta.tone];
                        const Icon = meta.Icon;
                        const mark = executionMark(event);
                        return (
                          <button
                            key={event.id}
                            type="button"
                            title={`${event.title}${event.user_name ? ` · ${event.user_name}` : ""}${mark ? ` · ${mark.label}` : ""}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelected(activityFromEvent(event));
                            }}
                            className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-left text-[11px] font-medium hover:brightness-95"
                            style={{ background: tone.soft, color: tone.color }}
                          >
                            <Icon size={10} className="shrink-0" />
                            <span className={`truncate ${mark?.symbol === "✕" ? "line-through opacity-70" : ""}`}>{scope === "team" && event.user_name ? event.user_name.split(" ")[0] : meta.short}</span>
                            {mark ? <span className="ml-auto shrink-0 font-bold" aria-label={mark.label}>{mark.symbol}</span> : null}
                          </button>
                        );
                      })}
                      {list.length > 3 ? (
                        <span className="px-1 text-[11px] font-semibold" style={{ color: "var(--st-text-muted)" }}>+{list.length - 3} más</span>
                      ) : null}
                    </div>
                  );
                })}
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Celular: agenda en lista */}
          <div className="space-y-4 md:hidden">
            {groupByDay(events).filter(([key]) => key.slice(0, 7) === dateKey(month).slice(0, 7)).map(([key, list]) => (
              <div key={key}>
                <p className="mb-1.5 text-xs font-semibold first-letter:uppercase" style={{ color: key === today ? "var(--st-accent)" : "var(--st-text-muted)" }}>{formatDayLong(key)}</p>
                <div className="space-y-2">
                  {list.map((event, i) => (
                    <ActivityCard key={event.id} meta={categoryOf(event)} accent={scope === "team" ? teamColor(event) : null} title={event.title} subtitle={[event.user_name, executionMark(event)?.label].filter(Boolean).join(" · ")} index={i} compact onOpen={() => setSelected(activityFromEvent(event))} />
                  ))}
                </div>
              </div>
            ))}
            {!events.length ? <EmptyState illustration={<ClearDayIllustration className="h-20 w-20" />} title="Sin actividades este mes" /> : null}
          </div>
        </Panel>

        <Panel className="hidden md:block">
          <SectionHeader eyebrow="Día seleccionado" title={<span className="first-letter:uppercase">{formatDayLong(selectedDay)}</span>} count={dayEvents.length} />
          {dayEvents.length ? (
            <div className="space-y-2">
                {dayEvents.map((event, i) => (
                <ActivityCard key={event.id} meta={categoryOf(event)} accent={scope === "team" ? teamColor(event) : null} title={event.title} subtitle={[event.user_name || categoryOf(event).short, executionMark(event)?.label].filter(Boolean).join(" · ")} index={i} onOpen={() => setSelected(activityFromEvent(event))} />
              ))}
            </div>
          ) : (
            <EmptyState
              illustration={<ClearDayIllustration className="h-24 w-24" />}
              title="Día libre"
              text="No hay actividades este día."
              action={<Button variant="secondary" leftIcon={FiPlus} onClick={() => setCreating(true)}>Agendar algo</Button>}
            />
          )}
        </Panel>
      </div>

      <ActivityModal open={Boolean(selected)} activity={selected} onClose={() => setSelected(null)} onDone={reload} canAct={canActOn(selected)} canEdit={canEdit} team={team} />
      {creating ? (
        <NewActivityModal
          open
          onClose={() => setCreating(false)}
          onCreated={reload}
          team={team}
          isLead={isLead}
          defaultDate={selectedDay}
          userId={user?.id}
        />
      ) : null}
    </div>
  );
};

export default ServiceAgenda;
