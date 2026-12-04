import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  FiAlertCircle,
  FiArrowRight,
  FiBriefcase,
  FiCalendar,
  FiCheckCircle,
  FiClock,
  FiFileText,
  FiFolder,
  FiLayers,
  FiPackage,
  FiPlus,
  FiRefreshCw,
  FiSearch,
  FiShield,
  FiShoppingCart,
  FiTruck,
  FiX,
  FiZap,
} from 'react-icons/fi';

import { useAuth } from '../../../core/auth/AuthContext';
import { listBusinessCases } from '../../../core/api/businessCaseApi';
import { listEquipmentPurchases } from '../../../core/api/equipmentPurchasesApi';
import { listPrivatePurchases } from '../../../core/api/privatePurchasesApi';
import { PrivatePurchaseRequestModal } from '../../../core/ui/components/RequestModals';
import { useUI } from '../../../core/ui/UIContext';
import { AnimatedTabs, EmptyIllustrated, HeroButton, KpiTile, PageHero } from '../../../core/ui/components/PageKit';
import PurchaseTypeSelector from '../../../shared/purchases/PurchaseTypeSelector';
import { usePreflowPurchaseStart } from '../../../shared/purchases/usePreflowPurchaseStart';
import { PURCHASE_START_MODE } from '../../../shared/purchases/purchaseTypes';
import { WORKSPACE_PAGE_CLASS } from '../../../core/ui/workspaceLayout';
import PurchaseExpedienteDetail, {
  TABS_PRIVATE,
  TABS_PUBLIC,
  computeNextAction,
  computeTabStates,
} from './expediente/PurchaseExpedienteDetail';
import { normalizePreparingBusinessCase } from './preparingBusinessCase';
import { getPurchaseStatusLabel } from './purchaseStatusLabels';
import { normalizeRoles, hasAnyRole } from './purchaseRoleGroups';

const EASE_OUT = [0.23, 1, 0.32, 1];
const ALL_WORKFLOW_ROLES = ['comercial', 'tecnico', 'logistica', 'operaciones', 'gerencia', 'admin'];
const CLOSED_STATUSES = new Set(['completed', 'delivered_signed', 'rejected', 'cancelled', 'business_case_rejected']);
const FAILED_STATUSES = new Set(['rejected', 'cancelled', 'business_case_rejected']);
// Etapas operativas que cuentan para la barra de avance (sin vistas de consulta).
const NON_STAGE_TABS = new Set(['resumen', 'timeline', 'auditoria', 'cumplimiento']);

const getPublicClientName = (item) => (
  item?.client_name ||
  item?.equipment?.[0]?.provider_name ||
  item?.provider_name ||
  item?.contracting_entity ||
  'Cliente sin registrar'
);

const getPrivateClientName = (item) => (
  item?.client_data?.commercial_name ||
  item?.client_data?.legal_person_business_name ||
  item?.client_snapshot?.commercial_name ||
  item?.client_snapshot?.legal_person_business_name ||
  'Cliente sin registrar'
);

const getEquipmentLabel = (item) => {
  const equipment = Array.isArray(item?.equipment) ? item.equipment : [];
  const label = equipment
    .map((entry) => entry?.model || entry?.name || entry?.equipment_name || entry?.description)
    .filter(Boolean)
    .join(', ');
  return label || item?.equipment_model || item?.equipment_name || 'Equipo por definir';
};

const MODALITY_LABELS = {
  venta: 'Venta',
  alquiler: 'Alquiler',
  alquiler_transferencia_dominio: 'Alquiler con transferencia',
  comodato: 'Comodato',
};

export const normalizePublicPurchase = (item) => ({
  id: item.id,
  type: 'public',
  title: getPublicClientName(item),
  subtitle: getEquipmentLabel(item),
  status: item.status || 'request_created',
  modality: 'Compra pública',
  created_at: item.created_at,
  updated_at: item.updated_at || item.created_at,
  raw: item,
});

export const normalizePrivatePurchase = (item) => ({
  id: item.id,
  type: 'private',
  title: getPrivateClientName(item),
  subtitle: getEquipmentLabel(item),
  status: item.status || 'request_created',
  modality: MODALITY_LABELS[item.offer_kind] || 'Compra privada',
  created_at: item.created_at,
  updated_at: item.updated_at || item.created_at,
  raw: item,
});

// Avance del expediente y si le toca al usuario: mismos calculos que usa el expediente abierto.
export const enrichItem = (item, roles) => {
  if (item.preparing) return { ...item, progress: 0, myTurn: null, closed: false, failed: false };
  const stages = (item.type === 'public' ? TABS_PUBLIC : TABS_PRIVATE).filter((tab) => !NON_STAGE_TABS.has(tab.id));
  const closed = CLOSED_STATUSES.has(item.status);
  const failed = FAILED_STATUSES.has(item.status);
  let progress = 0;
  let myTurn = null;
  try {
    const { done } = computeTabStates(item.raw, item.type);
    progress = closed && !failed ? 1 : stages.filter((tab) => done.has(tab.id)).length / (stages.length || 1);
    myTurn = closed ? null : computeNextAction(item.raw, item.type, roles);
  } catch {
    // Fila con datos incompletos: se lista sin avance ni accion.
  }
  return { ...item, progress, myTurn, closed, failed };
};

const formatDateShort = (value) => {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('es-EC', { day: 'numeric', month: 'short' }).format(date);
};

const roleSubtitle = (roles) => {
  if (hasAnyRole(roles, ['acp_comercial'])) return 'Disponibilidad, portal de compras públicas, contratos y control de insumos de cada expediente.';
  if (hasAnyRole(roles, ['logistica', 'operaciones'])) return 'Llegada de equipos, despachos, entregas y control de insumos.';
  if (hasAnyRole(roles, ['tecnico'])) return 'Inspecciones, instalación, actas y entrenamiento de cada equipo.';
  if (hasAnyRole(roles, ['gerencia'])) return 'Supervisa el avance y firma ofertas y contratos de cada expediente.';
  return 'Tu expediente reúne la compra pública o privada desde la oferta hasta la entrega, el entrenamiento y los insumos.';
};

const STATUS_FILTERS = [
  { key: 'mine', label: 'Te toca', icon: FiZap },
  { key: 'active', label: 'En curso', icon: FiClock },
  { key: 'closed', label: 'Cerrados', icon: FiCheckCircle },
  { key: 'all', label: 'Todos', icon: FiLayers },
];

const ProgressBar = ({ value, failed }) => (
  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
    <motion.div
      className={`h-full rounded-full ${failed ? 'bg-rose-300' : value >= 1 ? 'bg-emerald-500' : 'bg-blue-500'}`}
      initial={{ width: 0 }}
      animate={{ width: `${Math.round(value * 100)}%` }}
      transition={{ duration: 0.6, ease: EASE_OUT }}
    />
  </div>
);

const ExpedienteCard = React.forwardRef(({ item, active, onOpen }, ref) => {
  const TypeIcon = item.preparing ? FiFolder : item.type === 'public' ? FiBriefcase : FiPackage;
  const typeTone = item.preparing
    ? 'bg-amber-50 text-amber-600'
    : item.type === 'public' ? 'bg-sky-50 text-sky-600' : 'bg-emerald-50 text-emerald-600';
  const statusTone = item.failed
    ? 'bg-rose-50 text-rose-700'
    : item.closed ? 'bg-emerald-50 text-emerald-700'
    : item.preparing ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-600';
  return (
    <motion.button
      ref={ref}
      layout
      type="button"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.97 }}
      transition={{ duration: 0.2, ease: EASE_OUT }}
      onClick={onOpen}
      aria-pressed={active}
      className={`group relative w-full overflow-hidden rounded-2xl border p-3 text-left transition-colors duration-150 ${
        active
          ? 'border-blue-300 bg-blue-50/60 shadow-[0_0_0_3px_rgba(59,130,246,0.10)]'
          : 'border-slate-200 bg-white hover:border-blue-200 hover:bg-sky-50/40'
      }`}
    >
      {item.myTurn && <span className="absolute inset-y-0 left-0 w-1 bg-blue-500" aria-hidden="true" />}
      <div className="flex items-start gap-3">
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${typeTone}`}>
          <TypeIcon size={17} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-sm font-semibold text-slate-900">{item.title}</span>
            {active && <FiCheckCircle size={14} className="shrink-0 text-blue-600" aria-hidden="true" />}
          </div>
          <p className="mt-0.5 truncate text-xs text-slate-500">{item.subtitle}</p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-medium text-slate-500 ring-1 ring-slate-200">
              {item.type === 'public' ? 'Pública' : 'Privada'} · {item.modality}
            </span>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${statusTone}`}>
              {item.preparing ? 'Business Case en preparación' : getPurchaseStatusLabel(item.status)}
            </span>
          </div>
        </div>
      </div>
      {item.myTurn && (
        <div className="mt-2 flex items-center gap-2 rounded-xl bg-blue-50 px-2.5 py-1.5 text-[11px] text-blue-800">
          <FiZap size={12} className="shrink-0" aria-hidden="true" />
          <span className="truncate"><span className="font-semibold">Te toca:</span> {item.myTurn.description}</span>
        </div>
      )}
      <div className="mt-2.5 flex items-center gap-3">
        {item.preparing ? (
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700">
            Abrir Business Case <FiArrowRight size={11} aria-hidden="true" />
          </span>
        ) : (
          <>
            <div className="flex-1"><ProgressBar value={item.progress} failed={item.failed} /></div>
            <span className="w-9 text-right text-[11px] font-semibold tabular-nums text-slate-500">{Math.round(item.progress * 100)}%</span>
          </>
        )}
        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-slate-400" title="Última modificación">
          <FiCalendar size={11} aria-hidden="true" />
          {formatDateShort(item.updated_at)}
        </span>
      </div>
    </motion.button>
  );
});
ExpedienteCard.displayName = 'ExpedienteCard';

const PurchasesWorkspace = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { showToast, showLoader, hideLoader } = useUI();
  // Alta de expediente desde Compras: mismo selector y mismos flujos que Solicitudes.
  const { startPreflow } = usePreflowPurchaseStart({ navigate, showToast, showLoader, hideLoader });
  const [purchaseTypeSelectorOpen, setPurchaseTypeSelectorOpen] = useState(false);
  const [privatePurchaseKind, setPrivatePurchaseKind] = useState(null);
  const prefersReducedMotion = useReducedMotion();
  const userRoles = useMemo(() => normalizeRoles(user), [user]);
  const canAccessWorkspace = hasAnyRole(userRoles, ALL_WORKFLOW_ROLES);
  const canCreate = hasAnyRole(userRoles, ['comercial']);

  const [items, setItems] = useState([]);
  const [preparingItems, setPreparingItems] = useState([]);
  const [selected, setSelected] = useState(null);
  const [typeFilter, setTypeFilter] = useState(() => new URLSearchParams(location.search).get('tab') || 'all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  // Pantalla completa: oculta la lista y el expediente usa todo el ancho (Esc para salir).
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (!expanded) return undefined;
    const onKey = (event) => { if (event.key === 'Escape' && !document.querySelector('[role="dialog"]')) setExpanded(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [expanded]);

  const loadPurchases = useCallback(async () => {
    if (!canAccessWorkspace) return;
    setLoading(true);
    setError(null);
    try {
      // La lista de BC es opcional: roles sin acceso a BC reciben 403 y simplemente no ven filas en preparacion.
      const [publicResult, privateResult, businessCaseResult] = await Promise.allSettled([
        listEquipmentPurchases(),
        listPrivatePurchases({ limit: 200 }),
        listBusinessCases({ pageSize: 200 }),
      ]);

      const publicItems = publicResult.status === 'fulfilled'
        ? (Array.isArray(publicResult.value) ? publicResult.value : []).map(normalizePublicPurchase)
        : [];
      const privateItems = privateResult.status === 'fulfilled'
        ? (Array.isArray(privateResult.value) ? privateResult.value : []).map(normalizePrivatePurchase)
        : [];

      const nextItems = [...publicItems, ...privateItems];
      setItems(nextItems);

      // El enlace canonico (columna business_case_id) manda sobre los metadatos del BC.
      const linkedBcIds = new Set(nextItems.map((item) => String(item.raw?.business_case_id || '')).filter(Boolean));
      setPreparingItems(
        (businessCaseResult.status === 'fulfilled' ? (businessCaseResult.value?.items || []) : [])
          .map(normalizePreparingBusinessCase)
          .filter((item) => item && !linkedBcIds.has(String(item.id))),
      );

      if (publicResult.status === 'rejected' && privateResult.status === 'rejected') {
        setError('No se pudieron cargar los expedientes de compras.');
      }
    } finally {
      setLoading(false);
    }
  }, [canAccessWorkspace]);

  useEffect(() => {
    loadPurchases();
  }, [loadPurchases]);

  // Deep-link desde notificaciones/enlaces legacy: ?requestId=X (+ opcional
  // &requestType=public|private, default public) abre ese expediente directo.
  useEffect(() => {
    if (!items.length) return;
    const params = new URLSearchParams(location.search);
    const requestId = params.get('requestId');
    if (!requestId) return;
    const requestType = params.get('requestType') || 'public';
    const match = items.find((item) => String(item.id) === String(requestId) && item.type === requestType);
    if (match) {
      setStatusFilter('all');
      setSelected(match);
    }
    params.delete('requestId');
    params.delete('requestType');
    navigate(`${location.pathname}${params.toString() ? `?${params.toString()}` : ''}`, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (typeFilter === 'all') params.delete('tab');
    else params.set('tab', typeFilter);
    navigate(`${location.pathname}${params.toString() ? `?${params.toString()}` : ''}`, { replace: true });
  }, [typeFilter, location.pathname, location.search, navigate]);

  // Lo que le toca al usuario primero; despues lo mas reciente.
  const allItems = useMemo(() => (
    [...preparingItems, ...items]
      .map((item) => enrichItem(item, userRoles))
      .sort((a, b) => (
        (b.myTurn ? 1 : 0) - (a.myTurn ? 1 : 0)
        || (a.closed ? 1 : 0) - (b.closed ? 1 : 0)
        || new Date(b.updated_at || 0).getTime() - new Date(a.updated_at || 0).getTime()
      ))
  ), [items, preparingItems, userRoles]);

  const typeScoped = useMemo(
    () => allItems.filter((item) => typeFilter === 'all' || item.type === typeFilter),
    [allItems, typeFilter],
  );

  const counts = useMemo(() => ({
    mine: typeScoped.filter((item) => item.myTurn).length,
    active: typeScoped.filter((item) => !item.closed).length,
    closed: typeScoped.filter((item) => item.closed).length,
    all: typeScoped.length,
    preparing: typeScoped.filter((item) => item.preparing).length,
  }), [typeScoped]);

  const filteredItems = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return typeScoped.filter((item) => {
      if (statusFilter === 'mine' && !item.myTurn) return false;
      if (statusFilter === 'active' && item.closed) return false;
      if (statusFilter === 'closed' && !item.closed) return false;
      if (!normalizedQuery) return true;
      return [item.title, item.subtitle, item.status, getPurchaseStatusLabel(item.status), item.modality, item.id]
        .some((value) => String(value || '').toLowerCase().includes(normalizedQuery));
    });
  }, [typeScoped, query, statusFilter]);

  // La selección sigue a la lista visible: si el filtro o la búsqueda ocultan el expediente abierto,
  // se abre el primero visible. Las filas "en preparación" no son expedientes: nunca se autoseleccionan.
  useEffect(() => {
    const selectable = filteredItems.filter((item) => !item.preparing);
    setSelected((current) => {
      if (current && selectable.some((item) => item.id === current.id && item.type === current.type)) return current;
      return selectable[0] || null;
    });
  }, [filteredItems]);

  const typeTabs = useMemo(() => ([
    { key: 'all', label: 'Todas', count: allItems.length },
    { key: 'public', label: 'Públicas', count: allItems.filter((i) => i.type === 'public').length },
    { key: 'private', label: 'Privadas', count: allItems.filter((i) => i.type === 'private').length },
  ]), [allItems]);

  if (!canAccessWorkspace) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center p-8">
        <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white shadow-sm">
          <EmptyIllustrated
            icon={FiShield}
            accents={[FiShoppingCart, FiFileText]}
            tone="rose"
            title="Acceso restringido"
            description="Tu rol no tiene permiso para consultar el workspace de compras."
          />
        </div>
      </div>
    );
  }

  return (
    <main className={`${WORKSPACE_PAGE_CLASS} bg-slate-50`}>
      <div className={`mx-auto flex w-full flex-col gap-4 px-4 py-4 sm:px-6 lg:px-8 ${expanded ? '' : 'max-w-7xl'}`}>
        {!expanded && (
          <>
            <PageHero
              eyebrow="Compras de equipos"
              title="Workspace de Compras"
              subtitle={roleSubtitle(userRoles)}
              icon={FiShoppingCart}
              accents={[FiTruck, FiFileText, FiPackage]}
              chips={[
                counts.mine ? { label: `${counts.mine} esperan tu acción`, icon: FiZap } : null,
                counts.preparing ? { label: `${counts.preparing} Business Case en preparación`, icon: FiFolder } : null,
              ]}
              actions={(
                <>
                  <HeroButton icon={FiRefreshCw} onClick={loadPurchases} disabled={loading}>
                    {loading ? 'Actualizando…' : 'Actualizar'}
                  </HeroButton>
                  {canCreate && (
                    <HeroButton primary icon={FiPlus} onClick={() => setPurchaseTypeSelectorOpen(true)}>
                      Nuevo expediente
                    </HeroButton>
                  )}
                </>
              )}
            />

            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <KpiTile index={0} icon={FiZap} tone="bg-blue-50 text-blue-600" label="Te toca" value={counts.mine} hint="Acción tuya pendiente" active={statusFilter === 'mine'} onClick={() => setStatusFilter(statusFilter === 'mine' ? 'all' : 'mine')} />
              <KpiTile index={1} icon={FiClock} tone="bg-amber-50 text-amber-600" label="En curso" value={counts.active} hint="Expedientes abiertos" active={statusFilter === 'active'} onClick={() => setStatusFilter(statusFilter === 'active' ? 'all' : 'active')} />
              <KpiTile index={2} icon={FiCheckCircle} tone="bg-emerald-50 text-emerald-600" label="Cerrados" value={counts.closed} hint="Entregados o descartados" active={statusFilter === 'closed'} onClick={() => setStatusFilter(statusFilter === 'closed' ? 'all' : 'closed')} />
              <KpiTile index={3} icon={FiLayers} tone="bg-sky-50 text-sky-600" label="Total" value={counts.all} hint={typeFilter === 'all' ? 'Públicas y privadas' : typeFilter === 'public' ? 'Solo públicas' : 'Solo privadas'} active={statusFilter === 'all'} onClick={() => setStatusFilter('all')} />
            </div>
          </>
        )}

        <section className={expanded ? 'grid gap-4' : 'grid gap-4 lg:grid-cols-[380px_minmax(0,1fr)]'}>
          <aside className={expanded ? 'hidden' : 'min-w-0'}>
            <div className="flex flex-col rounded-3xl border border-slate-200 bg-white shadow-sm lg:sticky lg:top-4">
              <div className="space-y-3 border-b border-slate-100 p-3">
                <AnimatedTabs tabs={typeTabs} active={typeFilter} onChange={setTypeFilter} layoutId="purchases-type-tabs" />
                <div className="relative">
                  <FiSearch size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                  <input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Buscar cliente, equipo, estado o N.º"
                    className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-8 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-100"
                  />
                  {query && (
                    <button type="button" onClick={() => setQuery('')} aria-label="Limpiar búsqueda" className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100">
                      <FiX size={13} />
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {STATUS_FILTERS.map((filter) => {
                    const on = statusFilter === filter.key;
                    return (
                      <button
                        key={filter.key}
                        type="button"
                        onClick={() => setStatusFilter(filter.key)}
                        aria-pressed={on}
                        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition active:scale-[0.97] ${
                          on ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        <filter.icon size={12} aria-hidden="true" />
                        {filter.label}
                        <span className={`rounded-full px-1.5 text-[10px] tabular-nums ${on ? 'bg-white/25' : 'bg-white text-slate-500'}`}>{counts[filter.key]}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {error && (
                <div className="m-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
                  <FiAlertCircle size={15} className="mt-0.5 flex-shrink-0" aria-hidden="true" />
                  {error}
                </div>
              )}

              <div className="max-h-[calc(100vh-240px)] min-h-[240px] overflow-y-auto p-3">
                {loading && !items.length ? (
                  <div className="space-y-2">
                    {[0, 1, 2, 3].map((index) => (
                      <div key={index} className="h-28 animate-pulse rounded-2xl bg-slate-100" />
                    ))}
                  </div>
                ) : filteredItems.length ? (
                  <div className="space-y-2">
                    <AnimatePresence initial={false}>
                      {filteredItems.map((item) => (
                        <ExpedienteCard
                          key={`${item.preparing ? 'bc' : item.type}:${item.id}`}
                          item={item}
                          active={!item.preparing && selected?.id === item.id && selected?.type === item.type}
                          onOpen={() => (item.preparing
                            ? navigate(`/dashboard/business-case/workspace/${item.id}`)
                            : setSelected(item))}
                        />
                      ))}
                    </AnimatePresence>
                  </div>
                ) : (
                  <EmptyIllustrated
                    icon={statusFilter === 'mine' ? FiCheckCircle : FiSearch}
                    accents={[FiFileText, FiPackage]}
                    tone={statusFilter === 'mine' ? 'emerald' : 'sky'}
                    title={statusFilter === 'mine' ? 'Nada pendiente de tu parte' : 'Sin expedientes para este filtro'}
                    description={statusFilter === 'mine'
                      ? 'Los expedientes avanzan con otras áreas. Te avisaremos cuando vuelva a ser tu turno.'
                      : 'Cambia el filtro o la búsqueda para ver más expedientes.'}
                    action={statusFilter !== 'all' || query ? (
                      <button type="button" onClick={() => { setStatusFilter('all'); setQuery(''); }} className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50">
                        Ver todos
                      </button>
                    ) : null}
                  />
                )}
              </div>
            </div>
          </aside>

          <section className="min-w-0 overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
            <AnimatePresence mode="wait">
              {selected ? (
                <motion.div
                  key={`${selected.type}:${selected.id}`}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.18, ease: EASE_OUT }}
                  className="min-h-[calc(100vh-220px)]"
                >
                  <PurchaseExpedienteDetail
                    id={selected.id}
                    type={selected.type}
                    expanded={expanded}
                    onToggleExpand={() => setExpanded((value) => !value)}
                    onUpdated={loadPurchases}
                  />
                </motion.div>
              ) : (
                <motion.div key="empty-detail" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex min-h-[420px] items-center justify-center">
                  <EmptyIllustrated
                    icon={FiFileText}
                    accents={[FiTruck, FiPackage, FiCheckCircle]}
                    tone="sky"
                    title="Elige un expediente"
                    description="Selecciónalo en la lista para ver su avance, la próxima acción y cada etapa del proceso."
                    action={canCreate ? (
                      <button type="button" onClick={() => setPurchaseTypeSelectorOpen(true)} className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700">
                        <FiPlus size={13} /> Nuevo expediente
                      </button>
                    ) : null}
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </section>
        </section>
      </div>

      <PurchaseTypeSelector
        isOpen={purchaseTypeSelectorOpen}
        onClose={() => setPurchaseTypeSelectorOpen(false)}
        origin="purchases_workspace"
        onSelect={({ purchaseFamily, purchaseKind, startFrom }) => {
          if (startFrom === PURCHASE_START_MODE.BUSINESS_CASE_PREFLOW) {
            startPreflow({ family: purchaseFamily, kind: purchaseKind, origin: 'purchases_workspace' });
            return;
          }
          setPrivatePurchaseKind(purchaseKind);
        }}
      />

      <PrivatePurchaseRequestModal
        isOpen={Boolean(privatePurchaseKind)}
        initialOfferKind={privatePurchaseKind || 'venta'}
        hideOfferKindSelector
        onClose={() => setPrivatePurchaseKind(null)}
        onSuccess={loadPurchases}
      />
    </main>
  );
};

export default PurchasesWorkspace;
