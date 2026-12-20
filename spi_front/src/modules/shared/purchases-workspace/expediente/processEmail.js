// Correos al proveedor desde el chat del proceso (ProcessNotesFab).
// El chat del BC y el del expediente son el mismo hilo; se abre con el correo ya redactado y,
// al enviarlo con su `purpose`, el backend avanza el paso (disponibilidad, proforma, reserva).

export const openProcessEmail = ({ entityType, entityId, purpose, to = '', cc = '', subject = '', body = '' }) => {
  window.dispatchEvent(new CustomEvent('process-notes:compose-email', {
    detail: { entityType, entityId, purpose, to, cc, subject, body },
  }));
};

const equipmentLabel = (item) => item?.name || item?.label || item?.equipment_name || item?.sku || 'Equipo';

export const equipmentNames = (items = []) => items.map(equipmentLabel).join(', ');

export const providerEmailBody = (intro, items = [], closing = 'Quedamos atentos a su respuesta.') => [
  'Estimados,',
  '',
  'Reciban un cordial saludo.',
  intro,
  ...items.map((item) => `- ${equipmentLabel(item)}${Number(item?.quantity) > 1 ? ` x${item.quantity}` : ''}`),
  '',
  closing,
].join('\n');
