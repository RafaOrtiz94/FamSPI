import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { FiActivity, FiArrowRight, FiCheckCircle, FiClock, FiExternalLink, FiFileText, FiLock, FiZap } from 'react-icons/fi';
import CommercialTab from './CommercialTab';
import { StageHeader, StageLayout, useStageInfo } from '../components/StageKit';
import { fadeUp } from '../../../../../core/ui/components/PageKit';

const STATUS_CONFIG = {
  done:    { label: 'Completada', chip: 'bg-emerald-50 text-emerald-600', badge: 'bg-emerald-50 text-emerald-700', Icon: FiCheckCircle },
  active:  { label: 'En curso',   chip: 'bg-amber-50 text-amber-600',     badge: 'bg-amber-50 text-amber-700',     Icon: FiActivity    },
  pending: { label: 'Pendiente',  chip: 'bg-sky-50 text-sky-600',         badge: 'bg-slate-100 text-slate-600',    Icon: FiClock       },
  locked:  { label: 'Aún no empieza', chip: 'bg-slate-100 text-slate-400', badge: 'bg-slate-100 text-slate-500',   Icon: FiLock        },
};

/* Fechas + actor reales que cada tab ya expone (completedAt de sus
   WorkflowStep, y las columnas *_by_email ya existentes en la base) — se
   reutilizan tal cual para no inventar campos. Cada tab devuelve una lista
   de eventos {at, actor}; se toma el más reciente como "última actividad". */
const TAB_ACTIVITY_GETTERS = {
  comercial: (p) => [{ at: p?.created_at, actor: p?.created_by_email || p?.created_by }],
  flujo_comercial: (p) => [
    { at: p?.offer_signed_uploaded_at, actor: p?.flujo_comercial_last_actor_email },
    { at: p?.client_registered_at, actor: p?.flujo_comercial_last_actor_email },
    { at: p?.inspection_requested_at, actor: p?.flujo_comercial_last_actor_email },
  ],
  disponibilidad: (p) => [
    { at: p?.availability_email_sent_at, actor: p?.disponibilidad_last_actor_email },
    { at: p?.provider_response_at, actor: p?.disponibilidad_last_actor_email },
    { at: p?.extra?.proforma_request_sent_at, actor: p?.disponibilidad_last_actor_email },
    { at: p?.extra?.proforma_uploaded_at, actor: p?.disponibilidad_last_actor_email },
    { at: p?.extra?.proforma_signed_uploaded_at, actor: p?.disponibilidad_last_actor_email },
  ],
  acp: (p) => [
    { at: p?.availability_email_sent_at, actor: p?.disponibilidad_last_actor_email },
    { at: p?.provider_response_at, actor: p?.disponibilidad_last_actor_email },
  ],
  contrato: (p) => [
    { at: p?.contract_uploaded_at, actor: p?.contrato_last_actor_email },
    { at: p?.contract_client_signed_uploaded_at, actor: p?.contrato_last_actor_email },
    { at: p?.manager_contract_decision_at, actor: p?.contrato_last_actor_email },
    { at: p?.contract_signed_uploaded_at, actor: p?.contrato_last_actor_email },
    { at: p?.provider_contract_received_at, actor: p?.contrato_last_actor_email },
    { at: p?.provider_contract_uploaded_at, actor: p?.contrato_last_actor_email },
  ],
  tecnica: (p) => [
    { at: p?.inspection_coordinated_at, actor: p?.inspection_coordinated_by_email },
    { at: p?.inspection_registered_at, actor: p?.site_inspection_updated_by_email },
    { at: p?.installation_workflow?.visual_reception?.inspection_date, actor: null },
    { at: p?.installation_workflow?.verification_decision?.decided_at, actor: null },
  ],
};

const latestActivity = (events = []) => {
  const valid = events
    .filter((e) => e.at)
    .map((e) => ({ ...e, date: new Date(e.at) }))
    .filter((e) => !Number.isNaN(e.date.getTime()));
  if (!valid.length) return { date: null, actor: null };
  return valid.reduce((latest, e) => (e.date > latest.date ? e : latest));
};

const fmtDateTime = (date) => {
  if (!date) return null;
  try {
    return new Intl.DateTimeFormat('es-EC', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date);
  } catch { return null; }
};

/* Resumen del expediente: visible para cualquier rol. Arriba lo que le toca al usuario,
   luego cada etapa (estado, responsable, última actividad) y al final los datos comerciales. */
/* F.ST-19 Requerimiento de Proceso de Compra: lo genera el backend (extra.fst19) al crear la compra,
   o en comodato privado cuando el comercial sube el documento estadistico del Business Case. */
const Fst19Card = ({ purchase, type }) => {
  const extra = purchase?.extra && typeof purchase.extra === 'object' ? purchase.extra : {};
  const fst19 = extra.fst19;
  const link = fst19?.link || (fst19?.file_id ? `https://drive.google.com/file/d/${fst19.file_id}/view` : null);
  const pendingText = type !== 'public' && purchase?.offer_kind === 'comodato'
    ? 'Se genera cuando el comercial suba el documento estadístico del Business Case.'
    : 'Aún no se ha generado.';
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4">
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${link ? 'bg-indigo-50 text-indigo-600' : 'bg-slate-100 text-slate-400'}`}>
        <FiFileText size={18} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-slate-800">F.ST-19 · Requerimiento de Proceso de Compra</p>
        <p className="mt-0.5 text-xs text-slate-500">
          {link ? `Generado el ${fmtDateTime(fst19.generated_at ? new Date(fst19.generated_at) : null) || '—'}` : pendingText}
        </p>
      </div>
      {link && (
        <a
          href={link}
          target="_blank"
          rel="noreferrer"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-sky-200 hover:text-blue-700"
        >
          Ver documento <FiExternalLink size={12} />
        </a>
      )}
    </div>
  );
};

const ExpedienteSummaryTab = ({
  purchase, type, userRoles, hasRole, refresh,
  tabs = [], lockedTabs, doneTabs, pendingTabs, tabRoleLabels = {}, onJumpToTab, nextAction,
}) => {
  const reduce = useReducedMotion();
  const { waitingState } = useStageInfo();
  const rows = tabs.filter((t) => t.id !== 'resumen' && t.id !== 'timeline' && t.id !== 'auditoria');
  const doneCount = rows.filter((t) => !lockedTabs?.has(t.id) && doneTabs?.has(t.id)).length;
  const percent = rows.length ? Math.round((doneCount / rows.length) * 100) : 0;
  const nextTab = nextAction ? tabs.find((t) => t.id === nextAction.tabId) : null;

  return (
    <StageLayout>
      <StageHeader
        stage="resumen"
        title="Resumen"
        subtitle="Cómo va cada etapa, quién la lleva y qué sigue."
        status={doneCount === rows.length && rows.length > 0 ? 'completado' : 'pendiente'}
        actions={(
          <span className="inline-flex items-center gap-2 rounded-full border border-sky-100 bg-white px-3 py-1 text-xs font-semibold text-slate-600">
            <span className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-100">
              <span className="block h-full rounded-full bg-emerald-400" style={{ width: `${percent}%` }} />
            </span>
            {doneCount}/{rows.length} etapas
          </span>
        )}
      />

      {nextAction ? (
        <motion.div
          {...fadeUp(reduce, 1)}
          className={`flex flex-col gap-3 rounded-3xl border p-4 sm:flex-row sm:items-center sm:p-5 ${
            nextAction.urgent ? 'border-amber-200 bg-amber-50' : 'border-blue-100 bg-white'
          }`}
        >
          <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${nextAction.urgent ? 'bg-amber-100 text-amber-600' : 'bg-blue-600 text-white'}`}>
            <FiZap size={19} />
          </span>
          <div className="min-w-0 flex-1">
            <p className={`text-[11px] font-semibold uppercase tracking-[0.16em] ${nextAction.urgent ? 'text-amber-700' : 'text-blue-700'}`}>
              Te toca · {nextAction.actor}
            </p>
            <p className="mt-0.5 text-sm font-medium text-slate-800">{nextAction.description}</p>
          </div>
          {nextTab && (
            <button
              type="button"
              onClick={() => onJumpToTab?.(nextTab.id)}
              className={`inline-flex shrink-0 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold text-white transition active:scale-[0.97] ${
                nextAction.urgent ? 'bg-amber-500 hover:bg-amber-600' : 'bg-blue-600 hover:bg-blue-700'
              }`}
            >
              Ir a {nextTab.label} <FiArrowRight size={14} />
            </button>
          )}
        </motion.div>
      ) : waitingState ? (
        <motion.div {...fadeUp(reduce, 1)} className="flex items-center gap-3 rounded-3xl border border-slate-200 bg-white p-4 sm:p-5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-slate-100 text-slate-500"><FiClock size={19} /></span>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">En espera · {waitingState.waitingFor}</p>
            <p className="mt-0.5 text-sm text-slate-700">{waitingState.description}</p>
          </div>
        </motion.div>
      ) : null}

      {rows.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((tab, i) => {
            const isLocked = lockedTabs?.has(tab.id);
            const isDone   = !isLocked && doneTabs?.has(tab.id);
            const hasPending = !isLocked && !isDone && pendingTabs?.has(tab.id);
            const statusKey = isLocked ? 'locked' : isDone ? 'done' : hasPending ? 'active' : 'pending';
            const cfg = STATUS_CONFIG[statusKey];
            const TabIcon = isDone ? FiCheckCircle : tab.icon;
            const { date: lastActivityDate, actor } = latestActivity(TAB_ACTIVITY_GETTERS[tab.id]?.(purchase) || []);
            const lastActivity = fmtDateTime(lastActivityDate);
            const isNextForMe = nextAction?.tabId === tab.id;
            return (
              <motion.button
                key={tab.id}
                type="button"
                {...fadeUp(reduce, i + 2)}
                whileHover={isLocked || reduce ? undefined : { y: -2 }}
                onClick={() => !isLocked && onJumpToTab?.(tab.id)}
                disabled={isLocked}
                title={isLocked ? 'Esta etapa aún no empieza' : `Abrir ${tab.label}`}
                className={`flex flex-col gap-3 rounded-2xl border bg-white p-4 text-left transition-shadow ${
                  isLocked
                    ? 'cursor-not-allowed border-dashed border-slate-200 opacity-70'
                    : isNextForMe
                    ? 'border-blue-300 ring-4 ring-blue-50 hover:shadow-md hover:shadow-sky-100'
                    : 'border-slate-200 hover:shadow-md hover:shadow-sky-100'
                }`}
              >
                <div className="flex items-start gap-3">
                  <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${cfg.chip}`}><TabIcon size={18} /></span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                      <p className="text-sm font-semibold text-slate-900">{tab.label}</p>
                      {isNextForMe ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-blue-600 px-2 py-0.5 text-[10px] font-semibold text-white"><FiZap size={10} /> Te toca</span>
                      ) : (
                        <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${cfg.badge}`}><cfg.Icon size={10} /> {cfg.label}</span>
                      )}
                    </div>
                    {tabRoleLabels[tab.id] && <p className="text-[11px] text-slate-500">{tabRoleLabels[tab.id]}</p>}
                  </div>
                </div>
                <p className="break-words text-[11px] text-slate-500 [overflow-wrap:anywhere]">
                  {lastActivity ? <>Última actividad: {lastActivity}{actor ? ` · ${actor}` : ''}</> : isLocked ? 'Se habilita cuando terminen las etapas anteriores.' : 'Sin actividad registrada todavía.'}
                </p>
              </motion.button>
            );
          })}
        </div>
      )}

      <Fst19Card purchase={purchase} type={type} />

      {/* Cliente, equipo, tipo de oferta: información transversal, visible para todos los roles. */}
      <CommercialTab embedded purchase={purchase} type={type} userRoles={userRoles} hasRole={hasRole} refresh={refresh} />
    </StageLayout>
  );
};

export default ExpedienteSummaryTab;
