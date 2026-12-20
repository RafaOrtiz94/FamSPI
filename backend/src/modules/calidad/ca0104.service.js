const repo = require("./ca0104.repository");
const stateMachine = require("./ca0104StateMachine.service");
const logger = require("../../config/logger");

/**
 * Service Core - CA-01-04 (Control de Plagas)
 * -------------------------------------------
 * Orquesta repo + state machine y deja trazabilidad GXP.
 */

const buildSnapshot = (record, flowName) => {
  const current = {
    ...record,
    status: stateMachine.normalizeStatus(record?.status || stateMachine.INITIAL_STATUS),
  };

  return {
    flowName: stateMachine.normalizeFlowName(flowName),
    id: current.id || null,
    status: current.status,
    isTerminal: stateMachine.TERMINAL_STATUS.has(current.status),
    record: current,
  };
};

// El estado actual se lee de la base (no del navegador) y se actualiza la tabla del flujo.
const transitionRecord = async (recordId, { flowName, toStatus, qaNotes, userId }) => {
  const normalizedFlow = stateMachine.normalizeFlowName(flowName);
  const record = await repo.getRecordByFlow(normalizedFlow, recordId);
  if (!record) {
    const error = new Error("El registro no existe o fue eliminado.");
    error.status = 404;
    error.code = "CA0104_RECORD_NOT_FOUND";
    throw error;
  }
  const current = buildSnapshot(record, normalizedFlow).record;
  stateMachine.assertTransition({ flowName: normalizedFlow, fromStatus: current.status, toStatus });
  const updated = await repo.updateStatusByFlow(normalizedFlow, current.id, { status: toStatus, qaNotes });
  logger.info({ flowName: normalizedFlow, recordId: current.id, fromStatus: current.status, toStatus, userId }, "CA-01-04: transicion aplicada.");
  return updated;
};

const registerTrapsMap = async (payload) => {
  const created = await repo.createTrapsMap(payload);
  logger.info({ trapsMapId: created.id, trapCode: created.trap_code }, "CA-01-04: trap map creado.");
  return created;
};

const registerInspection = async (payload) => {
  const inspection = await repo.createInspection(payload);
  logger.info({ inspectionId: inspection.id, trapsMapId: inspection.traps_map_id }, "CA-01-04: inspeccion creada.");
  return inspection;
};

const registerVendorApi = async (payload) => {
  const vendorApi = await repo.createVendorApi(payload);
  logger.info({ vendorApiId: vendorApi.id, vendorName: vendorApi.vendor_name }, "CA-01-04: vendor api creado.");
  return vendorApi;
};

const registerToxicity = async (payload) => {
  const toxicity = await repo.createToxicity(payload);
  logger.info({ toxicityId: toxicity.id, chemicalName: toxicity.chemical_name }, "CA-01-04: toxicidad creada.");
  return toxicity;
};

module.exports = {
  buildSnapshot,
  transitionRecord,
  registerTrapsMap,
  registerInspection,
  registerVendorApi,
  registerToxicity,
  listTrapsMaps: repo.listTrapsMaps,
  listInspections: repo.listInspections,
  listVendorApis: repo.listVendorApis,
  listToxicity: repo.listToxicity,
  softDeleteTrapsMap: repo.softDeleteTrapsMap,
  softDeleteInspection: repo.softDeleteInspection,
  softDeleteVendorApi: repo.softDeleteVendorApi,
  softDeleteToxicity: repo.softDeleteToxicity,
};
