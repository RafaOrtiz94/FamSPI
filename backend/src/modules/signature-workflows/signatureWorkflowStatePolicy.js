/**
 * Resuelve el estado agregado de un workflow de firma paralela.
 * Un rechazo individual no bloquea a los demas firmantes. El workflow se cierra
 * (completed) cuando todos los obligatorios respondieron: firmado o rechazado.
 * La hoja de validacion muestra cada rechazo con su motivo.
 */
function resolveParallelWorkflowState(signers = []) {
  const requiredSigners = signers.filter((signer) => signer?.is_required !== false);
  const statusOf = (signer) => String(signer?.status || "").toLowerCase();
  const unsignedRequired = requiredSigners.filter((signer) => statusOf(signer) !== "signed");
  const pendingRequired = unsignedRequired.filter((signer) => statusOf(signer) !== "rejected");

  return {
    status: pendingRequired.length ? "partially_signed" : "completed",
    canComplete: pendingRequired.length === 0,
    unsignedRequiredIds: unsignedRequired.map((signer) => Number(signer.id)).filter(Number.isFinite),
    hasRequiredRejection: unsignedRequired.length > pendingRequired.length,
  };
}

module.exports = { resolveParallelWorkflowState };
