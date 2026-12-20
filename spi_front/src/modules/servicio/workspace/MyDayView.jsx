import React, { useMemo, useState } from "react";
import personFirstName from "../../../core/utils/personName";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { FiCalendar, FiRefreshCw } from "react-icons/fi";
import useServiceWorkspace from "./useServiceWorkspace";
import ActivityModal, { activityFromEvent, activityFromQueue } from "./ActivityModal";
import { FormTile, ServiceFormModal } from "./ServiceForms";
import { SERVICE_FORMS } from "./formRegistry";
import { RouteIllustration, ClearDayIllustration } from "./ServiceIllustrations";
import { ActivityCard, AvailabilitySwitch, EmptyState, IconChip, LoadingState, Panel, SectionHeader } from "./WorkspaceUi";
import { addDays, categoryOf, dateKey, formatDayLong, isAvailable, queueMetaOf, todayKey } from "./activityModel";

const greeting = () => {
  const hour = new Date().getHours();
  if (hour < 12) return "Buenos días";
  if (hour < 19) return "Buenas tardes";
  return "Buenas noches";
};

/** Parada de la ruta de hoy: nodo numerado sobre la línea + tarjeta. */
const RouteStop = ({ event, index, isLast, onOpen }) => {
  const meta = categoryOf(event);
  return (
    <li className="relative flex gap-4 pb-4 last:pb-0">
      {!isLast ? <span aria-hidden className="absolute left-[15px] top-9 h-[calc(100%-28px)] border-l-2 border-dashed" style={{ borderColor: "var(--st-border)" }} /> : null}
      <motion.span
        initial={{ scale: 0 }}
        animate={{ scale: 1 }}
        transition={{ delay: 0.1 + index * 0.08, type: "spring", stiffness: 400, damping: 18 }}
        className="z-[1] flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
        style={{ background: "var(--st-accent)" }}
      >
        {index + 1}
      </motion.span>
      <div className="min-w-0 flex-1">
        <ActivityCard meta={meta} title={event.title} subtitle={meta.short} badge={event.execution_status && event.execution_status !== "pendiente" ? event.execution_status.replace("_", " ") : event.status} onOpen={onOpen} index={index} />
      </div>
    </li>
  );
};

const MyDayView = () => {
  const { user, feed, queue, me, loading, error, reload, toggleMyAvailability } = useServiceWorkspace({ scope: "mine", days: 14 });
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState(false);
  const [dayFilter, setDayFilter] = useState(null);
  const [openForm, setOpenForm] = useState(null);

  const today = todayKey();
  const todays = useMemo(() => feed.rows.filter((e) => e.activity_date === today), [feed.rows, today]);
  const upcoming = useMemo(() => feed.rows.filter((e) => e.activity_date > today), [feed.rows, today]);
  const week = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) => {
        const key = dateKey(addDays(new Date(), i + 1));
        return { key, count: upcoming.filter((e) => e.activity_date === key).length };
      }),
    [upcoming],
  );
  const shownUpcoming = dayFilter ? upcoming.filter((e) => e.activity_date === dayFilter) : upcoming.slice(0, 8);
  const firstName = personFirstName(user);

  const onToggle = async () => {
    setBusy(true);
    try {
      await toggleMyAvailability();
    } finally {
      setBusy(false);
    }
  };

  if (loading && !feed.rows.length) return <LoadingState label="Preparando tu día…" />;

  return (
    <div className="st-scope space-y-5">
      {/* Encabezado: el saludo y la ruta animada son el único momento expresivo de la vista */}
      <Panel className="overflow-hidden">
        <div className="grid grid-cols-1 items-center gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,340px)]">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em]" style={{ color: "var(--st-accent)" }}>Mi día · Servicio técnico</p>
            <h1 className="mt-1 text-2xl font-semibold sm:text-3xl" style={{ color: "var(--st-text)" }}>
              {greeting()}{firstName ? `, ${firstName}` : ""}
            </h1>
            <p className="mt-1 text-sm first-letter:uppercase" style={{ color: "var(--st-text-muted)" }}>{formatDayLong(today)}</p>
            <p className="mt-3 text-sm" style={{ color: "var(--st-text)" }}>
              {todays.length ? `Tienes ${todays.length} ${todays.length === 1 ? "visita" : "visitas"} hoy` : "Hoy no tienes visitas programadas"}
              {upcoming.length ? ` y ${upcoming.length} en las próximas dos semanas.` : "."}
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <AvailabilitySwitch available={isAvailable(me?.status)} onToggle={onToggle} busy={busy} />
              <Link
                to="/dashboard/servicio-tecnico/cronograma"
                className="inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold"
                style={{ borderColor: "var(--st-border)", color: "var(--st-text)" }}
              >
                <FiCalendar size={15} /> Mi agenda
              </Link>
              <button type="button" onClick={reload} className="inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm" style={{ color: "var(--st-text-muted)" }}>
                <FiRefreshCw size={14} className={loading ? "animate-spin" : ""} /> Actualizar
              </button>
            </div>
            {error ? <p className="mt-2 text-xs" style={{ color: "var(--st-danger)" }}>{error}</p> : null}
          </div>
          <RouteIllustration className="hidden h-36 w-full md:block" />
        </div>
      </Panel>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="min-w-0 space-y-5 lg:col-span-7">
          <Panel>
            <SectionHeader eyebrow="Hoy" title="Tu ruta del día" count={todays.length} />
            {todays.length ? (
              <ol>
                {todays.map((event, i) => (
                  <RouteStop key={event.id} event={event} index={i} isLast={i === todays.length - 1} onOpen={() => setSelected(activityFromEvent(event))} />
                ))}
              </ol>
            ) : (
              <EmptyState
                illustration={<ClearDayIllustration />}
                title="Día despejado"
                text={upcoming[0] ? `Tu próxima visita: ${upcoming[0].title}.` : "No tienes visitas en las próximas dos semanas."}
              />
            )}
          </Panel>

          <Panel>
            <SectionHeader eyebrow="Por atender" title="Pendientes asignados a ti" count={queue.length} />
            {queue.length ? (
              <div className="space-y-2">
                {queue.map((item, i) => (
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
              <p className="text-sm" style={{ color: "var(--st-text-muted)" }}>No tienes retiros ni correctivos esperando acción.</p>
            )}
          </Panel>
        </div>

        <div className="min-w-0 space-y-5 lg:col-span-5">
        <Panel>
          <SectionHeader
            eyebrow="Próximos días"
            title={dayFilter ? formatDayLong(dayFilter) : "Lo que viene"}
            action={dayFilter ? <button type="button" className="text-xs font-semibold" style={{ color: "var(--st-accent)" }} onClick={() => setDayFilter(null)}>Ver todo</button> : null}
          />
          <div className="mb-4 grid grid-cols-7 gap-1.5">
            {week.map(({ key, count }) => {
              const active = dayFilter === key;
              const date = new Date(`${key}T00:00:00`);
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setDayFilter(active ? null : key)}
                  className="flex flex-col items-center rounded-xl border py-2 transition-colors"
                  style={{
                    borderColor: active ? "var(--st-accent)" : "var(--st-border)",
                    background: active ? "var(--st-accent-soft)" : "var(--st-surface)",
                  }}
                >
                  <span className="text-[10px] font-semibold uppercase" style={{ color: "var(--st-text-faint)" }}>
                    {date.toLocaleDateString("es-EC", { weekday: "short" }).replace(".", "")}
                  </span>
                  <span className="text-base font-semibold" style={{ color: "var(--st-text)" }}>{date.getDate()}</span>
                  <span className="mt-0.5 flex h-1.5 gap-0.5">
                    {Array.from({ length: Math.min(count, 3) }).map((_, i) => (
                      <span key={i} className="h-1.5 w-1.5 rounded-full" style={{ background: "var(--st-accent)" }} />
                    ))}
                  </span>
                </button>
              );
            })}
          </div>
          {shownUpcoming.length ? (
            <div className="space-y-2">
              {shownUpcoming.map((event, i) => (
                <ActivityCard
                  key={event.id}
                  meta={categoryOf(event)}
                  title={event.title}
                  date={event.activity_date}
                  index={i}
                  compact
                  onOpen={() => setSelected(activityFromEvent(event))}
                />
              ))}
              {!dayFilter && upcoming.length > shownUpcoming.length ? (
                <Link to="/dashboard/servicio-tecnico/cronograma" className="block pt-1 text-center text-xs font-semibold" style={{ color: "var(--st-accent)" }}>
                  Ver las {upcoming.length} actividades en mi agenda
                </Link>
              ) : null}
            </div>
          ) : (
            <div className="flex items-center gap-3 rounded-xl px-3 py-4" style={{ background: "var(--st-surface-sunken)" }}>
              <IconChip meta={categoryOf({})} size={30} />
              <p className="text-sm" style={{ color: "var(--st-text-muted)" }}>Sin actividades {dayFilter ? "ese día" : "próximas"}.</p>
            </div>
          )}
        </Panel>

        <Panel>
          <SectionHeader eyebrow="En campo" title="Formularios de campo" />
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
            {Object.keys(SERVICE_FORMS).map((key, i) => (
              <FormTile key={key} formKey={key} index={i} compact onOpen={setOpenForm} />
            ))}
          </div>
        </Panel>
        </div>
      </div>

      <ServiceFormModal formKey={openForm} open={Boolean(openForm)} onClose={() => setOpenForm(null)} prefill={{ responsable: user?.fullname || user?.name || "" }} />

      <ActivityModal
        open={Boolean(selected)}
        activity={selected}
        onClose={() => setSelected(null)}
        onDone={reload}
        canAct={Boolean(selected && (!selected.ownerId || Number(selected.ownerId) === Number(user?.id)))}
      />
    </div>
  );
};

export default MyDayView;
