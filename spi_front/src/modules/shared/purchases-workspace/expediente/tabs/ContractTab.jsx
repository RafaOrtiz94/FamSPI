import React, { useState } from 'react';
import RoleGatedAction from '../../components/RoleGatedAction';
import { StageHeader } from '../components/StageKit';
import BlockerAlert from '../../components/BlockerAlert';
import WorkflowStep from '../../components/WorkflowStep';
import FileUploadZone from '../../../../../core/ui/components/FileUploadZone';
import { getEquipmentPurchaseApiError, registerEquipmentPurchaseClient, uploadContract } from '../../../../../core/api/equipmentPurchasesApi';
import {
  uploadPrivatePurchaseClientSignedContract,
  uploadPrivatePurchaseClientIdDocument,
  uploadPrivatePurchaseContract,
  markPrivatePurchaseProviderContractReceived,
  uploadPrivatePurchaseProviderSignedContract,
  registerPrivatePurchaseManagerContractDecision,
  uploadPrivatePurchaseAcpSignedContract,
  restartPrivatePurchaseContractAfterRejection,
} from '../../../../../core/api/privatePurchasesApi';

const fileToBase64Payload = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => {
    const result = String(reader.result || '');
    const payload = result.includes(',') ? result.split(',')[1] : result;
    if (!payload?.trim()) reject(new Error('El archivo esta vacio o no se pudo procesar'));
    else resolve(payload);
  };
  reader.onerror = reject;
  reader.readAsDataURL(file);
});

// Documentos que gerencia exige (backend: _checkRequiredDocumentsForGerencia).
const GERENCIA_DOC_LABELS = {
  CLIENT_REGISTRATION: 'Registro del cliente',
  LOPDP_APPROVAL: 'Consentimiento LOPDP',
  CLIENT_ID: 'Documento de identidad del cliente',
  ACP_RESPONSE: 'Respuesta de disponibilidad del ACP',
  OFFER_DOCUMENT: 'Oferta',
  SIGNED_OFFER: 'Oferta firmada por el cliente',
  CONTRACT_DRAFT: 'Contrato borrador',
  CONTRACT_CLIENT_SIGNED: 'Contrato firmado por el cliente',
};

const driveLink = (id) => (id ? `https://drive.google.com/file/d/${id}/view` : null);

const ContractTab = ({ purchase, type, userRoles, refresh }) => {
  const [loading, setLoading] = useState(false);
  const [clientLoading, setClientLoading] = useState(false);
  const [gerenciaDecisionLoading, setGerenciaDecisionLoading] = useState(false);
  const [acpSignedLoading, setAcpSignedLoading] = useState(false);
  const [restartLoading, setRestartLoading] = useState(false);
  const [providerMarkLoading, setProviderMarkLoading] = useState(false);
  const [providerUploadLoading, setProviderUploadLoading] = useState(false);
  const [error, setError] = useState(null);
  const [selectedFile, setSelectedFile] = useState(null);
  const [clientSignedFile, setClientSignedFile] = useState(null);
  const [clientIdFile, setClientIdFile] = useState(null);
  const [clientIdLoading, setClientIdLoading] = useState(false);
  const [acpSignedFile, setAcpSignedFile] = useState(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [providerContractFile, setProviderContractFile] = useState(null);
  const [publicClientLoading, setPublicClientLoading] = useState(false);

  const isPurchasePublic = purchase?.purchase_type === 'public' || type === 'public';
  const isPurchasePrivate = purchase?.purchase_type === 'private' || type === 'private';
  const hasRole = (token) => userRoles.some((role) => role === token || role.includes(token));

  // Alineado con RoleGatedAction del paso 1 (linea ~328) y con lo que el
  // backend uploadContract realmente acepta: backoffice o comercial/jefes/gerencia.
  const canUploadDraftRole = userRoles.some((r) =>
    ['backoffice_comercial', 'jefe_comercial', 'gerencia', 'gerencia_general'].includes(r)
  );
  const canCommercialClientSign = hasRole('comercial');
  const linkedBusinessCaseId = purchase?.extra?.auto_business_case_id || purchase?.business_case_id || null;
  const isBcComodato =
    isPurchasePrivate &&
    String(purchase?.offer_kind || '').toLowerCase() === 'comodato' &&
    Boolean(linkedBusinessCaseId);
  // Inspeccion cubierta: la de ambiente del BC completada, o una operativa ya solicitada en compras.
  const inspectionCovered = Boolean(purchase?.inspection_covered_by_bc) || Boolean(purchase?.inspection_request_id);
  // Nueva precondición: proforma firmada por el proveedor cargada en AvailabilityTab
  const signedProformaUploaded = Boolean(purchase?.extra?.proforma_signed_file_id);
  // Con una unidad del stock interno reservada no hay proforma del proveedor (el backend la acepta igual).
  const internalReservation = Boolean(purchase?.extra?.internal_reservation?.unit_id) && !purchase?.extra?.internal_reservation?.released_at;
  const availabilityClosed = signedProformaUploaded || internalReservation;
  const inspectionStageReady = ['inspection_requested', 'inspection_coordinated'].includes(purchase?.status) ||
    (isBcComodato && inspectionCovered && purchase?.status === 'client_registered');
  // Misma regla para el estado del paso y para la zona de subida (antes el paso decía "Te toca"
  // solo con la proforma, aunque faltaran el registro del cliente o la inspección).
  const privateDraftReady = isPurchasePrivate && availabilityClosed && inspectionStageReady && !purchase?.contract_document_id;
  const privateDraftHint = !availabilityClosed
    ? 'Falta cerrar la disponibilidad: proforma del proveedor firmada o unidad del stock interno reservada.'
    : !inspectionStageReady
      ? 'Falta registrar al cliente y solicitar la inspección operativa (pestaña Flujo comercial).'
      : null;

  const canUploadPrivateDraft = privateDraftReady && canUploadDraftRole;

  // Gerencia — solo puede aprobar/rechazar (sin subir archivo)
  const canGerenciaDecide  = userRoles.some((r) =>
    ['gerencia', 'gerencia_general', 'jefe_comercial'].includes(r)
  );
  // Decisión de gerencia sobre el contrato
  const gerenciaDecision = purchase?.manager_contract_decision || null; // 'approved' | 'rejected' | null

  // Bug: PRIVATE_CONTRACT_STATES es una lista fija de estados "de contrato" --
  // una vez el status avanza a logistica/entrega (delivery_dates_requested,
  // dispatch_ready, delivered_signed, etc.) ya no esta en esa lista y el tab se
  // mostraba bloqueado aunque el contrato ya se hubiera completado hace rato.
  // client_registered_at es un hecho persistente (se setea una vez, nunca se
  // limpia) y el contrato siempre ocurre despues de el, asi que es la senal
  // confiable de "el tab de contrato ya deberia estar habilitado".
  const isEnabled = isPurchasePublic
    ? purchase?.public_portal_outcome === 'won'
    : Boolean(purchase?.client_registered_at);

  const contractLink = purchase?.contract_file_link || driveLink(purchase?.contract_document_id);
  const clientContractLink = driveLink(purchase?.contract_client_signed_document_id);
  const managerContractLink = driveLink(purchase?.contract_signed_document_id);

  // Contrato del proveedor
  const providerContractReceived  = Boolean(purchase?.provider_contract_received_at);
  const providerContractLink      = driveLink(purchase?.provider_contract_document_id);
  const canAcpProviderContract    = userRoles.some((r) =>
    ['acp_comercial', 'gerencia', 'gerencia_general', 'jefe_comercial'].includes(r)
  );

  const blockerMessage = (() => {
    if (isPurchasePublic && purchase?.public_portal_outcome !== 'won') {
      return 'El contrato se habilita cuando el proceso público está ganado.';
    }
    if (isPurchasePrivate && !purchase?.client_registered_at) {
      // Estado previo al registro de cliente — aún no corresponde gestionar el contrato
      return 'El contrato se habilita una vez que el cliente esté registrado en el sistema y la proforma firmada.';
    }
    if (isPurchasePrivate && !signedProformaUploaded && !purchase?.contract_document_id) {
      return isBcComodato
        ? 'Falta la disponibilidad del equipo: pídela en Flujo Comercial (paso 1) y completa en Disponibilidad la confirmación del ACP y la proforma firmada.'
        : 'Gerencia o ACP deben firmar y subir la proforma antes de gestionar el contrato.';
    }
    if (isBcComodato && !inspectionCovered && !purchase?.contract_document_id) {
      return 'Falta la inspección: el Business Case no tiene una inspección de ambiente completada; solicita la inspección operativa en Flujo Comercial (paso 5).';
    }
    return null;
  })();

  const uploadErrorMessage = (err, fallback) => (
    err?.response?.data?.message || err?.response?.data?.error || err?.message || fallback
  );

  /** roleStepStatus — mismo patrón que los otros tabs */
  const roleStepStatus = (done, active, ownerRoles) => {
    if (done) return 'completed';
    const isMyStep = Array.isArray(ownerRoles) && userRoles.some((r) => ownerRoles.includes(r));
    if (isMyStep) return active ? 'active' : 'pending';
    return active ? 'waiting' : 'pending';
  };

  const handleRegisterPublicClient = async () => {
    setPublicClientLoading(true);
    setError(null);
    try {
      await registerEquipmentPurchaseClient(purchase.id);
      await refresh();
    } catch (err) {
      setError(uploadErrorMessage(err, 'No se pudo registrar el cliente'));
    } finally {
      setPublicClientLoading(false);
    }
  };

  const handleRestartContract = async () => {
    setRestartLoading(true);
    setError(null);
    try {
      await restartPrivatePurchaseContractAfterRejection(purchase.id);
      await refresh();
    } catch (err) {
      setError(uploadErrorMessage(err, 'No se pudo reiniciar el contrato'));
    } finally {
      setRestartLoading(false);
    }
  };

  const handleMarkProviderContractReceived = async () => {
    setProviderMarkLoading(true);
    setError(null);
    try {
      await markPrivatePurchaseProviderContractReceived(purchase.id);
      await refresh();
    } catch (err) {
      setError(uploadErrorMessage(err, 'No se pudo registrar la recepción del contrato del proveedor'));
    } finally {
      setProviderMarkLoading(false);
    }
  };

  const handleUploadProviderContract = async () => {
    if (!providerContractFile) return;
    setProviderUploadLoading(true);
    setError(null);
    try {
      const payload = await fileToBase64Payload(providerContractFile);
      await uploadPrivatePurchaseProviderSignedContract(purchase.id, {
        contractBase64: payload,
        fileName: providerContractFile.name,
        mimeType: providerContractFile.type || 'application/pdf',
      });
      setProviderContractFile(null);
      await refresh();
    } catch (err) {
      setError(uploadErrorMessage(err, 'No se pudo subir el contrato firmado del proveedor'));
    } finally {
      setProviderUploadLoading(false);
    }
  };

  const handleUploadContract = async () => {
    if (!selectedFile) return;
    setLoading(true);
    setError(null);
    try {
      if (isPurchasePrivate) {
        const payload = await fileToBase64Payload(selectedFile);
        await uploadPrivatePurchaseContract(purchase.id, {
          contract_base64: payload,
          file_name: selectedFile.name,
          mime_type: selectedFile.type || 'application/pdf',
        });
      } else {
        await uploadContract(purchase.id, selectedFile, {
          expected_updated_at: purchase.updated_at,
        });
      }
      setSelectedFile(null);
      await refresh();
    } catch (err) {
      setError(isPurchasePrivate ? uploadErrorMessage(err, 'No se pudo subir el contrato') : getEquipmentPurchaseApiError(err).message);
    } finally {
      setLoading(false);
    }
  };

  const handleGerenciaDecision = async (decision) => {
    setGerenciaDecisionLoading(true);
    setError(null);
    try {
      await registerPrivatePurchaseManagerContractDecision(purchase.id, {
        decision,
        reason: rejectionReason || '',
      });
      setRejectionReason('');
      await refresh();
    } catch (err) {
      setError(uploadErrorMessage(err, `No se pudo registrar la decisión de gerencia`));
    } finally {
      setGerenciaDecisionLoading(false);
    }
  };

  const handleUploadAcpSignedContract = async () => {
    if (!acpSignedFile) return;
    setAcpSignedLoading(true);
    setError(null);
    try {
      const payload = await fileToBase64Payload(acpSignedFile);
      await uploadPrivatePurchaseAcpSignedContract(purchase.id, {
        contractBase64: payload,
        fileName: acpSignedFile.name,
        mimeType: acpSignedFile.type || 'application/pdf',
      });
      setAcpSignedFile(null);
      await refresh();
    } catch (err) {
      setError(uploadErrorMessage(err, 'No se pudo subir el contrato firmado por ACP'));
    } finally {
      setAcpSignedLoading(false);
    }
  };

  const handleUploadClientSignedContract = async () => {
    if (!clientSignedFile) return;
    setClientLoading(true);
    setError(null);
    try {
      const payload = await fileToBase64Payload(clientSignedFile);
      await uploadPrivatePurchaseClientSignedContract(purchase.id, {
        contract_base64: payload,
        file_name: clientSignedFile.name,
        mime_type: clientSignedFile.type || 'application/pdf',
      });
      setClientSignedFile(null);
      await refresh();
    } catch (err) {
      setError(uploadErrorMessage(err, 'No se pudo subir el contrato firmado por cliente'));
    } finally {
      setClientLoading(false);
    }
  };

  // Gerencia: faltantes previos al contrato firmado (el backend rechaza la subida si hay alguno).
  const gerenciaMissing = Array.isArray(purchase?.gerencia_missing_docs) ? purchase.gerencia_missing_docs : [];
  const missingBeforeClientSigned = gerenciaMissing.filter((doc) => !['CONTRACT_CLIENT_SIGNED', 'CONTRACT_DRAFT'].includes(doc));
  const clientIdMissing = gerenciaMissing.includes('CLIENT_ID');
  // Compra trabada: contrato firmado cargado pero no paso a gerencia (faltaba un documento).
  const stuckAfterClientSigned = Boolean(clientContractLink) && purchase?.status === 'pending_contract_client_signature';

  const handleUploadClientId = async () => {
    if (!clientIdFile) return;
    setClientIdLoading(true);
    setError(null);
    try {
      const payload = await fileToBase64Payload(clientIdFile);
      await uploadPrivatePurchaseClientIdDocument(purchase.id, {
        file_base64: payload,
        file_name: clientIdFile.name,
        mime_type: clientIdFile.type || 'application/pdf',
      });
      setClientIdFile(null);
      await refresh();
    } catch (err) {
      setError(uploadErrorMessage(err, 'No se pudo subir el documento de identidad'));
    } finally {
      setClientIdLoading(false);
    }
  };

  const handleResendToGerencia = async () => {
    setClientLoading(true);
    setError(null);
    try {
      await uploadPrivatePurchaseClientSignedContract(purchase.id, {});
      await refresh();
    } catch (err) {
      setError(uploadErrorMessage(err, 'No se pudo enviar a gerencia'));
    } finally {
      setClientLoading(false);
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <StageHeader stage="contrato" title="Contrato" subtitle="Borrador, firmas del cliente y de la gerencia, y contrato con el proveedor." status={isEnabled ? (contractLink ? 'completado' : 'pendiente') : 'bloqueado'} />

      <div className="space-y-4">
        {error && (
          <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl">
            <p className="text-xs text-red-700">{error}</p>
          </div>
        )}

        {/* El motivo del bloqueo se muestra siempre: antes, con el cliente registrado, el tab
            quedaba con 4 candados sin decir que faltaba (disponibilidad/proforma o inspeccion). */}
        {blockerMessage && <BlockerAlert message={blockerMessage} />}

        {isEnabled && isPurchasePrivate && (
          <>
            {/* ── Banner de rechazo de gerencia ── */}
            {purchase?.status === 'contract_rejected' && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-4 space-y-3">
                <div className="flex items-start gap-3">
                  <span className="text-red-500 text-xl mt-0.5">✗</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-red-800">Contrato rechazado por gerencia</p>
                    {purchase?.manager_contract_decision_reason && (
                      <p className="text-xs text-red-700 mt-1">
                        <span className="font-medium">Motivo:</span> {purchase.manager_contract_decision_reason}
                      </p>
                    )}
                    <p className="text-xs text-red-600 mt-1">
                      Backoffice o comercial deben preparar un nuevo contrato borrador. Se reiniciará el flujo
                      completo de firmas.
                    </p>
                  </div>
                </div>
                <RoleGatedAction
                  allowedRoles={['backoffice_comercial', 'comercial', 'asesor_comercial', 'analista_comercial',
                    'jefe_comercial', 'gerencia', 'gerencia_general', 'acp_comercial']}
                  userRoles={userRoles}
                >
                  <button
                    onClick={handleRestartContract}
                    disabled={restartLoading}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-red-600 text-white text-xs font-medium disabled:opacity-50 hover:bg-red-700 transition-colors"
                  >
                    {restartLoading ? 'Reiniciando…' : '↩ Preparar nuevo contrato borrador'}
                  </button>
                </RoleGatedAction>
              </div>
            )}

            {/* ── Paso 1: Backoffice genera el contrato borrador ───── */}
            <WorkflowStep
              stepNumber={1}
              title="Generar contrato y enviar a comercial"
              actor="Backoffice Comercial"
              status={roleStepStatus(
                Boolean(contractLink),
                privateDraftReady && !contractLink,
                ['backoffice_comercial','jefe_comercial','gerencia','gerencia_general'],
              )}
              pendingHint={privateDraftHint}
              completedAt={purchase?.contract_uploaded_at || undefined}
            >
              {/* Backoffice y gerencia: zona de subida completa */}
              <RoleGatedAction
                allowedRoles={['backoffice_comercial', 'jefe_comercial', 'gerencia', 'gerencia_general']}
                userRoles={userRoles}
              >
                <FileUploadZone
                  id="contract-draft-file"
                  accept=".pdf,.doc,.docx"
                  label="Subir contrato borrador"
                  description="PDF, Word — máx. 20 MB"
                  file={selectedFile}
                  onFileChange={setSelectedFile}
                  onUpload={handleUploadContract}
                  uploading={loading}
                  disabled={!canUploadPrivateDraft && !contractLink}
                  uploadedLink={contractLink || null}
                  uploadedLabel="Contrato borrador cargado"
                  errorMessage={
                    !contractLink && !canUploadPrivateDraft && !signedProformaUploaded
                      ? 'Debes esperar a que ACP suba la proforma firmada por el proveedor.'
                      : undefined
                  }
                />
              </RoleGatedAction>

              {/* Comercial: solo puede ver el link para bajarse el borrador y hacerlo firmar */}
              <RoleGatedAction
                allowedRoles={['comercial', 'asesor_comercial', 'analista_comercial', 'backoffice', 'acp_comercial']}
                userRoles={userRoles}
              >
                {contractLink ? (
                  <div className="flex items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3">
                    <span className="text-emerald-600 text-base">📄</span>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium text-emerald-800">Contrato borrador disponible</p>
                      <p className="text-xs text-emerald-700 mt-0.5">
                        Descárgalo, obtén la firma del cliente y súbelo en el paso siguiente.
                      </p>
                    </div>
                    <a
                      href={contractLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700 transition-colors"
                    >
                      Descargar ↗
                    </a>
                  </div>
                ) : (
                  <p className="text-xs text-warm-ash italic">
                    Backoffice aún no ha generado el contrato borrador.
                  </p>
                )}
              </RoleGatedAction>
            </WorkflowStep>

            {/* ── Paso 2: Comercial sube contrato firmado por el cliente ── */}
            <WorkflowStep
              stepNumber={2}
              title="Contrato firmado por el cliente"
              actor="Asesor Comercial"
              status={roleStepStatus(
                Boolean(clientContractLink),
                Boolean(contractLink) && purchase?.status === 'pending_contract_client_signature',
                ['comercial','asesor_comercial','analista_comercial'],
              )}
              completedAt={purchase?.contract_client_signed_uploaded_at || undefined}
            >
              {missingBeforeClientSigned.length > 0 && (
                <div className="mb-3 p-3 rounded-xl bg-amber-50 border border-amber-200">
                  <p className="text-sm font-semibold text-amber-800">Antes de pasar a gerencia falta:</p>
                  <ul className="mt-1 text-xs text-amber-800 list-disc pl-5">
                    {missingBeforeClientSigned.map((doc) => <li key={doc}>{GERENCIA_DOC_LABELS[doc] || doc}</li>)}
                  </ul>
                </div>
              )}
              {clientIdMissing && (
                <RoleGatedAction allowedRoles={['comercial', 'asesor_comercial', 'analista_comercial', 'backoffice', 'backoffice_comercial']} userRoles={userRoles}>
                  <div className="mb-3">
                    <FileUploadZone
                      id="client-id-file"
                      accept=".pdf,.jpg,.jpeg,.png"
                      label="Subir documento de identidad del cliente"
                      description="Cédula/RUC del representante legal. Queda también en la ficha del cliente para próximas compras."
                      file={clientIdFile}
                      onFileChange={setClientIdFile}
                      onUpload={handleUploadClientId}
                      uploading={clientIdLoading}
                    />
                  </div>
                </RoleGatedAction>
              )}
              {stuckAfterClientSigned && missingBeforeClientSigned.length === 0 && (
                <RoleGatedAction allowedRoles={['comercial', 'asesor_comercial', 'analista_comercial']} userRoles={userRoles}>
                  <button
                    type="button"
                    onClick={handleResendToGerencia}
                    disabled={clientLoading}
                    className="mb-3 min-h-11 inline-flex items-center gap-2 px-4 rounded-xl bg-action-blue text-white text-sm font-medium hover:bg-action-blue/90 disabled:opacity-50"
                  >
                    Enviar a aprobación de gerencia
                  </button>
                </RoleGatedAction>
              )}
              <RoleGatedAction allowedRoles={['comercial', 'asesor_comercial', 'analista_comercial']} userRoles={userRoles}>
                <FileUploadZone
                  id="client-contract-file"
                  accept=".pdf,.doc,.docx"
                  label="Subir contrato firmado por cliente"
                  description="PDF, Word — máx. 20 MB"
                  file={clientSignedFile}
                  onFileChange={setClientSignedFile}
                  onUpload={handleUploadClientSignedContract}
                  uploading={clientLoading}
                  disabled={purchase?.status !== 'pending_contract_client_signature' || !canCommercialClientSign}
                  uploadedLink={clientContractLink || null}
                  uploadedLabel="Contrato firmado por cliente"
                  errorMessage={
                    !clientContractLink && purchase?.status !== 'pending_contract_client_signature'
                      ? 'Disponible cuando backoffice haya generado el contrato borrador.'
                      : undefined
                  }
                />
              </RoleGatedAction>
            </WorkflowStep>

            {/* ── Paso 3: Gerencia aprueba o rechaza ── */}
            <WorkflowStep
              stepNumber={3}
              title="Revisión y aprobación de gerencia"
              actor="Gerencia General"
              status={roleStepStatus(
                Boolean(gerenciaDecision),
                Boolean(clientContractLink) && purchase?.status === 'pending_contract_approval' && !gerenciaDecision,
                ['gerencia','gerencia_general','jefe_comercial'],
              )}
              completedAt={purchase?.manager_contract_decision_at || undefined}
            >
              <RoleGatedAction
                allowedRoles={['gerencia', 'gerencia_general', 'jefe_comercial']}
                userRoles={userRoles}
              >
                {gerenciaDecision === 'approved' ? (
                  <div className="flex items-center gap-2 text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                    <span className="text-base">✓</span>
                    <span>Contrato aprobado por gerencia — ACP puede subir el firmado.</span>
                  </div>
                ) : gerenciaDecision === 'rejected' ? (
                  <div className="flex items-center gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                    <span className="text-base">✗</span>
                    <span>Contrato rechazado por gerencia.{purchase?.manager_contract_decision_reason ? ` Motivo: ${purchase.manager_contract_decision_reason}` : ''}</span>
                  </div>
                ) : purchase?.status === 'pending_contract_approval' ? (
                  <div className="space-y-3">
                    <p className="text-xs text-warm-ash">
                      Revisa el contrato borrador y el contrato firmado por el cliente antes de decidir.
                    </p>
                    {clientContractLink && (
                      <a href={clientContractLink} target="_blank" rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline">
                        Ver contrato firmado por el cliente ↗
                      </a>
                    )}
                    <div className="space-y-2">
                      <label className="block text-xs text-warm-ash font-medium">
                        Motivo del rechazo (obligatorio si rechaza, opcional si aprueba)
                      </label>
                      <textarea
                        value={rejectionReason}
                        onChange={(e) => setRejectionReason(e.target.value)}
                        rows={2}
                        placeholder="Escribe el motivo aquí…"
                        className="w-full text-xs border border-slate-200 rounded-lg px-3 py-2 resize-none focus:outline-none focus:ring-2 focus:ring-blue-300"
                      />
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={() => handleGerenciaDecision('approved')}
                        disabled={gerenciaDecisionLoading || !canGerenciaDecide}
                        className="flex-1 px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium disabled:opacity-50 hover:bg-emerald-700 transition-colors"
                      >
                        {gerenciaDecisionLoading ? 'Registrando…' : '✓ Aprobar contrato'}
                      </button>
                      <button
                        onClick={() => handleGerenciaDecision('rejected')}
                        disabled={gerenciaDecisionLoading || !rejectionReason.trim() || !canGerenciaDecide}
                        className="flex-1 px-4 py-2 rounded-lg bg-red-600 text-white text-xs font-medium disabled:opacity-50 hover:bg-red-700 transition-colors"
                      >
                        {gerenciaDecisionLoading ? 'Registrando…' : '✗ Rechazar contrato'}
                      </button>
                    </div>
                    {!rejectionReason.trim() && (
                      <p className="text-xs text-warm-ash italic">El botón de rechazo se activa cuando escribes el motivo.</p>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-warm-ash">Disponible cuando el cliente haya firmado el contrato.</p>
                )}
              </RoleGatedAction>
            </WorkflowStep>

            {/* ── Paso 4: ACP sube el contrato firmado ── */}
            <WorkflowStep
              stepNumber={4}
              title="Contrato firmado — subida por ACP"
              actor="ACP Comercial"
              status={roleStepStatus(
                Boolean(managerContractLink),
                gerenciaDecision === 'approved' && !managerContractLink,
                ['acp_comercial','gerencia','gerencia_general','jefe_comercial'],
              )}
              completedAt={purchase?.contract_signed_uploaded_at || undefined}
            >
              <RoleGatedAction
                allowedRoles={['acp_comercial', 'gerencia', 'gerencia_general', 'jefe_comercial']}
                userRoles={userRoles}
              >
                <FileUploadZone
                  id="acp-signed-contract-file"
                  accept=".pdf,.doc,.docx"
                  label="Subir contrato firmado"
                  description="PDF, Word — máx. 20 MB"
                  file={acpSignedFile}
                  onFileChange={setAcpSignedFile}
                  onUpload={handleUploadAcpSignedContract}
                  uploading={acpSignedLoading}
                  disabled={gerenciaDecision !== 'approved' && !managerContractLink}
                  uploadedLink={managerContractLink || null}
                  uploadedLabel="Contrato firmado cargado"
                  errorMessage={
                    !managerContractLink && gerenciaDecision !== 'approved'
                      ? 'Disponible cuando gerencia apruebe el contrato.'
                      : undefined
                  }
                />
              </RoleGatedAction>
            </WorkflowStep>

            {/* ─────────────────────────────────────────────────────────────
                Contrato con el proveedor (paralelo al flujo del cliente)
            ───────────────────────────────────────────────────────────── */}
            <div className="mt-2 pt-4 border-t border-slate-100">
              <p className="text-xs font-semibold text-warm-ash uppercase tracking-wide mb-3 px-1">
                Contrato con el proveedor
              </p>

              {/* Paso P-1: ACP avisa que llegó el contrato del proveedor */}
              <WorkflowStep
                stepNumber="P-1"
                title="Contrato del proveedor recibido"
                actor="ACP Comercial"
                status={roleStepStatus(
                  providerContractReceived,
                  !providerContractReceived,
                  ['acp_comercial','gerencia','gerencia_general','jefe_comercial'],
                )}
                completedAt={purchase?.provider_contract_received_at || undefined}
              >
                <RoleGatedAction
                  allowedRoles={['acp_comercial','gerencia','gerencia_general','jefe_comercial']}
                  userRoles={userRoles}
                >
                  {providerContractReceived ? (
                    <div className="flex items-center gap-2 text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                      <span className="text-base">✓</span>
                      <span>Contrato del proveedor marcado como recibido.</span>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <p className="text-xs text-warm-ash">
                        Cuando el proveedor envíe el contrato físicamente, avisa al sistema para habilitar la subida.
                      </p>
                      <button
                        onClick={handleMarkProviderContractReceived}
                        disabled={providerMarkLoading || !canAcpProviderContract}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium disabled:opacity-50 hover:bg-blue-700 transition-colors"
                      >
                        {providerMarkLoading ? 'Registrando…' : 'Marcar contrato del proveedor como recibido'}
                      </button>
                    </div>
                  )}
                </RoleGatedAction>
              </WorkflowStep>

              {/* Paso P-2: ACP sube el contrato del proveedor firmado */}
              <WorkflowStep
                stepNumber="P-2"
                title="Subir contrato del proveedor firmado"
                actor="ACP Comercial"
                status={roleStepStatus(
                  Boolean(providerContractLink),
                  providerContractReceived && !providerContractLink,
                  ['acp_comercial','gerencia','gerencia_general','jefe_comercial'],
                )}
                completedAt={purchase?.provider_contract_uploaded_at || undefined}
              >
                <RoleGatedAction
                  allowedRoles={['acp_comercial','gerencia','gerencia_general','jefe_comercial']}
                  userRoles={userRoles}
                >
                  <FileUploadZone
                    id="provider-contract-file"
                    accept=".pdf,.doc,.docx"
                    label="Subir contrato del proveedor firmado"
                    description="PDF, Word — máx. 20 MB"
                    file={providerContractFile}
                    onFileChange={setProviderContractFile}
                    onUpload={handleUploadProviderContract}
                    uploading={providerUploadLoading}
                    disabled={!providerContractReceived && !providerContractLink}
                    uploadedLink={providerContractLink || null}
                    uploadedLabel="Contrato del proveedor cargado"
                    errorMessage={
                      !providerContractLink && !providerContractReceived
                        ? 'Marca primero que el contrato del proveedor ha llegado.'
                        : undefined
                    }
                  />
                </RoleGatedAction>
              </WorkflowStep>
            </div>
          </>
        )}

        {!isPurchasePrivate && (
          /* ── Públicas: registro del cliente, requisito antes del contrato ── */
          <WorkflowStep
            stepNumber={0}
            title="Registro del cliente en el sistema"
            actor="Asesor Comercial / Backoffice"
            status={roleStepStatus(
              Boolean(purchase?.client_registered_at),
              !purchase?.client_registered_at,
              ['comercial', 'asesor_comercial', 'analista_comercial', 'backoffice', 'backoffice_comercial', 'acp_comercial', 'gerencia', 'gerencia_general', 'jefe_comercial'],
            )}
            completedAt={purchase?.client_registered_at}
          >
            {purchase?.client_registered_at ? (
              <p className="text-sm text-operative-green">Cliente registrado en el sistema; el contrato puede continuar.</p>
            ) : (
              <div className="space-y-3">
                <p className="text-xs text-warm-ash">
                  El contrato exige el cliente registrado. Si el cliente ya existe aprobado se vincula al verificar;
                  si no, crea la solicitud de cliente nuevo y backoffice la aprueba.
                </p>
                {purchase?.client_registration_requested_at && (
                  <p className="text-xs text-amber-700">Registro solicitado; en espera de que el cliente quede aprobado.</p>
                )}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleRegisterPublicClient}
                    disabled={publicClientLoading}
                    className="min-h-10 inline-flex items-center gap-2 px-4 rounded-xl bg-action-blue text-white text-sm font-medium disabled:opacity-50"
                  >
                    {publicClientLoading ? 'Verificando…' : 'Verificar / registrar cliente'}
                  </button>
                  <a
                    href="/dashboard/comercial/new-client-request"
                    className="min-h-10 inline-flex items-center gap-2 px-4 rounded-xl border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Crear solicitud de cliente nuevo
                  </a>
                </div>
              </div>
            )}
          </WorkflowStep>
        )}

        {isEnabled && !isPurchasePrivate && (
          <>
            {/* ── Públicas: contrato preparado por la empresa + firma vía portal ── */}
            <WorkflowStep
              stepNumber={1}
              title="Contrato preparado y firmado por la empresa"
              actor="Jefe Comercial / Backoffice"
              status={roleStepStatus(
                Boolean(contractLink),
                Boolean(purchase?.client_registered_at),
                ['jefe_comercial','backoffice_comercial','gerencia','gerencia_general'],
              )}
              completedAt={purchase?.contract_signed_uploaded_at || undefined}
            >
              <RoleGatedAction
                allowedRoles={['jefe_comercial', 'backoffice_comercial', 'gerencia', 'gerencia_general']}
                userRoles={userRoles}
              >
                <FileUploadZone
                  id="contract-file"
                  accept=".pdf,.doc,.docx"
                  label="Subir contrato"
                  description="PDF, Word — máx. 20 MB"
                  file={selectedFile}
                  onFileChange={setSelectedFile}
                  onUpload={handleUploadContract}
                  uploading={loading}
                  disabled={!purchase?.client_registered_at && !contractLink}
                  errorMessage={!purchase?.client_registered_at && !contractLink ? 'Primero registra al cliente (paso 0).' : undefined}
                  uploadedLink={contractLink || null}
                  uploadedLabel="Contrato cargado"
                />
              </RoleGatedAction>
            </WorkflowStep>

            <WorkflowStep
              stepNumber={2}
              title="Contrato firmado por el cliente"
              actor="Portal de contratación pública"
              status={roleStepStatus(Boolean(clientContractLink), Boolean(contractLink), [])}
              completedAt={purchase?.contract_client_signed_uploaded_at || undefined}
            >
              <div className="bg-paper-white rounded-lg p-4 text-center">
                <div className="text-xs text-warm-ash">La firma del cliente en procesos públicos se gestiona a través del portal de contratación pública.</div>
              </div>
            </WorkflowStep>
          </>
        )}
      </div>
    </div>
  );
};

export default ContractTab;
