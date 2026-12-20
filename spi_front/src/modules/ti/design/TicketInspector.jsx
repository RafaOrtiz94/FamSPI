import React, { useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  FiAlertTriangle,
  FiCalendar,
  FiTrendingUp,
  FiCheckCircle,
  FiClock,
  FiExternalLink,
  FiFileText,
  FiImage,
  FiLifeBuoy,
  FiMessageSquare,
  FiPlusCircle,
  FiRefreshCw,
  FiRotateCcw,
  FiSend,
  FiUser,
  FiUserCheck,
  FiX,
  FiZap,
} from "react-icons/fi";
import { AnimatedTabs, EmptyIllustrated } from "../../../core/ui/components/PageKit";
import TicketBadge, { statusToTone } from "./TicketBadge";
import { formatDurationMinutes, toStatusLabel } from "../../../core/utils/workflowUi";

const TABS = [
  { key: "detalle", label: "Detalle", icon: FiFileText },
  { key: "historial", label: "Historial", icon: FiClock },
  { key: "comentarios", label: "Comentarios", icon: FiMessageSquare },
  { key: "evidencia", label: "Evidencia", icon: FiImage },
];

// Eventos del historial en español natural (el backend guarda el código).
const EVENT_INFO = {
  created: { label: "Ticket creado", icon: FiPlusCircle, tone: "bg-blue-50 text-blue-600" },
  commented: { label: "Comentario agregado", icon: FiMessageSquare, tone: "bg-sky-50 text-sky-600" },
  assigned: { label: "Asignado a un técnico", icon: FiUserCheck, tone: "bg-indigo-50 text-indigo-600" },
  status_changed: { label: "Cambió de estado", icon: FiRefreshCw, tone: "bg-amber-50 text-amber-600" },
  closed_by_requester: { label: "Cerrado por quien lo pidió", icon: FiCheckCircle, tone: "bg-emerald-50 text-emerald-600" },
  reopened: { label: "Reabierto", icon: FiRotateCcw, tone: "bg-rose-50 text-rose-600" },
  progress: { label: "Avance publicado", icon: FiTrendingUp, tone: "bg-emerald-50 text-emerald-600" },
  due_date_changed: { label: "Cambió la fecha comprometida", icon: FiCalendar, tone: "bg-amber-50 text-amber-600" },
};

const PRIORITY_TONE = { critica: "danger", alta: "warning", media: "info", baja: "neutral" };

const formatDue = (value) => {
  const d = value ? new Date(value) : null;
  if (!d || Number.isNaN(d.getTime())) return "Sin plazo";
  return d.toLocaleString("es-EC", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
};

// Valor para <input type="datetime-local"> en hora local.
const toLocalInput = (value) => {
  const d = value ? new Date(value) : new Date(Date.now() + 86400000);
  if (Number.isNaN(d.getTime())) return "";
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
};

const formatWhen = (value) => {
  const d = value ? new Date(value) : null;
  if (!d || Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("es-EC", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
};

function Row({ label, children }) {
  return (
    <div className="flex flex-col gap-0.5 border-b border-slate-100 py-2 last:border-0 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
      <dt className="text-xs font-semibold uppercase tracking-wide text-slate-600">{label}</dt>
      <dd className="min-w-0 text-sm text-slate-800 sm:text-right">{children}</dd>
    </div>
  );
}

function Skeleton({ rows = 3 }) {
  return (
    <div className="space-y-2" aria-busy="true">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-12 animate-pulse rounded-2xl bg-slate-100" />
      ))}
    </div>
  );
}

// Panel lateral (drawer) del ticket seleccionado: inspeccionar un registro
// abre el panel y conserva filtros, seleccion y posicion del tablero.
// 420px desde sm, pantalla completa en movil.
const TicketInspector = ({
  ticket,
  open,
  activeTab = "detalle",
  onTabChange,
  onClose,
  statusOptions = [],
  onStatusChange,
  busy = false,
  onAssignToMe,
  events = [],
  eventsLoading = false,
  comments = [],
  commentsLoading = false,
  commentDraft = { text: "", visibility: "internal" },
  onCommentDraftChange,
  onCommentVisibilityChange,
  onSubmitComment,
  evidencePreviewUrls = {},
  evidenceLoading = false,
  evidenceError = "",
  onChangeDueDate,
  onPostProgress,
}) => {
  const reduce = useReducedMotion();
  const [localTab, setLocalTab] = useState(activeTab);
  const [dueForm, setDueForm] = useState(null); // { value, reason, error, saving }
  const [progressForm, setProgressForm] = useState(null); // { message, pct, error, saving }

  useEffect(() => {
    setDueForm(null);
    setProgressForm(null);
  }, [ticket?.id]);

  useEffect(() => {
    setLocalTab(activeTab);
  }, [activeTab, ticket?.id]);

  useEffect(() => {
    if (!open) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open || !ticket) return null;

  const setTab = (key) => {
    setLocalTab(key);
    onTabChange?.(key);
  };

  const normalizedStatus = String(ticket.status || "").trim().toLowerCase();
  const priorityTone = PRIORITY_TONE[String(ticket.priority || "").toLowerCase()] || "neutral";
  const unassigned = !ticket.assigned_ti_user_id;
  const late = ticket.sla_resolution_overdue;
  const isOpen = !['resuelto', 'cerrado'].includes(normalizedStatus);
  const tabs = TABS.map((t) => ({
    ...t,
    count: t.key === "comentarios" ? comments.length || undefined : t.key === "evidencia" ? ticket.evidence_photos?.length || undefined : undefined,
  }));
  const fieldClass =
    "w-full min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-100 disabled:opacity-60";

  return (
    <div className="fixed inset-0 z-[1100] flex justify-end" role="presentation">
      <div className="absolute inset-0 bg-slate-900/40" onClick={onClose} aria-hidden="true" />
      <motion.aside
        role="dialog"
        aria-modal="true"
        aria-label={`Ticket ${ticket.code}`}
        initial={reduce ? false : { x: 40, opacity: 0 }}
        animate={{ x: 0, opacity: 1 }}
        transition={{ duration: 0.28 }}
        className="relative flex h-full w-full flex-col overflow-hidden bg-white pt-[env(safe-area-inset-top)] shadow-2xl sm:w-[440px] sm:pt-0"
      >
        <header className="relative overflow-hidden border-b border-sky-100 bg-gradient-to-br from-sky-50 via-white to-indigo-50 px-5 py-4">
          <div className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-sky-200/50 blur-3xl" aria-hidden="true" />
          <div className="relative flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <FiLifeBuoy size={19} aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-semibold text-slate-600">{ticket.code}</span>
                <TicketBadge tone={statusToTone(normalizedStatus)}>{toStatusLabel(ticket.status)}</TicketBadge>
                <TicketBadge tone={priorityTone}>Prioridad {String(ticket.priority || "sin definir").toLowerCase()}</TicketBadge>
              </div>
              <h2 className="text-base font-semibold leading-snug text-slate-900">{ticket.title}</h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar detalle del ticket"
              className="shrink-0 rounded-xl p-2 text-slate-500 transition hover:bg-white active:scale-[0.97]"
            >
              <FiX size={18} />
            </button>
          </div>
          {unassigned ? (
            <button
              type="button"
              onClick={onAssignToMe}
              disabled={busy}
              className="relative mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 active:scale-[0.97] disabled:opacity-60"
            >
              <FiZap size={14} /> {busy ? "Asignando…" : "Tomar este ticket"}
            </button>
          ) : null}
        </header>

        <div className="px-4 pt-3">
          <AnimatedTabs tabs={tabs} active={localTab} onChange={setTab} layoutId="ti-inspector-tabs" />
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-4">
          {localTab === "detalle" ? (
            <div className="space-y-4">
              {late ? (
                <div role="alert" className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                  <FiAlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                  <span>
                    La resolución ya pasó su plazo. Si el alcance es mayor, fija una fecha comprometida con su motivo.
                  </span>
                </div>
              ) : null}

              <div className="rounded-2xl border border-slate-200 bg-white p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Qué pasa</p>
                <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-slate-800">{ticket.description || "Sin descripción."}</p>
              </div>

              <dl className="rounded-2xl border border-slate-200 bg-white px-4 py-1">
                <Row label="Solicitante">{ticket.requester_name || ticket.requester_email || "—"}</Row>
                <Row label="Asignado a">
                  <span className={`inline-flex items-center gap-1.5 ${unassigned ? "font-semibold text-amber-700" : ""}`}>
                    <FiUser size={12} aria-hidden="true" /> {ticket.assigned_ti_name || "Sin asignar"}
                  </span>
                </Row>
                <Row label="Tipo">{toStatusLabel(ticket.ticket_type, "Sin tipo")}</Row>
                <Row label="Impacto">{toStatusLabel(ticket.impact, "Medio")}</Row>
                <Row label="Urgencia">{toStatusLabel(ticket.urgency, "Medio")}</Row>
                <Row label="Resolver hasta">
                  <span className={`inline-flex items-center gap-1.5 ${late ? "font-semibold text-rose-700" : ""}`}>
                    <FiCalendar size={12} aria-hidden="true" /> {ticket.resolution_due_at ? formatDue(ticket.resolution_due_at) : ticket.ticket_type === "implementacion" ? "Sin SLA (implementación)" : "Sin plazo"}
                  </span>
                </Row>
              </dl>

              <div className="rounded-2xl border border-slate-200 bg-white p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Avance que ve el solicitante</p>
                  <span className="text-sm font-semibold text-slate-800">{ticket.progress_pct !== null && ticket.progress_pct !== undefined ? `${ticket.progress_pct} %` : "Sin %"}</span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
                  <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${ticket.progress_pct || 0}%` }} />
                </div>
                <p className="mt-2 text-sm text-slate-700">{ticket.last_progress_note || "Aún no hay avances publicados."}</p>
                {ticket.last_progress_at ? <p className="text-xs text-slate-600">{formatWhen(ticket.last_progress_at)}</p> : null}

                {normalizedStatus !== "cerrado" && onPostProgress ? (
                  progressForm ? (
                    <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
                      <label className="block text-xs font-medium text-slate-600">
                        Qué se avanzó (lo lee el solicitante)
                        <textarea
                          rows={3}
                          value={progressForm.message}
                          onChange={(e) => setProgressForm((f) => ({ ...f, message: e.target.value, error: null }))}
                          className={`mt-1 ${fieldClass}`}
                          placeholder="Ej.: ya está listo el módulo de envío; falta probarlo con tu área"
                        />
                      </label>
                      <label className="block text-xs font-medium text-slate-600">
                        Porcentaje de avance (opcional)
                        <input
                          type="number" min="0" max="100" step="5" inputMode="numeric"
                          value={progressForm.pct}
                          onChange={(e) => setProgressForm((f) => ({ ...f, pct: e.target.value, error: null }))}
                          className={`mt-1 ${fieldClass}`}
                          placeholder="0 a 100"
                        />
                      </label>
                      {progressForm.error ? <p role="alert" className="text-xs font-medium text-rose-700">{progressForm.error}</p> : null}
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setProgressForm(null)}
                          className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={progressForm.saving}
                          onClick={async () => {
                            const message = progressForm.message.trim();
                            const pctText = String(progressForm.pct ?? "").trim();
                            const pct = pctText === "" ? null : Number(pctText);
                            if (message.length < 5) {
                              setProgressForm((f) => ({ ...f, error: "Describe el avance (mínimo 5 caracteres)." }));
                              return;
                            }
                            if (pct !== null && (!Number.isInteger(pct) || pct < 0 || pct > 100)) {
                              setProgressForm((f) => ({ ...f, error: "El porcentaje va de 0 a 100, sin decimales." }));
                              return;
                            }
                            setProgressForm((f) => ({ ...f, saving: true, error: null }));
                            try {
                              await onPostProgress(message, pct);
                              setProgressForm(null);
                            } catch (error) {
                              setProgressForm((f) => ({ ...f, saving: false, error: error?.response?.data?.message || "No se pudo publicar el avance." }));
                            }
                          }}
                          className="min-h-[40px] rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 active:scale-[0.97] disabled:opacity-60"
                        >
                          {progressForm.saving ? "Publicando…" : "Publicar avance"}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setProgressForm({ message: "", pct: ticket.progress_pct ?? "", error: null, saving: false })}
                      className="mt-3 inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 active:scale-[0.97]"
                    >
                      <FiTrendingUp size={14} /> Publicar avance
                    </button>
                  )
                ) : null}
              </div>

              {isOpen && onChangeDueDate ? (
                dueForm ? (
                  <div className="space-y-2 rounded-2xl border border-amber-200 bg-amber-50/40 p-4">
                    <p className="text-sm font-semibold text-slate-900">Fijar fecha comprometida</p>
                    <label className="block text-xs font-medium text-slate-600">
                      Nueva fecha y hora
                      <input
                        type="datetime-local"
                        value={dueForm.value}
                        onChange={(e) => setDueForm((f) => ({ ...f, value: e.target.value, error: null }))}
                        className={`mt-1 ${fieldClass}`}
                      />
                    </label>
                    <label className="block text-xs font-medium text-slate-600">
                      Motivo (alcance, dependencias…)
                      <textarea
                        rows={3}
                        value={dueForm.reason}
                        onChange={(e) => setDueForm((f) => ({ ...f, reason: e.target.value, error: null }))}
                        className={`mt-1 ${fieldClass}`}
                        placeholder="Ej.: la implementación incluye 3 módulos y pruebas con el área"
                      />
                    </label>
                    {dueForm.error ? <p role="alert" className="text-xs font-medium text-rose-700">{dueForm.error}</p> : null}
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setDueForm(null)}
                        className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        disabled={dueForm.saving}
                        onClick={async () => {
                          const date = new Date(dueForm.value);
                          if (!dueForm.value || Number.isNaN(date.getTime()) || date <= new Date()) {
                            setDueForm((f) => ({ ...f, error: "Elige una fecha posterior a ahora." }));
                            return;
                          }
                          if (dueForm.reason.trim().length < 10) {
                            setDueForm((f) => ({ ...f, error: "Explica el motivo (mínimo 10 caracteres)." }));
                            return;
                          }
                          setDueForm((f) => ({ ...f, saving: true, error: null }));
                          try {
                            await onChangeDueDate(date.toISOString(), dueForm.reason.trim());
                            setDueForm(null);
                          } catch (error) {
                            setDueForm((f) => ({ ...f, saving: false, error: error?.response?.data?.message || "No se pudo guardar la fecha." }));
                          }
                        }}
                        className="min-h-[40px] rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 active:scale-[0.97] disabled:opacity-60"
                      >
                        {dueForm.saving ? "Guardando…" : "Guardar fecha"}
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setDueForm({ value: toLocalInput(ticket.resolution_due_at), reason: "", error: null, saving: false })}
                    className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 active:scale-[0.97]"
                  >
                    <FiCalendar size={14} /> Cambiar fecha comprometida
                  </button>
                )
              ) : null}

              <div className="grid grid-cols-3 gap-2">
                {[
                  { label: "Respuesta", value: ticket.response_minutes },
                  { label: "Ciclo total", value: ticket.cycle_minutes },
                  { label: "Entrega TI", value: ticket.delivery_minutes },
                ].map((m) => (
                  <div key={m.label} className="rounded-2xl border border-slate-100 bg-sky-50/50 p-3 text-center">
                    <p className="text-sm font-semibold text-slate-800">{formatDurationMinutes(m.value)}</p>
                    <p className="text-xs text-slate-600">{m.label}</p>
                  </div>
                ))}
              </div>

              <label className="flex flex-col gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Cambiar estado</span>
                <select value={ticket.status} disabled={busy} onChange={(event) => onStatusChange?.(event.target.value)} className={fieldClass}>
                  {statusOptions.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
                <span className="text-xs text-slate-600">Solo aparecen los estados a los que este ticket puede pasar. Pasarlo a espera pide un motivo.</span>
              </label>

              {!unassigned ? (
                <button
                  type="button"
                  onClick={onAssignToMe}
                  disabled={busy}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 active:scale-[0.97] disabled:opacity-60"
                >
                  <FiUserCheck size={14} /> Asignármelo a mí
                </button>
              ) : null}
            </div>
          ) : null}

          {localTab === "historial" ? (
            eventsLoading ? (
              <Skeleton />
            ) : events.length === 0 ? (
              <EmptyIllustrated icon={FiClock} tone="slate" title="Sin movimientos" description="Cuando el ticket cambie de estado o reciba comentarios, quedará registrado aquí." />
            ) : (
              <ol className="relative space-y-3 border-l border-slate-200 pl-5">
                {events.map((event) => {
                  const info = EVENT_INFO[event.event_type] || { label: toStatusLabel(event.event_type, "Movimiento"), icon: FiClock, tone: "bg-slate-100 text-slate-600" };
                  const Icon = info.icon;
                  const hasStatus = event.old_status || event.new_status;
                  return (
                    <li key={event.id} className="relative">
                      <span className={`absolute -left-[34px] flex h-7 w-7 items-center justify-center rounded-lg ${info.tone}`} aria-hidden="true">
                        <Icon size={13} />
                      </span>
                      <div className="rounded-2xl border border-slate-200 bg-white px-3 py-2">
                        <p className="text-sm font-semibold text-slate-800">
                          {info.label}
                          {event.progress_pct !== null && event.progress_pct !== undefined ? ` · ${event.progress_pct} %` : ""}
                        </p>
                        {event.comment && event.event_type !== "commented" ? (
                          <p className="whitespace-pre-line text-sm text-slate-700">{event.comment}</p>
                        ) : null}
                        {hasStatus ? (
                          <p className="text-xs text-slate-600">
                            {toStatusLabel(event.old_status, "Nuevo")} → {toStatusLabel(event.new_status)}
                          </p>
                        ) : null}
                        <p className="text-xs text-slate-600">
                          {event.actor_name || "Sistema"}
                          {formatWhen(event.created_at) ? ` · ${formatWhen(event.created_at)}` : ""}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )
          ) : null}

          {localTab === "comentarios" ? (
            <div className="space-y-3">
              {commentsLoading ? (
                <Skeleton />
              ) : comments.length === 0 ? (
                <EmptyIllustrated icon={FiMessageSquare} tone="sky" title="Aún no hay comentarios" description="Deja una nota para el equipo de TI o una respuesta para quien pidió el soporte." />
              ) : (
                comments.map((comment) => {
                  const internal = comment.visibility === "internal";
                  return (
                    <div key={comment.id} className={`rounded-2xl border px-3 py-2 ${internal ? "border-amber-100 bg-amber-50/60" : "border-sky-100 bg-sky-50/60"}`}>
                      <p className="flex flex-wrap items-center gap-x-2 text-xs text-slate-600">
                        <span className="font-semibold text-slate-800">{comment.author_name || comment.author_email || "Usuario"}</span>
                        <span className={`rounded-full px-2 py-0.5 font-semibold ${internal ? "bg-amber-100 text-amber-700" : "bg-sky-100 text-sky-700"}`}>
                          {internal ? "Solo TI" : "Lo ve el solicitante"}
                        </span>
                        {formatWhen(comment.created_at) ? <span>{formatWhen(comment.created_at)}</span> : null}
                      </p>
                      <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-slate-800">{comment.message}</p>
                    </div>
                  );
                })
              )}

              <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3">
                <select
                  value={commentDraft.visibility}
                  onChange={(event) => onCommentVisibilityChange?.(event.target.value)}
                  aria-label="Quién puede ver este comentario"
                  className={fieldClass}
                >
                  <option value="internal">Solo TI (interno)</option>
                  <option value="public">Lo ve también el solicitante</option>
                </select>
                <textarea
                  value={commentDraft.text}
                  onChange={(event) => onCommentDraftChange?.(event.target.value)}
                  rows={3}
                  placeholder="Escribe una nota o una respuesta…"
                  aria-label="Nuevo comentario"
                  className={`${fieldClass} resize-none`}
                />
                <button
                  type="button"
                  disabled={busy || commentDraft.text.trim().length < 2}
                  onClick={onSubmitComment}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 active:scale-[0.97] disabled:opacity-50"
                >
                  <FiSend size={14} /> {busy ? "Guardando…" : "Publicar comentario"}
                </button>
              </div>
            </div>
          ) : null}

          {localTab === "evidencia" ? (
            !ticket.evidence_photos?.length ? (
              <EmptyIllustrated icon={FiImage} tone="slate" title="Sin evidencia adjunta" description="Quien pidió el soporte no subió fotos de este ticket." />
            ) : evidenceLoading ? (
              <Skeleton rows={2} />
            ) : evidenceError ? (
              <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                No se pudo cargar la evidencia. Cierra el panel y ábrelo de nuevo.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3">
                {ticket.evidence_photos.map((attachment, index) => (
                  <a
                    key={attachment.id}
                    href={evidencePreviewUrls[attachment.id] || undefined}
                    target="_blank"
                    rel="noreferrer"
                    className="group overflow-hidden rounded-2xl border border-slate-200 bg-white transition hover:shadow-md hover:shadow-sky-100"
                  >
                    {evidencePreviewUrls[attachment.id] ? (
                      <img
                        src={evidencePreviewUrls[attachment.id]}
                        alt={`Evidencia ${index + 1} del ticket ${ticket.code}`}
                        className="h-48 w-full bg-slate-50 object-contain"
                      />
                    ) : null}
                    <div className="flex items-center justify-between gap-3 px-3 py-2 text-xs text-slate-600">
                      <span className="truncate font-medium">{attachment.file_name || `Evidencia ${index + 1}`}</span>
                      <FiExternalLink size={13} className="shrink-0 text-blue-600" aria-hidden="true" />
                    </div>
                  </a>
                ))}
                <p className="flex items-center gap-1 text-xs text-slate-600">
                  <FiImage size={12} /> {ticket.evidence_photos.length} evidencia{ticket.evidence_photos.length !== 1 ? "s" : ""}
                </p>
              </div>
            )
          ) : null}
        </div>
      </motion.aside>
    </div>
  );
};

export default TicketInspector;
