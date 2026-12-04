import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import {
  FiArrowRight, FiBriefcase, FiCalendar, FiCheckCircle, FiClock, FiFileText, FiGrid,
  FiLogIn, FiRefreshCw, FiSearch, FiUploadCloud, FiUser, FiXCircle, FiZap,
} from 'react-icons/fi';
import api from '../../../core/api';
import { useAuth } from '../../../core/auth/useAuth';
import { formatDateSafe } from '../../../shared/utils/dateUtils';
import { isPendingForUser, getFlowStateBadge, resolvePurchaseOrigin, getPurchaseOriginBadge } from '../../../core/utils/businessCaseFlowState';
import { AnimatedTabs, EmptyIllustrated, HeroButton, KpiTile, PageHero, fadeUp } from '../../../core/ui/components/PageKit';
import Modal from '../../../core/ui/components/Modal';
import BusinessCaseTemplatePage from '../pages/BusinessCaseTemplatePage';
import { shortBcCode } from '../../../core/utils/businessCaseFlowState';

// Normalizador robusto para diferentes wrappers de respuesta del backend
const normalizeBusinessCases = (payload) => {
  if (Array.isArray(payload)) return payload;
  if (payload && Array.isArray(payload.items)) return payload.items;
  if (payload && Array.isArray(payload.data)) return payload.data;
  if (payload && Array.isArray(payload.rows)) return payload.rows;
  if (payload && payload.data && Array.isArray(payload.data.businessCases)) return payload.data.businessCases;
  if (payload && Array.isArray(payload.businessCases)) return payload.businessCases;
  return [];
};

const resolveInitiator = (bc = {}) => {
  const name = bc.created_by_name || bc.modern_bc_metadata?.created_by_name || bc.modern_bc_metadata?.createdByName || null;
  const email = bc.created_by_email || bc.modern_bc_metadata?.created_by_email || bc.modern_bc_metadata?.createdByEmail || null;
  return name || email || 'No disponible';
};

const isOwnedByUser = (bc, user) =>
  (user?.id && Number(bc.created_by) === Number(user.id)) ||
  (user?.email && String(bc.created_by_email || '').toLowerCase() === String(user.email).toLowerCase());

// Estados terminales del flow_state (deriveBusinessCaseFlowState en el backend).
const CLOSED_CODES = new Set(['no_viable', 'cerrado_aprobacion', 'rechazado_gerencia', 'cancelado']);
const isClosed = (bc) => CLOSED_CODES.has(bc.flow_state?.code);
const isViable = (bc) => bc.flow_state?.code === 'viable';

const KPI_FILTERS = {
  pendientes: (bc, ctx) => isPendingForUser(bc, ctx.role),
  en_curso: (bc) => !isClosed(bc) && !isViable(bc),
  viables: isViable,
  cerrados: isClosed,
};

const TAB_FILTERS = {
  todos: () => true,
  mios: (bc, ctx) => isOwnedByUser(bc, ctx.user),
  publica: (bc) => resolvePurchaseOrigin(bc) === 'publica',
  privada: (bc) => resolvePurchaseOrigin(bc) === 'privada',
};

const isAutoFromPurchases = (bc) =>
  bc.modern_bc_metadata?.source_module === 'equipment_purchases' || bc.modern_bc_metadata?.auto_created === true;

const BusinessCaseCard = ({ bc, onSelect, mine, index }) => {
  const reduce = useReducedMotion();
  const originBadge = getPurchaseOriginBadge(resolvePurchaseOrigin(bc));
  const flowBadge = getFlowStateBadge(bc);

  return (
    <motion.button
      type="button"
      {...fadeUp(reduce, Math.min(index, 8))}
      whileHover={reduce ? undefined : { y: -2 }}
      onClick={() => onSelect(bc.id)}
      className={`group flex w-full flex-col gap-3 rounded-2xl border bg-white p-4 text-left transition-shadow hover:shadow-md hover:shadow-sky-100 ${
        mine ? 'border-blue-200 ring-2 ring-blue-50' : 'border-slate-200'
      }`}
    >
      <div className="flex items-start gap-3">
        <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${mine ? 'bg-blue-50 text-blue-600' : 'bg-sky-50 text-sky-600'}`}>
          <FiBriefcase size={19} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-mono text-sm font-semibold text-slate-900">{bc.code}</p>
            {mine && (
              <span className="inline-flex items-center gap-1 rounded-full bg-blue-600 px-2 py-0.5 text-xs font-semibold text-white">
                <FiZap size={12} aria-hidden="true" /> Te toca
              </span>
            )}
          </div>
          <p className="mt-0.5 truncate text-sm font-medium text-slate-800">{bc.client_name || 'Cliente sin nombre'}</p>
          {(bc.title || bc.name) && <p className="truncate text-xs text-slate-600">{bc.title || bc.name}</p>}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${flowBadge.className}`}>{flowBadge.label}</span>
        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${originBadge.className}`}>{originBadge.label}</span>
        {isAutoFromPurchases(bc) && (
          <span className="rounded-full border border-emerald-100 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
            Creado desde Compras
          </span>
        )}
      </div>

      <dl className="grid gap-1.5 text-xs text-slate-600">
        <div className="flex items-center gap-2"><FiUser size={12} aria-hidden="true" /><span className="truncate">Inició: {resolveInitiator(bc)}</span></div>
        <div className="flex items-center gap-2"><FiCalendar size={12} aria-hidden="true" /><span>Creado el {formatDateSafe(bc.created_at)}</span></div>
        <div className="flex items-center gap-2"><FiClock size={12} aria-hidden="true" /><span>Último cambio {formatDateSafe(bc.updated_at)}</span></div>
      </dl>

      <span className="mt-auto inline-flex items-center gap-1 text-sm font-semibold text-blue-700">
        Abrir caso <FiArrowRight size={14} className="transition group-hover:translate-x-0.5" aria-hidden="true" />
      </span>
    </motion.button>
  );
};

const CardSkeleton = () => (
  <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
    <div className="flex gap-3">
      <div className="h-11 w-11 animate-pulse rounded-xl bg-slate-100" />
      <div className="flex-1 space-y-2">
        <div className="h-4 w-1/2 animate-pulse rounded bg-slate-100" />
        <div className="h-3 w-3/4 animate-pulse rounded bg-slate-100" />
      </div>
    </div>
    <div className="h-6 w-2/3 animate-pulse rounded-full bg-slate-100" />
    <div className="h-12 animate-pulse rounded-xl bg-slate-100" />
  </div>
);

const BusinessCasePicker = () => {
  const navigate = useNavigate();
  const { user, role } = useAuth();
  const [businessCases, setBusinessCases] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [kpi, setKpi] = useState(null);
  const [tab, setTab] = useState('todos');
  const [error, setError] = useState(null);
  const [showTemplateModal, setShowTemplateModal] = useState(false);

  const fetchBusinessCases = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      // pageSize explicito: el backend pagina a 20 por defecto y esta lista no tiene paginacion;
      // el buscador filtra solo sobre lo ya cargado.
      const response = await api.get('/business-case', { params: { pageSize: 500 } });
      const normalizedCases = normalizeBusinessCases(response.data).map((bc) => ({
        id: bc.businessCaseId || bc.id,
        // El listado no trae numero de BC: N.º corto desde el id (mismo formato que la cabecera del caso).
        code: bc.bc_number || bc.code || bc.number || shortBcCode(bc.businessCaseId || bc.business_case_id || bc.id),
        client_name: bc.client_name || '',
        title: bc.title || bc.name || '',
        created_at: bc.created_at || bc.createdAt || bc.updated_at || null,
        updated_at: bc.updated_at || bc.updatedAt || bc.created_at || null,
        current_stage: bc.current_stage || bc.bc_stage || bc.stage || bc.status || '',
        status: bc.status || bc.state || 'draft',
        bc_purchase_type: bc.bc_purchase_type || bc.bcPurchaseType || '',
        created_by: bc.created_by || bc.createdBy || null,
        created_by_name: bc.created_by_name || bc.createdByName || null,
        created_by_email: bc.created_by_email || bc.createdByEmail || null,
        flow_state: bc.flow_state || null,
        modern_bc_metadata: bc.modern_bc_metadata || {},
        extra: bc.extra || {},
      }));
      setBusinessCases(normalizedCases);
    } catch (err) {
      console.error('Error fetching business cases:', err);
      setError(err.response?.status === 401 ? 'SESSION_EXPIRED' : 'No se pudo cargar la lista de Business Case. Intenta con Actualizar.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchBusinessCases(); }, [fetchBusinessCases]);

  const handleSelectBC = (bcId) => navigate(`/dashboard/business-case/workspace/${bcId}`);

  const ctx = useMemo(() => ({ role, user }), [role, user]);

  const counts = useMemo(() => ({
    pendientes: businessCases.filter((bc) => KPI_FILTERS.pendientes(bc, ctx)).length,
    en_curso: businessCases.filter((bc) => KPI_FILTERS.en_curso(bc)).length,
    viables: businessCases.filter(isViable).length,
    cerrados: businessCases.filter(isClosed).length,
    todos: businessCases.length,
    mios: businessCases.filter((bc) => TAB_FILTERS.mios(bc, ctx)).length,
    publica: businessCases.filter((bc) => TAB_FILTERS.publica(bc)).length,
    privada: businessCases.filter((bc) => TAB_FILTERS.privada(bc)).length,
  }), [businessCases, ctx]);

  const filteredCases = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return businessCases.filter((bc) => {
      if (term && !`${bc.code} ${bc.client_name} ${bc.title}`.toLowerCase().includes(term)) return false;
      if (kpi && !KPI_FILTERS[kpi](bc, ctx)) return false;
      return TAB_FILTERS[tab](bc, ctx);
    });
  }, [businessCases, searchTerm, kpi, tab, ctx]);

  // Lo que te toca primero y, dentro, el que más tiempo lleva esperando; el resto por actividad reciente.
  const pendingCases = useMemo(
    () => filteredCases.filter((bc) => isPendingForUser(bc, role)).sort((a, b) => new Date(a.updated_at || 0) - new Date(b.updated_at || 0)),
    [filteredCases, role],
  );
  const otherCases = useMemo(
    () => filteredCases.filter((bc) => !isPendingForUser(bc, role)).sort((a, b) => new Date(b.updated_at || 0) - new Date(a.updated_at || 0)),
    [filteredCases, role],
  );

  const hasFilters = Boolean(searchTerm.trim() || kpi || tab !== 'todos');
  const clearFilters = () => { setSearchTerm(''); setKpi(null); setTab('todos'); };

  if (error === 'SESSION_EXPIRED') {
    return (
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
        <section className="rounded-3xl border border-slate-200 bg-white">
          <EmptyIllustrated
            icon={FiLogIn}
            tone="amber"
            title="Tu sesión expiró"
            description="Vuelve a iniciar sesión para ver los Business Case."
            action={<HeroButton primary icon={FiLogIn} onClick={() => navigate('/login')}>Iniciar sesión</HeroButton>}
          />
        </section>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
      <PageHero
        eyebrow="Comercial · Business Case"
        title="Business Case"
        subtitle={counts.pendientes > 0
          ? `Tienes ${counts.pendientes} caso${counts.pendientes !== 1 ? 's' : ''} esperando por ti. Aparecen primero, el más antiguo arriba.`
          : 'Elige el caso en el que vas a trabajar. Cuando un caso espere por ti, aparecerá primero.'}
        icon={FiBriefcase}
        accents={[FiFileText, FiCheckCircle]}
        chips={[
          counts.pendientes > 0 && { label: `${counts.pendientes} te toca${counts.pendientes !== 1 ? 'n' : ''}`, icon: FiZap },
          { label: `${counts.todos} en total`, icon: FiGrid },
        ]}
        actions={(
          <>
            <HeroButton icon={FiRefreshCw} onClick={fetchBusinessCases} disabled={loading}>Actualizar</HeroButton>
            {role === 'jefe_comercial' && (
              <HeroButton primary icon={FiUploadCloud} onClick={() => setShowTemplateModal(true)}>Plantilla base</HeroButton>
            )}
          </>
        )}
      />

      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">{error}</div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiTile index={0} icon={FiZap} tone="bg-blue-50 text-blue-600" label="Te toca" value={loading ? '…' : counts.pendientes} active={kpi === 'pendientes'} onClick={() => setKpi(kpi === 'pendientes' ? null : 'pendientes')} />
        <KpiTile index={1} icon={FiClock} tone="bg-amber-50 text-amber-600" label="En curso" value={loading ? '…' : counts.en_curso} active={kpi === 'en_curso'} onClick={() => setKpi(kpi === 'en_curso' ? null : 'en_curso')} />
        <KpiTile index={2} icon={FiCheckCircle} tone="bg-emerald-50 text-emerald-600" label="Viables" value={loading ? '…' : counts.viables} active={kpi === 'viables'} onClick={() => setKpi(kpi === 'viables' ? null : 'viables')} />
        <KpiTile index={3} icon={FiXCircle} tone="bg-rose-50 text-rose-600" label="Cerrados" value={loading ? '…' : counts.cerrados} hint="No viables, aprobados o cancelados" active={kpi === 'cerrados'} onClick={() => setKpi(kpi === 'cerrados' ? null : 'cerrados')} />
      </div>

      <section className="flex flex-col gap-3 rounded-3xl border border-slate-200 bg-white p-3 sm:p-4">
        <AnimatedTabs
          layoutId="bc-picker-tabs"
          active={tab}
          onChange={setTab}
          tabs={[
            { key: 'todos', label: 'Todos', icon: FiGrid, badge: counts.todos },
            { key: 'mios', label: 'Creados por mí', icon: FiUser, badge: counts.mios },
            { key: 'publica', label: 'Compra pública', icon: FiFileText, badge: counts.publica },
            { key: 'privada', label: 'Compra privada', icon: FiBriefcase, badge: counts.privada },
          ]}
        />
        <label className="relative block">
          <span className="sr-only">Buscar Business Case</span>
          <FiSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} aria-hidden="true" />
          <input
            type="search"
            placeholder="Buscar por código, cliente o título"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 text-sm text-slate-800 outline-none transition focus:border-blue-300 focus:ring-2 focus:ring-blue-100"
          />
        </label>
      </section>

      {loading ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2, 3, 4, 5].map((i) => <CardSkeleton key={i} />)}
        </div>
      ) : filteredCases.length === 0 ? (
        <section className="rounded-3xl border border-slate-200 bg-white">
          {hasFilters ? (
            <EmptyIllustrated
              icon={FiSearch}
              tone="sky"
              title="Ningún caso coincide con los filtros"
              description="Prueba con otro término o quita los filtros para ver todos los casos."
              action={<HeroButton onClick={clearFilters}>Quitar filtros</HeroButton>}
            />
          ) : (
            <EmptyIllustrated
              icon={FiBriefcase}
              accents={[FiFileText]}
              tone="sky"
              title="Todavía no hay Business Case"
              description="Los casos se crean desde una compra pública o privada. Cuando tengas uno asignado aparecerá aquí."
            />
          )}
        </section>
      ) : (
        <>
          {pendingCases.length > 0 && (
            <section className="flex flex-col gap-3">
              <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                <FiZap className="text-blue-600" size={16} aria-hidden="true" /> Te toca ({pendingCases.length})
              </h2>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {pendingCases.map((bc, i) => <BusinessCaseCard key={bc.id} bc={bc} onSelect={handleSelectBC} mine index={i} />)}
              </div>
            </section>
          )}
          {otherCases.length > 0 && (
            <section className="flex flex-col gap-3 pb-24">
              {pendingCases.length > 0 && (
                <h2 className="text-base font-semibold text-slate-900">Otros casos ({otherCases.length})</h2>
              )}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {otherCases.map((bc, i) => <BusinessCaseCard key={bc.id} bc={bc} onSelect={handleSelectBC} mine={false} index={i} />)}
              </div>
            </section>
          )}
        </>
      )}

      <Modal open={showTemplateModal} onClose={() => setShowTemplateModal(false)} title="Plantilla base del Business Case" maxWidth="max-w-3xl">
        <BusinessCaseTemplatePage />
      </Modal>
    </div>
  );
};

export default BusinessCasePicker;
