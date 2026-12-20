// Status de disponibilidad ACP de una compra privada.
// En el comodato con Business Case la disponibilidad corre en paralelo a la oferta: el backend
// la expone en availability_stage sin mover el status. Se traduce al status de disponibilidad
// equivalente para que los pasos de la UI sigan comparando contra 'acp_availability_*'.
const STATUS_BY_STAGE = {
  requested: 'acp_availability_requested',
  cu_pending: 'acp_availability_cu_pending',
  import_pending: 'acp_availability_import_pending',
  confirmed: 'acp_availability_confirmed',
  rejected: 'acp_availability_rejected',
};

export const getAvailabilityStatus = (purchase) => {
  if (purchase?.availability_parallel) return STATUS_BY_STAGE[purchase?.availability_stage] || null;
  // Venta/alquiler: tras enviar la oferta el status avanza, pero la disponibilidad sigue
  // confirmada hasta el contrato (backend availability_stage = 'confirmed'): la proforma se
  // puede seguir gestionando en ese tramo.
  if (purchase?.availability_stage === 'confirmed' && !String(purchase?.status || '').startsWith('acp_availability_')) {
    return STATUS_BY_STAGE.confirmed;
  }
  return purchase?.status || null;
};
