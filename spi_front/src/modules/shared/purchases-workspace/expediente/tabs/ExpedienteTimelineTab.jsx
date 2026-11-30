import React, { useMemo } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  FiBriefcase, FiCalendar, FiCheckCircle, FiFileText, FiGitCommit, FiMail, FiPackage, FiPenTool,
  FiPlusCircle, FiSearch, FiTool, FiTruck, FiUser, FiXCircle,
} from 'react-icons/fi';
import { StageHeader, StageLayout } from '../components/StageKit';
import { EmptyIllustrated, fadeUp } from '../../../../../core/ui/components/PageKit';
import { getPurchaseStatusLabel } from '../../purchaseStatusLabels';

const getEvents = (timeline) => {
  if (Array.isArray(timeline)) return timeline;
  if (Array.isArray(timeline?.events)) return timeline.events;
  if (Array.isArray(timeline?.rows)) return timeline.rows;
  return [];
};

// Tipos que el backend manda sin etiqueta (compra privada) o con nombres antiguos.
const EVENT_LABELS_ES = {
  request_created: 'Solicitud creada',
  current_state: 'Estado actual del expediente',
  client_registered: 'Cliente registrado',
  site_inspection_recorded: 'Inspección técnica registrada',
  inspection_requested: 'Inspección solicitada',
  inspection_coordinated: 'Inspección coordinada',
  delivery_dates_set: 'Fechas de entrega definidas',
  estimated_arrival_set: 'Fecha estimada de llegada definida',
  equipment_arrived: 'Equipo llegó a bodega',
  provider_response: 'Respuesta del proveedor registrada',
  provider_response_saved: 'Respuesta del proveedor registrada',
  reservation_requested: 'Reserva de equipo solicitada',
  availability_requested: 'Disponibilidad solicitada al proveedor',
  availability_confirmed: 'Disponibilidad confirmada',
  offer_uploaded: 'Oferta cargada',
  offer_sent: 'Oferta enviada al cliente',
  signed_offer_uploaded: 'Oferta firmada por el cliente',
  offer_signed: 'Oferta firmada por el cliente',
  contract_draft_uploaded: 'Borrador de contrato cargado',
  contract_client_signed_uploaded: 'Contrato firmado por el cliente',
  contract_signed_uploaded: 'Contrato firmado',
  contract_uploaded: 'Contrato cargado',
  contract_signed: 'Contrato firmado',
  installation_started: 'Instalación iniciada',
  dispatch_registered: 'Despacho registrado',
  delivery_confirmed: 'Entrega confirmada',
};

const CATEGORIES = [
  { test: /reject|rechaz|cancel/, icon: FiXCircle, tone: 'bg-rose-50 text-rose-600' },
  { test: /created|creada/, icon: FiPlusCircle, tone: 'bg-sky-50 text-sky-600' },
  { test: /availability|provider|proforma|reserv/, icon: FiSearch, tone: 'bg-sky-50 text-sky-600' },
  { test: /offer|oferta|sercop|portal|puja|adjudic/, icon: FiPenTool, tone: 'bg-indigo-50 text-indigo-600' },
  { test: /contract|contrato|acta/, icon: FiFileText, tone: 'bg-indigo-50 text-indigo-600' },
  { test: /inspection|fst14|verification|install|tecn/, icon: FiTool, tone: 'bg-amber-50 text-amber-600' },
  { test: /dispatch|arrived|arrival|logistics|despach/, icon: FiTruck, tone: 'bg-amber-50 text-amber-600' },
  { test: /deliver|entreg/, icon: FiCheckCircle, tone: 'bg-emerald-50 text-emerald-600' },
  { test: /client/, icon: FiUser, tone: 'bg-sky-50 text-sky-600' },
  { test: /email|mail|correo/, icon: FiMail, tone: 'bg-sky-50 text-sky-600' },
  { test: /equipment|equipo/, icon: FiPackage, tone: 'bg-amber-50 text-amber-600' },
];

const getEventTime = (event) => event.timestamp || event.created_at || event.occurred_at || event.updated_at || '';
const getRawType = (event) => String(event.type || event.eventType || event.event_type || event.action || '').toLowerCase();

const getLabel = (event) => {
  if (event.label) return event.label;
  const type = getRawType(event);
  if (type === 'state_transition') {
    const next = event.nextState || event.newState || event.to_status;
    return next ? `Pasó a: ${getPurchaseStatusLabel(next)}` : 'Cambio de etapa';
  }
  if (EVENT_LABELS_ES[type]) return EVENT_LABELS_ES[type];
  if (event.description) return event.description;
  return 'Actividad del expediente';
};

const getActor = (event) => event.actorName || event.actor_name || event.actor_email || event.created_by_email || event.actor || null;

const roleLabel = (role) => String(role || '').replace(/_/g, ' ').trim();
// "· Nombre (rol)", sin repetir el rol cuando el nombre ya es el rol.
const actorLine = (actor, role) => {
  const r = roleLabel(role);
  if (!actor) return r ? ` · ${r}` : '';
  const plain = (v) => v.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  if (!r || plain(actor).includes(plain(r))) return ` · ${actor}`;
  return ` · ${actor} (${r})`;
};

const getCategory = (event) => {
  if (event.source === 'business_case') return { icon: FiBriefcase, tone: 'bg-indigo-50 text-indigo-600' };
  const key = `${getRawType(event)} ${String(event.label || '').toLowerCase()}`;
  return CATEGORIES.find((c) => c.test.test(key)) || { icon: FiGitCommit, tone: 'bg-slate-100 text-slate-500' };
};

const parseDate = (value) => {
  const d = value ? new Date(value) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
};

const dayLabel = (date) => {
  if (!date) return 'Sin fecha';
  const today = new Date();
  const yesterday = new Date(); yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'Hoy';
  if (date.toDateString() === yesterday.toDateString()) return 'Ayer';
  return date.toLocaleDateString('es-EC', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
};

const ExpedienteTimelineTab = ({ timeline }) => {
  const reduce = useReducedMotion();
  const groups = useMemo(() => {
    const events = getEvents(timeline)
      .map((event) => ({ event, date: parseDate(getEventTime(event)) }))
      .sort((a, b) => (b.date?.getTime() || 0) - (a.date?.getTime() || 0));
    const map = new Map();
    events.forEach((item) => {
      const key = item.date ? item.date.toDateString() : 'none';
      if (!map.has(key)) map.set(key, { label: dayLabel(item.date), items: [] });
      map.get(key).items.push(item);
    });
    return [...map.values()];
  }, [timeline]);
  const total = groups.reduce((n, g) => n + g.items.length, 0);
  let index = 0;

  return (
    <StageLayout>
      <StageHeader
        stage="timeline"
        title="Línea de tiempo"
        subtitle="Todo lo que ha pasado en el expediente, lo más reciente arriba."
        badgeLabel={total ? `${total} evento${total === 1 ? '' : 's'}` : undefined}
        badgeVariant={total ? 'active' : undefined}
      />

      {!total ? (
        <div className="rounded-3xl border border-slate-200 bg-white">
          <EmptyIllustrated icon={FiCalendar} accents={[FiGitCommit]} tone="slate" title="Todavía no hay movimientos" description="Cada paso que se registre en las etapas del expediente aparecerá aquí con su fecha y responsable." />
        </div>
      ) : (
        <section className="rounded-3xl border border-slate-200 bg-white p-4 sm:p-6">
          {groups.map((group) => (
            <div key={group.label} className="mb-5 last:mb-0">
              <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-sky-700 first-letter:uppercase">{group.label}</p>
              <ol className="relative space-y-3 border-l-2 border-sky-100 pl-6">
                {group.items.map(({ event, date }) => {
                  const { icon: Icon, tone } = getCategory(event);
                  const actor = getActor(event);
                  const reason = event.reason && event.reason !== 'Estado actual' ? event.reason : null;
                  const i = index++;
                  return (
                    <motion.li key={event.id || `${i}-${getEventTime(event)}`} {...fadeUp(reduce, Math.min(i, 8))} className="relative">
                      <span className={`absolute -left-[42px] top-1 flex h-8 w-8 items-center justify-center rounded-xl ring-4 ring-white ${tone}`}>
                        <Icon size={15} />
                      </span>
                      <div className="rounded-2xl border border-slate-100 bg-slate-50/60 px-4 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-semibold text-slate-800">{getLabel(event)}</p>
                          {event.source === 'business_case' && (
                            <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">Business Case</span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {date ? date.toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit' }) : 'Sin hora'}
                          {actorLine(actor, event.actorRole)}
                        </p>
                        {reason && <p className="mt-1 text-xs text-slate-600">Motivo: {reason}</p>}
                      </div>
                    </motion.li>
                  );
                })}
              </ol>
            </div>
          ))}
        </section>
      )}
    </StageLayout>
  );
};

export default ExpedienteTimelineTab;
