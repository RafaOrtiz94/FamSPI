import React, { useEffect, useState } from 'react';
import { FiAlertTriangle, FiCheck, FiDownload, FiLoader } from 'react-icons/fi';
import WorkflowStep from './WorkflowStep';
import RoleGatedAction from './RoleGatedAction';
import FileUploadZone from '../../../../core/ui/components/FileUploadZone';
import { runPublicDeliveryActStep } from '../../../../core/api/equipmentPurchasesApi';
import {
  assignPrivatePurchaseDeliveryActTechnician,
  finalizePrivatePurchaseDeliveryAct,
  getPrivatePurchaseTechnicianSchedule,
  updatePrivatePurchaseDispatchDetails,
  uploadPrivatePurchaseDeliveryAct,
} from '../../../../core/api/privatePurchasesApi';
import { PURCHASE_ROLE_GROUPS, isChiefTechnical } from '../purchaseRoleGroups';

// Acta de entrega F.ST-10 (documento de Servicio): mismo recorrido en compras privadas y públicas.
// Borrador editable → técnico asignado → firma de logística → F.ST-10 final firmado (habilita F.ST-14 fase 2).
const LOGISTICS_ROLES = [...PURCHASE_ROLE_GROUPS.logistica, ...PURCHASE_ROLE_GROUPS.gerencia, ...PURCHASE_ROLE_GROUPS.jefe_comercial, ...PURCHASE_ROLE_GROUPS.acp_comercial];
const DISPATCH_STAGES = ['waiting_dispatch', 'dispatch_ready'];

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

const Fst10ActaSteps = ({ purchase, isPrivate, userRoles = [], refresh, firstStep = 1 }) => {
  const [loading, setLoading] = useState(false);
  const [guideLoading, setGuideLoading] = useState(false);
  const [error, setError] = useState(null);
  const [dispatchNotes, setDispatchNotes] = useState('');
  const [dispatchDate, setDispatchDate] = useState('');
  const [dispatchObservations, setDispatchObservations] = useState('');
  const [deliveryActAssignedName, setDeliveryActAssignedName] = useState(() => purchase?.extra?.inspection_assigned_technician_name || '');
  const [deliveryActAssignedEmail, setDeliveryActAssignedEmail] = useState(() => purchase?.extra?.inspection_assigned_technician_email || '');
  const [logisticsSignedActFile, setLogisticsSignedActFile] = useState(null);
  const [finalActFile, setFinalActFile] = useState(null);
  const [actTechnicians, setActTechnicians] = useState([]);
  const [actTechniciansLoading, setActTechniciansLoading] = useState(false);
  // Preselecciona al técnico que hizo la inspección de sitio (suele ser quien entrega).
  const [selectedActTechId, setSelectedActTechId] = useState(
    () => (purchase?.extra?.inspection_assigned_technician_id != null ? String(purchase.extra.inspection_assigned_technician_id) : ''),
  );

  // Solo la jefatura técnica asigna al técnico; para otros roles el endpoint responde 403.
  const canAssignActTechnician = isChiefTechnical(userRoles);
  useEffect(() => {
    if (!purchase?.id || !canAssignActTechnician) return undefined;
    let cancelled = false;
    setActTechniciansLoading(true);
    getPrivatePurchaseTechnicianSchedule(new Date().toISOString().slice(0, 10))
      .then((data) => {
        if (cancelled) return;
        const list = Array.isArray(data?.technicians) ? data.technicians : [];
        setActTechnicians(list.filter((t) => ['tecnico', 'ing_servicio'].includes(String(t.role || '').toLowerCase())));
      })
      .catch(() => { if (!cancelled) setActTechnicians([]); })
      .finally(() => { if (!cancelled) setActTechniciansLoading(false); });
    return () => { cancelled = true; };
  }, [purchase?.id, canAssignActTechnician]);

  const run = async (setBusy, fn, fallback) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await refresh?.();
    } catch (err) {
      setError(err?.response?.data?.message || err?.message || fallback);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveDispatchDetails = () => run(setLoading, async () => {
    const body = {
      items: Array.isArray(purchase?.dispatch_items_json) ? purchase.dispatch_items_json : [],
      notes: dispatchNotes,
      dispatched_at: dispatchDate || null,
      observations: dispatchObservations,
    };
    if (isPrivate) await updatePrivatePurchaseDispatchDetails(purchase.id, body);
    else await runPublicDeliveryActStep(purchase.id, 'draft', body);
  }, 'No se pudo generar el borrador F.ST-10');

  const handleAssignActTechnician = () => {
    if (!deliveryActAssignedName.trim() || !deliveryActAssignedEmail.trim()) return undefined;
    return run(setLoading, async () => {
      const body = { assigned_to_name: deliveryActAssignedName.trim(), assigned_to_email: deliveryActAssignedEmail.trim() };
      if (isPrivate) await assignPrivatePurchaseDeliveryActTechnician(purchase.id, body);
      else await runPublicDeliveryActStep(purchase.id, 'assign', body);
    }, 'No se pudo asignar el técnico');
  };

  const uploadAct = (file, privateCall, publicStep, clear, fallback) => {
    if (!file) return undefined;
    return run(setGuideLoading, async () => {
      const body = { act_base64: await fileToBase64Payload(file), file_name: file.name, mime_type: file.type || 'application/pdf' };
      if (isPrivate) await privateCall(purchase.id, body);
      else await runPublicDeliveryActStep(purchase.id, publicStep, body);
      clear(null);
    }, fallback);
  };
  const handleUploadLogisticsSignedAct = () =>
    uploadAct(logisticsSignedActFile, uploadPrivatePurchaseDeliveryAct, 'logistics-signed', setLogisticsSignedActFile, 'No se pudo subir el acta firmada por logística');
  const handleUploadFinalAct = () =>
    uploadAct(finalActFile, finalizePrivatePurchaseDeliveryAct, 'final', setFinalActFile, 'No se pudo subir el F.ST-10 final');

  const roleStepStatus = (done, active, ownerRoles) => {
    if (done) return 'completed';
    const isMyStep = Array.isArray(ownerRoles) && userRoles.some((r) => ownerRoles.includes(r));
    if (isMyStep) return active ? 'active' : 'pending';
    return active ? 'waiting' : 'pending';
  };

  // Cada paso se marca hecho por el dato que escribe su acción (igual en privada y pública).
  const status = purchase?.status || '';
  const hasDraft = Boolean(purchase?.delivery_act_draft_document_id);
  const step6Done = hasDraft || Boolean(purchase?.dispatch_items_json?.length || purchase?.dispatch_notes);
  const step6Active = DISPATCH_STAGES.includes(status) && !step6Done;
  const step9Done = Boolean(purchase?.delivery_act_assigned_to_email);
  const step9Active = hasDraft && !step9Done;
  const hasLogisticsSignedAct = Boolean(purchase?.delivery_act_logistics_signed_document_id);
  const step10Done = hasLogisticsSignedAct;
  const step10Active = step9Done && !step10Done;
  const hasFinalAct = Boolean(purchase?.delivery_act_document_id);
  const step11Done = hasFinalAct;
  const step11Active = step10Done && !step11Done;

  // Requisitos del cierre que el backend exige antes del acta final.
  const blockedReasons = Array.isArray(purchase?.installation_blocked_reasons) ? purchase.installation_blocked_reasons : [];
  const finalActPrereqs = [
    blockedReasons.includes('FST14_PENDING') && 'F.ST-14 fase 1 (recepción visual)',
    blockedReasons.includes('FST14_NOT_APPROVED') && 'F.ST-14 fase 1 conforme',
    blockedReasons.includes('VERIFICATION_DECISION_PENDING') && 'Decisión F.ST-09 de la jefatura técnica',
    blockedReasons.includes('VERIFICATION_PENDING') && 'Verificación F.ST-09 aprobada',
  ].filter(Boolean);

  // Logística registra el despacho y genera el borrador editable.
  const renderFst10DraftStep = (stepNumber) => (
    <WorkflowStep
      stepNumber={stepNumber}
      title={purchase?.delivery_act_draft_document_id ? 'Borrador F.ST-10 generado' : 'Registrar datos de despacho y generar borrador F.ST-10'}
      actor="Logística"
      status={roleStepStatus(step6Done, step6Active, LOGISTICS_ROLES)}
    >
      <RoleGatedAction allowedRoles={LOGISTICS_ROLES} userRoles={userRoles}>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3">
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-ink-slate">Fecha de despacho</span>
            <input type="date" value={dispatchDate} onChange={(event) => setDispatchDate(event.target.value)} className="min-h-10 rounded-xl border border-slate-200 px-3 text-sm" />
          </label>
          <textarea value={dispatchObservations} onChange={(event) => setDispatchObservations(event.target.value)} placeholder="Observaciones del acta (una por linea)" className="min-h-10 rounded-xl border border-slate-200 px-3 py-2 text-sm" />
        </div>
        <textarea value={dispatchNotes} onChange={(event) => setDispatchNotes(event.target.value)} placeholder="Notas de despacho" className="w-full min-h-10 rounded-xl border border-slate-200 px-3 py-2 text-sm mb-3" />
        <button
          type="button"
          onClick={handleSaveDispatchDetails}
          disabled={loading}
          className="w-full min-h-11 px-4 py-3 bg-action-blue text-white rounded-xl font-medium transition-colors duration-150 disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.97]"
        >
          {loading ? <span className="inline-flex items-center gap-2"><FiLoader className="animate-spin" size={16} />Generando...</span> : 'Registrar datos de despacho y generar borrador F.ST-10'}
        </button>
      </RoleGatedAction>
    </WorkflowStep>
  );

  const renderFst10SigningSteps = (firstStep) => (
    <>
      {/* Paso 9: Jefe Técnico asigna técnico para el acta */}
      <WorkflowStep
        stepNumber={firstStep}
        title="Asignar técnico para acta"
        actor="Jefe Técnico"
        status={roleStepStatus(step9Done, step9Active, PURCHASE_ROLE_GROUPS.jefe_tecnico)}
      >
        <RoleGatedAction allowedRoles={PURCHASE_ROLE_GROUPS.jefe_tecnico} userRoles={userRoles}>
          {actTechniciansLoading ? (
            <div className="flex items-center gap-2 py-4 text-sm text-warm-ash">
              <FiLoader className="animate-spin" size={14} />
              Cargando técnicos…
            </div>
          ) : actTechnicians.length === 0 ? (
            <p className="text-xs text-warm-ash py-2">Sin técnicos disponibles.</p>
          ) : (
            <div className="space-y-1.5 mb-3 max-h-64 overflow-y-auto pr-0.5">
              {actTechnicians.map((tech) => {
                const isSelected = String(tech.id) === String(selectedActTechId);
                return (
                  <button
                    key={tech.id}
                    type="button"
                    onClick={() => {
                      setSelectedActTechId(String(tech.id));
                      setDeliveryActAssignedName(tech.fullname || tech.name || '');
                      setDeliveryActAssignedEmail(tech.email || '');
                    }}
                    className={[
                      'w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl border transition-all duration-100 text-left',
                      isSelected
                        ? 'border-action-blue bg-action-blue/5 shadow-[0_0_0_2px_rgba(59,130,246,0.12)]'
                        : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50',
                    ].join(' ')}
                  >
                    <div className={[
                      'w-8 h-8 rounded-full flex items-center justify-center shrink-0 text-xs font-bold',
                      isSelected ? 'bg-action-blue text-white' : 'bg-slate-100 text-slate-600',
                    ].join(' ')}>
                      {isSelected ? <FiCheck size={13} /> : (tech.fullname || tech.name || '?')[0].toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className={`text-sm font-medium truncate leading-tight ${isSelected ? 'text-action-blue' : 'text-ink-slate'}`}>
                        {tech.fullname || tech.name || tech.email}
                      </p>
                      <p className="text-[10px] text-warm-ash truncate">{tech.email}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
          <button
            type="button"
            onClick={handleAssignActTechnician}
            disabled={loading || !deliveryActAssignedName.trim() || !deliveryActAssignedEmail.trim()}
            className="w-full min-h-11 px-4 py-3 bg-action-blue text-white rounded-xl font-medium transition-colors duration-150 disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.97]"
          >
            {loading ? <span className="inline-flex items-center gap-2"><FiLoader className="animate-spin" size={16} />Asignando...</span> : 'Asignar técnico para el acta'}
          </button>
        </RoleGatedAction>
      </WorkflowStep>

      {/* Paso 10: Logística sube acta firmada (CP-05: solo jefe_logistica + managers, no logistica base) */}
      <WorkflowStep
        stepNumber={firstStep + 1}
        title="Subir acta firmada por logística"
        actor="Jefe Logística"
        status={roleStepStatus(step10Done, step10Active, ['jefe_logistica', ...PURCHASE_ROLE_GROUPS.acp_comercial, ...PURCHASE_ROLE_GROUPS.gerencia, ...PURCHASE_ROLE_GROUPS.jefe_comercial])}
      >
        <RoleGatedAction
          allowedRoles={['jefe_logistica', ...PURCHASE_ROLE_GROUPS.acp_comercial, ...PURCHASE_ROLE_GROUPS.gerencia, ...PURCHASE_ROLE_GROUPS.jefe_comercial]}
          userRoles={userRoles}
        >
          {purchase?.delivery_act_draft_document_id && (
            <div className="mb-3 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2.5">
              <a
                href={`https://drive.google.com/document/d/${purchase.delivery_act_draft_document_id}/edit`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-action-blue hover:underline"
              >
                <FiDownload size={13} />
                Abrir borrador F.ST-10
              </a>
              <p className="mt-1 text-xs text-blue-800">Complete y firme el acta con logística, técnico y cliente.</p>
            </div>
          )}
          <FileUploadZone
            id="logistics-signed-act-file"
            accept=".pdf,.jpg,.jpeg,.png"
            label="Subir acta logística"
            description="PDF o imagen"
            file={logisticsSignedActFile}
            onFileChange={setLogisticsSignedActFile}
            onUpload={handleUploadLogisticsSignedAct}
            uploading={guideLoading && !!logisticsSignedActFile}
            disabled={!step9Done}
            uploadedLink={purchase?.delivery_act_logistics_signed_document_id ? `https://drive.google.com/file/d/${purchase.delivery_act_logistics_signed_document_id}/view` : null}
            uploadedLabel="Acta firmada por logística"
            errorMessage={!hasLogisticsSignedAct && !step9Done ? 'Disponible cuando el técnico ha sido asignado al acta.' : undefined}
          />
        </RoleGatedAction>
      </WorkflowStep>

      {/* Paso 11: Técnico sube acta final. Bug: usaba PURCHASE_ROLE_GROUPS.tecnico
          (incluye jefe_tecnico/jefe_servicio/etc), pero el backend
          (uploadDeliveryActFinalSigned) solo acepta tecnico/ing_servicio --
          jefe_tecnico veia el boton habilitado y el backend lo rechazaba con 403. */}
      <WorkflowStep
        stepNumber={firstStep + 2}
        title="Subir F.ST-10 final firmado"
        actor="Técnico"
        status={roleStepStatus(step11Done, step11Active, ['tecnico', 'ing_servicio', 'jefe_servicio'])}
      >
        {(purchase?.delivery_act_assigned_to_name || purchase?.delivery_act_assigned_to_email) && (
          <div className="mb-3 flex items-center gap-2.5 rounded-xl border border-action-blue/20 bg-action-blue/5 px-3 py-2.5">
            <div className="w-8 h-8 rounded-full bg-action-blue text-white flex items-center justify-center shrink-0 text-xs font-bold">
              {(purchase.delivery_act_assigned_to_name || purchase.delivery_act_assigned_to_email)[0].toUpperCase()}
            </div>
            <div className="min-w-0">
              <p className="text-xs text-warm-ash">Técnico asignado — solo esta persona puede subir el acta final</p>
              <p className="text-sm font-medium text-ink-slate truncate">
                {purchase.delivery_act_assigned_to_name || purchase.delivery_act_assigned_to_email}
              </p>
              {purchase.delivery_act_assigned_to_name && purchase.delivery_act_assigned_to_email && (
                <p className="text-[11px] text-warm-ash truncate">{purchase.delivery_act_assigned_to_email}</p>
              )}
            </div>
          </div>
        )}
        {finalActPrereqs.length > 0 && !hasFinalAct && (
          <div className="mb-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            <FiAlertTriangle size={13} className="mt-0.5 shrink-0" />
            <span>Antes del acta final falta: {finalActPrereqs.join(' · ')}.</span>
          </div>
        )}
        <RoleGatedAction allowedRoles={['tecnico', 'ing_servicio', 'jefe_servicio']} userRoles={userRoles}>
          <FileUploadZone
            id="final-act-file"
            accept=".pdf,.jpg,.jpeg,.png"
            label="Subir F.ST-10 final firmado"
            description="PDF o imagen"
            file={finalActFile}
            onFileChange={setFinalActFile}
            onUpload={handleUploadFinalAct}
            uploading={guideLoading && !!finalActFile}
            disabled={!step10Done}
            uploadedLink={purchase?.delivery_act_document_id ? `https://drive.google.com/file/d/${purchase.delivery_act_document_id}/view` : null}
            uploadedLabel="Acta final de entrega"
            errorMessage={!hasFinalAct && !step10Done ? 'Disponible cuando el acta de logística ya fue firmada y cargada.' : undefined}
          />
          {hasFinalAct && (
            <div className="mt-3 flex items-center gap-2 rounded-xl border border-green-200 bg-green-50 px-3 py-2.5 text-sm font-semibold text-operative-green">
              <FiCheck size={14} /> F.ST-10 firmado — habilita cierre de F.ST-14
            </div>
          )}
        </RoleGatedAction>
      </WorkflowStep>
    </>
  );

  return (
    <>
      {error ? <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-800">{error}</div> : null}
      {renderFst10DraftStep(firstStep)}
      {renderFst10SigningSteps(firstStep + 1)}
    </>
  );
};

export default Fst10ActaSteps;
