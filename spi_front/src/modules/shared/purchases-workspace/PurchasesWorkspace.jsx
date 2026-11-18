import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  FiAlertCircle,
  FiArchive,
  FiBriefcase,
  FiCalendar,
  FiCheckCircle,
  FiChevronDown,
  FiChevronRight,
  FiClock,
  FiFileText,
  FiGrid,
  FiPackage,
  FiPlus,
  FiRefreshCw,
  FiSearch,
  FiShield,
} from 'react-icons/fi';

import { useAuth } from '../../../core/auth/AuthContext';
import { listBusinessCases } from '../../../core/api/businessCaseApi';
import { listEquipmentPurchases } from '../../../core/api/equipmentPurchasesApi';
import { listPrivatePurchases } from '../../../core/api/privatePurchasesApi';
import { PrivatePurchaseRequestModal } from '../../../core/ui/components/RequestModals';
import { useUI } from '../../../core/ui/UIContext';
import PurchaseTypeSelector from '../../../shared/purchases/PurchaseTypeSelector';
import { usePreflowPurchaseStart } from '../../../shared/purchases/usePreflowPurchaseStart';
import { PURCHASE_START_MODE } from '../../../shared/purchases/purchaseTypes';
import { WORKSPACE_PAGE_CLASS } from '../../../core/ui/workspaceLayout';
import TabBadge from './components/TabBadge';
import PurchaseExpedienteDetail from './expediente/PurchaseExpedienteDetail';
import { normalizePreparingBusinessCase } from './preparingBusinessCase';
import { normalizeRoles, hasAnyRole } from './purchaseRoleGroups';

const EASE_OUT = [0.23, 1, 0.32, 1];


const TYPE_FILTERS = [
  { value: 'all', label: 'Todos', Icon: FiGrid },
  { value: 'public', label: 'Públicas', Icon: FiBriefcase },
  { value: 'private', label: 'Privadas', Icon: FiPackage },
];

const WORKSPACE_SECTIONS = [
  {
    key: 'public',
    label: 'Compras publicas',
    helper: 'Procesos de contratacion publica y sus expedientes operativos.',
    icon: FiBriefcase,
    iconClassName: 'text-sky-700',
    toneClassName: 'border-sky-200 bg-sky-50',
    badgeVariant: 'active',
  },
  {
    key: 'private',
    label: 'Compras privadas',
    helper: 'Solicitudes privadas, oferta, contrato, logistica y tecnica.',
    icon: FiPackage,
    iconClassName: 'text-emerald-700',
    toneClassName: 'border-emerald-200 bg-emerald-50',
    badgeVariant: 'control',
  },
];

const ALL_WORKFLOW_ROLES = ['comercial', 'tecnico', 'logistica', 'operaciones', 'gerencia', 'admin'];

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

const normalizePublicPurchase = (item) => ({
  id: item.id,
  type: 'public',
  title: getPublicClientName(item),
  subtitle: getEquipmentLabel(item),
  status: item.status || 'request_created',
  modality: 'Compra publica',
  purchase_type: item.purchase_type || 'public',
  created_at: item.created_at,
  updated_at: item.updated_at || item.created_at,
  raw: item,
});

const normalizePrivatePurchase = (item) => ({
  id: item.id,
  type: 'private',
  title: getPrivateClientName(item),
  subtitle: getEquipmentLabel(item),
  status: item.status || 'request_created',
  modality: item.offer_kind || item.private_modality || 'Compra privada',
  purchase_type: 'private',
  created_at: item.created_at,
  updated_at: item.updated_at || item.created_at,
  raw: item,
});

const STATUS_LABELS = { draft: 'borrador', registered: 'registrado', cancelled: 'cancelado' };

const statusVariant = (status) => {
  const normalized = String(status || '').toLowerCase();
  if (normalized.includes('blocked') || normalized.includes('rejected') || normalized.includes('cancel')) return 'blocked';
  if (normalized.includes('completed') || normalized.includes('delivered') || normalized.includes('signed')) return 'done';
  if (normalized.includes('pending') || normalized.includes('waiting') || normalized.includes('requested')) return 'pending';
  return 'active';
};

const formatDateShort = (value) => {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('es-EC', { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
};

const EmptyState = ({ message }) => (
  <div className="flex min-h-64 flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
    <FiFileText size={28} className="text-slate-400" aria-hidden="true" />
    <p className="mt-3 text-sm font-medium text-slate-900">{message}</p>
    <p className="mt-1 max-w-sm text-xs text-slate-500">
      Ajusta filtros o recarga el workspace para consultar expedientes disponibles.
    </p>
  </div>
);

const EmptySectionState = ({ message }) => (
  <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-4 py-5 text-center">
    <p className="text-sm font-medium text-slate-700">{message}</p>
    <p className="mt-1 text-xs text-slate-500">Ajusta los filtros o recarga el workspace para ver nuevos expedientes.</p>
  </div>
);

// Las secciones siempre inician cerradas -- el usuario las expande a demanda.
// El badge de conteo (ej. "3 expedientes") ya es visible con la sección cerrada,
// así que un conteo en 0 sigue indicando "no hay expedientes", no una sección oculta.
const buildInitialCollapsedSections = () => ({
  public: true,
  private: true,
});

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

  const [items, setItems] = useState([]);
  const [preparingItems, setPreparingItems] = useState([]);
  const [selected, setSelected] = useState(null);
  const [typeFilter, setTypeFilter] = useState(() => new URLSearchParams(location.search).get('tab') || 'all');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [collapsedSections, setCollapsedSections] = useState(buildInitialCollapsedSections);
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

      const nextItems = [...publicItems, ...privateItems].sort((a, b) => (
        new Date(b.updated_at || 0).getTime() - new Date(a.updated_at || 0).getTime()
      ));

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
      setSelected(match);
      setCollapsedSections((prev) => ({ ...prev, [match.type]: false }));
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

  useEffect(() => {
    setCollapsedSections(buildInitialCollapsedSections());
  }, [typeFilter]);

  const combinedItems = useMemo(() => (
    [...items].sort((a, b) => (
      new Date(b.updated_at || 0).getTime() - new Date(a.updated_at || 0).getTime()
    ))
  ), [items]);
  const filteredItems = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    // Las filas en preparacion solo se listan: nunca entran a combinedItems, asi no se
    // autoseleccionan ni se abren como expediente.
    return [...preparingItems, ...combinedItems].filter((item) => {
      if (typeFilter !== 'all' && item.type !== typeFilter) return false;
      if (!normalizedQuery) return true;
      return [item.title, item.subtitle, item.status, item.modality, item.id]
        .some((value) => String(value || '').toLowerCase().includes(normalizedQuery));
    });
  }, [combinedItems, preparingItems, query, typeFilter]);
  const groupedItems = useMemo(() => {
    const groupedMap = new Map(
      WORKSPACE_SECTIONS.map((section) => [section.key, []]),
    );

    filteredItems.forEach((item) => {
      if (!groupedMap.has(item.type)) groupedMap.set(item.type, []);
      groupedMap.get(item.type).push(item);
    });

    return WORKSPACE_SECTIONS
      .filter((section) => typeFilter === 'all' || section.key === typeFilter)
      .map((section) => ({
        ...section,
        items: groupedMap.get(section.key) || [],
      }));
  }, [filteredItems, typeFilter]);

  // La selección sigue a la lista visible: si el filtro o la búsqueda ocultan el expediente abierto,
  // se abre el primero visible (antes el panel derecho seguía mostrando el anterior).
  useEffect(() => {
    const selectable = filteredItems.filter((item) => combinedItems.includes(item));
    setSelected((current) => {
      if (current && selectable.some((item) => item.id === current.id && item.type === current.type)) return current;
      return selectable[0] || null;
    });
  }, [filteredItems, combinedItems]);

  const toggleSection = useCallback((sectionKey) => {
    setCollapsedSections((current) => ({
      ...current,
      [sectionKey]: !current?.[sectionKey],
    }));
  }, []);

  if (!canAccessWorkspace) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center bg-slate-50 p-8">
        <div className="w-full max-w-sm rounded-lg border border-slate-200 bg-white p-6 text-center shadow-sm">
          <FiShield size={28} className="mx-auto text-red-600" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold text-slate-900">Acceso restringido</h2>
          <p className="mt-1 text-sm text-slate-500">Tu rol no tiene permiso para consultar el workspace de compras.</p>
        </div>
      </div>
    );
  }

  return (
    <main className={`${WORKSPACE_PAGE_CLASS} bg-slate-50`}>
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-4 sm:px-6 lg:px-8">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h1 className="text-xl font-semibold tracking-tight text-slate-900">Workspace de Compras</h1>
              <p className="mt-1 text-sm text-slate-500">
                Expediente unico para compra publica, compra privada, logistica, tecnica, entrenamiento y control de insumos.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {hasAnyRole(userRoles, ['comercial']) && (
                <button
                  type="button"
                  onClick={() => setPurchaseTypeSelectorOpen(true)}
                  title="Nuevo expediente"
                  aria-label="Nuevo expediente"
                  className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-900 text-white shadow-sm transition-colors duration-150 hover:bg-slate-800 active:scale-[0.97]"
                >
                  <FiPlus size={18} aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                onClick={loadPurchases}
                disabled={loading}
                title="Actualizar"
                aria-label="Actualizar"
                className="inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-slate-200 bg-white text-slate-700 shadow-sm transition-colors duration-150 hover:bg-slate-50 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60"
              >
                <FiRefreshCw size={17} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="grid gap-3 lg:grid-cols-[1fr_auto] lg:items-center">
            <div className="relative">
              <FiSearch size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Buscar por cliente, equipo, estado o ID"
                className="h-11 w-full rounded-2xl border border-slate-300 bg-white pl-10 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-action-blue focus:outline-none focus:ring-2 focus:ring-action-blue/20"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              {TYPE_FILTERS.map((filter) => (
                <button
                  key={filter.value}
                  type="button"
                  onClick={() => setTypeFilter(filter.value)}
                  title={filter.label}
                  aria-label={filter.label}
                  aria-pressed={typeFilter === filter.value}
                  className={`inline-flex min-h-11 items-center gap-2 rounded-2xl px-3 text-sm font-medium transition-colors duration-150 active:scale-[0.97] ${
                    typeFilter === filter.value
                      ? 'bg-action-blue text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  <filter.Icon size={16} aria-hidden="true" />
                  <span className="hidden xl:inline">{filter.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </header>

      <section className={expanded
        ? 'mx-auto grid w-full flex-1 gap-4 px-4 py-4 sm:px-6 lg:px-8'
        : 'mx-auto grid w-full max-w-7xl flex-1 gap-4 px-4 py-4 sm:px-6 lg:grid-cols-[360px_minmax(0,1fr)] lg:px-8'}>
        <aside className={expanded ? 'hidden' : 'min-w-0'}>
          <div className="rounded-lg border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Expedientes</h2>
                <p className="text-xs text-slate-500">
                  <span className="font-mono-data tabular-nums">{filteredItems.length}</span> visibles
                </p>
              </div>
              {loading && <FiRefreshCw size={15} className="animate-spin text-slate-400" aria-hidden="true" />}
            </div>

            {error && (
              <div className="m-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
                <FiAlertCircle size={15} className="mt-0.5 flex-shrink-0" aria-hidden="true" />
                {error}
              </div>
            )}

            <div className="max-h-[calc(100vh-260px)] overflow-y-auto p-2">
              {loading && !items.length ? (
                <div className="space-y-2">
                  {[0, 1, 2, 3].map((index) => (
                    <div key={index} className="h-24 animate-pulse rounded-lg bg-slate-100" />
                  ))}
                </div>
              ) : filteredItems.length ? (
                <div className="space-y-3">
                  {groupedItems.map((section) => {
                    const SectionIcon = section.icon;
                    const isCollapsed = Boolean(collapsedSections?.[section.key]);
                    return (
                      <div key={section.key} className="rounded-2xl border border-slate-200 bg-slate-50/70 p-2">
                        <button
                          type="button"
                          onClick={() => toggleSection(section.key)}
                          aria-expanded={!isCollapsed}
                          className={`w-full rounded-2xl border px-3 py-3 text-left transition-colors duration-150 hover:brightness-[0.99] active:scale-[0.99] ${section.toneClassName}`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <SectionIcon size={15} className={section.iconClassName} aria-hidden="true" />
                                <h3 className="text-sm font-semibold text-slate-900">{section.label}</h3>
                              </div>
                              <p className="mt-1 text-xs leading-relaxed text-slate-600">{section.helper}</p>
                            </div>
                            <div className="flex items-center gap-2">
                              <TabBadge
                                variant={section.badgeVariant}
                                label={`${section.items.length} expediente${section.items.length === 1 ? '' : 's'}`}
                              />
                              {isCollapsed ? (
                                <FiChevronRight size={16} className="text-slate-500" aria-hidden="true" />
                              ) : (
                                <FiChevronDown size={16} className="text-slate-500" aria-hidden="true" />
                              )}
                            </div>
                          </div>
                        </button>

                        {!isCollapsed ? (
                          <div className="mt-2 space-y-2">
                          {section.items.length ? section.items.map((item) => {
                            const active = !item.preparing && selected?.id === item.id && selected?.type === item.type;
                            return (
                              <button
                                key={`${item.type}:${item.id}`}
                                type="button"
                                onClick={() => (item.preparing
                                  ? navigate(`/dashboard/business-case/workspace/${item.id}`)
                                  : setSelected(item))}
                                aria-pressed={active}
                                className={`w-full rounded-2xl border-2 p-3 text-left transition-colors duration-150 active:scale-[0.99] ${
                                  active
                                    ? 'border-action-blue bg-action-blue/5 shadow-[0_0_0_3px_rgba(59,130,246,0.08)]'
                                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                                }`}
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-2">
                                      {item.type === 'public'
                                        ? <FiBriefcase size={14} className="text-sky-700 shrink-0" aria-hidden="true" />
                                        : item.type === 'standalone'
                                        ? <FiArchive size={14} className="text-amber-700 shrink-0" aria-hidden="true" />
                                        : <FiPackage size={14} className="text-emerald-700 shrink-0" aria-hidden="true" />}
                                      <span className="truncate text-sm font-semibold text-slate-900">{item.title}</span>
                                      {active && (
                                        <FiCheckCircle size={14} className="text-action-blue shrink-0" aria-hidden="true" />
                                      )}
                                    </div>
                                    <p className="mt-1 truncate text-xs text-slate-500">{item.subtitle}</p>
                                  </div>
                                  <TabBadge
                                    variant={item.type === 'public' ? 'active' : item.type === 'private' ? 'control' : 'pending'}
                                    label={
                                      item.type === 'public'
                                        ? 'publica'
                                        : item.type === 'private'
                                        ? 'privada'
                                        : 'standalone'
                                    }
                                  />
                                </div>
                                <div className="mt-3 flex flex-wrap items-center gap-2">
                                  <TabBadge variant={statusVariant(item.status)} label={STATUS_LABELS[item.status] || String(item.status).replace(/_/g, ' ')} />
                                </div>
                                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-100 pt-2">
                                  {item.created_at && (
                                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                                      <FiCalendar size={11} aria-hidden="true" />
                                      Creado <span className="font-mono-data">{formatDateShort(item.created_at)}</span>
                                    </span>
                                  )}
                                  <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                                    <FiClock size={11} aria-hidden="true" />
                                    Modificado <span className="font-mono-data">{formatDateShort(item.updated_at)}</span>
                                  </span>
                                </div>
                              </button>
                            );
                          }) : (
                            <EmptySectionState
                              message={`No hay expedientes en ${section.label.toLowerCase()} para los filtros actuales.`}
                            />
                          )}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="p-3">
                  <EmptyState message="No hay expedientes para los filtros actuales" />
                </div>
              )}
            </div>
          </div>
        </aside>

        <section className="min-w-0 rounded-lg border border-slate-200 bg-white shadow-sm">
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
                  />
              </motion.div>
            ) : (
              <motion.div
                key="empty-detail"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="p-5"
              >
                <EmptyState message="Selecciona un expediente para abrir el workspace operativo" />
              </motion.div>
            )}
          </AnimatePresence>
        </section>
      </section>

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
