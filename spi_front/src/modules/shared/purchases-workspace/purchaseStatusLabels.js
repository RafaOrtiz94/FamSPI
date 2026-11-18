// Etiquetas legibles de los estados de compra (privada y publica) para no mostrar el codigo crudo.
const STATUS_LABELS = {
  pending_backoffice: 'Pendiente de backoffice',
  offer_sent: 'Oferta enviada',
  pending_manager_signature: 'Pendiente de firma de gerencia',
  pending_client_signature: 'Pendiente de firma del cliente',
  offer_signed: 'Oferta firmada',
  offer_rejected_by_commercial: 'Oferta rechazada por comercial',
  price_improvement_requested: 'Mejora de precio solicitada',
  client_registration_requested: 'Registro de cliente solicitado',
  client_registered: 'Cliente registrado',
  inspection_requested: 'Inspección solicitada',
  sent_to_acp: 'Enviado a ACP',
  acp_availability_requested: 'Disponibilidad solicitada al ACP',
  acp_availability_cu_pending: 'Disponibilidad CU por confirmar',
  acp_availability_import_pending: 'Importación por confirmar',
  acp_availability_confirmed: 'Disponibilidad confirmada',
  acp_availability_rejected: 'Disponibilidad rechazada',
  pending_contract_client_signature: 'Contrato pendiente de firma del cliente',
  pending_contract_approval: 'Contrato pendiente de aprobación de gerencia',
  contract_available: 'Contrato firmado',
  contract_rejected: 'Contrato rechazado',
  delivery_dates_requested: 'Fechas de entrega solicitadas',
  delivery_dates_submitted: 'Fechas de entrega definidas',
  waiting_dispatch: 'En espera de despacho',
  dispatch_ready: 'Listo para despacho',
  delivery_act_draft_ready: 'Acta en borrador',
  delivery_act_tech_assigned: 'Técnico asignado al acta',
  delivery_act_logistics_signed: 'Acta firmada por logística',
  delivery_act_generated: 'Acta final firmada',
  delivered_signed: 'Entregado y firmado',
  rejected: 'Rechazado',
  business_case_in_progress: 'Business Case en progreso',
  business_case_under_review: 'Business Case en revisión',
  business_case_feasibility_approved: 'Factibilidad aprobada',
  business_case_rejected: 'Business Case rechazado',
};

export const getPurchaseStatusLabel = (status) => {
  if (!status) return 'Sin estado';
  const key = String(status).trim().toLowerCase();
  if (STATUS_LABELS[key]) return STATUS_LABELS[key];
  const text = key.replace(/_/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
};
