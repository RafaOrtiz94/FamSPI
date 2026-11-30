import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  FiCheckCircle, FiGlobe, FiFileText,
  FiPackage, FiTool, FiBookOpen, FiGrid, FiClock,
  FiRefreshCw, FiAlertCircle, FiTrendingUp, FiLock,
  FiZap, FiArrowRight, FiActivity,
  FiShield,
  FiClipboard,
  FiMaximize2,
  FiMinimize2,
  FiBriefcase,
} from 'react-icons/fi';

import { useAuth } from '../../../../core/auth/AuthContext';
import usePurchaseExpediente from '../hooks/usePurchaseExpediente';
import { forwardPrivatePurchaseToAcp } from '../../../../core/api/privatePurchasesApi';

import ExpedienteSummaryTab from './tabs/ExpedienteSummaryTab';
import PrivateFlowTab       from './tabs/PrivateFlowTab';
import AvailabilityTab      from './tabs/AvailabilityTab';
import PublicAcpTab         from './tabs/PublicAcpTab';
import ContractTab          from './tabs/ContractTab';
import EquipmentLogisticsTab from './tabs/EquipmentLogisticsTab';
import TechnicalTab         from './tabs/TechnicalTab';
import TrainingTab          from './tabs/TrainingTab';
import ConsumableFilesTab   from './tabs/ConsumableFilesTab';
import ExpedienteTimelineTab from './tabs/ExpedienteTimelineTab';
import ExpedienteAuditTab   from './tabs/ExpedienteAuditTab';
import PublicPurchaseComplianceTab from './tabs/PublicPurchaseComplianceTab';
import { hasRole, hasAnyRole, isManager as isManagerRole } from '../purchaseRoleGroups';
import ProcessNotesFab from '../../../../core/ui/components/ProcessNotesFab';
import { getAvailabilityStatus } from './availabilityStatus';
import { getPurchaseStatusLabel } from '../purchaseStatusLabels';
import { StageProvider } from './components/StageKit';

const EASE_OUT = [0.23, 1, 0.32, 1];

// Comodato con BC que aun no pidio la disponibilidad al ACP, o se la rechazaron (desde la creacion, sin esperar la factibilidad).
const hasInternalReservation = (purchase) => Boolean(purchase?.extra?.internal_reservation?.unit_id) && !purchase?.extra?.internal_reservation?.released_at;
const needsParallelAvailability = (purchase) => Boolean(purchase?.availability_parallel)
  && !hasInternalReservation(purchase)
  && (purchase?.availability_stage === 'rejected' || (!purchase?.availability_stage && !purchase?.forwarded_to_acp_at))
  && !purchase?.contract_document_id
  // Desde la creacion, sin esperar la factibilidad del BC (mismo criterio que forwardToAcp).
  && !['business_case_rejected', 'rejected', 'delivered_signed'].includes(purchase?.status);

// Inspeccion de ambiente del BC completada (F.ST-07 conforme): cubre la inspeccion del flujo de compra.
const purchaseInspectionHandledByBusinessCase = (purchase) => Boolean(purchase?.inspection_covered_by_bc);

/* ─────────────────────────────────────────────────────────────────────────
   computePendingTabs
   Returns a Set of tab IDs that have a pending action FOR THE CURRENT USER.
   Role-aware: a dot only appears on tabs where the user's role has an action
   to take in the current purchase state.

   Tab IDs (public):  comercial | disponibilidad | acp | contrato | logistica | tecnica
   Tab IDs (private): comercial | flujo_comercial | disponibilidad | contrato | logistica | tecnica
───────────────────────────────────────────────────────────────────────── */
function computePendingTabs(purchase, type, userRoles = []) {
  const pending = new Set();
  if (!purchase) return pending;

  const status   = purchase.status || '';
  const availStatus = getAvailabilityStatus(purchase) || ''; // disponibilidad paralela (comodato con BC) o status
  const serialSt = purchase.serial_status || '';
  const inspectionHandledByBc = purchaseInspectionHandledByBusinessCase(purchase, type);

  // ── Role helpers ────────────────────────────────────────────────────────
  const isComercial  = hasRole(userRoles, 'comercial_advisor');
  const isBackoffice = hasRole(userRoles, 'backoffice');
  const isAcp        = hasRole(userRoles, 'acp_comercial');
  const isManager    = hasAnyRole(userRoles, ['gerencia', 'jefe_comercial']);
  const isTecnico    = hasRole(userRoles, 'tecnico');
  const isLogistica  = hasRole(userRoles, 'logistica');
  const isOps        = hasRole(userRoles, 'operaciones');

  // Composite helpers
  const isMgr = isManager;
  const isComercialOrMgr = isComercial || isMgr;
  const isBkOrMgr = isBackoffice || isMgr;
  const isAcpOrMgr = isAcp || isMgr;
  // Disponibilidad, proforma y reserva: Jefe de Operaciones (antes ACP). Proforma firmada: gerencia o ACP.
  const isOpsLead = hasRole(userRoles, 'jefe_operaciones');
  const isAvailOrMgr = isOpsLead || isMgr;
  const canUploadSignedProforma = isAcp || hasRole(userRoles, 'gerencia');
  const isComBkOrMgr = isComercial || isBackoffice || isMgr;
  const isDelivery = isLogistica || isOps || isTecnico || isMgr;

  // ── mark helper: adds tab only when current user can act ────────────────
  const mark = (tab, canAct) => { if (canAct) pending.add(tab); };

  // ══════════════════════════════════════════════════════════════════════
  //  PRIVATE PURCHASE
  // ══════════════════════════════════════════════════════════════════════
  if (type === 'private') {

    // ── Tab: COMERCIAL ──────────────────────────────────────────────────
    // comercial needs to fill initial request details
    mark('comercial', status === 'pending_commercial' && isComercialOrMgr);

    // ── Tab: FLUJO_COMERCIAL ────────────────────────────────────────────
    // backoffice reviews and sends to ACP (the "solicitar disponibilidad a ACP" action)
    mark('flujo_comercial', status === 'pending_backoffice'          && isComercialOrMgr);
    // El expediente de comodato queda suspendido en BC hasta resolver factibilidad.
    mark(
      'flujo_comercial',
      ['business_case_in_progress', 'business_case_under_review', 'business_case_feasibility_approved'].includes(status) &&
      isComBkOrMgr,
    );
    // ACP confirmed availability → backoffice prepares offer
    mark('flujo_comercial', status === 'acp_availability_confirmed'  && isBkOrMgr);
    // comodato con BC: falta pedir la disponibilidad (paralela a la oferta)
    mark('disponibilidad', needsParallelAvailability(purchase) && isComercialOrMgr);
    // backoffice/manager handles offer rejection or price improvement request
    mark('flujo_comercial', status === 'offer_rejected_by_commercial' && isBkOrMgr);
    mark('flujo_comercial', status === 'price_improvement_requested'  && isBkOrMgr);
    // manager must sign the offer
    mark('flujo_comercial', status === 'pending_manager_signature'   && isMgr);
    // comercial follows up / uploads signed offer from client
    mark('flujo_comercial', (status === 'offer_sent' || status === 'pending_client_signature') && isComercialOrMgr);
    // client signed → backoffice advances to contract
    mark('flujo_comercial', status === 'offer_signed'                && isBkOrMgr);
    // client registration pending
    mark('flujo_comercial', (status === 'client_registration_requested' || status === 'client_registered') && isComBkOrMgr);

    // ── Tab: DISPONIBILIDAD ─────────────────────────────────────────────
    // ACP must send availability email to provider (purchase just arrived to ACP)
    mark('disponibilidad', status === 'sent_to_acp'                     && isAvailOrMgr);
    // ACP must register the provider's response — until response is registered
    mark('disponibilidad', availStatus === 'acp_availability_requested' && !purchase?.provider_response_at && isAvailOrMgr);
    // Once provider response is registered, asesor comercial must confirm with client
    mark('disponibilidad', availStatus === 'acp_availability_requested' && Boolean(purchase?.provider_response_at) && isComercialOrMgr);
    // Comercial must register the client's CU decision
    mark('disponibilidad', availStatus === 'acp_availability_cu_pending'      && isComercialOrMgr);
    // Comercial must obtain client's binding import approval
    mark('disponibilidad', availStatus === 'acp_availability_import_pending'  && isComercialOrMgr);
    // After availability confirmed, ACP must request the proforma from provider
    mark('disponibilidad', availStatus === 'acp_availability_confirmed' && !hasInternalReservation(purchase) && !purchase?.extra?.proforma_request_sent_at && isAvailOrMgr);
    // After proforma requested, ACP must upload the unsigned proforma (activates reservation)
    mark('disponibilidad', availStatus === 'acp_availability_confirmed' && !hasInternalReservation(purchase) && Boolean(purchase?.extra?.proforma_request_sent_at) && !purchase?.extra?.proforma_file_id && isAvailOrMgr);
    // After unsigned proforma uploaded, ACP must upload the signed proforma (enables contract)
    mark('disponibilidad', availStatus === 'acp_availability_confirmed' && !hasInternalReservation(purchase) && Boolean(purchase?.extra?.proforma_file_id) && !purchase?.extra?.proforma_signed_file_id && canUploadSignedProforma);

    // ── Tab: CONTRATO ───────────────────────────────────────────────────
    // Backoffice draft (after signed proforma is uploaded by ACP)
    mark('contrato', (Boolean(purchase?.extra?.proforma_signed_file_id) || hasInternalReservation(purchase)) &&
                      ((status === 'client_registered' && inspectionHandledByBc) || (status === 'inspection_requested' && (purchase?.site_inspection_ready_for_installation || purchase?.inspection_site_ready_for_installation))) &&
                      !purchase?.contract_document_id && isBkOrMgr);
    // Comercial uploads client-signed
    mark('contrato', status === 'pending_contract_client_signature' && isComercialOrMgr);
    // Gerencia/ACP uploads manager-signed
    mark('contrato', status === 'pending_contract_approval' && (isMgr || isAcp));
    mark('contrato', status === 'contract_available'                 && isComBkOrMgr);

    // ── Tab: LOGISTICA ──────────────────────────────────────────────────
    // Operaciones solicita las fechas de entrega con el contrato firmado (backend: solo operaciones).
    mark('logistica', status === 'contract_available'                && (isOps || isMgr));
    // logistics/ops/tecnico respond to the date request
    mark('logistica', status === 'delivery_dates_requested'          && isDelivery);
    // Con fechas definidas, Operaciones registra la llegada del equipo (backend: jefe_operaciones).
    mark('logistica', status === 'delivery_dates_submitted'          && (isOps || isMgr));
    mark('logistica', (status === 'waiting_dispatch' || status === 'dispatch_ready') && isDelivery);
    mark('logistica', ['pending_reception','received_pending_serial'].includes(serialSt) && isDelivery);

    // ── Tab: FLUJO_COMERCIAL — solicitar inspección de ambiente (acción del asesor, no del técnico)
    mark('flujo_comercial', !inspectionHandledByBc && status === 'client_registered' && !purchase?.inspection_request_id && isComercialOrMgr);

    // ── Tab: TECNICA ────────────────────────────────────────────────────
    mark('tecnica', !inspectionHandledByBc && (status === 'inspection_requested' || status === 'inspection_coordinated') && (isTecnico || isMgr));
    mark('tecnica', (status === 'installation_pending' || status === 'installation_in_progress') && (isTecnico || isLogistica || isMgr));

  // ══════════════════════════════════════════════════════════════════════
  //  PUBLIC PURCHASE
  // ══════════════════════════════════════════════════════════════════════
  } else {

    // ── Tab: COMERCIAL ──────────────────────────────────────────────────
    // draft / initial state — comercial or backoffice completes info
    mark('comercial', status === 'draft'                   && isComBkOrMgr);
    // Pending backoffice review in unified flow
    mark('comercial', status === 'pending_backoffice_review' && isBkOrMgr);

    // ── Tab: DISPONIBILIDAD ─────────────────────────────────────────────
    // ACP must start the availability request to provider
    mark('disponibilidad', status === 'pending_provider_assignment'        && isAvailOrMgr);
    // ACP must register the provider's response
    mark('disponibilidad', status === 'waiting_provider_response'          && isAvailOrMgr);
    // Comercial must register the client's CU decision
    mark('disponibilidad', status === 'waiting_client_cu_approval'         && isComercialOrMgr);
    // ACP must confirm import awareness
    mark('disponibilidad', status === 'waiting_acp_import_confirmation'    && isAcpOrMgr);
    // No stock — ACP should handle (find alternative, close, etc.)
    mark('disponibilidad', status === 'no_stock'                           && isAcpOrMgr);

    // ── Tab: ACP ────────────────────────────────────────────────────────
    // ACP requests or uploads proforma
    mark('acp', status === 'waiting_proforma'              && isAvailOrMgr);
    // ACP or manager confirms reservation
    mark('acp', status === 'proforma_received'             && isAvailOrMgr);
    // Only acp_comercial submits signed proforma
    mark('acp', status === 'waiting_signed_proforma'       && canUploadSignedProforma);
    // Portal checklist / portal submission
    mark('acp', (status === 'portal_checklist_pending' ||
                 status === 'pending_portal_submission')   && isAcpOrMgr);

    // ── Tab: CONTRATO ───────────────────────────────────────────────────
    mark('contrato', status === 'pending_contract'         && isAcpOrMgr);
    mark('contrato', status === 'contract_available'       && isAcpOrMgr);
    // Proforma uploaded but no contract yet
    if (purchase.proforma_file_id && !purchase.contract_file_id) {
      mark('contrato', isAcpOrMgr);
    }

    // ── Tab: LOGISTICA ──────────────────────────────────────────────────
    mark('logistica', status === 'delivery_dates_requested'  && isDelivery);
    mark('logistica', status === 'delivery_dates_submitted'  && isDelivery);
    mark('logistica', (status === 'waiting_dispatch' || status === 'dispatch_ready') && isDelivery);
    mark('logistica', ['pending_reception','received_pending_serial'].includes(serialSt) && isDelivery);

    // ── Tab: TECNICA ────────────────────────────────────────────────────
    mark('tecnica', (status === 'inspection_requested' || status === 'inspection_coordinated') && (isTecnico || isMgr));
    mark('tecnica', (status === 'installation_pending' || status === 'installation_in_progress') && (isTecnico || isLogistica || isMgr));
  }

  return pending;
}

/* ─────────────────────────────────────────────────────────────────────────
   computeTabStates
   Returns { locked: Set, done: Set } based on the STAGE/STATUS of the purchase,
   not on roles. Roles only gate ACTIONS inside tabs (RoleGatedAction stays).

   locked → workflow hasn't reached this tab's stage yet (not clickable)
   done   → workflow has moved past this tab's stage (green check, still clickable)
───────────────────────────────────────────────────────────────────────── */
export function computeTabStates(purchase, type) {
  if (!purchase) return { locked: new Set(), done: new Set() };

  const status = purchase?.status || '';
  const locked = new Set();
  const done   = new Set();

  if (type === 'private') {
    // Ordered list of private purchase statuses (approximate progression)
    const STAGES = [
      'pending_commercial',
      'pending_backoffice',
      // Comodato con BC: sin estos estados idx era -1 y todas las pestañas salían como completadas.
      'business_case_in_progress', 'business_case_under_review', 'business_case_feasibility_approved',
      'sent_to_acp', 'acp_availability_requested', 'acp_availability_confirmed',
      'acp_availability_cu_pending', 'acp_availability_import_pending', 'acp_availability_rejected',
      'offer_sent', 'pending_client_signature', 'offer_signed',
      'offer_rejected_by_commercial', 'price_improvement_requested',
      'client_registration_requested', 'client_registered',
      'inspection_requested', 'inspection_coordinated',
      'pending_contract_approval', 'pending_contract_client_signature', 'contract_rejected', 'contract_available',
      'delivery_dates_requested', 'delivery_dates_submitted', 'calendar_events_created',
      'waiting_dispatch', 'dispatch_ready',
      'pending_reception', 'received_pending_serial', 'serial_registered',
      'installation_pending', 'installation_in_progress',
      'delivery_act_draft_ready', 'delivery_act_tech_assigned', 'delivery_act_logistics_signed',
      'delivery_act_generated', 'delivered_signed',
      'completed', 'rejected', 'cancelled', 'business_case_rejected',
    ];

    const idx = STAGES.indexOf(status);
    // idx === -1 means unknown/future state → treat as fully unlocked
    const atOrPast = (stage) => {
      const si = STAGES.indexOf(stage);
      return si === -1 || idx === -1 || idx >= si;
    };
    const strictlyPast = (stage) => {
      const si = STAGES.indexOf(stage);
      return si !== -1 && idx !== -1 && idx > si;
    };

    // comercial: always unlocked; done once past pending_commercial
    if (strictlyPast('pending_commercial')) done.add('comercial');

    // flujo_comercial: unlock from pending_backoffice onward; done once past client_registered
    if (!atOrPast('pending_backoffice'))    locked.add('flujo_comercial');
    else if (strictlyPast('client_registered')) done.add('flujo_comercial');

    // disponibilidad: unlock from sent_to_acp; done cuando la proforma firmada fue subida (paso final del tab)
    // o cuando el status ya pasó el registro de cliente (flujo sin proforma)
    // Comodato con BC: disponibilidad en paralelo a la oferta; siempre abierta y completa
    // solo con la proforma firmada (el status no dice nada de la disponibilidad).
    if (purchase?.availability_parallel) {
      if (purchase?.extra?.proforma_signed_file_id || hasInternalReservation(purchase)) done.add('disponibilidad');
    } else if (!atOrPast('sent_to_acp')) locked.add('disponibilidad');
    else if (
      Boolean(purchase?.extra?.proforma_signed_file_id) ||   // proforma firmada = todos los pasos del tab completos
      hasInternalReservation(purchase) ||                    // stock interno: no hay proforma del proveedor
      atOrPast('pending_contract_client_signature')          // el contrato ya se generó
    ) done.add('disponibilidad');
    // Antes bastaba con pasar el registro del cliente: el Resumen daba Disponibilidad por completada
    // mientras la proforma firmada (que el contrato exige) seguía pendiente.

    // contrato: unlock from client_registration_requested; contract_available ES el
    // paso final del tab (contrato ya disponible/firmado), no algo que deba superarse.
    if (!atOrPast('client_registration_requested')) locked.add('contrato');
    else if (atOrPast('contract_available'))        done.add('contrato');

    // logistica: unlock from contract_available; done cuando el paso final del tab
    // (Completar entrega) transiciona el status a delivered_signed. Antes se usaba
    // 'installation_pending', que NO existe en el enum de compra privada -- al estar
    // igual en este array de referencia, cualquier status real posterior (ej.
    // delivery_act_tech_assigned) ya contaba como "pasado ese punto" y marcaba el
    // tab completado con varios pasos de Logística Equipo todavía pendientes.
    if (!atOrPast('contract_available'))     locked.add('logistica');
    else if (atOrPast('delivered_signed'))   done.add('logistica');

    // tecnica: unlock from client_registered so comercial can request the environment inspection.
    if (!atOrPast('client_registered'))          locked.add('tecnica');
    else if (atOrPast('delivery_act_generated')) done.add('tecnica');

    // entrenamiento: unlock once la entrega fue completada (mismo motivo que arriba,
    // 'installation_pending' no es un status real de compra privada).
    // Entrenamiento: se abre al cerrar la instalación (F.ST-14 fase 2) o al entregar.
    if (!atOrPast('delivered_signed') && purchase?.installation_workflow?.visual_reception?.installation_completion?.status === 'completed' !== true) locked.add('entrenamiento');

    // insumos: unlock from contract_available (supply control can start then)
    if (!atOrPast('contract_available')) locked.add('insumos');

    // timeline: always unlocked (never locked, never "done")

  } else {
    // ── Public purchase stages ────────────────────────────────────────
    const STAGES = [
      'draft', 'pending_backoffice_review',
      'pending_provider_assignment', 'waiting_provider_response',
      'waiting_client_cu_approval', 'waiting_acp_import_confirmation', 'no_stock',
      'waiting_proforma', 'proforma_received', 'waiting_signed_proforma',
      'portal_checklist_pending', 'pending_portal_submission',
      'pending_contract', 'contract_available',
      'delivery_dates_requested', 'delivery_dates_submitted',
      'waiting_dispatch', 'dispatch_ready',
      'pending_reception', 'received_pending_serial', 'serial_registered',
      'inspection_requested', 'inspection_coordinated',
      'installation_pending', 'installation_in_progress',
      'delivery_act_draft_ready', 'delivery_act_tech_assigned', 'delivery_act_logistics_signed',
      'delivery_act_generated', 'delivered_signed',
      'completed', 'rejected', 'cancelled',
    ];

    const idx = STAGES.indexOf(status);
    const atOrPast = (stage) => {
      const si = STAGES.indexOf(stage);
      return si === -1 || idx === -1 || idx >= si;
    };
    const strictlyPast = (stage) => {
      const si = STAGES.indexOf(stage);
      return si !== -1 && idx !== -1 && idx > si;
    };

    // comercial: always unlocked; done once past draft
    if (strictlyPast('draft')) done.add('comercial');

    // disponibilidad: always unlocked in public; done when past acp stages
    if (atOrPast('waiting_proforma')) done.add('disponibilidad');

    // acp: unlock from waiting_proforma; done when past portal submission
    if (!atOrPast('waiting_proforma'))           locked.add('acp');
    else if (atOrPast('contract_available'))     done.add('acp');

    // contrato: unlock from pending_contract; contract_available ES el paso final
    // del tab (contrato ya disponible/firmado), no algo que deba superarse.
    // Abierto mientras falte registrar al cliente (requisito previo al contrato).
    if (!atOrPast('pending_contract') && purchase?.client_registered_at) locked.add('contrato');
    else if (atOrPast('contract_available')) done.add('contrato');

    // logistica: unlock from contract_available; done when the delivery is completed
    if (!atOrPast('contract_available'))       locked.add('logistica');
    else if (atOrPast('delivered_signed'))     done.add('logistica');

    // tecnica: en la compra pública la inspección no es un estado sino un dato que se registra
    // al subir la proforma firmada; Técnica (inspección, F.ST-14, acta F.ST-10 y cierre) se abre desde
    // ahí. Antes quedaba bloqueada hasta 'completed' y el F.ST-10 no se podía cargar.
    const publicInspectionRequested = Boolean(
      purchase?.inspection_request_id || (purchase?.inspection_min_date && purchase?.inspection_max_date),
    );
    const publicInstallationClosed =
      purchase?.installation_workflow?.visual_reception?.installation_completion?.status === 'completed';
    if (!publicInspectionRequested && !atOrPast('pending_contract')) locked.add('tecnica');
    else if (publicInstallationClosed) done.add('tecnica');

    // entrenamiento: unlock from installation_pending
    // Entrenamiento: se abre al cerrar la instalación (F.ST-14 fase 2) o al completar la compra.
    if (!atOrPast('installation_pending') && purchase?.installation_workflow?.visual_reception?.installation_completion?.status === 'completed' !== true) locked.add('entrenamiento');

    // insumos: unlock from contract_available
    if (!atOrPast('contract_available')) locked.add('insumos');
  }

  return { locked, done };
}

/* ─────────────────────────────────────────────────────────────────────────
   computeNextAction
   Returns the single most-relevant action the current user must take right now,
   or null if the purchase is complete / no action needed.
   { tabId, tabLabel, description, actor, urgent }
───────────────────────────────────────────────────────────────────────── */
export function computeNextAction(purchase, type, userRoles = []) {
  if (!purchase) return null;

  const status   = purchase?.status || '';
  const availStatus = getAvailabilityStatus(purchase) || ''; // disponibilidad paralela (comodato con BC) o status
  const inspectionHandledByBc = purchaseInspectionHandledByBusinessCase(purchase, type);

  const isComercial  = hasRole(userRoles, 'comercial_advisor');
  const isBackoffice = hasRole(userRoles, 'backoffice');
  const isAcp        = hasRole(userRoles, 'acp_comercial');
  const isManager    = hasAnyRole(userRoles, ['gerencia', 'jefe_comercial']);
  const isTecnico    = hasRole(userRoles, 'tecnico');
  const isLogistica  = hasRole(userRoles, 'logistica');
  const isOps        = hasRole(userRoles, 'operaciones');
  const isDelivery   = isLogistica || isOps || isTecnico || isManager;
  const isOpsLead    = hasRole(userRoles, 'jefe_operaciones');
  const canUploadSignedProforma = isAcp || hasRole(userRoles, 'gerencia');

  // Terminal states — no action needed
  if (['completed','rejected','cancelled','delivered_signed'].includes(status)) return null;

  // Build an ordered list of possible actions.
  // The FIRST one whose `when` evaluates to true wins.
  const checks = type === 'private' ? [

    // ── Comercial inicial ───────────────────────────────────────────
    { tabId: 'resumen',
      description: 'Completa los datos de la solicitud para iniciar el flujo comercial.',
      actor: 'Asesor Comercial',
      when: status === 'pending_commercial' && (isComercial || isManager) },

    // ── Comercial → enviar a ACP (fallback: normalmente se envia solo al crear) ──
    { tabId: 'flujo_comercial',
      description: 'Solicita la disponibilidad a Operaciones para preparar la oferta.',
      actor: 'Asesor Comercial',
      when: status === 'pending_backoffice' && !purchase?.business_case_id && (isComercial || isManager) },

    // ── ACP → verificar disponibilidad ─────────────────────────────
    { tabId: 'disponibilidad',
      description: 'Verifica disponibilidad en inventario interno o solicita al proveedor.',
      actor: 'Jefe de Operaciones',
      when: status === 'sent_to_acp' && (isOpsLead || isManager) },

    // ── ACP → enviar el correo de disponibilidad al proveedor (antes de registrar respuesta) ──
    { tabId: 'disponibilidad',
      description: 'Envía el correo de disponibilidad al proveedor desde el chat del proceso.',
      actor: 'Jefe de Operaciones',
      when: availStatus === 'acp_availability_requested' && !purchase?.availability_email_sent_at && !purchase?.provider_response_at && (isOpsLead || isManager) },

    // ── ACP → registrar respuesta del proveedor ────────────────────
    { tabId: 'disponibilidad',
      description: 'Registra la respuesta del proveedor sobre disponibilidad del equipo.',
      actor: 'Jefe de Operaciones',
      when: availStatus === 'acp_availability_requested' && !purchase?.provider_response_at && (isOpsLead || isManager) },

    // ── Asesor Comercial → confirmar respuesta del proveedor con el cliente ───
    { tabId: 'disponibilidad',
      description: 'Confirma con el cliente la respuesta del proveedor y autoriza continuar o cancelar el proceso.',
      actor: 'Asesor Comercial',
      when: availStatus === 'acp_availability_requested' && Boolean(purchase?.provider_response_at) && (isComercial || isManager) },

    // ── Backoffice → preparar oferta ───────────────────────────────
    { tabId: 'flujo_comercial',
      description: 'Prepara y sube la oferta sin firmar para enviarla al cliente.',
      actor: 'Backoffice Comercial',
      when: ['acp_availability_confirmed','price_improvement_requested'].includes(status) && (isBackoffice || isManager) },

    // ── Comercial → CU (condición de uso) ─────────────────────────
    { tabId: 'disponibilidad',
      description: 'Registra si el cliente acepta el equipo en condición de uso (CU).',
      actor: 'Asesor Comercial',
      urgent: true,
      when: availStatus === 'acp_availability_cu_pending' && (isComercial || isManager) },

    // ── Comercial → importación vinculante ─────────────────────────
    { tabId: 'disponibilidad',
      description: 'Obtén la confirmación del cliente para proceder con la importación.',
      actor: 'Asesor Comercial',
      urgent: true,
      when: availStatus === 'acp_availability_import_pending' && (isComercial || isManager) },

    // ── Comodato con BC → pedir disponibilidad en paralelo a la oferta ──
    { tabId: 'disponibilidad',
      description: 'Verifica el stock interno: reserva una unidad o solicita disponibilidad al proveedor (obligatoria antes del contrato).',
      actor: 'Asesor Comercial',
      when: needsParallelAvailability(purchase) && (isComercial || isManager) },

    // ── Comercial → subir oferta firmada ───────────────────────────
    { tabId: 'flujo_comercial',
      description: 'Sube la oferta firmada por el cliente para avanzar al contrato.',
      actor: 'Asesor Comercial',
      when: ['offer_sent','pending_client_signature'].includes(status) && (isComercial || isManager) },

    // ── Comercial → rechazar oferta (jefe) ─────────────────────────
    { tabId: 'flujo_comercial',
      description: 'Evalúa el rechazo de oferta: acepta el cierre o solicita mejora de precio.',
      actor: 'Jefe Comercial',
      when: status === 'offer_rejected_by_commercial' && isManager },

    // ── Comercial → registrar cliente ──────────────────────────────
    { tabId: 'flujo_comercial',
      description: 'Registra al cliente en el sistema para habilitar el contrato.',
      actor: 'Asesor Comercial',
      urgent: !purchase?.client_registered_at,
      when: ['offer_signed','client_registration_requested'].includes(status) && !purchase?.client_registered_at && (isComercial || isBackoffice || isManager) },

    // Solicitar inspección: es acción del asesor comercial, va en Flujo Comercial
    { tabId: 'flujo_comercial',
      description: 'Solicita la inspección operativa de compra para que Servicio Técnico planifique la visita.',
      actor: 'Asesor Comercial',
      urgent: true,
      when: !inspectionHandledByBc && status === 'client_registered' && !purchase?.inspection_request_id && (isComercial || isBackoffice || isManager) },

    // ── ACP → solicitar proforma al proveedor ─────────────────────
    { tabId: 'disponibilidad',
      description: 'Envía email al proveedor solicitando la proforma para los equipos confirmados.',
      actor: 'Jefe de Operaciones',
      when: availStatus === 'acp_availability_confirmed' && !hasInternalReservation(purchase) && !purchase?.extra?.proforma_request_sent_at && (isOpsLead || isManager) },

    // ── ACP → subir proforma sin firmar + reserva ─────────────────
    { tabId: 'disponibilidad',
      description: 'Sube la proforma sin firmar enviada por el proveedor; se activa la reserva del equipo.',
      actor: 'Jefe de Operaciones',
      when: availStatus === 'acp_availability_confirmed' && !hasInternalReservation(purchase) && Boolean(purchase?.extra?.proforma_request_sent_at) && !purchase?.extra?.proforma_file_id && (isOpsLead || isManager) },

    // ── ACP → subir proforma firmada (habilita contrato) ──────────
    { tabId: 'disponibilidad',
      description: 'Sube la proforma firmada por Gerencia para habilitar la gestión del contrato.',
      actor: 'Gerencia General / ACP Comercial',
      when: availStatus === 'acp_availability_confirmed' && !hasInternalReservation(purchase) && Boolean(purchase?.extra?.proforma_file_id) && !purchase?.extra?.proforma_signed_file_id && canUploadSignedProforma },

    // ── Backoffice → generar contrato borrador (después de proforma firmada) ─
    { tabId: 'contrato',
      description: 'Genera el contrato borrador y envíalo al asesor comercial para firma del cliente.',
      actor: 'Backoffice Comercial',
      when: Boolean(purchase?.extra?.proforma_signed_file_id) && (
        (status === 'client_registered' && inspectionHandledByBc) ||
        (status === 'inspection_requested' && (purchase?.site_inspection_ready_for_installation || purchase?.inspection_site_ready_for_installation))
      ) && !purchase?.contract_document_id && (isBackoffice || isManager) },

    // ── Comercial → firmar contrato cliente ────────────────────────
    { tabId: 'contrato',
      description: 'Sube el contrato firmado por el cliente.',
      actor: 'Asesor Comercial',
      when: status === 'pending_contract_client_signature' && !purchase?.contract_client_signed_document_id && (isComercial || isManager) },

    // ── Gerencia/ACP → firmar contrato (último paso) ──────────────
    { tabId: 'contrato',
      description: 'Sube el contrato firmado por gerencia para habilitar la logística.',
      actor: 'Gerencia General / ACP Comercial',
      when: status === 'pending_contract_approval' && !purchase?.contract_signed_document_id && (isManager || isAcp) },

    // ── Comercial → solicitar fechas de entrega ────────────────────
    { tabId: 'logistica',
      description: 'Solicita y registra las fechas de entrega del equipo (el contrato ya está firmado).',
      actor: 'Operaciones',
      when: status === 'contract_available' && (isOps || isManager) },

    // ── Logística/Ops → registrar fechas ──────────────────────────
    { tabId: 'logistica',
      description: 'Registra las fechas de entrega propuestas para el despacho del equipo.',
      actor: 'Logística / Operaciones',
      when: status === 'delivery_dates_requested' && isDelivery },

    // ── Backoffice → confirmar fechas ──────────────────────────────
    { tabId: 'logistica',
      description: 'Registra la llegada del equipo para pasar a despacho.',
      actor: 'Jefe de Operaciones',
      when: status === 'delivery_dates_submitted' && (isOps || isManager) },

    // ── Logística → despacho ───────────────────────────────────────
    { tabId: 'logistica',
      description: 'Coordina y registra el despacho del equipo al cliente.',
      actor: 'Logística / Operaciones',
      when: ['waiting_dispatch','dispatch_ready'].includes(status) && isDelivery },

    // Jefe Tecnico -> planificar inspeccion
    { tabId: 'tecnica',
      description: 'Asigna tecnico y fecha para la inspeccion operativa segun el cronograma de Servicio Tecnico.',
      actor: 'Jefe Tecnico',
      urgent: true,
      when: !inspectionHandledByBc && status === 'inspection_requested' && !purchase?.inspection_scheduled_date && (isTecnico || isManager) },

    // Tecnico -> registrar F.ST-07
    { tabId: 'tecnica',
      description: 'Registra el F.ST-07 de la inspeccion operativa realizada en sitio.',
      actor: 'Tecnico',
      when: !inspectionHandledByBc && ['inspection_requested','inspection_coordinated'].includes(status) && purchase?.inspection_scheduled_date && !(purchase?.site_inspection_ready_for_installation || purchase?.inspection_site_ready_for_installation) && (isTecnico || isManager) },

    // ── Técnico → instalación ──────────────────────────────────────
    { tabId: 'tecnica',
      description: 'Registra el avance de la instalación del equipo en el sitio del cliente.',
      actor: 'Técnico',
      when: ['installation_pending','installation_in_progress'].includes(status) && (isTecnico || isLogistica || isManager) },

  ] : [
    // ═══ COMPRA PÚBLICA ═══════════════════════════════════════════

    { tabId: 'resumen',
      description: 'Completa los detalles del expediente para enviarlo a disponibilidad.',
      actor: 'Comercial / Backoffice',
      when: ['draft','pending_backoffice_review'].includes(status) && (isComercial || isBackoffice || isManager) },

    { tabId: 'disponibilidad',
      description: 'Asigna el proveedor e inicia la consulta de disponibilidad.',
      actor: 'Jefe de Operaciones',
      when: status === 'pending_provider_assignment' && (isOpsLead || isManager) },

    { tabId: 'disponibilidad',
      description: 'Registra la respuesta del proveedor sobre disponibilidad del equipo.',
      actor: 'Jefe de Operaciones',
      when: status === 'waiting_provider_response' && (isOpsLead || isManager) },

    { tabId: 'disponibilidad',
      description: 'Registra si el cliente acepta la disponibilidad en condición de uso.',
      actor: 'Asesor Comercial',
      urgent: true,
      when: status === 'waiting_client_cu_approval' && (isComercial || isManager) },

    { tabId: 'disponibilidad',
      description: 'Confirma que tienes al cliente asegurado para proceder con la importación.',
      actor: 'ACP Comercial',
      urgent: true,
      when: status === 'waiting_acp_import_confirmation' && (isAcp || isManager) },

    { tabId: 'acp',
      description: 'Gestiona la proforma: solicítala al proveedor y confirma la reserva.',
      actor: 'Jefe de Operaciones',
      when: ['waiting_proforma','proforma_received'].includes(status) && (isOpsLead || isManager) },

    { tabId: 'acp',
      description: 'Sube la proforma firmada por Gerencia.',
      actor: 'Gerencia General / ACP Comercial',
      when: status === 'waiting_signed_proforma' && canUploadSignedProforma },

    { tabId: 'acp',
      description: 'Completa el checklist del portal e ingresa la oferta al sistema.',
      actor: 'ACP Comercial',
      when: ['portal_checklist_pending','pending_portal_submission'].includes(status) && (isAcp || isManager) },

    { tabId: 'contrato',
      description: 'Sube el contrato del proceso de contratación pública.',
      actor: 'ACP Comercial / Backoffice',
      when: ['pending_contract','contract_available'].includes(status) && (isAcp || isBackoffice || isManager) },

    { tabId: 'logistica',
      description: 'Registra las fechas de entrega del equipo.',
      actor: 'Logística / Operaciones',
      when: status === 'delivery_dates_requested' && isDelivery },

    { tabId: 'logistica',
      description: 'Coordina el despacho del equipo al cliente.',
      actor: 'Logística / Operaciones',
      when: ['waiting_dispatch','dispatch_ready'].includes(status) && isDelivery },

    { tabId: 'tecnica',
      description: 'Coordina y registra la inspeccion operativa del equipo.',
      actor: 'Técnico',
      when: ['inspection_requested','inspection_coordinated'].includes(status) && (isTecnico || isManager) },

    { tabId: 'tecnica',
      description: 'Registra el avance de la instalación en sitio del cliente.',
      actor: 'Técnico',
      when: ['installation_pending','installation_in_progress'].includes(status) && (isTecnico || isLogistica || isManager) },
  ];

  return checks.find((c) => c.when) || null;
}

/* ─────────────────────────────────────────────────────────────────────────
   computeWaitingState
   When the current user has NO action to take but the process is actively
   moving (another role is responsible), returns a waiting-state descriptor:
     { waitingFor: string, description: string }
   Returns null if not in a waiting state for this user.
───────────────────────────────────────────────────────────────────────── */
function computeWaitingState(purchase, type, userRoles = []) {
  if (!purchase) return null;

  const status = purchase?.status || '';
  const availStatus = getAvailabilityStatus(purchase) || ''; // disponibilidad paralela (comodato con BC) o status
  const inspectionHandledByBc = purchaseInspectionHandledByBusinessCase(purchase, type);

  const isComercial  = hasRole(userRoles, 'comercial_advisor');
  const isBackoffice = hasRole(userRoles, 'backoffice');
  const isAcp        = hasRole(userRoles, 'acp_comercial');
  const isManager    = hasAnyRole(userRoles, ['gerencia', 'jefe_comercial']);
  const isTecnico    = hasRole(userRoles, 'tecnico');
  const isLogistica  = hasRole(userRoles, 'logistica');
  const isOps        = hasRole(userRoles, 'operaciones');
  const isDelivery   = isLogistica || isOps || isTecnico;

  // Managers always see a next action — never in a pure waiting state
  if (isManager) return null;
  if (['completed','rejected','cancelled','delivered_signed'].includes(status)) return null;

  const checks = type === 'private' ? [

    { waitingFor: 'Asesor Comercial',
      description: 'Debe enviar la solicitud a ACP para verificar disponibilidad.',
      when: status === 'pending_backoffice' && isAcp },

    { waitingFor: 'Jefe de Operaciones',
      description: 'Está verificando disponibilidad del equipo en inventario interno o con el proveedor.',
      when: status === 'sent_to_acp' && (isComercial || isBackoffice || isAcp) },

    { waitingFor: 'Jefe de Operaciones',
      description: 'Está registrando la respuesta del proveedor sobre disponibilidad del equipo.',
      when: availStatus === 'acp_availability_requested' && !purchase?.provider_response_at && (isComercial || isBackoffice || isAcp) },

    { waitingFor: 'Asesor Comercial',
      description: 'Debe confirmar con el cliente la respuesta del proveedor y autorizar continuar o cancelar el proceso.',
      when: availStatus === 'acp_availability_requested' && Boolean(purchase?.provider_response_at) && (isBackoffice || isAcp) },

    { waitingFor: 'Backoffice Comercial',
      description: 'Está preparando la oferta para enviar al cliente.',
      when: status === 'price_improvement_requested' && (isComercial || isAcp) },

    { waitingFor: 'Jefe de Operaciones',
      description: 'Debe solicitar la proforma al proveedor para los equipos confirmados.',
      when: availStatus === 'acp_availability_confirmed' && !hasInternalReservation(purchase) && !purchase?.extra?.proforma_request_sent_at && (isComercial || isBackoffice || isAcp) },

    { waitingFor: 'Jefe de Operaciones',
      description: 'Está esperando la proforma del proveedor para activar la reserva del equipo.',
      when: availStatus === 'acp_availability_confirmed' && !hasInternalReservation(purchase) && Boolean(purchase?.extra?.proforma_request_sent_at) && !purchase?.extra?.proforma_file_id && (isComercial || isBackoffice || isAcp) },

    { waitingFor: 'Gerencia General / ACP Comercial',
      description: 'Gerencia debe firmar la proforma del proveedor y subirla (o ACP) para habilitar el contrato.',
      when: availStatus === 'acp_availability_confirmed' && !hasInternalReservation(purchase) && Boolean(purchase?.extra?.proforma_file_id) && !purchase?.extra?.proforma_signed_file_id && (isComercial || isBackoffice) },

    { waitingFor: 'Asesor Comercial',
      description: 'Está gestionando la firma del cliente en la oferta enviada.',
      when: ['offer_sent','pending_client_signature'].includes(status) && (isBackoffice || isAcp) },

    { waitingFor: 'Asesor Comercial',
      description: 'Debe registrar al cliente en el sistema para habilitar el contrato.',
      when: ['offer_signed','client_registration_requested'].includes(status) && !purchase?.client_registered_at && (isBackoffice || isAcp) },

    { waitingFor: 'Gerencia General / ACP Comercial',
      description: 'Está subiendo el contrato firmado por gerencia para cerrar la gestión contractual.',
      when: status === 'pending_contract_approval' && (isComercial || isBackoffice) },

    { waitingFor: 'Asesor Comercial',
      description: 'Debe coordinar la firma del cliente y subir el contrato firmado.',
      when: status === 'pending_contract_client_signature' && (isBackoffice || isAcp) },

    { waitingFor: 'Backoffice Comercial',
      description: 'Debe generar el contrato borrador y enviarlo al asesor comercial para firma del cliente.',
      when: Boolean(purchase?.extra?.proforma_signed_file_id) && (
        (status === 'client_registered' && inspectionHandledByBc) ||
        (status === 'inspection_requested' && (purchase?.site_inspection_ready_for_installation || purchase?.inspection_site_ready_for_installation))
      ) && !purchase?.contract_document_id && (isComercial || isAcp) },

    { waitingFor: 'Operaciones',
      description: 'Debe solicitar y registrar las fechas de entrega del equipo.',
      when: status === 'contract_available' && (isComercial || isBackoffice || isAcp || isLogistica || isTecnico) },

    { waitingFor: 'Logística / Operaciones',
      description: 'Está registrando las fechas de entrega propuestas para el despacho del equipo.',
      when: status === 'delivery_dates_requested' && (isComercial || isBackoffice) },

    { waitingFor: 'Jefe de Operaciones',
      description: 'Debe registrar la llegada del equipo para pasar a despacho.',
      when: status === 'delivery_dates_submitted' && (isComercial || isBackoffice || isAcp || isLogistica || isTecnico) },

    { waitingFor: 'Logística / Técnico',
      description: 'El equipo de despacho está coordinando la entrega del equipo.',
      when: ['waiting_dispatch','dispatch_ready'].includes(status) && isComercial },

    { waitingFor: 'Técnico',
      description: 'Está coordinando la inspección técnica del equipo en el sitio del cliente.',
      when: ['inspection_requested','inspection_coordinated'].includes(status) && (isComercial || isBackoffice || isDelivery) },

    { waitingFor: 'Técnico',
      description: 'Está realizando la instalación del equipo en el sitio del cliente.',
      when: ['installation_pending','installation_in_progress'].includes(status) && (isComercial || isBackoffice) },

  ] : [

    { waitingFor: 'Jefe de Operaciones',
      description: 'Está asignando el proveedor e iniciando la consulta de disponibilidad.',
      when: status === 'pending_provider_assignment' && (isComercial || isBackoffice || isAcp) },

    { waitingFor: 'Jefe de Operaciones',
      description: 'Está esperando y registrando la respuesta del proveedor sobre disponibilidad.',
      when: status === 'waiting_provider_response' && (isComercial || isBackoffice || isAcp) },

    { waitingFor: 'Asesor Comercial',
      description: 'Debe registrar si el cliente acepta la disponibilidad en condición de uso.',
      when: status === 'waiting_client_cu_approval' && (isAcp || isBackoffice) },

    { waitingFor: 'ACP Comercial',
      description: 'Debe confirmar que el cliente está asegurado para proceder con la importación.',
      when: status === 'waiting_acp_import_confirmation' && (isComercial || isBackoffice) },

    { waitingFor: 'Jefe de Operaciones',
      description: 'Está gestionando la proforma con el proveedor y la reserva del equipo.',
      when: ['waiting_proforma','proforma_received'].includes(status) && (isComercial || isBackoffice || isAcp) },

    { waitingFor: 'Gerencia General / ACP Comercial',
      description: 'Gerencia debe firmar la proforma y subirla (o ACP).',
      when: status === 'waiting_signed_proforma' && (isComercial || isBackoffice) },

    { waitingFor: 'ACP Comercial',
      description: 'Está completando el checklist del portal e ingresando la oferta al sistema.',
      when: ['portal_checklist_pending','pending_portal_submission'].includes(status) && (isComercial || isBackoffice) },

    { waitingFor: 'ACP Comercial / Backoffice',
      description: 'Está gestionando el contrato del proceso de contratación pública.',
      when: ['pending_contract','contract_available'].includes(status) && isComercial },

    { waitingFor: 'Logística / Operaciones',
      description: 'Está registrando las fechas de entrega del equipo.',
      when: status === 'delivery_dates_requested' && (isComercial || isBackoffice) },

    { waitingFor: 'Logística / Operaciones',
      description: 'Está coordinando el despacho del equipo al cliente.',
      when: ['waiting_dispatch','dispatch_ready'].includes(status) && isComercial },

    { waitingFor: 'Técnico',
      description: 'Está coordinando la inspección técnica del equipo en sitio.',
      when: ['inspection_requested','inspection_coordinated'].includes(status) && (isComercial || isBackoffice) },

    { waitingFor: 'Técnico',
      description: 'Está realizando la instalación del equipo en el sitio del cliente.',
      when: ['installation_pending','installation_in_progress'].includes(status) && (isComercial || isBackoffice) },

  ];

  return checks.find((c) => c.when) || null;
}

const normalizeRoles = (user) => {
  if (!user) return [];
  const raw = user?.roles ?? user?.role ?? user?.user?.roles ?? user?.user?.role ?? user?.scope ?? [];
  const arr  = Array.isArray(raw) ? raw : [raw];
  return arr.flatMap((r) => String(r || '').split(/[,\s]+/)).map((t) => t.toLowerCase().trim()).filter(Boolean);
};

const OFFER_KIND_LABELS = {
  venta:                          'Venta',
  alquiler:                       'Alquiler',
  alquiler_transferencia_dominio: 'Alquiler con transferencia de dominio',
  comodato:                       'Comodato',
};

const SERIAL_STATUS_LABELS = {
  not_applicable_yet:    'No aplica aún',
  pending_reception:     'Pendiente recepción',
  received_pending_serial: 'Recibido — pendiente serial',
  serial_registered:     'Serial registrado',
};

const AVAIL_STATUS_LABELS = {
  not_checked:                   'No consultado',
  internal_available_ready:      'Disponible interno',
  supplier_requested:            'Solicitado al proveedor',
  supplier_confirmed:            'Confirmado por proveedor',
  supplier_rejected:             'Rechazado por proveedor',
  alternative_required:          'Requiere alternativa',
  availability_confirmed:        'Disponibilidad confirmada',
  cu_available_pending_approval: 'CU — pendiente cliente',
};

export const TABS_PUBLIC = [
  { id: 'resumen',        label: 'Resumen',            icon: FiActivity    },
  { id: 'cumplimiento',   label: 'Cumplimiento',       icon: FiClipboard   },
  { id: 'disponibilidad', label: 'Disponibilidad',     icon: FiCheckCircle },
  { id: 'acp',            label: 'ACP / Portal',        icon: FiGlobe       },
  { id: 'contrato',       label: 'Contrato',            icon: FiFileText    },
  { id: 'logistica',      label: 'Logística',           icon: FiPackage     },
  { id: 'tecnica',        label: 'Técnica',             icon: FiTool        },
  { id: 'entrenamiento',  label: 'Entrenamiento',       icon: FiBookOpen    },
  { id: 'insumos',        label: 'Control de insumos',  icon: FiGrid        },
  { id: 'timeline',       label: 'Línea de tiempo',     icon: FiClock       },
  { id: 'auditoria',      label: 'Auditoría',           icon: FiShield      },
];

/* Compra privada: Flujo Comercial en lugar de ACP/Portal (no aplica en privadas) */
export const TABS_PRIVATE = [
  { id: 'resumen',        label: 'Resumen',            icon: FiActivity    },
  { id: 'flujo_comercial',label: 'Flujo comercial',    icon: FiTrendingUp  },
  { id: 'disponibilidad', label: 'Disponibilidad',     icon: FiCheckCircle },
  { id: 'contrato',       label: 'Contrato',            icon: FiFileText    },
  { id: 'logistica',      label: 'Logística',           icon: FiPackage     },
  { id: 'tecnica',        label: 'Técnica',             icon: FiTool        },
  { id: 'entrenamiento',  label: 'Entrenamiento',       icon: FiBookOpen    },
  { id: 'insumos',        label: 'Control de insumos',  icon: FiGrid        },
  { id: 'timeline',       label: 'Línea de tiempo',     icon: FiClock       },
  { id: 'auditoria',      label: 'Auditoría',           icon: FiShield      },
];

/* Etiqueta de responsable por tab, usada en el listado de Resumen.
   Todas las etapas son visibles para todos los roles (ver
   filterTabsByParticipation); esto solo indica quién actúa en cada una. */
const TAB_ROLE_LABELS = {
  comercial:       'Asesor / Backoffice Comercial',
  flujo_comercial: 'Asesor / Backoffice Comercial',
  disponibilidad:  'Jefe de Operaciones',
  acp:             'ACP Comercial / Jefe de Operaciones',
  contrato:        'Backoffice / ACP Comercial',
  logistica:       'Logística / Operaciones',
  tecnica:         'Servicio Técnico',
  entrenamiento:   'Servicio Técnico / Comercial',
  insumos:         'ACP Comercial / Operaciones',
  cumplimiento:    'ACP Comercial',
};

// ponytail: todas las etapas son visibles para todos los roles (informacion
// de cliente/equipo es transversal); el bloqueo real es por stage/status en
// computeTabStates, y las acciones dentro de cada tab siguen gateadas por rol.
function filterTabsByParticipation(base) {
  return base;
}

function SkeletonBlock({ className = '' }) {
  return <div className={`bg-slate-200 rounded-xl animate-pulse ${className}`} />;
}

function LoadingSkeleton() {
  return (
    <div className="p-6 space-y-4">
      <SkeletonBlock className="h-6 w-1/3" />
      <SkeletonBlock className="h-4 w-1/2" />
      <div className="space-y-3 mt-6">
        <SkeletonBlock className="h-20" />
        <SkeletonBlock className="h-20" />
        <SkeletonBlock className="h-14" />
      </div>
    </div>
  );
}

function ErrorState({ message, onRetry }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 gap-4 text-center">
      <div className="p-3 bg-red-50 rounded-2xl">
        <FiAlertCircle size={24} className="text-alert-red" />
      </div>
      <div>
        <p className="text-sm font-medium text-ink-slate">No se pudo cargar el expediente</p>
        <p className="text-xs text-warm-ash mt-1">{message}</p>
      </div>
      <button
        onClick={onRetry}
        className="inline-flex items-center gap-1.5 px-4 py-2 bg-white border border-slate-200 rounded-xl text-sm font-medium text-ink-slate hover:bg-slate-50 transition-colors duration-150 cursor-pointer shadow-sm"
      >
        <FiRefreshCw size={13} aria-hidden="true" />
        Reintentar
      </button>
    </div>
  );
}

/**
 * Mismo tab Disponibilidad del expediente, para seguir el flujo desde el Business
 * Case enlazado: mismos datos, mismos endpoints y el mismo bloqueo por etapa.
 * No es un flujo aparte: lo que se haga aqui se ve en el expediente y viceversa.
 */
export const PurchaseAvailabilityPanel = ({ id, type }) => {
  const { user } = useAuth();
  const userRoles = useMemo(() => normalizeRoles(user), [user]);
  const hasRole = (token) => userRoles.some((r) => r === token || r.includes(token));
  const { purchase, loading, error, refresh } = usePurchaseExpediente(id, type);
  const [forwarding, setForwarding] = useState(false);
  const [forwardError, setForwardError] = useState(null);

  if (loading && !purchase) return <LoadingSkeleton />;
  if (error) return <ErrorState message={error} onRetry={refresh} />;
  if (!purchase) return null;

  const gate = purchase.business_case_gate;
  if (gate?.required && !gate.open && gate.status === 'rejected') {
    return (
      <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
        Business Case no factible: el flujo operativo del expediente está cerrado.
      </p>
    );
  }

  if (computeTabStates(purchase, type).locked.has('disponibilidad')) {
    // Privado: Disponibilidad se habilita cuando el asesor envia la solicitud a ACP.
    const canForward = type === 'private' && purchase.status === 'pending_backoffice'
      && hasAnyRole(userRoles, ['comercial', 'gerencia']);
    const handleForward = async () => {
      setForwarding(true);
      setForwardError(null);
      try {
        await forwardPrivatePurchaseToAcp(purchase.id);
        await refresh();
      } catch (err) {
        setForwardError(err?.response?.data?.message || err?.message || 'No se pudo enviar la solicitud a ACP');
      } finally {
        setForwarding(false);
      }
    };
    return (
      <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        <p>La disponibilidad se habilita cuando la solicitud se envía a ACP Comercial.</p>
        {forwardError && <p className="text-red-700">{forwardError}</p>}
        {canForward && (
          <button
            type="button"
            onClick={handleForward}
            disabled={forwarding}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {forwarding ? 'Enviando...' : 'Solicitar disponibilidad a ACP'}
          </button>
        )}
      </div>
    );
  }

  return <AvailabilityTab purchase={purchase} type={type} userRoles={userRoles} hasRole={hasRole} refresh={refresh} />;
};

const PurchaseExpedienteDetail = ({ id, type, expanded = false, onToggleExpand = null, onUpdated = null }) => {
  const navigate       = useNavigate();
  const { user }     = useAuth();
  const userRoles    = useMemo(() => normalizeRoles(user), [user]);
  const hasRole      = (token) => userRoles.some((r) => r === token || r.includes(token));

  const { purchase, timeline, loading, error, refresh } = usePurchaseExpediente(id, type);
  const prefersReducedMotion = useReducedMotion();

  // Cuando una accion cambia el expediente, la lista del workspace se recarga (estado, avance, Te toca).
  const lastUpdatedRef = useRef(null);
  useEffect(() => {
    const stamp = purchase ? `${purchase.status}|${purchase.updated_at}` : null;
    if (!stamp) return;
    if (lastUpdatedRef.current && lastUpdatedRef.current !== stamp) onUpdated?.();
    lastUpdatedRef.current = stamp;
  }, [purchase, onUpdated]);

  // Un correo al proveedor enviado desde el chat (disponibilidad, proforma, reserva) avanza el
  // paso en el backend: recargar el expediente para reflejarlo.
  useEffect(() => {
    const onSent = (event) => {
      if (event?.detail?.purpose && String(event.detail.entityId) === String(id)) refresh();
    };
    window.addEventListener('process-notes:email-sent', onSent);
    return () => window.removeEventListener('process-notes:email-sent', onSent);
  }, [id, refresh]);

  // Recuerda la pestaña por expediente al recargar o volver (antes siempre abría en Resumen).
  const tabStorageKey = `expediente-tab:${type}:${id}`;
  const [activeTab, setActiveTabState] = useState(() => {
    try { return sessionStorage.getItem(tabStorageKey) || 'resumen'; } catch { return 'resumen'; }
  });
  const setActiveTab = useCallback((tabId) => {
    setActiveTabState(tabId);
    try { sessionStorage.setItem(tabStorageKey, tabId); } catch { /* sin storage: solo en memoria */ }
  }, [tabStorageKey]);

  const canViewAudit = hasRole('jefe_ti') || hasRole('gerencia_general');
  const isManager = useMemo(() => isManagerRole(userRoles), [userRoles]);
  const tabs = useMemo(() => {
    const base = type === 'public' ? TABS_PUBLIC : TABS_PRIVATE;
    let filtered = filterTabsByParticipation(base, userRoles, isManager);
    if (type === 'public' && !userRoles.includes('acp_comercial')) {
      filtered = filtered.filter((tab) => tab.id !== 'cumplimiento');
    }
    return canViewAudit ? filtered : filtered.filter((t) => t.id !== 'auditoria');
  }, [type, canViewAudit, userRoles, isManager]);
  const pendingTabs = useMemo(() => computePendingTabs(purchase, type, userRoles), [purchase, type, userRoles]);
  const { locked: stageLockedTabs, done: doneTabs } = useMemo(
    () => computeTabStates(purchase, type),
    [purchase, type],
  );
  const businessCaseGate = purchase?.business_case_gate || null;
  const businessCasePending = Boolean(businessCaseGate?.required && !businessCaseGate?.open);
  // BC rechazado: se cierra todo el flujo operativo. BC pendiente: solo se bloquea el tab Contrato;
  // el resto del expediente continua mientras se desarrolla el Business Case.
  const businessCaseBlocked = businessCasePending && businessCaseGate?.status === 'rejected';
  const contractBlockedByBc = businessCasePending && !businessCaseBlocked;
  const lockedTabs = useMemo(() => {
    const next = new Set(stageLockedTabs);
    if (contractBlockedByBc) next.add('contrato');
    if (!businessCaseBlocked) return next;

    const allowed = new Set([
      'resumen',
      'timeline',
      'auditoria',
      type === 'private' ? 'flujo_comercial' : 'comercial',
    ]);
    tabs.forEach((tab) => {
      if (!allowed.has(tab.id)) next.add(tab.id);
    });
    return next;
  }, [stageLockedTabs, businessCaseBlocked, contractBlockedByBc, tabs, type]);
  const stageTabs = useMemo(
    () => tabs.filter((tab) => !['resumen', 'timeline', 'auditoria', 'cumplimiento'].includes(tab.id)),
    [tabs],
  );
  const nextAction = useMemo(
    () => businessCaseBlocked ? null : computeNextAction(purchase, type, userRoles),
    [businessCaseBlocked, purchase, type, userRoles],
  );
  const waitingState  = useMemo(() => computeWaitingState(purchase, type, userRoles),  [purchase, type, userRoles]);

  // If the active tab is locked (stage not reached yet) or not visible for this
  // role, fall back to 'resumen' — always visible regardless of participation.
  useEffect(() => {
    if (lockedTabs.has(activeTab) || !tabs.some((t) => t.id === activeTab)) setActiveTabState('resumen');
  }, [lockedTabs, activeTab, tabs]);

  const tabProps = { purchase, type, userRoles, hasRole, refresh };
  const summaryProps = {
    purchase, tabs, lockedTabs, doneTabs, pendingTabs, nextAction,
    tabRoleLabels: TAB_ROLE_LABELS,
    onJumpToTab: setActiveTab,
  };

  if (loading && !purchase) return <LoadingSkeleton />;
  if (error)                 return <ErrorState message={error} onRetry={refresh} />;
  if (!purchase)             return null;

  const offerLabel = type === 'public'
    ? 'Compra Pública'
    : (OFFER_KIND_LABELS[purchase.offer_kind] || purchase.offer_kind || '—');

  // La cabecera muestra el cliente en ambos tipos (antes la publica mostraba el proveedor, casi siempre vacio).
  const clientName = type === 'public'
    ? (purchase.client_business_name || purchase.client_name || purchase.equipment?.[0]?.provider_name || purchase.provider_name || '—')
    : (purchase.client_data?.commercial_name || purchase.client_data?.legal_person_business_name
      // client_data se llena al registrar el cliente; antes (expediente nacido de un BC) solo hay client_snapshot.
      || purchase.client_snapshot?.commercial_name || purchase.client_snapshot?.name || '—');

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Expediente header */}
      <div className="flex-shrink-0 border-b border-slate-100 bg-gradient-to-r from-sky-50 via-white to-indigo-50/60 px-5 py-4 sm:px-6">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <motion.span
              initial={prefersReducedMotion ? false : { scale: 0.8, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 320, damping: 22 }}
              className={`hidden h-12 w-12 shrink-0 items-center justify-center rounded-2xl shadow-sm sm:flex ${type === 'public' ? 'bg-sky-100 text-sky-600' : 'bg-emerald-100 text-emerald-600'}`}
            >
              {type === 'public' ? <FiBriefcase size={22} aria-hidden="true" /> : <FiPackage size={22} aria-hidden="true" />}
            </motion.span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-sky-700">
                  {type === 'public' ? 'Compra pública' : 'Compra privada'}
                </span>
                {type !== 'public' && <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600 ring-1 ring-slate-200">{offerLabel}</span>}
                <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-medium text-slate-500 ring-1 ring-slate-200">N.º {String(purchase.id).length > 10 ? String(purchase.id).slice(0, 8).toUpperCase() : purchase.id}</span>
              </div>
              <h2 className="mt-0.5 truncate text-lg font-semibold tracking-tight text-slate-900">{clientName}</h2>
              {purchase.equipment && (
                <p className="mt-0.5 truncate text-xs text-slate-500">
                  {Array.isArray(purchase.equipment)
                    ? purchase.equipment.map((e) => e.model || e.name || e.equipment_name).filter(Boolean).join(', ')
                    : '—'}
                </p>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${['rejected', 'cancelled', 'business_case_rejected'].includes(purchase.status) ? 'bg-rose-50 text-rose-700' : ['completed', 'delivered_signed'].includes(purchase.status) ? 'bg-emerald-50 text-emerald-700' : 'bg-blue-50 text-blue-700'}`}>
                  {getPurchaseStatusLabel(purchase.status)}
                </span>
                {purchase.availability_status && purchase.availability_status !== 'not_checked' && AVAIL_STATUS_LABELS[purchase.availability_status] && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600 ring-1 ring-slate-200">
                    <FiCheckCircle size={10} aria-hidden="true" /> {AVAIL_STATUS_LABELS[purchase.availability_status]}
                  </span>
                )}
                {purchase.serial_status && purchase.serial_status !== 'not_applicable_yet' && SERIAL_STATUS_LABELS[purchase.serial_status] && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600 ring-1 ring-slate-200">
                    <FiPackage size={10} aria-hidden="true" /> {SERIAL_STATUS_LABELS[purchase.serial_status]}
                  </span>
                )}
              </div>
            </div>
          </div>
          <div className="flex flex-shrink-0 items-center gap-1.5">
            {/* BC como herramienta del expediente: acceso permanente, no solo mientras bloquea. */}
            {(businessCaseGate?.business_case_id || purchase.business_case_id) && (
              <button
                type="button"
                onClick={() => navigate(`/dashboard/business-case/workspace/${businessCaseGate?.business_case_id || purchase.business_case_id}`)}
                title="Abrir Business Case"
                aria-label="Abrir Business Case"
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:border-blue-200 hover:text-blue-700 active:scale-95"
              >
                <FiBriefcase size={15} aria-hidden="true" />
              </button>
            )}
            {onToggleExpand && (
              <button
                type="button"
                onClick={onToggleExpand}
                title={expanded ? 'Salir de pantalla completa (Esc)' : 'Pantalla completa'}
                aria-label={expanded ? 'Salir de pantalla completa' : 'Pantalla completa'}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:border-blue-200 hover:text-blue-700 active:scale-95"
              >
                {expanded ? <FiMinimize2 size={15} aria-hidden="true" /> : <FiMaximize2 size={15} aria-hidden="true" />}
              </button>
            )}
            <button
              type="button"
              onClick={refresh}
              aria-label="Actualizar expediente"
              title="Actualizar expediente"
              disabled={loading}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:border-blue-200 hover:text-blue-700 active:scale-95 disabled:opacity-50"
            >
              <FiRefreshCw size={14} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
            </button>
          </div>
        </div>
        {/* Avance por etapas: cada punto es una pestaña operativa (verde = completada, azul = en curso). */}
        <div className="mt-3 flex items-center gap-3">
          <div className="flex flex-1 items-center gap-1">
            {stageTabs.map((tab, index) => {
              const state = lockedTabs.has(tab.id) ? 'locked' : doneTabs.has(tab.id) ? 'done' : 'current';
              return (
                <motion.button
                  key={tab.id}
                  type="button"
                  title={`${tab.label} — ${state === 'done' ? 'completada' : state === 'locked' ? 'aún no comienza' : 'en curso'}`}
                  onClick={() => state !== 'locked' && setActiveTab(tab.id)}
                  initial={prefersReducedMotion ? false : { scaleX: 0 }}
                  animate={{ scaleX: 1 }}
                  transition={{ delay: index * 0.04, duration: 0.25, ease: EASE_OUT }}
                  style={{ originX: 0 }}
                  className={`h-1.5 flex-1 rounded-full transition ${state === 'done' ? 'bg-emerald-400' : state === 'current' ? 'bg-blue-400' : 'bg-slate-200'} ${state === 'locked' ? 'cursor-default' : 'cursor-pointer hover:opacity-80'}`}
                />
              );
            })}
          </div>
          <span className="shrink-0 text-[11px] font-semibold tabular-nums text-slate-500">
            {stageTabs.filter((tab) => doneTabs.has(tab.id) && !lockedTabs.has(tab.id)).length}/{stageTabs.length} etapas
          </span>
        </div>
      </div>

      {/* ── Panel "Próxima acción" / "En espera" ───────────────────── */}
      {businessCasePending && (
        <div className={`flex-shrink-0 border-b px-4 py-3 sm:px-6 ${
          businessCaseGate.status === 'rejected'
            ? 'border-red-200 bg-red-50'
            : 'border-amber-200 bg-amber-50'
        }`}>
          <div className="mx-auto flex max-w-[1440px] flex-col gap-3 sm:flex-row sm:items-center">
            <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
              businessCaseGate.status === 'rejected'
                ? 'bg-red-100 text-alert-red'
                : 'bg-amber-100 text-amber-700'
            }`}>
              <FiShield size={17} aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-ink-slate">
                {businessCaseGate.status === 'rejected'
                  ? 'Business Case no factible'
                  : 'Contrato bloqueado hasta aprobar el Business Case'}
              </p>
              <p className="mt-0.5 text-xs text-slate-600">
                {businessCaseGate.status === 'link_missing'
                  ? 'El expediente requiere Business Case, pero el vínculo no está configurado. Actualiza o reporta este expediente.'
                  : businessCaseGate.status === 'rejected'
                  ? 'No se pueden ejecutar etapas operativas con una factibilidad rechazada.'
                  : 'El resto del expediente puede continuar mientras se desarrolla el Business Case. El tab Contrato se habilitará automáticamente al aprobar la factibilidad.'}
              </p>
            </div>
            {businessCaseGate.business_case_id && (
              <button
                type="button"
                onClick={() => navigate(`/dashboard/business-case/workspace/${businessCaseGate.business_case_id}`)}
                className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-action-blue/40"
              >
                Abrir Business Case
                <FiArrowRight size={13} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}

      <AnimatePresence>
        {/* ── Acción disponible para el usuario ────────────────────── */}
        {nextAction && activeTab !== nextAction.tabId && activeTab !== 'resumen' && (
          <motion.div
            key="next-action"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2 }}
            className="flex-shrink-0 overflow-hidden"
          >
            <div className={`px-6 py-2.5 border-b flex items-center gap-3 ${
              nextAction.urgent
                ? 'bg-amber-50 border-amber-200'
                : 'bg-action-blue/5 border-action-blue/20'
            }`}>
              {/* Icon */}
              <div className={`p-1.5 rounded-lg shrink-0 ${
                nextAction.urgent ? 'bg-amber-100 text-amber-600' : 'bg-action-blue/10 text-action-blue'
              }`}>
                <FiZap size={13} />
              </div>

              {/* Label + description */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={`text-[10px] font-semibold uppercase tracking-wider ${
                    nextAction.urgent ? 'text-amber-700' : 'text-action-blue'
                  }`}>
                    Tu próxima acción
                  </span>
                  <span className={`text-[10px] px-1.5 py-px rounded-full font-medium ${
                    nextAction.urgent
                      ? 'bg-amber-100 text-amber-700 border border-amber-200'
                      : 'bg-action-blue/10 text-action-blue border border-action-blue/20'
                  }`}>
                    {nextAction.actor}
                  </span>
                </div>
                <p className={`text-xs font-medium mt-0.5 truncate ${
                  nextAction.urgent ? 'text-amber-900' : 'text-ink-slate'
                }`}>
                  {nextAction.description}
                </p>
              </div>

              {/* CTA */}
              <button
                type="button"
                onClick={() => setActiveTab(nextAction.tabId)}
                className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer active:scale-[0.97] ${
                  nextAction.urgent
                    ? 'bg-amber-500 text-white hover:bg-amber-600'
                    : 'bg-action-blue text-white hover:bg-action-blue/90'
                }`}
              >
                {tabs.find((t) => t.id === nextAction.tabId)?.label ?? nextAction.tabId}
                <FiArrowRight size={12} />
              </button>
            </div>
          </motion.div>
        )}

        {/* ── En espera: otro rol está actuando ────────────────────── */}
        {!businessCaseBlocked && !nextAction && waitingState && activeTab !== 'resumen' && (
          <motion.div
            key="waiting"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2 }}
            className="flex-shrink-0 overflow-hidden"
          >
            <div className="px-6 py-2.5 border-b border-slate-200 bg-slate-50 flex items-center gap-3">
              {/* Icon */}
              <div className="p-1.5 rounded-lg shrink-0 bg-slate-200 text-slate-500">
                <FiClock size={13} />
              </div>

              {/* Label + description */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    En espera
                  </span>
                  <span className="text-[10px] px-1.5 py-px rounded-full font-medium bg-slate-200 text-slate-600 border border-slate-300">
                    {waitingState.waitingFor}
                  </span>
                </div>
                <p className="text-xs font-medium mt-0.5 truncate text-slate-600">
                  {waitingState.description}
                </p>
              </div>

              {/* Refresh */}
              <button
                type="button"
                onClick={refresh}
                disabled={loading}
                aria-label="Actualizar"
                className="shrink-0 p-1.5 rounded-lg text-slate-400 hover:bg-slate-200 hover:text-slate-600 transition-colors duration-150 cursor-pointer disabled:opacity-40"
              >
                <FiRefreshCw size={13} className={loading ? 'animate-spin' : ''} />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Horizontal tab bar */}
      <div className="flex-shrink-0 bg-white border-b border-slate-200 overflow-x-auto" style={{ scrollbarWidth: 'none' }}>
        <div
          className="flex items-center gap-0 px-4 h-11 min-w-max"
          role="tablist"
          aria-label="Secciones del expediente"
        >
          {tabs.map((tab, index) => {
            const Icon          = tab.icon;
            const isActive      = activeTab === tab.id;
            const isLocked      = lockedTabs.has(tab.id);
            const isDone        = !isLocked && doneTabs.has(tab.id);
            // En curso: la etapa ya empezó pero aún no está completada (visible incluso cuando no es la tab activa)
            const isCurrentStage = !isLocked && !isDone;
            const isInProgress  = isCurrentStage && !isActive;
            const hasPending    = !isActive && !isLocked && pendingTabs.has(tab.id);
            return (
              <motion.button
                key={tab.id}
                role="tab"
                aria-selected={isActive}
                aria-disabled={isLocked}
                title={
                  isLocked
                    ? 'Esta etapa aún no ha comenzado'
                    : isDone
                    ? `${tab.label} — Etapa completada`
                    : isInProgress
                    ? `${tab.label} — En curso`
                    : tab.label
                }
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={prefersReducedMotion ? { duration: 0 } : { delay: index * 0.03, duration: 0.14, ease: EASE_OUT }}
                onClick={() => !isLocked && setActiveTab(tab.id)}
                className={`
                  relative inline-flex items-center gap-1.5 px-3 h-full text-xs font-medium
                  whitespace-nowrap flex-shrink-0 border-b-2 -mb-px
                  transition-colors duration-150
                  ${isLocked
                    ? 'border-transparent text-slate-300 cursor-not-allowed select-none'
                    : isActive
                    ? 'border-blue-600 text-blue-700 cursor-pointer bg-blue-50/40'
                    : isDone
                    ? 'border-transparent text-operative-green/70 hover:text-operative-green hover:border-green-200 cursor-pointer'
                    : isInProgress
                    ? 'border-transparent text-amber-600/80 hover:text-amber-700 hover:border-amber-300 cursor-pointer'
                    : 'border-transparent text-warm-ash hover:text-ink-slate hover:border-slate-200 cursor-pointer'
                  }
                `}
              >
                {isLocked
                  ? <FiLock size={10} aria-hidden="true" className="text-slate-300" />
                  : isDone
                  ? <FiCheckCircle size={11} aria-hidden="true" className={isActive ? 'text-operative-green' : 'text-operative-green/60'} />
                  : isInProgress
                  ? <FiActivity size={11} aria-hidden="true" className="text-amber-500" />
                  : <Icon size={11} aria-hidden="true" />
                }
                <span className={isLocked ? 'opacity-40' : ''}>{tab.label}</span>
                {hasPending && (
                  <span
                    aria-label="Acción pendiente"
                    className="ml-0.5 w-1.5 h-1.5 rounded-full bg-alert-red shrink-0 animate-pulse"
                  />
                )}
                {isInProgress && !hasPending && (
                  <span
                    aria-label="En curso"
                    className="ml-0.5 w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0 animate-pulse"
                  />
                )}
              </motion.button>
            );
          })}
        </div>
      </div>

      {/* Scrollable tab content */}
      <div className="flex-1 overflow-y-auto bg-slate-50 min-h-0">
        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.16, ease: EASE_OUT }}
            className="mx-auto w-full max-w-6xl p-3 sm:p-5"
          >
            <StageProvider value={{ nextAction, waitingState }}>
            {activeTab === 'resumen'        && <ExpedienteSummaryTab  {...summaryProps} {...tabProps} />}
            {activeTab === 'cumplimiento'   && <PublicPurchaseComplianceTab purchase={purchase} />}
            {activeTab === 'flujo_comercial'&& <PrivateFlowTab        {...tabProps} />}
            {activeTab === 'disponibilidad' && <AvailabilityTab       {...tabProps} />}
            {activeTab === 'acp'            && <PublicAcpTab          {...tabProps} />}
            {activeTab === 'contrato'      && <ContractTab            {...tabProps} />}
            {activeTab === 'logistica'     && <EquipmentLogisticsTab  {...tabProps} />}
            {activeTab === 'tecnica'       && <TechnicalTab           {...tabProps} />}
            {activeTab === 'entrenamiento' && <TrainingTab            {...tabProps} />}
            {activeTab === 'insumos'       && <ConsumableFilesTab     {...tabProps} />}
            {activeTab === 'timeline'      && <ExpedienteTimelineTab  {...tabProps} timeline={timeline} />}
            {activeTab === 'auditoria'     && canViewAudit && <ExpedienteAuditTab {...tabProps} timeline={timeline} />}
            </StageProvider>
          </motion.div>
        </AnimatePresence>
      </div>

      <ProcessNotesFab
        entityType={type === 'public' ? 'public_purchase' : 'private_purchase'}
        entityId={id}
        title={`Notas del expediente${clientName && clientName !== '—' ? ` — ${clientName}` : ''}`}
      />
    </div>
  );
};

export default PurchaseExpedienteDetail;
