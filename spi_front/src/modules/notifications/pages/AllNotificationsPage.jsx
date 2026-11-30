import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import {
  FiArrowRight,
  FiBell,
  FiCheck,
  FiCheckCircle,
  FiClock,
  FiInbox,
  FiRefreshCw,
  FiSmartphone,
  FiTrash2,
  FiX,
  FiZap,
} from "react-icons/fi";
import { getNotificationCtaLabel, resolveNotificationTargetPath } from "../../../core/ui/notificationTarget";
import { useNotifications } from "../../../core/ui/NotificationContext";
import { listAllNotificationsWithHistory } from "../../../core/api/notificationsApi";
import { AnimatedTabs, EmptyIllustrated, HeroButton, PageHero, SectionCard, fadeUp } from "../../../core/ui/components/PageKit";
import { DAY_GROUPS, dayGroup, notificationVisual, relativeTime } from "../../../core/ui/notificationVisuals";

/*
 * Centro de notificaciones (skill diseno-ui-spi, esqueleto B): hero, avisos del dispositivo,
 * pestañas por estado, filtro por área y lista agrupada por día.
 */

const fullDate = (v) =>
  v ? new Date(v).toLocaleString("es-EC", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";

const PERMISSION_LABEL = {
  granted: "Permitido en este navegador",
  denied: "Bloqueado: habilítalo en la configuración del navegador",
  default: "Aún no se ha pedido permiso",
};

function DevicePushCard({ pushState, onEnable, onDisable }) {
  const on = pushState.subscribed;
  const blocked = pushState.permission === "denied";
  const help = !pushState.supported
    ? pushState.isIos && !pushState.isStandalone
      ? "En iPhone, abre SPI desde el ícono de la pantalla de inicio para poder activarlos."
      : "Este navegador no permite avisos en el dispositivo. Seguirás viéndolos aquí y en la campana."
    : on
      ? "Te llegarán avisos al instante aunque SPI esté cerrado."
      : "Actívalos para enterarte al instante de lo que te asignan, aunque SPI esté cerrado.";

  return (
    <SectionCard
      index={1}
      icon={FiSmartphone}
      tone={on ? "bg-emerald-50 text-emerald-600" : "bg-amber-50 text-amber-600"}
      title="Avisos en este dispositivo"
      subtitle={help}
      actions={
        on ? (
          <button type="button" onClick={onDisable} disabled={pushState.loading} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            Desactivar
          </button>
        ) : (
          <button
            type="button"
            onClick={onEnable}
            disabled={pushState.loading || !pushState.supported || blocked}
            title={blocked ? "El navegador los tiene bloqueados" : undefined}
            className="rounded-xl bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {pushState.loading ? "Activando…" : "Activar en este dispositivo"}
          </button>
        )
      }
    >
      <div className="flex flex-wrap gap-2 px-5 py-3 text-xs">
        <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-semibold ${on ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${on ? "bg-emerald-500" : "bg-slate-400"}`} />
          {on ? "Activados" : "Desactivados"}
        </span>
        {pushState.supported && (
          <span className={`rounded-full px-3 py-1 ${blocked ? "bg-rose-50 text-rose-700" : "border border-sky-100 bg-white text-slate-600"}`}>
            {PERMISSION_LABEL[pushState.permission] || "Permiso desconocido"}
          </span>
        )}
        {pushState.activeSubscriptions > 0 && (
          <span className="rounded-full border border-sky-100 bg-white px-3 py-1 text-slate-600">
            {pushState.activeSubscriptions} dispositivo{pushState.activeSubscriptions === 1 ? "" : "s"} con avisos
          </span>
        )}
      </div>
      {pushState.error && <p className="mx-5 mb-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-700">{pushState.error}</p>}
    </SectionCard>
  );
}

export default function AllNotificationsPage() {
  const { markAsRead, markAll, removeNotification, clearAll, pushState, enableDevicePush, disableDevicePush, refresh } = useNotifications();
  const navigate = useNavigate();
  const reduce = useReducedMotion();

  const [all, setAll] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [tab, setTab] = useState("unread");
  const [area, setArea] = useState("all");
  const [confirmClear, setConfirmClear] = useState(false);
  const [tabChosen, setTabChosen] = useState(false);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      setAll(await listAllNotificationsWithHistory());
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  const counts = useMemo(() => ({
    unread: all.filter((n) => !n.cleared_at && n.status !== "read").length,
    active: all.filter((n) => !n.cleared_at).length,
    cleared: all.filter((n) => n.cleared_at).length,
    all: all.length,
  }), [all]);

  // Si no hay nada sin leer, abrir en "Activas" (salvo que el usuario ya eligió).
  useEffect(() => {
    if (!loading && !tabChosen) setTab(counts.unread ? "unread" : "active");
  }, [loading, counts.unread, tabChosen]);

  const areas = useMemo(() => {
    const m = new Map();
    all.forEach((n) => {
      const a = notificationVisual(n).area;
      m.set(a, (m.get(a) || 0) + 1);
    });
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [all]);

  const groups = useMemo(() => {
    const list = all
      .filter((n) => {
        if (tab === "unread") return !n.cleared_at && n.status !== "read";
        if (tab === "active") return !n.cleared_at;
        if (tab === "cleared") return Boolean(n.cleared_at);
        return true;
      })
      .filter((n) => area === "all" || notificationVisual(n).area === area)
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    const byDay = new Map(DAY_GROUPS.map((g) => [g, []]));
    list.forEach((n) => byDay.get(dayGroup(n.created_at)).push(n));
    return [...byDay.entries()].filter(([, items]) => items.length);
  }, [all, tab, area]);

  const after = async (fn) => {
    await fn();
    await fetchAll();
    refresh?.();
  };

  const open = async (n) => {
    if (n.cleared_at) return;
    if (n.status !== "read") await markAsRead(n.id);
    const path = resolveNotificationTargetPath(n);
    if (path) navigate(path);
    else fetchAll();
  };

  const filtersOn = tab !== "unread" || area !== "all";
  let rowIndex = 0;

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-5xl flex-col gap-4">
      <PageHero
        eyebrow="Centro de notificaciones"
        title="Notificaciones"
        subtitle="Todo lo que te asignan o requiere tu atención en SPI. Toca un aviso para ir directo al proceso."
        icon={FiBell}
        accents={[FiCheckCircle, FiClock, FiZap]}
        chips={[
          counts.unread ? { icon: FiInbox, label: `${counts.unread} sin leer` } : { icon: FiCheckCircle, label: "Estás al día" },
          counts.cleared ? { icon: FiClock, label: `${counts.cleared} en historial` } : null,
        ]}
        actions={
          <>
            <HeroButton icon={FiRefreshCw} onClick={fetchAll}>Actualizar</HeroButton>
            <HeroButton icon={FiCheck} primary onClick={() => after(markAll)} disabled={!counts.unread}>Marcar todas como leídas</HeroButton>
          </>
        }
      />

      <DevicePushCard pushState={pushState} onEnable={enableDevicePush} onDisable={disableDevicePush} />

      <SectionCard
        index={2}
        icon={FiInbox}
        tone="bg-indigo-50 text-indigo-600"
        title="Tus avisos"
        subtitle="Las limpiadas pasan al historial; no se borran."
      >
        <div className="flex flex-col gap-3 border-b border-slate-100 px-4 py-3 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <AnimatedTabs
              layoutId="notif-tabs"
              active={tab}
              onChange={(k) => { setTab(k); setTabChosen(true); }}
              tabs={[
                { key: "unread", label: "Sin leer", count: counts.unread },
                { key: "active", label: "Activas", badge: counts.active },
                { key: "cleared", label: "Historial", badge: counts.cleared },
                { key: "all", label: "Todas", badge: counts.all },
              ]}
            />
          </div>
          <select
            value={area}
            onChange={(e) => setArea(e.target.value)}
            aria-label="Filtrar por área"
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-sky-100 sm:w-52"
          >
            <option value="all">Todas las áreas</option>
            {areas.map(([a, n]) => <option key={a} value={a}>{a} ({n})</option>)}
          </select>
          <div className="flex shrink-0 justify-end">
            {confirmClear ? (
            <span className="flex items-center gap-1.5 text-xs text-rose-700">
              ¿Limpiar {counts.active}?
              <button type="button" onClick={() => after(clearAll).then(() => setConfirmClear(false))} className="rounded-lg bg-rose-600 px-2.5 py-1 font-semibold text-white hover:bg-rose-700">Sí, limpiar</button>
              <button type="button" onClick={() => setConfirmClear(false)} className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-700">No</button>
            </span>
          ) : (
            <button type="button" onClick={() => setConfirmClear(true)} disabled={!counts.active} className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40">
              <FiTrash2 size={13} /> Limpiar activas
            </button>
          )}
          </div>
        </div>

        {loading ? (
          <div className="space-y-2 p-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-16 animate-pulse rounded-2xl bg-slate-100" />)}</div>
        ) : error ? (
          <p className="m-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">No se pudieron cargar tus notificaciones. Intenta con Actualizar.</p>
        ) : !groups.length ? (
          <EmptyIllustrated
            icon={tab === "unread" && area === "all" ? FiCheckCircle : FiBell}
            tone={tab === "unread" && area === "all" ? "emerald" : "slate"}
            title={tab === "unread" && area === "all" ? "No tienes avisos pendientes" : "No hay avisos con este filtro"}
            description={filtersOn && !(tab === "unread" && area === "all") ? "Prueba con otra pestaña o quita el filtro de área." : "Cuando algo requiera tu atención aparecerá aquí."}
            action={area !== "all" ? <button type="button" onClick={() => setArea("all")} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Quitar filtro de área</button> : null}
          />
        ) : (
          <div className="pb-2">
            {groups.map(([label, items]) => (
              <div key={label}>
                <p className="sticky top-0 z-[1] bg-white/95 px-5 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500 backdrop-blur">{label}</p>
                <ul className="space-y-2 px-3">
                  {items.map((n) => {
                    const { Icon, tone, area: areaLabel } = notificationVisual(n);
                    const cleared = Boolean(n.cleared_at);
                    const unread = !cleared && n.status !== "read";
                    const target = !cleared && resolveNotificationTargetPath(n);
                    const i = rowIndex++;
                    return (
                      <motion.li
                        key={n.id}
                        {...fadeUp(reduce, Math.min(i, 8))}
                        whileHover={target && !reduce ? { y: -2 } : undefined}
                        onClick={target ? () => open(n) : undefined}
                        role={target ? "button" : undefined}
                        tabIndex={target ? 0 : undefined}
                        onKeyDown={target ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(n); } } : undefined}
                        className={`group flex items-start gap-3 rounded-2xl border p-3.5 transition ${
                          cleared
                            ? "border-slate-100 bg-slate-50/60"
                            : unread
                              ? "border-sky-200 bg-sky-50/40 hover:shadow-md hover:shadow-sky-100"
                              : "border-slate-200 bg-white hover:shadow-md hover:shadow-sky-100"
                        } ${target ? "cursor-pointer" : ""}`}
                      >
                        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${cleared ? "bg-slate-100 text-slate-400" : tone}`}>
                          <Icon size={18} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{areaLabel}</span>
                            <span className="text-[11px] text-slate-500" title={fullDate(n.created_at)}>{relativeTime(n.created_at)}</span>
                            {n.priority >= 2 && !cleared && (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700"><FiZap size={9} /> Urgente</span>
                            )}
                            {cleared && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">Limpiada {relativeTime(n.cleared_at)}</span>}
                          </div>
                          <p className={`mt-0.5 text-sm leading-snug ${cleared ? "text-slate-500" : unread ? "font-semibold text-slate-900" : "font-medium text-slate-700"}`}>{n.title}</p>
                          {n.message && <p className={`mt-0.5 text-xs leading-relaxed ${cleared ? "text-slate-400" : "text-slate-600"}`}>{n.message}</p>}
                          {target && (
                            <span className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-blue-600 group-hover:text-blue-700">
                              {getNotificationCtaLabel(n)} <FiArrowRight size={12} />
                            </span>
                          )}
                        </div>
                        {!cleared && (
                          <div className="flex shrink-0 items-center gap-1">
                            {unread && (
                              <button type="button" onClick={(e) => { e.stopPropagation(); after(() => markAsRead(n.id)); }} title="Marcar como leída" aria-label="Marcar como leída" className="rounded-lg p-2 text-slate-400 transition hover:bg-white hover:text-blue-600">
                                <FiCheck size={15} />
                              </button>
                            )}
                            <button type="button" onClick={(e) => { e.stopPropagation(); after(() => removeNotification(n.id)); }} title="Limpiar" aria-label="Limpiar notificación" className="rounded-lg p-2 text-slate-400 transition hover:bg-rose-50 hover:text-rose-500">
                              <FiX size={15} />
                            </button>
                          </div>
                        )}
                      </motion.li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      <p className="text-center text-[11px] text-slate-500">Se muestran tus últimas 200 notificaciones, incluido el historial.</p>
    </div>
  );
}
