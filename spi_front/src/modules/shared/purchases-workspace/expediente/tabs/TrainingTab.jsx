import React, { useMemo, useState } from 'react';
import { FiInfo } from 'react-icons/fi';
import { StageHeader } from '../components/StageKit';
import TrainingWorkflowWorkspace from '../../../../servicio/components/TrainingWorkflowWorkspace';
import { PURCHASE_ROLE_GROUPS } from '../../purchaseRoleGroups';

// Quienes ejecutan el entrenamiento (mismo criterio que las rutas /servicio/entrenamiento del backend).
const TRAINING_ROLES = [...PURCHASE_ROLE_GROUPS.tecnico, ...PURCHASE_ROLE_GROUPS.jefe_tecnico, 'gerencia', 'gerencia_general'];

const equipmentNames = (purchase) =>
  (Array.isArray(purchase?.equipment) ? purchase.equipment : [])
    .map((item) => item?.equipment_name || item?.name || item?.label || item?.sku)
    .filter(Boolean)
    .join(', ');

/**
 * Entrenamiento ST-01-01 del expediente: coordinación (F.ST-04), asistencia (F.ST-05), evaluaciones
 * (F.ST-06/08), conformidad (F.ST-12) y certificado, vinculados a esta compra y llenados aquí mismo.
 */
const TrainingTab = ({ purchase, type, userRoles = [] }) => {
  const [workflow, setWorkflow] = useState(null);
  const isPrivate = type === 'private' || purchase?.purchase_type === 'private';
  const canExecute = userRoles.some((role) => TRAINING_ROLES.includes(role));

  const workflowContext = useMemo(() => ({
    source_type: isPrivate ? 'private_purchase' : 'public_purchase',
    source_id: String(purchase?.id || ''),
  }), [isPrivate, purchase?.id]);

  // Datos del expediente para precargar el F.ST-04 (se pueden corregir en el formulario).
  const prefill = useMemo(() => {
    const snapshot = purchase?.client_snapshot || {};
    return {
      ORDNumero: purchase?.delivery_act_number || '',
      ORDCliente: purchase?.client_name || snapshot.commercial_name || snapshot.name || '',
      ORDEquipo: equipmentNames(purchase),
      ORDSerie: purchase?.extra?.serial_number || '',
    };
  }, [purchase]);

  const event = workflow?.event || {};
  const badge = event.stage === 'completed' || event.certificate_status === 'delivered'
    ? 'completado'
    : 'pendiente';

  if (!purchase?.id) return null;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <StageHeader stage="entrenamiento" title="Entrenamiento" subtitle="Coordinación, asistencia, evaluación, conformidad y certificado." status={badge} />

      <div className="space-y-4 min-w-0">
        {!canExecute && (
          <div className="flex items-start gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">
            <FiInfo size={15} className="mt-0.5 shrink-0" />
            <span>El entrenamiento lo registra el equipo de Servicio (especialista de aplicaciones o técnico). Aquí puedes ver su avance.</span>
          </div>
        )}
        <TrainingWorkflowWorkspace
          key={purchase.id}
          workflowContext={workflowContext}
          prefill={prefill}
          onWorkflowChange={setWorkflow}
        />
      </div>
    </div>
  );
};

export default TrainingTab;
