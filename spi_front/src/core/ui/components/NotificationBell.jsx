import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { FiArrowRight, FiBell, FiCheck, FiCheckCircle, FiTrash2, FiX, FiZap } from "react-icons/fi";
import { useNotifications } from "../NotificationContext";
import { getNotificationCtaLabel, resolveNotificationTargetPath } from "../notificationTarget";
import { notificationVisual, relativeTime } from "../notificationVisuals";
import IconIllustration from "./IconIllustration";

/*
 * Campana flotante (skill diseno-ui-spi): paleta clara, icono por área, hora relativa,
 * "Sin leer" primero. Lo completo vive en /dashboard/notificaciones.
 */

const MAX_ITEMS = 8;

export default function NotificationBell() {
  const { notifications, unreadCount, markAsRead, markAll, removeNotification, clearAll, loading } = useNotifications();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState("unread");
  const [confirmClear, setConfirmClear] = useState(false);
  const containerRef = useRef(null);
  const navigate = useNavigate();
  const reduce = useReducedMotion();

  useEffect(() => {
    if (!open) {
      setConfirmClear(false);
      return undefined;
    }
    const outside = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) setOpen(false);
    };
    const onKey = (event) => event.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", outside);
    document.addEventListener("touchstart", outside);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("touchstart", outside);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // Al abrir: si no hay nada sin leer, mostrar todas.
  useEffect(() => {
    if (open) setView(unreadCount > 0 ? "unread" : "all");
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const list = useMemo(() => {
    const base = view === "unread" ? notifications.filter((n) => n.status !== "read") : notifications;
    return [...base]
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
      .slice(0, MAX_ITEMS);
  }, [notifications, view]);

  const go = async (n) => {
    if (!n) return;
    if (n.status !== "read") await markAsRead(n.id);
    const path = resolveNotificationTargetPath(n);
    if (path) {
      setOpen(false);
      navigate(path);
    }
  };

  const badge = unreadCount > 99 ? "99+" : unreadCount;

  return (
    <div ref={containerRef} className="fixed bottom-20 right-4 z-[90] sm:bottom-24 sm:right-6 md:bottom-6">
      <motion.button
        type="button"
        onClick={() => setOpen((v) => !v)}
        whileTap={reduce ? undefined : { scale: 0.94 }}
        className="relative flex h-12 w-12 items-center justify-center rounded-full bg-blue-600 text-white shadow-lg shadow-blue-600/30 transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
        title="Notificaciones"
        aria-label={unreadCount ? `Notificaciones: ${unreadCount} sin leer` : "Notificaciones"}
        aria-expanded={open}
      >
        <motion.span
          key={unreadCount}
          initial={reduce || !unreadCount ? false : { rotate: -18 }}
          animate={{ rotate: 0 }}
          transition={{ type: "spring", stiffness: 500, damping: 10 }}
          className="flex"
        >
          <FiBell size={20} />
        </motion.span>
        {unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 min-w-[20px] rounded-full border-2 border-white bg-rose-500 px-1 text-center text-[10px] font-bold leading-4 text-white">
            {badge}
          </span>
        )}
      </motion.button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.18 }}
            style={{ transformOrigin: "bottom right" }}
            className="absolute bottom-[3.75rem] right-0 z-50 w-[min(24rem,calc(100vw-1.5rem))] overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl shadow-slate-300/40"
            role="dialog"
            aria-label="Notificaciones"
          >
            <div className="relative overflow-hidden border-b border-sky-100 bg-gradient-to-br from-sky-50 via-white to-indigo-50 px-4 pb-3 pt-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-sky-700">Centro de notificaciones</p>
                  <p className="mt-0.5 text-base font-semibold text-slate-900">
                    {loading ? "Cargando…" : unreadCount ? `${unreadCount} sin leer` : "Estás al día"}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={markAll}
                    disabled={!unreadCount}
                    title="Marcar todas como leídas"
                    aria-label="Marcar todas como leídas"
                    className="rounded-xl p-2 text-slate-500 transition hover:bg-white hover:text-blue-600 disabled:opacity-40"
                  >
                    <FiCheck size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(true)}
                    disabled={!notifications.length}
                    title="Limpiar todas"
                    aria-label="Limpiar todas"
                    className="rounded-xl p-2 text-slate-500 transition hover:bg-white hover:text-rose-600 disabled:opacity-40"
                  >
                    <FiTrash2 size={15} />
                  </button>
                </div>
              </div>
              {confirmClear ? (
                <div className="mt-3 flex items-center justify-between gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  <span>¿Limpiar todas? Pasan al historial.</span>
                  <span className="flex gap-1.5">
                    <button type="button" onClick={async () => { await clearAll(); setConfirmClear(false); }} className="rounded-lg bg-rose-600 px-2.5 py-1 font-semibold text-white hover:bg-rose-700">Limpiar</button>
                    <button type="button" onClick={() => setConfirmClear(false)} className="rounded-lg border border-rose-200 bg-white px-2.5 py-1 font-semibold text-rose-700">No</button>
                  </span>
                </div>
              ) : (
                <div className="mt-3 flex gap-1 rounded-2xl bg-white/70 p-1" role="tablist">
                  {[
                    { key: "unread", label: "Sin leer", count: unreadCount },
                    { key: "all", label: "Todas", count: notifications.length },
                  ].map((t) => (
                    <button
                      key={t.key}
                      type="button"
                      role="tab"
                      aria-selected={view === t.key}
                      onClick={() => setView(t.key)}
                      className="relative flex-1 rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-600"
                    >
                      {view === t.key && (
                        <motion.span layoutId="bell-tab" className="absolute inset-0 rounded-xl bg-white shadow-sm" transition={{ type: "spring", stiffness: 400, damping: 32 }} />
                      )}
                      <span className={`relative inline-flex items-center gap-1.5 ${view === t.key ? "text-blue-700" : ""}`}>
                        {t.label}
                        <span className={`rounded-full px-1.5 text-[10px] ${t.count && t.key === "unread" ? "bg-blue-600 text-white" : "bg-slate-200 text-slate-500"}`}>{t.count}</span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="max-h-[60vh] overflow-y-auto">
              {loading && !notifications.length ? (
                <div className="space-y-2 p-3">
                  {[0, 1, 2].map((i) => <div key={i} className="h-14 animate-pulse rounded-2xl bg-slate-100" />)}
                </div>
              ) : !list.length ? (
                <div className="flex flex-col items-center gap-2 px-6 py-8 text-center">
                  <IconIllustration icon={view === "unread" ? FiCheckCircle : FiBell} tone={view === "unread" ? "emerald" : "slate"} size="sm" />
                  <p className="text-sm font-semibold text-slate-800">{view === "unread" ? "No tienes avisos pendientes" : "Aún no hay notificaciones"}</p>
                  <p className="text-xs text-slate-500">Cuando algo requiera tu atención aparecerá aquí.</p>
                </div>
              ) : (
                <ul className="divide-y divide-slate-100">
                  <AnimatePresence initial={false}>
                    {list.map((n) => {
                      const { Icon, tone, area } = notificationVisual(n);
                      const unread = n.status !== "read";
                      const target = resolveNotificationTargetPath(n);
                      return (
                        <motion.li
                          key={n.id}
                          layout={!reduce}
                          initial={reduce ? false : { opacity: 0, x: 12 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={reduce ? { opacity: 0 } : { opacity: 0, x: -12 }}
                          transition={{ duration: 0.18 }}
                          className={`group relative flex gap-3 px-4 py-3 transition ${target ? "cursor-pointer" : ""} ${unread ? "bg-sky-50/50 hover:bg-sky-50" : "hover:bg-slate-50"}`}
                          onClick={() => go(n)}
                          role={target ? "button" : undefined}
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              go(n);
                            }
                          }}
                        >
                          {unread && <span className="absolute left-1.5 top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-blue-600" aria-hidden />}
                          <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${tone}`}>
                            <Icon size={16} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex min-w-0 items-center gap-1.5 whitespace-nowrap">
                              <span className="truncate text-[10px] font-semibold uppercase tracking-wide text-slate-500">{area}</span>
                              <span className="shrink-0 text-[10px] text-slate-500">· {relativeTime(n.created_at)}</span>
                              {n.priority >= 2 && (
                                <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-amber-50 px-1.5 text-[10px] font-semibold text-amber-700">
                                  <FiZap size={9} /> Urgente
                                </span>
                              )}
                            </div>
                            <p className={`mt-0.5 line-clamp-1 text-sm ${unread ? "font-semibold text-slate-900" : "font-medium text-slate-700"}`}>{n.title}</p>
                            {n.message && <p className="line-clamp-2 text-xs text-slate-600">{n.message}</p>}
                            {target && (
                              <span className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 group-hover:text-blue-700">
                                {getNotificationCtaLabel(n)} <FiArrowRight size={11} />
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeNotification(n.id);
                            }}
                            className="h-7 w-7 shrink-0 rounded-lg text-slate-300 opacity-100 transition hover:bg-rose-50 hover:text-rose-500 sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100"
                            title="Quitar"
                            aria-label="Quitar notificación"
                          >
                            <FiX size={14} className="mx-auto" />
                          </button>
                        </motion.li>
                      );
                    })}
                  </AnimatePresence>
                </ul>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setOpen(false);
                navigate("/dashboard/notificaciones");
              }}
              className="flex w-full items-center justify-center gap-1.5 border-t border-slate-100 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-blue-600 transition hover:bg-sky-50 hover:text-blue-700"
            >
              Ver todas y configurar avisos <FiArrowRight size={12} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
