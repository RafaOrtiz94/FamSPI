import React, { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { FiCalendar, FiRefreshCw, FiUsers, FiInbox, FiMapPin, FiCheckCircle } from "react-icons/fi";
import useServiceWorkspace from "./useServiceWorkspace";
import ActivityModal, { activityFromEvent, activityFromQueue } from "./ActivityModal";
import { CoordinationIllustration, ClearDayIllustration } from "./ServiceIllustrations";
import { ActivityCard, EmptyState, LoadingState, Panel, SectionHeader } from "./WorkspaceUi";
import { TONE_STYLE, addDays, categoryOf, dateKey, formatDayLong, isAvailable, queueMetaOf, todayKey } from "./activityModel";

const Metric = ({ icon: Icon, label, value, tone = "neutral", index }) => {
  const style = TONE_STYLE[tone];
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.06 }}
      className="flex items-center gap-3 rounded-[var(--st-radius-md)] border px-4 py-3"
      style={{ borderColor: "var(--st-border)", background: "var(--st-surface)" }}
    >
      <span className="flex h-10 w-10 items-center justify-center rounded-xl" style={{ background: style.soft, color: style.color }}>
        <Icon size={18} />
      </span>
      <div>
        <p className="text-2xl font-semibold leading-none" style={{ color: "var(--st-text)" }}>{value}</p>
        <p className="mt-1 text-xs" style={{ color: "var(--st-text-muted)" }}>{label}</p>
      </div>
    </motion.div>
  );
};

const initials = (name = "") =>
  String(name)
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase() || "?";

/** Carriles: una fila por técnico, una columna por día; cada chip abre la actividad. */
const TeamLanes = ({ lanes, days, onOpen }) => (
  <div className="-mx-1 overflow-x-auto px-1">
    <div className="min-w-[760px]">
      <div className="grid grid-cols-[180px_repeat(7,minmax(0,1fr))] gap-1.5 pb-2">
        <span />
        {days.map((key) => {
          const date = new Date(`${key}T00:00:00`);
          const isToday = key === todayKey();
          return (
            <span key={key} className="text-center text-[11px] font-semibold uppercase" style={{ color: isToday ? "var(--st-accent)" : "var(--st-text-faint)" }}>
              {date.toLocaleDateString("es-EC", { weekday: "short" }).replace(".", "")} {date.getDate()}
            </span>
          );
        })}
      </div>
      <div className="space-y-1.5">
        {lanes.map((lane, row) => (
          <motion.div
            key={lane.id}
            initial={{ opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: row * 0.04 }}
            className="grid grid-cols-[180px_repeat(7,minmax(0,1fr))] gap-1.5"
          >
            <div className="flex min-w-0 items-center gap-2 rounded-xl px-2 py-2" style={{ background: "var(--st-surface-sunken)" }}>
              <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold" style={{ background: "var(--st-surface)", color: "var(--st-text)" }}>
                {initials(lane.name)}
                <span
                  className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2"
                  title={lane.available ? "Disponible" : "No disponible"}
                  style={{ borderColor: "var(--st-surface-sunken)", background: lane.available ? "var(--st-success)" : "var(--st-fog)" }}
                />
              </span>
              <span className="truncate text-xs font-medium" style={{ color: "var(--st-text)" }}>{lane.name}</span>
            </div>
            {days.map((key) => {
              const events = lane.byDay[key] || [];
              return (
                <div key={key} className="min-h-[44px] space-y-1 rounded-xl border p-1" style={{ borderColor: "var(--st-border)", background: key === todayKey() ? "var(--st-accent-soft)" : "transparent" }}>
                  {events.map((event) => {
                    const meta = categoryOf(event);
                    const tone = TONE_STYLE[meta.tone];
                    const Icon = meta.Icon;
                    return (
                      <button
                        key={event.id}
                        type="button"
                        title={event.title}
                        onClick={() => onOpen(event)}
                        className="flex w-full items-center gap-1 rounded-lg px-1.5 py-1 text-left text-[11px] font-medium transition-transform hover:-translate-y-px"
                        style={{ background: tone.soft, color: tone.color }}
                      >
                        <Icon size={11} className="shrink-0" />
                        <span className="truncate">{meta.short}</span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </motion.div>
        ))}
      </div>
    </div>
  </div>
);

const CoordinationCenter = () => {
  const { feed, queue, team, loading, error, reload } = useServiceWorkspace({ scope: "team", days: 7 });
  const [selected, setSelected] = useState(null);

  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => dateKey(addDays(new Date(), i))), []);
  const today = todayKey();

  const lanes = useMemo(() => {
    const map = new Map();
    team.forEach((row) => {
      map.set(String(row.user_id), {
        id: String(row.user_id),
        name: row.fullname || row.name || row.email || "Técnico",
        available: isAvailable(row.status),
        byDay: {},
      });
    });
    feed.rows.forEach((event) => {
      const id = event.user_id ? String(event.user_id) : "sin-asignar";
      if (!map.has(id)) map.set(id, { id, name: event.user_name || "Sin asignar", available: false, byDay: {} });
      const lane = map.get(id);
      (lane.byDay[event.activity_date] = lane.byDay[event.activity_date] || []).push(event);
    });
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, "es"));
  }, [team, feed.rows]);

  const todayCount = feed.rows.filter((e) => e.activity_date === today).length;
  const availableCount = team.filter((row) => isAvailable(row.status)).length;

  if (loading && !feed.rows.length && !queue.length) return <LoadingState label="Reuniendo al equipo…" />;

  return (
    <div className="st-scope space-y-5">
      <Panel className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em]" style={{ color: "var(--st-accent)" }}>Jefatura · Servicio técnico</p>
            <h1 className="mt-1 text-2xl font-semibold sm:text-3xl" style={{ color: "var(--st-text)" }}>Centro de coordinación</h1>
            <p className="mt-1 text-sm first-letter:uppercase" style={{ color: "var(--st-text-muted)" }}>{formatDayLong(today)}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link
                to="/dashboard/servicio-tecnico/cronograma"
                className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold text-white"
                style={{ background: "var(--st-accent)" }}
              >
                <FiCalendar size={15} /> Cronograma del equipo
              </Link>
              <button type="button" onClick={reload} className="inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm" style={{ color: "var(--st-text-muted)" }}>
                <FiRefreshCw size={14} className={loading ? "animate-spin" : ""} /> Actualizar
              </button>
            </div>
            {error ? <p className="mt-2 text-xs" style={{ color: "var(--st-danger)" }}>{error}</p> : null}
          </div>
          <CoordinationIllustration className="hidden h-32 w-44 sm:block" />
        </div>
        <div className="mt-5 grid grid-cols-2 gap-2 lg:grid-cols-4">
          <Metric index={0} icon={FiInbox} label="Requieren tu decisión" value={queue.length} tone={queue.length ? "warning" : "neutral"} />
          <Metric index={1} icon={FiCalendar} label="Por coordinar" value={feed.backlog.length} tone={feed.backlog.length ? "info" : "neutral"} />
          <Metric index={2} icon={FiMapPin} label="Visitas hoy" value={todayCount} tone="accent" />
          <Metric index={3} icon={FiUsers} label="Técnicos disponibles" value={`${availableCount}/${team.length}`} tone="success" />
        </div>
      </Panel>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
        <Panel>
          <SectionHeader
            eyebrow="Tu decisión"
            title="Requiere tu decisión"
            count={queue.length}
            action={
              queue.length > 8 ? (
                <Link to="/dashboard/servicio-tecnico/solicitudes" className="text-xs font-semibold" style={{ color: "var(--st-accent)" }}>
                  Ver las {queue.length}
                </Link>
              ) : null
            }
          />
          {queue.length ? (
            <div className="space-y-2">
              {queue.slice(0, 8).map((item, i) => (
                <ActivityCard
                  key={item.id}
                  meta={queueMetaOf(item)}
                  title={item.title}
                  subtitle={[item.client_name, item.meta].filter(Boolean).join(" · ")}
                  badge={item.primary_action}
                  urgent={item.urgency === "urgent"}
                  index={i}
                  onOpen={() => setSelected(activityFromQueue(item))}
                />
              ))}
            </div>
          ) : (
            <EmptyState illustration={<ClearDayIllustration className="h-20 w-20" />} title="Nada esperando tu decisión" />
          )}
        </Panel>

        <Panel>
          <SectionHeader eyebrow="Sin fecha" title="Por coordinar" count={feed.backlog.length} />
          {feed.backlog.length ? (
            <div className="space-y-2">
              {feed.backlog.slice(0, 8).map((item, i) => (
                <ActivityCard
                  key={item.id}
                  meta={categoryOf({ category: "inspection" })}
                  title={item.title}
                  subtitle={item.window_min_date ? `Ventana ${item.window_min_date} → ${item.window_max_date || "—"}` : item.source_label}
                  badge="Coordinar"
                  index={i}
                  onOpen={() =>
                    setSelected({
                      ...activityFromEvent({ ...item, category: "inspection", activity_date: item.window_min_date }),
                      registrar: null,
                      kindLabel: "Inspección por coordinar",
                      primaryLabel: "Asignar técnico y fecha",
                    })
                  }
                />
              ))}
            </div>
          ) : (
            <EmptyState illustration={<FiCheckCircle size={32} style={{ color: "var(--st-success)" }} />} title="Todo coordinado" />
          )}
        </Panel>
      </div>

      <Panel>
        <SectionHeader
          eyebrow="Equipo · próximos 7 días"
          title="Carga del equipo"
          action={
            <span className="flex items-center gap-3 text-[11px]" style={{ color: "var(--st-text-muted)" }}>
              <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full" style={{ background: "var(--st-success)" }} /> Disponible</span>
              <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full" style={{ background: "var(--st-fog)" }} /> No disponible</span>
            </span>
          }
        />
        {lanes.length ? (
          <TeamLanes lanes={lanes} days={days} onOpen={(event) => setSelected(activityFromEvent(event))} />
        ) : (
          <EmptyState illustration={<CoordinationIllustration className="h-24 w-32" />} title="Sin técnicos registrados" />
        )}
      </Panel>

      <ActivityModal open={Boolean(selected)} activity={selected} onClose={() => setSelected(null)} onDone={reload} canAct />
    </div>
  );
};

export default CoordinationCenter;
