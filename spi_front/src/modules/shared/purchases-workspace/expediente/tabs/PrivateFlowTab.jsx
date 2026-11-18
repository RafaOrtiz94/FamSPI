/**
 * PrivateFlowTab — Tab exclusivo del flujo comercial de compra privada
 *
 * Contiene:
 * · Envío de oferta sin firmar    → backoffice_comercial
 * · Subida de oferta firmada      → comercial
 * · Reenvío a ACP                 → backoffice_comercial
 * · Rechazo de oferta             → comercial
 * · Aceptar rechazo / mejora      → jefe_comercial
 * · Registro de cliente           → comercial (con modal de revisión)
 *
 * Solo se monta en compras privadas (el tab ni aparece en públicas).
 */
import React, { useCallback, useEffect, useState } from 'react';
import ReactDOM from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  FiAlertCircle,
  FiAlertTriangle,
  FiCalendar,
  FiCheckCircle,
  FiExternalLink,
  FiGlobe,
  FiLink,
  FiLoader,
  FiSearch,
  FiSend,
  FiUserCheck,
  FiX,
  FiXCircle,
} from 'react-icons/fi';
import RoleGatedAction from '../../components/RoleGatedAction';
import TabBadge from '../../components/TabBadge';
import WorkflowStep from '../../components/WorkflowStep';
import FileUploadZone from '../../../../../core/ui/components/FileUploadZone';
import NewClientRequestForm from '../../../../comercial/components/NewClientRequestForm';
import {
  forwardPrivatePurchaseToAcp,
  createPrivatePurchaseOfferDraft,
  getPrivatePurchaseOfferWorkspace,
  publishPrivatePurchaseOfferVersion,
  regeneratePrivatePurchaseOfferVersion,
  requestClientRegistration,
  savePrivatePurchaseInspectionRequest,
  sendPrivatePurchaseOffer,
  transitionPrivatePurchaseState,
  updateClientRegistration,
  uploadPrivateSignedOffer,
} from '../../../../../core/api/privatePurchasesApi';
import { searchApprovedClients } from '../../../../../core/api/clientsApi';
import { promptDialog } from '../../../../../core/ui/utils/promptDialog';

/* ─── estados en que cada acción está habilitada ─────────────────────── */
const OFFER_SEND_STATES    = ['acp_availability_confirmed', 'price_improvement_requested', 'business_case_feasibility_approved'];
const OFFER_SIGN_STATES    = ['offer_sent', 'pending_client_signature'];
const CLIENT_REG_STATES    = ['offer_signed', 'client_registration_requested'];
const PRICE_IMPROVE_STATES = ['offer_rejected_by_commercial'];

/* ─── estado de la inspección de ambiente hecha en el Business Case ─── */
const BC_INSPECTION_LABELS = {
  requested: 'solicitada',
  approved: 'agendada',
  completed: 'completada (conforme)',
  non_compliant_reinspection_pending: 'no conforme, pendiente de reinspección',
  rejected: 'rechazada',
};

/* ─── estados a partir de los cuales el cliente DEBE estar registrado ── */
const REQUIRES_CLIENT_REG  = new Set([
  'offer_signed',
  'client_registration_requested',
  'client_registered',
  'pending_contract_approval',
  'pending_contract_client_signature',
  'contract_available',
  'delivery_dates_requested',
]);

/* ─── label de etapa ─────────────────────────────────────────────────── */
function getStageLabel(status) {
  if (['pending_backoffice', 'acp_availability_requested', 'acp_availability_confirmed'].includes(status))
    return 'Backoffice Comercial';
  if (['business_case_in_progress', 'business_case_under_review'].includes(status))
    return 'Business Case';
  if (status === 'business_case_feasibility_approved')
    return 'Oferta en Business Case';
  if (['offer_sent', 'pending_client_signature', 'offer_signed', 'client_registration_requested'].includes(status))
    return 'Comercial';
  if (['offer_rejected_by_commercial', 'price_improvement_requested'].includes(status))
    return 'Jefe Comercial';
  return 'Seguimiento';
}

const fileToBase64 = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => {
    const result = String(reader.result || '');
    const payload = result.includes(',') ? result.split(',')[1] : result;
    if (!payload?.trim()) reject(new Error('El archivo está vacío o no se pudo procesar'));
    else resolve(payload);
  };
  reader.onerror = reject;
  reader.readAsDataURL(file);
});

/* ─── Mapear client_snapshot → initialData de NewClientRequestForm ─── */
function snapshotToInitialData(snapshot = {}) {
  return {
    commercial_name:              snapshot.commercial_name              || '',
    legal_person_business_name:   snapshot.legal_person_business_name   || '',
    ruc_cedula:                   snapshot.ruc_cedula                   || '',
    client_email:                 snapshot.email                        || '',
    establishment_cellphone:      snapshot.phone                        || '',
    shipping_contact_name:        snapshot.contact_person               || '',
    client_type:                  snapshot.client_type                  || 'persona_natural',
  };
}

/* ─── Modal de registro — portal para evitar stacking context ────────
 * framer-motion aplica transform/translate en motion.div, lo que crea
 * un nuevo stacking context. position:fixed dentro queda confinado
 * al motion.div y no al viewport. createPortal monta el modal en
 * document.body directamente, garantizando cobertura total.
────────────────────────────────────────────────────────────────────── */
const offerStatusLabel = {
  draft: 'Borrador',
  sent: 'Enviada',
  accepted: 'Aceptada',
  rejected: 'Rechazada',
};

const PrivateOfferWorkspacePanel = ({ purchase, userRoles, enabled, refresh }) => {
  const [workspace, setWorkspace] = useState(null);
  const [loading, setLoading] = useState(false);
  const [pending, setPending] = useState(null);
  const [error, setError] = useState(null);

  const canManage = userRoles.some((role) => [
    'backoffice',
    'backoffice_comercial',
    'acp_comercial',
    'jefe_comercial',
    'gerencia',
    'gerencia_general',
  ].includes(role));

  const loadWorkspace = useCallback(async () => {
    if (!purchase?.id) return;
    setLoading(true);
    setError(null);
    try {
      const data = await getPrivatePurchaseOfferWorkspace(purchase.id);
      setWorkspace(data);
    } catch (err) {
      setError(err?.response?.data?.message || err?.message || 'No se pudo cargar el generador de oferta');
    } finally {
      setLoading(false);
    }
  }, [purchase?.id]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace, purchase?.offer_document_id, purchase?.status]);

  const run = async (name, handler) => {
    setPending(name);
    setError(null);
    try {
      await handler();
      await loadWorkspace();
      await refresh();
    } catch (err) {
      setError(err?.response?.data?.message || err?.message || 'No se pudo completar la accion');
    } finally {
      setPending(null);
    }
  };

  const latestOffer = workspace?.latest_offer || null;
  const permissions = workspace?.permissions || {};
  const canCreateDraft = canManage && enabled && (permissions.canCreateDraft || permissions.canCreateVersion);
  const canPublish = canManage && enabled && permissions.canPublish && latestOffer?.id;
  const canRegenerate = canManage && enabled && permissions.canRegenerate && latestOffer?.id;

  if (loading && !workspace) {
    return (
      <div className="rounded-xl bg-slate-50 p-4">
        <div className="flex items-center gap-3 text-sm text-warm-ash">
          <FiLoader className="animate-spin text-action-blue" size={16} />
          Cargando generador de oferta
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-xl bg-slate-50 p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ink-slate">Generador de oferta</p>
          <p className="mt-1 text-xs leading-relaxed text-warm-ash">
            Crea una hoja editable, completa precios y publica el PDF en este expediente.
          </p>
        </div>
        <span className="w-fit rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
          {latestOffer ? offerStatusLabel[latestOffer.status] || latestOffer.status : 'Sin borrador'}
        </span>
      </div>

      {error && (
        <div className="mt-3 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          <FiAlertCircle className="mt-0.5 shrink-0" size={14} />
          <span>{error}</span>
        </div>
      )}

      {latestOffer ? (
        <div className="mt-4 flex flex-col gap-3">
          <div className="grid gap-2 text-xs text-warm-ash sm:grid-cols-3">
            <span>Version <span className="font-mono text-ink-slate">V{latestOffer.version_number}</span></span>
            <span>Creada <span className="font-mono text-ink-slate">{latestOffer.created_at ? new Date(latestOffer.created_at).toLocaleDateString('es-EC') : 'N/D'}</span></span>
            <span>Filas con precio <span className="font-mono text-ink-slate">{latestOffer.pricing_payload?.summary?.priced_rows ?? 0}/{latestOffer.pricing_payload?.summary?.total_rows ?? 0}</span></span>
          </div>
          <div className="flex flex-wrap gap-2">
            {latestOffer.sheet_url && (
              <a
                href={latestOffer.sheet_url}
                target="_blank"
                rel="noreferrer"
                className="min-h-11 inline-flex items-center justify-center gap-2 rounded-2xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition hover:bg-slate-50 active:scale-[0.97] cursor-pointer"
              >
                <FiExternalLink size={15} />
                Abrir hoja
              </a>
            )}
            {latestOffer.pdf_file_id && (
              <a
                href={`https://drive.google.com/file/d/${latestOffer.pdf_file_id}/view`}
                target="_blank"
                rel="noreferrer"
                className="min-h-11 inline-flex items-center justify-center gap-2 rounded-2xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition hover:bg-slate-50 active:scale-[0.97] cursor-pointer"
              >
                <FiExternalLink size={15} />
                Ver PDF
              </a>
            )}
            <button
              type="button"
              onClick={() => run('regenerate_offer', () => regeneratePrivatePurchaseOfferVersion(purchase.id, latestOffer.id))}
              disabled={!canRegenerate || pending === 'regenerate_offer'}
              className="min-h-11 inline-flex items-center justify-center gap-2 rounded-2xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 active:scale-[0.97] cursor-pointer"
            >
              {pending === 'regenerate_offer' ? <FiLoader className="animate-spin" size={15} /> : <FiCalendar size={15} />}
              Regenerar
            </button>
            <button
              type="button"
              onClick={() => run('publish_offer', () => publishPrivatePurchaseOfferVersion(purchase.id, latestOffer.id))}
              disabled={!canPublish || pending === 'publish_offer'}
              className="min-h-11 inline-flex items-center justify-center gap-2 rounded-2xl bg-action-blue px-4 text-sm font-medium text-white transition hover:bg-action-blue/90 disabled:cursor-not-allowed disabled:opacity-50 active:scale-[0.97] cursor-pointer"
            >
              {pending === 'publish_offer' ? <FiLoader className="animate-spin" size={15} /> : <FiSend size={15} />}
              Publicar PDF
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-4 flex flex-col gap-3 rounded-xl bg-white px-4 py-3">
          <p className="text-xs text-slate-600">
            Cuando ACP confirme disponibilidad se puede crear la hoja editable para completar precios.
          </p>
          <button
            type="button"
            onClick={() => run('create_offer_draft', () => createPrivatePurchaseOfferDraft(purchase.id))}
            disabled={!canCreateDraft || pending === 'create_offer_draft'}
            className="w-fit min-h-11 inline-flex items-center justify-center gap-2 rounded-2xl bg-action-blue px-4 text-sm font-medium text-white transition hover:bg-action-blue/90 disabled:cursor-not-allowed disabled:opacity-50 active:scale-[0.97] cursor-pointer"
          >
            {pending === 'create_offer_draft' ? <FiLoader className="animate-spin" size={15} /> : <FiSend size={15} />}
            Crear hoja de oferta
          </button>
        </div>
      )}
    </div>
  );
};

/* Vincular un cliente ya aprobado (cuando el nombre de la compra no coincide exactamente con el
   del cliente registrado y el backend no lo encuentra solo). Evita repetir el alta completa. */
const LinkExistingClient = ({ purchase, onLinked }) => {
  const [query, setQuery] = useState(purchase?.client_snapshot?.ruc_cedula || '');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [linkingId, setLinkingId] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (query.trim().length < 2) { setResults([]); return undefined; }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const rows = await searchApprovedClients(query);
        if (!cancelled) setResults(rows.slice(0, 8));
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 300);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [query]);

  const link = async (client) => {
    setLinkingId(client.id);
    setError(null);
    try {
      await updateClientRegistration(purchase.id, client.id);
      await onLinked();
    } catch (e) {
      setError(e?.response?.data?.message || e?.message || 'No se pudo vincular el cliente');
    } finally {
      setLinkingId(null);
    }
  };

  return (
    <div className="px-6 pt-5 space-y-2">
      <p className="text-xs font-semibold uppercase tracking-wide text-warm-ash">Vincular cliente existente</p>
      <div className="relative">
        <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-warm-ash" size={14} />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Busca por RUC o nombre del cliente aprobado"
          className="w-full min-h-10 rounded-xl border border-slate-200 pl-9 pr-9 text-sm focus:outline-none focus:ring-2 focus:ring-action-blue/20 focus:border-action-blue"
        />
        {searching && <FiLoader className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-warm-ash" size={14} />}
      </div>
      {results.length > 0 && (
        <ul className="rounded-xl border border-slate-200 divide-y divide-slate-100">
          {results.map((client) => (
            <li key={client.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              <span className="flex-1 min-w-0 truncate text-ink-slate">{client.commercial_name || client.name}</span>
              {client.ruc_cedula && <span className="text-xs text-warm-ash">{client.ruc_cedula}</span>}
              <button
                type="button"
                onClick={() => link(client)}
                disabled={Boolean(linkingId)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-action-blue px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50 cursor-pointer"
              >
                {linkingId === client.id ? <FiLoader className="animate-spin" size={12} /> : <FiLink size={12} />}
                Vincular
              </button>
            </li>
          ))}
        </ul>
      )}
      {!searching && query.trim().length >= 2 && results.length === 0 && (
        <p className="text-xs text-warm-ash">Sin clientes aprobados con ese dato. Regístralo abajo.</p>
      )}
      {error && <p className="text-xs text-alert-red">{error}</p>}
    </div>
  );
};

const ClientRegistrationModal = ({ purchase, onClose, onSuccess, onLinked }) => {
  const initialData = snapshotToInitialData(purchase?.client_snapshot);

  const modal = (
    <div
      className="fixed inset-0 z-[9999] flex items-start justify-center bg-black/50 backdrop-blur-sm overflow-y-auto py-8 px-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-white rounded-t-2xl">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-action-blue/10">
              <FiUserCheck className="text-action-blue" size={16} />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-ink-slate">Registro de cliente</h3>
              <p className="text-xs text-warm-ash">Completa los datos del cliente para habilitar el contrato</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-warm-ash hover:bg-slate-100 transition cursor-pointer"
            aria-label="Cerrar"
          >
            <FiX size={16} />
          </button>
        </div>

        <LinkExistingClient purchase={purchase} onLinked={onLinked} />

        {/* Formulario completo de registro */}
        <div className="px-6 pt-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-warm-ash">O registra un cliente nuevo</p>
        </div>
        <div className="p-6 pt-3">
          <NewClientRequestForm
            showIntro={false}
            initialData={initialData}
            onCancel={onClose}
            onSuccess={onSuccess}
            successMessage="Cliente registrado correctamente. La solicitud privada puede avanzar al contrato."
          />
        </div>
      </div>
    </div>
  );

  return ReactDOM.createPortal(modal, document.body);
};

/* ═══════════════════════════════════════════════════════════════════════
   PrivateFlowTab
═══════════════════════════════════════════════════════════════════════ */
const PrivateFlowTab = ({ purchase, type, userRoles, hasRole, refresh }) => {
  const [action,       setAction]       = useState(null); // acción en curso
  const [offerFile,    setOfferFile]    = useState(null);
  const [signedFile,   setSignedFile]   = useState(null);
  const [error,        setError]        = useState(null);
  const [showRegModal, setShowRegModal] = useState(false);

  /* ── Solicitar inspección de ambiente ───────────────────────────── */
  const [inspMinDate,       setInspMinDate]       = useState('');
  const [inspMaxDate,       setInspMaxDate]       = useState('');
  const [inspAccesorios,    setInspAccesorios]    = useState('');
  const [inspObservaciones, setInspObservaciones] = useState('');

  /* ── compra pública → este tab no aplica ────────────────────────── */
  const isPurchasePrivate = purchase?.purchase_type === 'private' || type === 'private';

  if (!isPurchasePrivate) {
    return (
      <div className="flex flex-col min-w-0">
        <div className="flex items-center justify-between px-6 py-4 bg-white border-b border-slate-200">
          <div>
            <h2 className="text-lg font-semibold text-ink-slate">Flujo Comercial</h2>
            <p className="text-xs text-warm-ash mt-0.5">Solo para compras privadas</p>
          </div>
          <TabBadge status="n/a" />
        </div>
        <div className="flex flex-col items-center justify-center py-16 px-6">
          <div className="p-5 bg-fog rounded-2xl w-fit mb-4">
            <FiGlobe className="text-warm-ash" size={32} />
          </div>
          <h3 className="text-sm font-semibold text-ink-slate mb-1">No aplica</h3>
          <p className="text-xs text-warm-ash text-center max-w-sm">
            Esta sección solo está disponible para compras privadas.
          </p>
        </div>
      </div>
    );
  }

  const status     = purchase?.status;
  const stageLabel = getStageLabel(status);
  const clientName = purchase?.client_snapshot?.commercial_name
    || purchase?.client_data?.commercial_name
    || purchase?.client_data?.legal_person_business_name
    || 'cliente';
  const createdBy  = purchase?.created_by_email || purchase?.created_by || 'comercial';

  /* ── detección de registro de cliente ──────────────────────────── */
  const isClientRegistered   = Boolean(purchase?.client_registered_at);
  const needsClientReg       = REQUIRES_CLIENT_REG.has(status) && !isClientRegistered;
  const alreadyRequested     = status === 'client_registration_requested';

  /* ── distinción BC vs inspección operativa ───────────────────── */
  const linkedBcId  = purchase?.extra?.auto_business_case_id || purchase?.business_case_id || null;
  const hasLinkedBc = Boolean(linkedBcId);
  const inspDone    = Boolean(purchase?.inspection_request_id);
  const isBusinessCaseState = ['business_case_in_progress', 'business_case_under_review', 'business_case_feasibility_approved'].includes(status);
  // Inspeccion: la de ambiente del BC completada cubre el flujo; en comodato con BC factible la
  // operativa se puede pedir en cualquier momento (el backend valida lo mismo).
  const bcInspection = purchase?.business_case_inspection || null;
  const inspectionCoveredByBc = Boolean(purchase?.inspection_covered_by_bc);
  const isBcComodato = hasLinkedBc && String(purchase?.offer_kind || '').toLowerCase() === 'comodato';
  const inspectionAnytime = isBcComodato && !inspDone
    && !['business_case_in_progress', 'business_case_under_review', 'business_case_rejected', 'rejected', 'delivered_signed'].includes(status);
  // Disponibilidad ACP: flujo directo desde backoffice, o en comodato con BC factible en paralelo a la
  // oferta hasta antes del contrato (el backend valida lo mismo).
  // Disponibilidad rechazada en la pista paralela: el comercial puede volver a pedirla.
  const availabilityRejected = Boolean(purchase?.availability_parallel) && purchase?.availability_stage === 'rejected';
  const acpRequested = Boolean(purchase?.forwarded_to_acp_at) && !availabilityRejected;
  const canRequestAcp = status === 'pending_backoffice' || (
    Boolean(purchase?.availability_parallel) && (!purchase?.availability_stage || availabilityRejected) && !purchase?.contract_document_id
    && !['business_case_in_progress', 'business_case_under_review', 'business_case_rejected', 'rejected', 'delivered_signed'].includes(status)
  );

  /** roleStepStatus — estado del paso según el rol del usuario */
  const roleStepStatus = (done, active, ownerRoles) => {
    if (done) return 'completed';
    const isMyStep = Array.isArray(ownerRoles) && userRoles.some((r) => ownerRoles.includes(r));
    if (isMyStep) return active ? 'active' : 'pending';
    return active ? 'waiting' : 'pending';
  };

  /* ─── runner genérico ────────────────────────────────────────────── */
  const run = async (name, handler) => {
    setAction(name);
    setError(null);
    try {
      await handler();
      await refresh();
    } catch (err) {
      setError(
        typeof err === 'string'
          ? err
          : err?.response?.data?.message || err?.response?.data?.error || err?.message || 'No se pudo completar la acción',
      );
    } finally {
      setAction(null);
    }
  };

  /* ─── handlers ───────────────────────────────────────────────────── */
  const handleSendOffer = () => run('send_offer', async () => {
    if (!offerFile) throw new Error('Selecciona el archivo de oferta antes de enviarlo');
    const payload = await fileToBase64(offerFile);
    await sendPrivatePurchaseOffer(purchase.id, {
      offer_base64: payload,
      file_name:    offerFile.name,
      folder_path:  `/Ofertas Sin Firmar/${createdBy}/${clientName}`,
    });
    setOfferFile(null);
  });

  const handleUploadSignedOffer = () => run('signed_offer', async () => {
    if (!signedFile) throw new Error('Selecciona la oferta firmada por el cliente');
    const payload = await fileToBase64(signedFile);
    await uploadPrivateSignedOffer(purchase.id, { signed_offer_base64: payload, file_name: signedFile.name });
    setSignedFile(null);
  });

  const handleForwardToAcp = () => run('forward_acp', async () => {
    await forwardPrivatePurchaseToAcp(purchase.id);
  });

  const handleRejectOffer = () => run('reject_offer', async () => {
    const reason = (await promptDialog({
      title: 'Rechazar oferta',
      message: 'Motivo de rechazo (opcional):',
      confirmText: 'Rechazar',
    })) || '';
    await transitionPrivatePurchaseState(purchase.id, 'offer_rejected_by_commercial', reason.trim());
  });

  const handleAcceptReject = () => run('accept_reject', async () => {
    if (!window.confirm('¿Confirmas finalizar esta solicitud por rechazo comercial?')) return;
    await transitionPrivatePurchaseState(purchase.id, 'rejected');
  });

  const handleRequestImprovement = () => run('price_improvement', async () => {
    const reason = (await promptDialog({
      title: 'Solicitar mejora de precio',
      message: 'Detalle de la mejora requerida (opcional):',
      confirmText: 'Solicitar mejora',
    })) || '';
    await transitionPrivatePurchaseState(purchase.id, 'price_improvement_requested', reason.trim());
  });

  const handleRequestInspection = () => run('request_inspection', () =>
    savePrivatePurchaseInspectionRequest(purchase.id, {
      inspection_min_date:  inspMinDate       || undefined,
      inspection_max_date:  inspMaxDate       || undefined,
      accesorios:           inspAccesorios    || undefined,
      observaciones:        inspObservaciones || undefined,
    })
  );

  /* ─── indicador de completado ────────────────────────────────────── */
  const isCompleted = ['completed', 'rejected', 'cancelled'].includes(status);

  return (
    <>
      <div className="flex flex-col min-w-0">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 bg-white border-b border-slate-200">
          <div>
            <h2 className="text-lg font-semibold text-ink-slate">Flujo Comercial</h2>
            <p className="text-xs text-warm-ash mt-0.5">Oferta, firma y registro de cliente</p>
          </div>
          <TabBadge status={isCompleted ? 'completado' : 'pendiente'} />
        </div>

        <div className="p-6 space-y-5">
          {/* Error genérico */}
          {error && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden"
            >
              <div className="p-4 bg-red-50 border border-red-200 rounded-xl flex items-start gap-3">
                <FiAlertCircle className="text-alert-red mt-0.5 shrink-0" size={18} />
                <p className="text-sm text-red-800">{error}</p>
              </div>
            </motion.div>
          )}

          {/* ── BLOQUE BLOQUEADOR: cliente no registrado ─────────────────── */}
          <AnimatePresence>
            {needsClientReg && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.2 }}
                className="overflow-hidden"
              >
                <div className={`p-4 rounded-xl border flex items-start gap-3 ${
                  alreadyRequested
                    ? 'bg-amber-50 border-amber-200'
                    : 'bg-red-50 border-red-200'
                }`}>
                  <FiAlertTriangle
                    className={alreadyRequested ? 'text-amber-600' : 'text-alert-red'}
                    size={18}
                  />
                  <div className="flex-1 min-w-0">
                    <p className={`text-sm font-semibold mb-0.5 ${alreadyRequested ? 'text-amber-800' : 'text-red-800'}`}>
                      {alreadyRequested
                        ? 'Registro de cliente en proceso'
                        : 'Cliente no registrado — acción requerida'
                      }
                    </p>
                    <p className={`text-xs ${alreadyRequested ? 'text-amber-700' : 'text-red-700'}`}>
                      {alreadyRequested
                        ? 'La solicitud de registro ya fue enviada al backoffice comercial. Esperá confirmación o reenvíala si es necesario.'
                        : 'El cliente debe estar registrado en el sistema antes de continuar con el contrato. Completa el proceso de registro para desbloquear los siguientes pasos.'
                      }
                    </p>
                  </div>
                  <RoleGatedAction
                    allowedRoles={['comercial', 'backoffice', 'backoffice_comercial', 'acp_comercial', 'gerencia', 'gerencia_general', 'jefe_comercial']}
                    userRoles={userRoles}
                  >
                    <button
                      type="button"
                      onClick={() => setShowRegModal(true)}
                      className={`shrink-0 min-h-9 inline-flex items-center gap-1.5 px-3 rounded-xl text-xs font-medium border transition cursor-pointer ${
                        alreadyRequested
                          ? 'border-amber-300 bg-amber-100 text-amber-800 hover:bg-amber-200'
                          : 'border-red-300 bg-red-100 text-red-800 hover:bg-red-200'
                      }`}
                    >
                      <FiUserCheck size={13} />
                      {alreadyRequested ? 'Ver / reenviar' : 'Registrar cliente'}
                    </button>
                  </RoleGatedAction>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* ── Estado / etapa ───────────────────────────────────────────── */}
          <div className="flex items-center gap-3 px-4 py-3 bg-white rounded-xl border border-soft-border shadow-ambient">
            <div>
              <p className="text-xs text-warm-ash">Etapa actual</p>
              <p className="text-sm font-semibold text-ink-slate">{stageLabel}</p>
            </div>
            <div className="ml-auto flex items-center gap-2">
              {isClientRegistered && (
                <span className="flex items-center gap-1 text-xs text-operative-green font-medium">
                  <FiCheckCircle size={12} /> Cliente registrado
                </span>
              )}
              <span className="text-xs font-mono text-warm-ash">{status || '—'}</span>
            </div>
          </div>

          {hasLinkedBc && (
            <div className={`rounded-xl border px-4 py-3 ${isBusinessCaseState ? 'border-blue-200 bg-blue-50' : 'border-slate-200 bg-slate-50'}`}>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className={`text-sm font-semibold ${isBusinessCaseState ? 'text-blue-900' : 'text-slate-800'}`}>
                    Business Case vinculado
                  </p>
                  <p className={`mt-1 text-xs ${isBusinessCaseState ? 'text-blue-800' : 'text-slate-600'}`}>
                    {isBusinessCaseState
                      ? status === 'business_case_feasibility_approved'
                        ? 'Factibilidad aprobada. La oferta se arma, firma y envía en el Business Case; al enviarla, este expediente pasa a "Oferta enviada" y la respuesta del cliente se registra aquí o en el Business Case.'
                        : 'Este expediente depende todavía de la resolución del Business Case.'
                      : 'Puedes abrir el Business Case relacionado para revisar antecedentes, cálculos y documentos.'}
                  </p>
                </div>
                <a
                  href={`/dashboard/business-case/workspace/${linkedBcId}`}
                  className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-4 text-sm font-medium transition ${isBusinessCaseState ? 'bg-blue-600 text-white hover:bg-blue-700' : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-100'}`}
                >
                  <FiExternalLink size={14} />
                  Abrir Business Case
                </a>
              </div>
            </div>
          )}

          {/* ── Paso 1: Solicitar disponibilidad a ACP ─────────────────── */}
          <WorkflowStep
            stepNumber={1}
            title="Solicitar disponibilidad a ACP"
            actor="Asesor Comercial"
            status={roleStepStatus(
              acpRequested,
              canRequestAcp,
              ['comercial','asesor_comercial','analista_comercial','acp_comercial','gerencia','gerencia_general','jefe_comercial'],
            )}
            completedAt={acpRequested ? purchase?.forwarded_to_acp_at : null}
          >
            {availabilityRejected && (
              <div className="mb-3 p-3 rounded-xl bg-red-50 border border-red-200">
                <p className="text-sm font-semibold text-red-700">ACP rechazó la disponibilidad</p>
                {purchase?.extra?.availability_stage_reason && (
                  <p className="text-xs text-red-700/80 mt-0.5">{purchase.extra.availability_stage_reason}</p>
                )}
                <p className="text-xs text-warm-ash mt-1">Puedes volver a solicitarla (otro proveedor o modelo). El intento anterior queda en el historial.</p>
              </div>
            )}
            {purchase?.availability_parallel && !purchase?.forwarded_to_acp_at && (
              <p className="mb-3 text-xs text-warm-ash">
                Comodato con Business Case: la disponibilidad se pide en paralelo a la oferta y debe quedar confirmada, con la proforma firmada, antes del contrato.
              </p>
            )}
            {acpRequested ? (
              <div className="flex items-center gap-3 p-3 rounded-xl bg-green-50 border border-green-200">
                <FiCheckCircle className="text-operative-green shrink-0" size={18} />
                <div>
                  <p className="text-sm font-semibold text-operative-green">Disponibilidad solicitada a ACP</p>
                  <p className="text-xs text-warm-ash mt-0.5">
                    {purchase?.availability_parallel
                      ? 'ACP Comercial gestiona la disponibilidad en la pestaña Disponibilidad; se exige confirmada antes del contrato.'
                      : 'ACP Comercial confirmará disponibilidad para continuar con la oferta.'}
                  </p>
                </div>
              </div>
            ) : (
              <RoleGatedAction
                allowedRoles={['comercial', 'asesor_comercial', 'analista_comercial', 'acp_comercial', 'gerencia', 'gerencia_general', 'jefe_comercial']}
                userRoles={userRoles}
              >
                <button
                  type="button"
                  onClick={handleForwardToAcp}
                  disabled={action === 'forward_acp' || !canRequestAcp}
                  className="min-h-11 inline-flex items-center gap-2 px-4 rounded-xl bg-action-blue text-white text-sm font-medium hover:bg-action-blue/90 disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.97] transition cursor-pointer"
                >
                  {action === 'forward_acp' ? <FiLoader className="animate-spin" size={15} /> : <FiSend size={15} />}
                  {availabilityRejected ? 'Volver a solicitar disponibilidad' : 'Solicitar disponibilidad ACP'}
                </button>
              </RoleGatedAction>
            )}
          </WorkflowStep>

          {/* ── Paso 2: Oferta sin firmar ──────────────────────────────── */}
          <WorkflowStep
            stepNumber={2}
            title="Oferta enviada al cliente"
            actor="Backoffice Comercial"
            status={roleStepStatus(
              Boolean(purchase?.offer_document_id),
              OFFER_SEND_STATES.includes(status),
              ['backoffice_comercial','acp_comercial','gerencia','gerencia_general','jefe_comercial'],
            )}
          >
            {!hasLinkedBc && (
              <div className="mb-4">
                <PrivateOfferWorkspacePanel
                  purchase={purchase}
                  userRoles={userRoles}
                  enabled={OFFER_SEND_STATES.includes(status)}
                  refresh={refresh}
                />
              </div>
            )}
            {!hasLinkedBc && !purchase?.offer_document_id && (
              <div className="mb-4 flex items-center gap-2 text-xs text-warm-ash">
                <span className="flex-1 border-t border-slate-100" />
                o cargar archivo manualmente
                <span className="flex-1 border-t border-slate-100" />
              </div>
            )}
            {purchase?.offer_document_id ? (
              <FileUploadZone
                id="offer-file"
                accept=".pdf,.doc,.docx"
                label="Enviar oferta al cliente"
                description="PDF, Word — máx. 20 MB"
                file={offerFile}
                onFileChange={setOfferFile}
                onUpload={handleSendOffer}
                uploading={action === 'send_offer'}
                disabled
                uploadedLink={`https://drive.google.com/file/d/${purchase.offer_document_id}/view`}
                uploadedLabel="Oferta enviada al cliente"
              />
            ) : (
              <RoleGatedAction
                allowedRoles={['backoffice_comercial', 'acp_comercial', 'gerencia', 'gerencia_general', 'jefe_comercial']}
                userRoles={userRoles}
              >
                <FileUploadZone
                  id="offer-file"
                  accept=".pdf,.doc,.docx"
                  label="Enviar oferta al cliente"
                  description="PDF, Word — máx. 20 MB"
                  file={offerFile}
                  onFileChange={setOfferFile}
                  onUpload={handleSendOffer}
                  uploading={action === 'send_offer'}
                  disabled={!OFFER_SEND_STATES.includes(status)}
                  errorMessage={
                    !OFFER_SEND_STATES.includes(status)
                      ? 'Disponible cuando ACP confirma disponibilidad, cuando el BC queda factible o cuando se solicita mejora de precio.'
                      : undefined
                  }
                />
              </RoleGatedAction>
            )}
          </WorkflowStep>

          {/* ── Paso 3: Respuesta del cliente a la oferta ────────────────── */}
          <WorkflowStep
            stepNumber={3}
            title="Respuesta del cliente a la oferta"
            actor="Comercial o Jefe Comercial"
            status={roleStepStatus(
              Boolean(purchase?.offer_signed_document_id),
              OFFER_SIGN_STATES.includes(status),
              ['comercial','asesor_comercial','analista_comercial','acp_comercial','gerencia','gerencia_general','jefe_comercial'],
            )}
            completedAt={purchase?.offer_signed_uploaded_at}
          >
            {purchase?.offer_signed_document_id ? (
              <FileUploadZone
                id="signed-offer-file"
                accept=".pdf,.doc,.docx"
                label="Subir oferta firmada por cliente"
                description="PDF, Word — máx. 20 MB"
                file={signedFile}
                onFileChange={setSignedFile}
                onUpload={handleUploadSignedOffer}
                uploading={action === 'signed_offer'}
                disabled
                uploadedLink={`https://drive.google.com/file/d/${purchase.offer_signed_document_id}/view`}
                uploadedLabel="Oferta firmada por cliente"
              />
            ) : (
              <div className="space-y-3">
                <RoleGatedAction allowedRoles={['comercial', 'jefe_comercial']} userRoles={userRoles}>
                  <FileUploadZone
                    id="signed-offer-file"
                    accept=".pdf,.doc,.docx"
                    label="Subir oferta firmada por cliente"
                    description="PDF, Word — máx. 20 MB"
                    file={signedFile}
                    onFileChange={setSignedFile}
                    onUpload={handleUploadSignedOffer}
                    uploading={action === 'signed_offer'}
                    disabled={!OFFER_SIGN_STATES.includes(status)}
                  />
                </RoleGatedAction>
                <div className="flex items-center gap-2 text-xs text-warm-ash">
                  <span className="flex-1 border-t border-slate-100" />
                  o
                  <span className="flex-1 border-t border-slate-100" />
                </div>
                <RoleGatedAction allowedRoles={['comercial']} userRoles={userRoles}>
                  <button
                    type="button"
                    onClick={handleRejectOffer}
                    disabled={action === 'reject_offer' || !OFFER_SIGN_STATES.includes(status)}
                    className="w-full min-h-11 inline-flex items-center justify-center gap-2 px-4 rounded-xl border border-red-200 bg-red-50 text-sm font-medium text-red-700 disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.97] transition cursor-pointer"
                  >
                    {action === 'reject_offer' ? <FiLoader className="animate-spin" size={15} /> : <FiXCircle size={15} />}
                    Rechazar oferta
                  </button>
                </RoleGatedAction>
              </div>
            )}
          </WorkflowStep>

          {/* ── Resolución de rechazo (solo cuando el cliente rechazó) ──── */}
          {PRICE_IMPROVE_STATES.includes(status) && (
            <div className="bg-white rounded-xl border border-red-200 shadow-ambient overflow-hidden">
              <div className="flex items-center gap-3 px-5 py-3.5 bg-red-50">
                <div className="w-7 h-7 rounded-full bg-alert-red text-white flex items-center justify-center shrink-0">
                  <FiXCircle size={14} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-red-800">Oferta rechazada por el cliente</p>
                  <p className="text-xs text-red-600 mt-0.5">Jefe Comercial</p>
                </div>
              </div>
              <div className="px-5 py-4">
                <p className="text-xs text-warm-ash mb-3">
                  El cliente rechazó la oferta. Solicitá una mejora de precio para reenviar una nueva oferta, o aceptá el rechazo para cerrar la solicitud.
                </p>
                <RoleGatedAction allowedRoles={['jefe_comercial']} userRoles={userRoles}>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleRequestImprovement}
                      disabled={action === 'price_improvement'}
                      className="min-h-11 inline-flex items-center gap-2 px-4 rounded-xl bg-action-blue text-white text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.97] transition cursor-pointer"
                    >
                      {action === 'price_improvement' ? <FiLoader className="animate-spin" size={14} /> : null}
                      Solicitar mejora de precio
                    </button>
                    <button
                      type="button"
                      onClick={handleAcceptReject}
                      disabled={action === 'accept_reject'}
                      className="min-h-11 inline-flex items-center gap-2 px-4 rounded-xl border border-red-200 bg-white text-sm font-medium text-red-700 disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.97] transition cursor-pointer"
                    >
                      {action === 'accept_reject' ? <FiLoader className="animate-spin" size={14} /> : <FiXCircle size={15} />}
                      Aceptar rechazo
                    </button>
                  </div>
                </RoleGatedAction>
              </div>
            </div>
          )}

          {/* ── Paso 4: Registro del cliente ───────────────────────────── */}
          <WorkflowStep
            stepNumber={4}
            title="Registro del cliente en el sistema"
            actor="Asesor Comercial / Backoffice"
            status={roleStepStatus(
              isClientRegistered,
              CLIENT_REG_STATES.includes(status),
              ['comercial','asesor_comercial','analista_comercial','backoffice','backoffice_comercial','acp_comercial','gerencia','gerencia_general','jefe_comercial'],
            )}
            completedAt={purchase?.client_registered_at}
          >
            {isClientRegistered ? (
              <div className="flex items-center gap-3 p-3 rounded-xl bg-green-50 border border-green-200">
                <FiCheckCircle className="text-operative-green shrink-0" size={18} />
                <div>
                  <p className="text-sm font-semibold text-operative-green">Cliente registrado</p>
                  <p className="text-xs text-warm-ash mt-0.5">
                    El cliente fue vinculado al sistema. El flujo puede continuar al contrato.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {alreadyRequested && (
                  <div className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
                    <FiAlertTriangle size={14} className="shrink-0 mt-0.5" />
                    <p>Solicitud de registro ya enviada al backoffice comercial. En espera de confirmación.</p>
                  </div>
                )}
                <RoleGatedAction
                  allowedRoles={['comercial', 'backoffice', 'backoffice_comercial', 'acp_comercial', 'gerencia', 'gerencia_general', 'jefe_comercial']}
                  userRoles={userRoles}
                >
                  <button
                    type="button"
                    onClick={() => setShowRegModal(true)}
                    disabled={!CLIENT_REG_STATES.includes(status)}
                    className="min-h-10 inline-flex items-center gap-2 px-4 rounded-xl bg-action-blue text-white text-sm font-medium hover:bg-action-blue/90 disabled:opacity-50 disabled:cursor-not-allowed transition cursor-pointer"
                  >
                    <FiUserCheck size={15} />
                    {alreadyRequested ? 'Ver / reenviar solicitud' : 'Registrar cliente'}
                  </button>
                </RoleGatedAction>
              </div>
            )}
          </WorkflowStep>

          {/* ── Paso 5: Solicitar inspección operativa de compra ─────────── */}
          <WorkflowStep
            stepNumber={5}
            title="Solicitar inspección operativa de compra"
            actor="Asesor Comercial / Backoffice"
            status={roleStepStatus(
              inspDone || inspectionCoveredByBc,
              inspectionAnytime || (isClientRegistered && status === 'client_registered'),
              ['comercial','asesor_comercial','analista_comercial',
               'backoffice','backoffice_comercial',
               'acp_comercial','gerencia','gerencia_general','jefe_comercial'],
            )}
            completedAt={purchase?.inspection_requested_at || bcInspection?.result_registered_at}
          >
            <RoleGatedAction
              allowedRoles={['comercial','asesor_comercial','analista_comercial','backoffice','backoffice_comercial']}
              userRoles={userRoles}
            >
              <div className="space-y-4">
                {bcInspection ? (
                  <div className={`rounded-xl border px-4 py-3 text-xs ${inspectionCoveredByBc ? 'border-green-200 bg-green-50 text-green-800' : 'border-sky-200 bg-sky-50 text-sky-800'}`}>
                    <p className="font-semibold">
                      Inspección de ambiente del Business Case: {BC_INSPECTION_LABELS[bcInspection.status] || bcInspection.status}
                    </p>
                    <p className="mt-0.5">
                      {inspectionCoveredByBc
                        ? 'Ya cubre la inspección para continuar al contrato. Si hace falta, igual puedes solicitar una inspección operativa nueva.'
                        : 'Aún no está completada; mientras tanto puedes solicitar la inspección operativa de la compra.'}
                    </p>
                    {bcInspection.report_link && (
                      <a href={bcInspection.report_link} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 font-medium hover:underline">
                        <FiExternalLink size={11} /> Ver informe F.ST-07
                      </a>
                    )}
                  </div>
                ) : hasLinkedBc && (
                  <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs text-sky-800">
                    El Business Case vinculado no tiene inspección de ambiente. Solicita aquí la inspección operativa de la compra.
                  </div>
                )}

                {inspDone ? (
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center gap-3 p-3 rounded-xl bg-green-50 border border-green-200">
                      <FiCheckCircle className="text-operative-green shrink-0" size={18} />
                      <div>
                        <p className="text-sm font-semibold text-operative-green">Inspección operativa solicitada — F.ST-20 generado</p>
                        <p className="text-xs text-warm-ash mt-0.5">
                          Jefatura Técnica recibirá esta solicitud operativa y planificará la visita.
                        </p>
                      </div>
                    </div>
                    {purchase?.inspection_acta_document_id && (
                      <a
                        href={`https://drive.google.com/file/d/${purchase.inspection_acta_document_id}/view`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 text-xs text-action-blue hover:underline font-medium"
                      >
                        <FiExternalLink size={12} />
                        Ver F.ST-20 operativo
                      </a>
                    )}
                  </div>
                ) : !isClientRegistered && !inspectionAnytime ? (
                  <p className="text-xs text-amber-600 flex items-center gap-1.5">
                    <FiAlertTriangle size={12} />
                    Disponible después de registrar el cliente en el sistema.
                  </p>
                ) : (
                  <div className="space-y-4">
                    <p className="text-xs text-warm-ash">
                      Define la ventana de disponibilidad para que Jefatura Técnica programe la inspección operativa del proceso de compra.
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="flex flex-col gap-1.5">
                        <span className="text-xs font-medium text-ink-slate">
                          Fecha mínima <span className="text-warm-ash font-normal">(opcional)</span>
                        </span>
                        <input
                          type="date"
                          value={inspMinDate}
                          onChange={(e) => setInspMinDate(e.target.value)}
                          className="min-h-10 rounded-xl border border-slate-200 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-action-blue/20 focus:border-action-blue transition-colors"
                        />
                      </label>
                      <label className="flex flex-col gap-1.5">
                        <span className="text-xs font-medium text-ink-slate">
                          Fecha máxima <span className="text-warm-ash font-normal">(opcional)</span>
                        </span>
                        <input
                          type="date"
                          value={inspMaxDate}
                          onChange={(e) => setInspMaxDate(e.target.value)}
                          min={inspMinDate || undefined}
                          className="min-h-10 rounded-xl border border-slate-200 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-action-blue/20 focus:border-action-blue transition-colors"
                        />
                      </label>
                    </div>

                    <label className="flex flex-col gap-1.5">
                      <span className="text-xs font-medium text-ink-slate">
                        Accesorios / extras requeridos{' '}
                        <span className="text-warm-ash font-normal">(opcional)</span>
                      </span>
                      <input
                        type="text"
                        value={inspAccesorios}
                        onChange={(e) => setInspAccesorios(e.target.value)}
                        placeholder="Ej: cables de red, rack, UPS…"
                        className="min-h-10 rounded-xl border border-slate-200 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-action-blue/20 focus:border-action-blue transition-colors"
                      />
                    </label>

                    <label className="flex flex-col gap-1.5">
                      <span className="text-xs font-medium text-ink-slate">
                        Observaciones para el técnico{' '}
                        <span className="text-warm-ash font-normal">(opcional)</span>
                      </span>
                      <textarea
                        value={inspObservaciones}
                        onChange={(e) => setInspObservaciones(e.target.value)}
                        placeholder="Indicaciones de acceso, condiciones del sitio, restricciones de horario…"
                        rows={3}
                        className="rounded-xl border border-slate-200 px-3 py-2.5 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-action-blue/20 focus:border-action-blue transition-colors"
                      />
                    </label>

                    <button
                      type="button"
                      onClick={handleRequestInspection}
                      disabled={action === 'request_inspection'}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-action-blue text-white text-sm font-semibold disabled:opacity-40 hover:bg-blue-600 transition-colors active:scale-[0.97]"
                    >
                      {action === 'request_inspection'
                        ? <FiLoader className="animate-spin" size={14} />
                        : <FiCalendar size={14} />}
                      {action === 'request_inspection' ? 'Solicitando…' : 'Solicitar inspección operativa'}
                    </button>
                  </div>
                )}
              </div>
            </RoleGatedAction>
          </WorkflowStep>

        </div>
      </div>

      {/* Modal de registro — portal, fuera del stacking context de motion.div */}
      {showRegModal && (
        <ClientRegistrationModal
          purchase={purchase}
          onClose={() => setShowRegModal(false)}
          onLinked={async () => {
            setShowRegModal(false);
            await refresh();
          }}
          onSuccess={async () => {
            // El formulario creó la solicitud de cliente. Ahora transicionamos
            // el estado de la compra privada a client_registration_requested
            // para notificar a backoffice y avanzar el flujo.
            try {
              await requestClientRegistration(purchase.id);
            } catch {
              // Si ya estaba en ese estado o falla silenciosamente, solo refrescamos
            }
            setShowRegModal(false);
            await refresh();
          }}
        />
      )}
    </>
  );
};

export default PrivateFlowTab;
