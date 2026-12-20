const { v4: uuidv4 } = require("uuid");

const db = require("../../config/db");
const logger = require("../../config/logger");
const { resolveDispatchVersion } = require("./consumableVersions.service");
const notificationManager = require("../notifications/notificationManager");
const erpCredit = require("../../services/erpCredit.service");
const { uploadBase64File, ensureFolder } = require("../../utils/drive");
const XLSX = require("xlsx");

const DEFAULT_SECTIONS = [
  { area_code: "inmunologia", label: "Inmunologia", sort_order: 10 },
  { area_code: "quimica", label: "Quimica", sort_order: 20 },
  { area_code: "quimica_sanguinea", label: "Quimica sanguinea", sort_order: 30 },
  { area_code: "otros", label: "Otros", sort_order: 40 },
];

const FILE_EDIT_ROLES = new Set([
  "comercial",
  "asesor_comercial",
  "analista_comercial",
  "backoffice",
  "acp_comercial",
]);

// jefe_comercial con clientes propios: puede pedir en los expedientes que creo o donde es el asesor.
const isOwnFileOf = (user, file) => {
  const uid = Number(user?.id);
  return Number.isInteger(uid) && uid > 0
    && (Number(file?.created_by) === uid || Number(file?.metadata?.standalone?.advisor_user_id) === uid);
};
const canOrderOnFile = (user, file) =>
  hasAnyRole(user, FILE_EDIT_ROLES) || (hasAnyRole(user, new Set(["jefe_comercial"])) && isOwnFileOf(user, file));

// Decision de negocio (2026-11-25): pedidos = comercial; egreso + factura = backoffice_comercial
// (con inventario del ERP recien cargado); despacho fisico = jefe_logistica;
// administracion (excedentes y cancelaciones) = operaciones.
const ORDER_REVIEW_ROLES = new Set(["jefe_operaciones"]);
const EGRESO_ROLES = new Set(["backoffice_comercial"]);
const DISPATCH_ROLES = new Set(["jefe_logistica"]);
const BILLING_ROLES = ["backoffice_comercial"];
const SHIP_NOTIFY_ROLES = ["jefe_logistica", "logistica"];
const LIFECYCLE_ROLES = new Set(["jefe_operaciones"]);
const STANDALONE_ADVISOR_ROLES = new Set([
  "comercial",
  "asesor_comercial",
  "analista_comercial",
  "backoffice",
  "backoffice_comercial",
  "acp_comercial",
  "jefe_comercial",
]);
// ponytail: solo 'comercial' inicia el flujo de Control de Consumibles (decision de negocio,
// no ampliar a otros roles de venta sin pedirlo explicitamente).
const STANDALONE_CREATE_ROLES = new Set(["comercial"]);
const OWN_FILES_ONLY_ROLES = new Set(["comercial", "asesor_comercial"]);
// Solo el rol principal: el scope/area "comercial" lo comparten backoffice_comercial y acp_comercial,
// que no son asesores y deben ver todos los expedientes.
const isOwnFilesOnly = (user) => OWN_FILES_ONLY_ROLES.has(String(user?.role || "").toLowerCase());

// Documentos previos: el proceso ya ocurrio fuera del sistema (oferta, contrato, inspeccion,
// entrega ya realizadas). Aqui solo se sube evidencia, no se repiten los pasos del flujo de
// compras privadas/publicas.
const STANDALONE_REQUIRED_DOC_TYPES = [
  "signed_offer",
  "contract_client_signed",
  "site_inspection_fst07",
  "delivery_act_fst10",
];
const STANDALONE_OPTIONAL_DOC_TYPES = ["visual_reception_fst14"];
const STANDALONE_DOC_LABELS = {
  signed_offer: "Oferta firmada por el cliente",
  contract_client_signed: "Contrato firmado por el cliente",
  site_inspection_fst07: "Inspeccion de ambiente (F.ST-07)",
  delivery_act_fst10: "Acta de entrega (F.ST-10)",
  visual_reception_fst14: "Evidencia de recepcion visual (F.ST-14)",
};
const STANDALONE_DOC_TYPES = new Set([...STANDALONE_REQUIRED_DOC_TYPES, ...STANDALONE_OPTIONAL_DOC_TYPES]);
const STANDALONE_SECTION_MAP = {
  chemistry: { area_code: "quimica", label: "Quimica", sort_order: 10 },
  immunology: { area_code: "inmunologia", label: "Inmunologia", sort_order: 20 },
  hematology: { area_code: "hematologia", label: "Hematologia", sort_order: 30 },
  bgm: { area_code: "gasometria", label: "Gasometria", sort_order: 40 },
  default: { area_code: "otros", label: "Otros", sort_order: 90 },
};

// Lugar unico de gestion: Control de Consumibles, con el expediente abierto.
function buildWorkspacePath(file) {
  const tab = file?.status === "draft" ? "drafts" : "files";
  return file?.id
    ? `/dashboard/purchases/workspace/consumibles?tab=${tab}&file=${file.id}`
    : "/dashboard/purchases/workspace/consumibles";
}

function buildError(message, { status = 400, code = "CONSUMABLE_FILES_ERROR", details = null } = {}) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  if (details) error.details = details;
  return error;
}

function normalizeText(value, fallback = null) {
  if (value === undefined || value === null) return fallback;
  const text = String(value).trim();
  return text || fallback;
}

function normalizeNumeric(value, fieldName, { min = 0, allowZero = true } = {}) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw buildError(`${fieldName} invalido`, {
      code: "INVALID_NUMERIC_VALUE",
      details: { field: fieldName },
    });
  }
  if (allowZero ? parsed < min : parsed <= min) {
    throw buildError(`${fieldName} fuera de rango`, {
      code: "INVALID_NUMERIC_RANGE",
      details: { field: fieldName, min },
    });
  }
  return Number(parsed.toFixed(3));
}

function normalizeItemType(value) {
  const normalized = String(value || "").trim().toLowerCase();
  if (["reactivo", "control", "calibrador", "consumible", "material", "otro"].includes(normalized)) {
    return normalized;
  }
  return "otro";
}

function normalizeBoolean(value, fallback = false) {
  if (value === undefined || value === null || value === "") return fallback;
  if (typeof value === "boolean") return value;
  const normalized = String(value).trim().toLowerCase();
  return ["1", "true", "si", "yes", "on"].includes(normalized);
}

function normalizeRoleTokens(user) {
  const raw = [
    ...(Array.isArray(user?.roles) ? user.roles : [user?.roles]),
    ...(Array.isArray(user?.role) ? user.role : [user?.role]),
    // Roles extra sobre el principal (migracion 276), ej. backoffice_comercial a un financiero.
    // El scope NO cuenta: "comercial" lo comparten jefe_comercial, backoffice_comercial y acp_comercial,
    // y daba permisos de asesor a quien no lo es (revision 2026-11-25).
    ...(Array.isArray(user?.extra_roles) ? user.extra_roles : []),
  ];
  return raw
    .flatMap((item) => String(item || "").split(/[,\s]+/))
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

function hasAnyRole(user, allowedRoles) {
  const roles = normalizeRoleTokens(user);
  if (roles.some((role) => role === "admin" || role === "administrador")) return true;
  return roles.some((role) => allowedRoles.has(role));
}

async function queryWithClient(client, sql, params = []) {
  if (client) return client.query(sql, params);
  return db.query(sql, params);
}

async function listUsersByRoles(roles, client = null) {
  const normalizedRoles = Array.isArray(roles)
    ? roles.map((role) => String(role || "").trim().toLowerCase()).filter(Boolean)
    : [];
  if (!normalizedRoles.length) return [];
  const { rows } = await queryWithClient(
    client,
    `SELECT id, role, email, fullname AS full_name
       FROM public.users
      WHERE active = true
        AND (lower(role) = ANY($1::text[]) OR COALESCE(extra_roles, '{}'::text[]) && $1::text[])`,
    [normalizedRoles],
  );
  return rows;
}

function mapStandaloneSection(category) {
  const normalized = String(category || "").trim().toLowerCase();
  return STANDALONE_SECTION_MAP[normalized] || STANDALONE_SECTION_MAP.default;
}

// ponytail: la lista de clientes real (sincronizada desde Odoo) vive en public.client_requests
// (65 filas), no en public.clients (0 filas, tabla legacy). listAccessibleClients en
// clients.service.js ya lee de client_requests — este modulo debe hacer lo mismo. Ver
// [[feedback_client_requests_vs_clients]] si se agrega esa memoria.
async function getClientSnapshot(clientId, client = null) {
  const normalizedClientId = Number(clientId);
  if (!Number.isInteger(normalizedClientId)) {
    throw buildError("client_id invalido", {
      code: "INVALID_CLIENT_ID",
    });
  }
  const { rows } = await queryWithClient(
    client,
    `SELECT id, commercial_name, ruc_cedula, establishment_city, establishment_province
       FROM public.client_requests
      WHERE id = $1
      LIMIT 1`,
    [normalizedClientId],
  );
  if (!rows.length) {
    throw buildError("Cliente no encontrado", {
      status: 404,
      code: "CLIENT_NOT_FOUND",
    });
  }
  const row = rows[0];
  return {
    id: Number(row.id),
    name: normalizeText(row.commercial_name) || `Cliente #${row.id}`,
    legal_name: normalizeText(row.commercial_name),
    commercial_name: normalizeText(row.commercial_name),
    ruc: normalizeText(row.ruc_cedula),
    city: normalizeText(row.establishment_city),
    province: normalizeText(row.establishment_province),
  };
}

async function getAdvisorSnapshot(userId, client = null) {
  const normalizedUserId = Number(userId);
  if (!Number.isInteger(normalizedUserId)) {
    throw buildError("advisor_user_id invalido", {
      code: "INVALID_ADVISOR_USER_ID",
    });
  }
  const { rows } = await queryWithClient(
    client,
    `SELECT id, email, fullname, role, active
       FROM public.users
      WHERE id = $1
      LIMIT 1`,
    [normalizedUserId],
  );
  if (!rows.length) {
    throw buildError("Asesor no encontrado", {
      status: 404,
      code: "ADVISOR_NOT_FOUND",
    });
  }
  const row = rows[0];
  if (!normalizeBoolean(row.active, true)) {
    throw buildError("El asesor seleccionado no se encuentra activo", {
      status: 409,
      code: "ADVISOR_INACTIVE",
    });
  }
  const role = String(row.role || "").trim().toLowerCase();
  if (!STANDALONE_ADVISOR_ROLES.has(role)) {
    throw buildError("El usuario seleccionado no tiene un rol valido como asesor", {
      status: 409,
      code: "ADVISOR_ROLE_INVALID",
    });
  }
  return {
    id: Number(row.id),
    fullname: normalizeText(row.fullname) || normalizeText(row.email) || `Usuario #${row.id}`,
    email: normalizeText(row.email),
    role,
  };
}

async function getEquipmentModelSnapshots(equipmentIds = [], client = null) {
  const normalizedIds = Array.from(new Set(
    (Array.isArray(equipmentIds) ? equipmentIds : [equipmentIds])
      .map((value) => Number(value))
      .filter((value) => Number.isInteger(value) && value > 0),
  ));
  if (!normalizedIds.length) return [];
  const { rows } = await queryWithClient(
    client,
    `SELECT
       em.id,
       em.servicio_equipo_id,
       COALESCE(NULLIF(em.name, ''), NULLIF(em.model, ''), NULLIF(em.description, ''), CONCAT('Equipo #', em.id)) AS label,
       LOWER(COALESCE(em.category, '')) AS category,
       COUNT(DISTINCT ec.consumable_id)::int AS consumable_count
     FROM public.equipment_models em
     LEFT JOIN public.catalog_equipment_consumables ec ON ec.equipment_id = em.servicio_equipo_id
     WHERE em.id = ANY($1::int[])
     GROUP BY em.id, em.servicio_equipo_id, em.name, em.model, em.description, em.category
     ORDER BY label ASC`,
    [normalizedIds],
  );
  if (rows.length !== normalizedIds.length) {
    const foundIds = new Set(rows.map((row) => Number(row.id)));
    const missingId = normalizedIds.find((id) => !foundIds.has(id));
    throw buildError(`Equipo no encontrado: ${missingId}`, {
      status: 404,
      code: "EQUIPMENT_MODEL_NOT_FOUND",
    });
  }
  return rows.map((row) => {
    const area = mapStandaloneSection(row.category);
    return {
      id: Number(row.id),
      servicio_equipo_id: row.servicio_equipo_id !== null ? Number(row.servicio_equipo_id) : null,
      label: row.label,
      category: row.category || "otros",
      area_code: area.area_code,
      area_label: area.label,
      consumable_count: Number(row.consumable_count || 0),
    };
  });
}

async function buildStandaloneEquipmentPreview(equipmentIds = [], client = null) {
  const equipment = await getEquipmentModelSnapshots(equipmentIds, client);
  if (!equipment.length) {
    return { equipment: [], sections: [], summary: { equipment_count: 0, consumable_count: 0 } };
  }
  const { rows } = await queryWithClient(
    client,
    `SELECT
       em.id AS equipment_model_id,
       em.servicio_equipo_id,
       COALESCE(NULLIF(em.name, ''), NULLIF(em.model, ''), NULLIF(em.description, ''), CONCAT('Equipo #', em.id)) AS equipment_label,
       LOWER(COALESCE(em.category, '')) AS category,
       c.id AS consumable_id,
       c.name AS consumable_name,
       c.type AS consumable_type,
       c.supplier_code,
       c.units_per_kit,
       c.unit_price
     FROM public.equipment_models em
     INNER JOIN public.catalog_equipment_consumables ec ON ec.equipment_id = em.servicio_equipo_id
     INNER JOIN public.catalog_consumables c ON c.id = ec.consumable_id
     WHERE em.id = ANY($1::int[])
     ORDER BY equipment_label ASC, c.type ASC, c.name ASC`,
    [equipment.map((item) => item.id)],
  );

  const sectionMap = new Map();
  for (const row of rows) {
    const area = mapStandaloneSection(row.category);
    if (!sectionMap.has(area.area_code)) {
      sectionMap.set(area.area_code, {
        area_code: area.area_code,
        label: area.label,
        sort_order: area.sort_order,
        equipment: new Map(),
        items_by_type: {
          reactivo: [],
          calibrador: [],
          control: [],
          material: [],
          otro: [],
        },
      });
    }
    const section = sectionMap.get(area.area_code);
    const equipmentKey = Number(row.equipment_model_id);
    if (!section.equipment.has(equipmentKey)) {
      section.equipment.set(equipmentKey, {
        id: equipmentKey,
        servicio_equipo_id: row.servicio_equipo_id !== null ? Number(row.servicio_equipo_id) : null,
        label: row.equipment_label,
        category: String(row.category || "").trim().toLowerCase() || "otros",
        consumables_total: 0,
      });
    }
    section.equipment.get(equipmentKey).consumables_total += 1;
    const normalizedType = normalizeItemType(row.consumable_type);
    if (!section.items_by_type[normalizedType]) section.items_by_type[normalizedType] = [];
    section.items_by_type[normalizedType].push({
      id: Number(row.consumable_id),
      name: row.consumable_name,
      type: normalizedType,
      supplier_code: row.supplier_code || null,
      units_per_box: row.units_per_kit !== null ? Number(row.units_per_kit) : null,
      unit_price: row.unit_price !== null ? Number(row.unit_price) : null,
      equipment_model_id: equipmentKey,
      equipment_label: row.equipment_label,
    });
  }

  const sections = Array.from(sectionMap.values())
    .map((section) => {
      const itemsByType = Object.fromEntries(
        Object.entries(section.items_by_type).map(([type, items]) => [type, items]),
      );
      const totalItems = Object.values(itemsByType).reduce((acc, items) => acc + items.length, 0);
      return {
        area_code: section.area_code,
        label: section.label,
        sort_order: section.sort_order,
        equipment: Array.from(section.equipment.values()).sort((left, right) => left.label.localeCompare(right.label, "es")),
        items_by_type: itemsByType,
        total_items: totalItems,
      };
    })
    .sort((left, right) => left.sort_order - right.sort_order);

  return {
    equipment,
    sections,
    summary: {
      equipment_count: equipment.length,
      consumable_count: rows.length,
    },
  };
}

async function buildStandaloneMetadata({
  file,
  processName = null,
  clientId = undefined,
  contractingEntity = undefined,
  sameEntityAsClient = undefined,
  contractObject = undefined,
  advisorUserId = undefined,
  equipmentIds = undefined,
}, client = null) {
  const previousStandalone = file?.metadata?.standalone && typeof file.metadata.standalone === "object"
    ? file.metadata.standalone
    : {};
  const nextClientId = clientId !== undefined
    ? (clientId === null || clientId === "" ? null : Number(clientId))
    : (file?.client_id !== undefined ? file.client_id : null);
  if (nextClientId !== null && nextClientId !== undefined && !Number.isInteger(nextClientId)) {
    throw buildError("client_id invalido", {
      code: "INVALID_CLIENT_ID",
    });
  }
  const sameEntity = sameEntityAsClient !== undefined
    ? normalizeBoolean(sameEntityAsClient)
    : normalizeBoolean(previousStandalone.same_entity_as_client);
  const selectedEquipmentIds = equipmentIds !== undefined
    ? Array.from(new Set((Array.isArray(equipmentIds) ? equipmentIds : [equipmentIds])
      .map((value) => Number(value))
      .filter((value) => Number.isInteger(value) && value > 0)))
    : Array.from(new Set((Array.isArray(previousStandalone.selected_equipment_ids) ? previousStandalone.selected_equipment_ids : [])
      .map((value) => Number(value))
      .filter((value) => Number.isInteger(value) && value > 0)));

  const clientSnapshot = nextClientId ? await getClientSnapshot(nextClientId, client) : null;
  const advisorSnapshot = advisorUserId !== undefined
    ? (advisorUserId ? await getAdvisorSnapshot(advisorUserId, client) : null)
    : (previousStandalone.advisor_user_id ? await getAdvisorSnapshot(previousStandalone.advisor_user_id, client) : null);
  const equipmentSnapshot = selectedEquipmentIds.length
    ? await getEquipmentModelSnapshots(selectedEquipmentIds, client)
    : [];
  const nextContractingEntity = (() => {
    if (sameEntity && clientSnapshot?.name) return clientSnapshot.name;
    const direct = contractingEntity !== undefined
      ? normalizeText(contractingEntity)
      : normalizeText(previousStandalone.contracting_entity);
    return direct || null;
  })();
  if (sameEntity && !clientSnapshot) {
    throw buildError("Debes seleccionar un cliente para marcar que es la misma entidad", {
      code: "STANDALONE_CLIENT_REQUIRED_FOR_SAME_ENTITY",
    });
  }
  return {
    // Desde la migracion 361, consumable_files.client_id referencia a public.client_requests (el cliente real);
    // antes apuntaba a public.clients (legacy, vacia) y la columna quedaba siempre NULL.
    client_id: clientSnapshot?.id || null,
    metadata: {
      ...(file?.metadata && typeof file.metadata === "object" ? file.metadata : {}),
      standalone: {
        process_name_snapshot: normalizeText(processName) || normalizeText(file?.process_name) || null,
        contracting_entity: nextContractingEntity,
        same_entity_as_client: sameEntity,
        client_id: clientSnapshot?.id || null,
        client_name: clientSnapshot?.name || null,
        client_snapshot: clientSnapshot,
        contract_object: contractObject !== undefined
          ? normalizeText(contractObject)
          : normalizeText(previousStandalone.contract_object),
        advisor_user_id: advisorSnapshot?.id || null,
        advisor_name: advisorSnapshot?.fullname || null,
        advisor_email: advisorSnapshot?.email || null,
        advisor_role: advisorSnapshot?.role || null,
        selected_equipment_ids: equipmentSnapshot.map((item) => item.id),
        selected_equipment: equipmentSnapshot,
        updated_at: new Date().toISOString(),
      },
    },
  };
}

function validateStandaloneRegistration(file) {
  const standalone = file?.metadata?.standalone && typeof file.metadata.standalone === "object"
    ? file.metadata.standalone
    : {};
  if (!Number.isInteger(Number(file?.client_id || standalone.client_id)) || !Number(file?.client_id || standalone.client_id)) {
    throw buildError("Debes vincular el expediente con su cliente antes de registrarlo", {
      code: "STANDALONE_CLIENT_REQUIRED",
    });
  }
  if (!normalizeText(standalone.contracting_entity)) {
    throw buildError("Debes registrar la entidad contratante antes de registrar el expediente", {
      code: "STANDALONE_ENTITY_REQUIRED",
    });
  }
  if (!normalizeText(standalone.contract_object)) {
    throw buildError("Debes registrar el objeto de contratacion antes de registrar el expediente", {
      code: "STANDALONE_CONTRACT_OBJECT_REQUIRED",
    });
  }
  if (!(Number.isInteger(Number(standalone.advisor_user_id)) && Number(standalone.advisor_user_id) > 0)) {
    throw buildError("Debes seleccionar un asesor antes de registrar el expediente", {
      code: "STANDALONE_ADVISOR_REQUIRED",
    });
  }
  if (!Array.isArray(standalone.selected_equipment_ids) || !standalone.selected_equipment_ids.length) {
    throw buildError("Debes seleccionar al menos un equipo antes de registrar el expediente", {
      code: "STANDALONE_EQUIPMENT_REQUIRED",
    });
  }
  const documents = standalone.documents && typeof standalone.documents === "object" ? standalone.documents : {};
  const missingDocs = STANDALONE_REQUIRED_DOC_TYPES.filter((docType) => !documents[docType]?.file_id);
  if (missingDocs.length) {
    throw buildError(
      `Debes subir estos documentos antes de habilitar el Control de Consumibles: ${missingDocs.map((docType) => STANDALONE_DOC_LABELS[docType]).join(", ")}`,
      { code: "STANDALONE_DOCUMENTS_REQUIRED", details: { missingDocs } },
    );
  }
}

function buildOrderLinesSummary(file, order = {}, detail = null) {
  const allLines = Array.isArray(detail?.sections)
    ? detail.sections.flatMap((section) => Array.isArray(section?.lines) ? section.lines : [])
    : [];
  const sectionByLineId = new Map();
  (detail?.sections || []).forEach((section) => {
    (section?.lines || []).forEach((line) => {
      sectionByLineId.set(Number(line.id), section.label || "Sin area");
    });
  });
  const rows = (order?.lines || []).map((line) => {
    const sourceLine = allLines.find((item) => Number(item.id) === Number(line.consumable_file_line_id));
    return {
      item_name: sourceLine?.item_name || `Linea ${line.consumable_file_line_id}`,
      section_label: sectionByLineId.get(Number(line.consumable_file_line_id)) || "Sin area",
      requested_units: Number(line.requested_units || 0),
      extra_requested_units: Number(line.extra_requested_units || 0),
      remaining_dispatch_units: Number(line.remaining_dispatch_units || 0),
    };
  });
  const compact = rows.slice(0, 4).map((row) => {
    const extraSuffix = row.extra_requested_units > 0 ? `, extra ${row.extra_requested_units}` : "";
    const pendingSuffix = row.remaining_dispatch_units > 0 ? `, pendiente ${row.remaining_dispatch_units}` : "";
    return `${row.item_name} (${row.section_label}): ${row.requested_units}${extraSuffix}${pendingSuffix}`;
  });
  const moreSuffix = rows.length > 4 ? ` y ${rows.length - 4} mas` : "";
  return compact.length ? `${compact.join(" | ")}${moreSuffix}` : `Proceso: ${file.process_name}.`;
}

async function getPurchaseContext({ purchaseType, purchaseRequestId }, client = null) {
  const normalizedType = String(purchaseType || "").trim().toLowerCase();
  const normalizedId = normalizeText(purchaseRequestId);
  if (!["public", "private"].includes(normalizedType) || !normalizedId) {
    throw buildError("purchase_type y purchase_request_id son requeridos", {
      code: "PURCHASE_LINK_REQUIRED",
    });
  }

  if (normalizedType === "public") {
    const { rows } = await queryWithClient(
      client,
      `SELECT
         id,
         client_id,
         client_name,
         client_business_name,
         purchase_type,
         business_case_id,
         extra,
         created_by
       FROM public.equipment_purchase_requests
       WHERE id = $1
       LIMIT 1`,
      [normalizedId],
    );
    if (!rows.length) {
      throw buildError("Compra publica no encontrada", {
        status: 404,
        code: "PUBLIC_PURCHASE_NOT_FOUND",
      });
    }
    const row = rows[0];
    const businessCaseId = row.business_case_id || null;
    const processName =
      normalizeText(row.client_business_name) ||
      normalizeText(row.client_name) ||
      `Proceso compra publica ${row.id}`;
    return {
      purchase_type: "public",
      equipment_purchase_request_id: row.id,
      private_purchase_request_id: null,
      business_case_id: businessCaseId,
      client_id: row.client_id || null,
      process_name: processName,
      process_code: String(row.id),
      purchase_creator_id: row.created_by || null,
    };
  }

  const { rows } = await queryWithClient(
    client,
    `SELECT
       id,
       client_snapshot,
       client_request_id,
       business_case_id,
       created_by
     FROM public.private_purchase_requests
     WHERE id = $1
     LIMIT 1`,
    [normalizedId],
  );
  if (!rows.length) {
    throw buildError("Compra privada no encontrada", {
      status: 404,
      code: "PRIVATE_PURCHASE_NOT_FOUND",
    });
  }
  const row = rows[0];
  const snapshot = row.client_snapshot && typeof row.client_snapshot === "object" ? row.client_snapshot : {};
  const processName =
    normalizeText(snapshot.commercial_name) ||
    normalizeText(snapshot.legal_person_business_name) ||
    `Proceso compra privada ${row.id}`;
  return {
    purchase_type: "private",
    equipment_purchase_request_id: null,
    private_purchase_request_id: row.id,
    business_case_id: row.business_case_id || null,
    client_id: null,
    process_name: processName,
    process_code: String(row.id),
    purchase_creator_id: row.created_by || null,
  };
}

async function getFileHeaderById(fileId, client = null) {
  const { rows } = await queryWithClient(
    client,
    `SELECT *
       FROM public.consumable_files
      WHERE id = $1
      LIMIT 1`,
    [fileId],
  );
  if (!rows.length) {
    throw buildError("Expediente de consumibles no encontrado", {
      status: 404,
      code: "CONSUMABLE_FILE_NOT_FOUND",
    });
  }
  return rows[0];
}

async function getFileHeaderByPurchase({ purchaseType, purchaseRequestId }, client = null) {
  const context = await getPurchaseContext({ purchaseType, purchaseRequestId }, client);
  const sql = context.purchase_type === "public"
    ? `SELECT * FROM public.consumable_files WHERE equipment_purchase_request_id = $1 LIMIT 1`
    : `SELECT * FROM public.consumable_files WHERE private_purchase_request_id = $1 LIMIT 1`;
  const purchaseId = context.purchase_type === "public"
    ? context.equipment_purchase_request_id
    : context.private_purchase_request_id;
  const { rows } = await queryWithClient(client, sql, [purchaseId]);
  return { context, file: rows[0] || null };
}

async function ensureEditableFile(fileId, user, client = null) {
  const file = await getFileHeaderById(fileId, client);
  if (file.status !== "draft") {
    throw buildError("El expediente ya fue registrado y no se puede editar", {
      status: 409,
      code: "CONSUMABLE_FILE_LOCKED",
    });
  }
  if (!hasAnyRole(user, FILE_EDIT_ROLES)) {
    throw buildError("Tu rol no puede editar este expediente", {
      status: 403,
      code: "FORBIDDEN_CONSUMABLE_FILE_EDIT",
    });
  }
  return file;
}

async function insertDefaultSections(fileId, client) {
  for (const section of DEFAULT_SECTIONS) {
    await client.query(
      `INSERT INTO public.consumable_file_sections
         (consumable_file_id, area_code, label, sort_order, created_at, updated_at)
       VALUES ($1, $2, $3, $4, NOW(), NOW())
       ON CONFLICT (consumable_file_id, area_code) DO NOTHING`,
      [fileId, section.area_code, section.label, section.sort_order],
    );
  }
}

async function ensureSectionMapForFile(fileId, areaDefinitions = [], client = null) {
  const sectionMap = new Map();
  for (const definition of areaDefinitions) {
    const { rows } = await queryWithClient(
      client,
      `INSERT INTO public.consumable_file_sections
         (consumable_file_id, area_code, label, sort_order, created_at, updated_at)
       VALUES ($1, $2, $3, $4, NOW(), NOW())
       ON CONFLICT (consumable_file_id, area_code)
       DO UPDATE SET label = EXCLUDED.label, sort_order = EXCLUDED.sort_order, updated_at = NOW()
       RETURNING *`,
      [fileId, definition.area_code, definition.label, Number(definition.sort_order || 0)],
    );
    if (rows[0]) sectionMap.set(definition.area_code, rows[0]);
  }
  return sectionMap;
}

async function syncStandaloneEquipmentLines({ fileId, userId, equipmentIds = [] }, client) {
  const preview = await buildStandaloneEquipmentPreview(equipmentIds, client);
  await client.query(
    `DELETE FROM public.consumable_file_lines l
      USING public.consumable_file_sections s
      WHERE s.id = l.consumable_file_section_id
        AND s.consumable_file_id = $1
        AND l.source_type = 'equipment'
        AND COALESCE(l.snapshot->>'imported_source', '') = 'standalone_equipment'`,
    [fileId],
  );
  if (!preview.sections.length) return preview;
  const sectionMap = await ensureSectionMapForFile(
    fileId,
    preview.sections.map((section) => ({
      area_code: section.area_code,
      label: section.label,
      sort_order: section.sort_order,
    })),
    client,
  );
  for (const section of preview.sections) {
    const targetSection = sectionMap.get(section.area_code);
    if (!targetSection) continue;
    for (const items of Object.values(section.items_by_type || {})) {
      for (const item of items) {
        const equipmentSnapshot = preview.equipment.find((equipment) => equipment.id === item.equipment_model_id) || null;
        const line = buildLinePayload({
          catalogItem: {
            id: item.id,
            name: item.name,
            type: item.type,
            supplier_code: item.supplier_code,
            units_per_kit: item.units_per_box,
            unit_price: item.unit_price,
            metadata: {},
          },
          payload: {
            equipment_id: item.equipment_model_id,
            source_type: "equipment",
            // sin datos reales del BC todavia -> 0, no inventar 1. Lo llena el BC al leerlo.
            box_qty: 0,
            item_key: `${item.type}:${item.id}:standalone:eqm:${item.equipment_model_id}`,
          },
        });
        await client.query(
          `INSERT INTO public.consumable_file_lines (
             consumable_file_section_id,
             item_key,
             item_name,
             item_type,
             source_type,
             catalog_consumable_id,
             equipment_id,
             presentation_unit,
             units_per_box,
             box_qty,
             max_units,
             unit_price,
             business_case_item_key,
             snapshot,
             created_by,
             created_at,
             updated_at
           ) VALUES (
             $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NULL, $13::jsonb, $14, NOW(), NOW()
           )
           ON CONFLICT (consumable_file_section_id, item_key)
           DO UPDATE SET
             item_name = EXCLUDED.item_name,
             item_type = EXCLUDED.item_type,
             source_type = EXCLUDED.source_type,
             catalog_consumable_id = EXCLUDED.catalog_consumable_id,
             equipment_id = EXCLUDED.equipment_id,
             presentation_unit = EXCLUDED.presentation_unit,
             units_per_box = EXCLUDED.units_per_box,
             box_qty = EXCLUDED.box_qty,
             max_units = EXCLUDED.max_units,
             unit_price = EXCLUDED.unit_price,
             snapshot = EXCLUDED.snapshot,
             updated_at = NOW()`,
          [
            Number(targetSection.id),
            line.item_key,
            line.item_name,
            line.item_type,
            line.source_type,
            line.catalog_consumable_id,
            line.equipment_id,
            line.presentation_unit,
            line.units_per_box,
            line.box_qty,
            line.max_units,
            line.unit_price,
            JSON.stringify({
              ...(line.snapshot || {}),
              imported_source: "standalone_equipment",
              equipment_model_id: equipmentSnapshot?.id || item.equipment_model_id,
              legacy_equipment_id: equipmentSnapshot?.servicio_equipo_id || null,
              equipment_label: equipmentSnapshot?.label || item.equipment_label,
              equipment_category: equipmentSnapshot?.category || null,
            }),
            userId,
          ],
        );
      }
    }
  }
  return preview;
}

async function getSectionById(sectionId, client = null) {
  const { rows } = await queryWithClient(
    client,
    `SELECT *
       FROM public.consumable_file_sections
      WHERE id = $1
      LIMIT 1`,
    [sectionId],
  );
  if (!rows.length) {
    throw buildError("Subexpediente no encontrado", {
      status: 404,
      code: "CONSUMABLE_FILE_SECTION_NOT_FOUND",
    });
  }
  return rows[0];
}

async function getLineById(lineId, client = null) {
  const { rows } = await queryWithClient(
    client,
    `SELECT l.*, s.consumable_file_id
       FROM public.consumable_file_lines l
       INNER JOIN public.consumable_file_sections s ON s.id = l.consumable_file_section_id
      WHERE l.id = $1
      LIMIT 1`,
    [lineId],
  );
  if (!rows.length) {
    throw buildError("Linea de consumible no encontrada", {
      status: 404,
      code: "CONSUMABLE_FILE_LINE_NOT_FOUND",
    });
  }
  return rows[0];
}

async function buildFileSummary(consumableFileId, client = null) {
  const { rows } = await queryWithClient(
    client,
    `SELECT
       COALESCE(SUM(l.max_units), 0)::numeric AS total_max_units,
       COUNT(DISTINCT l.id)::int AS total_lines,
       COUNT(DISTINCT o.id)::int AS total_orders,
       COUNT(DISTINCT CASE WHEN o.status = 'extra_pending' THEN o.id END)::int AS orders_pending_extra,
       COUNT(DISTINCT CASE WHEN o.status = 'partially_dispatched' THEN o.id END)::int AS orders_partial
     FROM public.consumable_files f
     LEFT JOIN public.consumable_file_sections s ON s.consumable_file_id = f.id
     LEFT JOIN public.consumable_file_lines l ON l.consumable_file_section_id = s.id
     LEFT JOIN public.consumable_orders o ON o.consumable_file_id = f.id
     WHERE f.id = $1
     GROUP BY f.id`,
    [consumableFileId],
  );
  return rows[0] || {
    total_max_units: 0,
    total_lines: 0,
    total_orders: 0,
    orders_pending_extra: 0,
    orders_partial: 0,
  };
}

// Comercial/asesor solo acceden a sus expedientes (creados por ellos o donde son el asesor).
// Se aplica a todas las rutas por expediente, seccion, linea u orden (router.param).
// Egreso traido del Sheets (fecha anterior a la importacion del libro): ya se facturo fuera de SPI.
// No entra en "Por facturar" ni ofrece registrar factura (corte 2026-12-08).
const FROM_SHEETS_SQL = `EXISTS (SELECT 1 FROM public.consumable_orders lo
    JOIN public.consumable_files lf ON lf.id = lo.consumable_file_id
   WHERE lo.id = dl.consumable_order_id AND lf.metadata ? 'legacy_import'
     AND dl.dispatched_at <= COALESCE((lf.metadata->'legacy_import'->>'reimported_at')::timestamptz,
                                     (lf.metadata->'legacy_import'->>'imported_at')::timestamptz))`;

const OWNER_LOOKUP_SQL = {
  id: "SELECT f.created_by, f.metadata->'standalone'->>'advisor_user_id' AS advisor FROM public.consumable_files f WHERE f.id::text = $1",
  sectionId: "SELECT f.created_by, f.metadata->'standalone'->>'advisor_user_id' AS advisor FROM public.consumable_file_sections s JOIN public.consumable_files f ON f.id = s.consumable_file_id WHERE s.id::text = $1",
  lineId: "SELECT f.created_by, f.metadata->'standalone'->>'advisor_user_id' AS advisor FROM public.consumable_file_lines l JOIN public.consumable_file_sections s ON s.id = l.consumable_file_section_id JOIN public.consumable_files f ON f.id = s.consumable_file_id WHERE l.id::text = $1",
  orderId: "SELECT f.created_by, f.metadata->'standalone'->>'advisor_user_id' AS advisor FROM public.consumable_orders o JOIN public.consumable_files f ON f.id = o.consumable_file_id WHERE o.id::text = $1",
};
async function assertOwnFileAccess(user, param, value) {
  if (!isOwnFilesOnly(user) || hasAnyRole(user, new Set(["jefe_comercial", "admin", "administrador"]))) return;
  const sql = OWNER_LOOKUP_SQL[param];
  if (!sql) return;
  const { rows } = await db.query(sql, [String(value)]);
  if (!rows.length) return; // el servicio responde 404
  const uid = Number(user?.id);
  if (Number(rows[0].created_by) !== uid && Number(rows[0].advisor) !== uid) {
    throw buildError("Este expediente pertenece a otro asesor", { status: 403, code: "FORBIDDEN_CONSUMABLE_FILE_OWNER" });
  }
}

async function listFilesOverview({ user = null } = {}) {
  const viewerScoped = hasAnyRole(user, new Set(["jefe_operaciones", "operaciones", "jefe_financiero", "jefe_logistica", "logistica"]))
    || hasAnyRole(user, new Set(["gerencia", "gerencia_general"]));
  const { rows } = await db.query(
    `WITH order_summary AS (
       SELECT
         o.consumable_file_id,
         COUNT(*)::int AS total_orders,
         COUNT(*) FILTER (WHERE o.status = 'extra_pending')::int AS orders_pending_extra,
         COUNT(*) FILTER (WHERE o.status = 'partially_dispatched')::int AS orders_partial,
         COUNT(*) FILTER (WHERE o.status = 'approved')::int AS orders_ready_dispatch,
         MAX(o.created_at) AS latest_order_created_at
       FROM public.consumable_orders o
       GROUP BY o.consumable_file_id
     ),
     latest_order AS (
       SELECT DISTINCT ON (o.consumable_file_id)
         o.consumable_file_id,
         o.id AS latest_order_id,
         o.period AS latest_order_period,
         o.status AS latest_order_status,
         o.created_at AS latest_order_created_at
       FROM public.consumable_orders o
       ORDER BY o.consumable_file_id, o.created_at DESC, o.id DESC
     ),
     invoice_summary AS (
       SELECT o.consumable_file_id, COUNT(DISTINCT dl.dispatch_batch_id)::int AS dispatches_to_invoice
         FROM public.consumable_dispatch_lines dl
         JOIN public.consumable_orders o ON o.id = dl.consumable_order_id
         LEFT JOIN public.consumable_dispatch_invoices inv ON inv.dispatch_batch_id = dl.dispatch_batch_id
        WHERE dl.sent_units > 0 AND dl.dispatch_batch_id IS NOT NULL AND inv.dispatch_batch_id IS NULL
          AND NOT ${FROM_SHEETS_SQL}
        GROUP BY o.consumable_file_id
     ),
     ship_summary AS (
       SELECT o.consumable_file_id, COUNT(*)::int AS dispatches_to_ship
         FROM public.consumable_dispatch_shipments sh
         JOIN public.consumable_orders o ON o.id = sh.consumable_order_id
        WHERE sh.status = 'pending'
        GROUP BY o.consumable_file_id
     ),
     egress_summary AS (
       SELECT o.consumable_file_id, COUNT(*)::int AS orders_to_egress
         FROM public.consumable_orders o
        WHERE o.status IN ('approved', 'partially_dispatched')
        GROUP BY o.consumable_file_id
     ),
     receipt_summary AS (
       SELECT o.consumable_file_id, COUNT(*)::int AS receipts_to_resolve
         FROM public.consumable_dispatch_receipts r
         JOIN public.consumable_orders o ON o.id = r.consumable_order_id
        WHERE r.status = 'discrepancy' AND r.resolved_at IS NULL
        GROUP BY o.consumable_file_id
     ),
     swap_summary AS (
       SELECT consumable_file_id, COUNT(*)::int AS swaps_pending
         FROM public.consumable_swaps
        WHERE status = 'pending'
        GROUP BY consumable_file_id
     ),
     lines_summary AS (
       SELECT
         s.consumable_file_id,
         COUNT(l.id) FILTER (WHERE l.max_units > 0)::int AS total_lines,
         COALESCE(SUM(l.max_units), 0)::numeric AS total_max_units
       FROM public.consumable_file_sections s
       LEFT JOIN public.consumable_file_lines l ON l.consumable_file_section_id = s.id
       GROUP BY s.consumable_file_id
     )
     SELECT
       f.id,
       f.origin_type,
       f.purchase_type,
       f.equipment_purchase_request_id,
       f.private_purchase_request_id,
       f.business_case_id,
       f.process_name,
       f.process_code,
       f.status,
       f.registered_at,
       f.created_at,
       f.updated_at,
       COALESCE(ls.total_lines, 0) AS total_lines,
       COALESCE(ls.total_max_units, 0)::numeric AS total_max_units,
       COALESCE(os.total_orders, 0) AS total_orders,
       COALESCE(os.orders_pending_extra, 0) AS orders_pending_extra,
       COALESCE(os.orders_partial, 0) AS orders_partial,
       COALESCE(os.orders_ready_dispatch, 0) AS orders_ready_dispatch,
       COALESCE(ss.swaps_pending, 0) AS swaps_pending,
       COALESCE(isum.dispatches_to_invoice, 0) AS dispatches_to_invoice,
       COALESCE(shs.dispatches_to_ship, 0) AS dispatches_to_ship,
       COALESCE(egs.orders_to_egress, 0) AS orders_to_egress,
       COALESCE(rcs.receipts_to_resolve, 0) AS receipts_to_resolve,
       lo.latest_order_id,
       lo.latest_order_period,
       lo.latest_order_status,
       lo.latest_order_created_at,
       f.created_by,
       f.metadata->'standalone'->>'advisor_user_id' AS advisor_user_id,
       COALESCE(f.metadata->'standalone'->>'advisor_name', cu.fullname) AS advisor_name,
       (SELECT string_agg(s.label, ' · ' ORDER BY s.sort_order, s.id)
          FROM public.consumable_file_sections s
         WHERE s.consumable_file_id = f.id
           AND EXISTS (SELECT 1 FROM public.consumable_file_lines l WHERE l.consumable_file_section_id = s.id)) AS section_labels
     FROM public.consumable_files f
     LEFT JOIN public.users cu ON cu.id = f.created_by
     LEFT JOIN lines_summary ls ON ls.consumable_file_id = f.id
     LEFT JOIN order_summary os ON os.consumable_file_id = f.id
     LEFT JOIN latest_order lo ON lo.consumable_file_id = f.id
     LEFT JOIN swap_summary ss ON ss.consumable_file_id = f.id
     LEFT JOIN invoice_summary isum ON isum.consumable_file_id = f.id
     LEFT JOIN ship_summary shs ON shs.consumable_file_id = f.id
     LEFT JOIN egress_summary egs ON egs.consumable_file_id = f.id
     LEFT JOIN receipt_summary rcs ON rcs.consumable_file_id = f.id
     ORDER BY COALESCE(lo.latest_order_created_at, f.updated_at, f.created_at) DESC, f.process_name ASC`,
  );

  const items = rows.map((row) => ({
    id: row.id,
    origin_type: row.origin_type,
    purchase_type: row.purchase_type,
    purchase_request_id: row.purchase_type === "public"
      ? row.equipment_purchase_request_id
      : row.private_purchase_request_id,
    business_case_id: row.business_case_id || null,
    process_name: row.process_name,
    process_code: row.process_code || null,
    status: row.status,
    registered_at: row.registered_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
    total_lines: Number(row.total_lines || 0),
    total_max_units: Number(row.total_max_units || 0),
    total_orders: Number(row.total_orders || 0),
    orders_pending_extra: Number(row.orders_pending_extra || 0),
    orders_partial: Number(row.orders_partial || 0),
    orders_ready_dispatch: Number(row.orders_ready_dispatch || 0),
    swaps_pending: Number(row.swaps_pending || 0),
    dispatches_to_invoice: Number(row.dispatches_to_invoice || 0),
    dispatches_to_ship: Number(row.dispatches_to_ship || 0),
    receipts_to_resolve: Number(row.receipts_to_resolve || 0),
    orders_to_egress: Number(row.orders_to_egress || 0),
    latest_order_id: row.latest_order_id ? Number(row.latest_order_id) : null,
    latest_order_period: row.latest_order_period || null,
    latest_order_status: row.latest_order_status || null,
    latest_order_created_at: row.latest_order_created_at || null,
    advisor_name: row.advisor_name || null,
    section_labels: row.section_labels || null,
    workspace_path: buildWorkspacePath(row),
  }));

  // Comercial y asesor ven solo sus expedientes (creados por ellos o donde son el asesor).
  const ownerIds = new Map(rows.map((row) => [row.id, [Number(row.created_by), Number(row.advisor_user_id)]]));
  const ownOnly = isOwnFilesOnly(user) && !viewerScoped && !hasAnyRole(user, new Set(["jefe_comercial"]));
  // Los borradores solo los ven quienes los arman (y su jefatura); el resto ve expedientes registrados.
  const seesDrafts = hasAnyRole(user, FILE_EDIT_ROLES) || hasAnyRole(user, new Set(["jefe_comercial", "admin", "administrador"]));
  const visibleItems = (viewerScoped
    ? items.filter((item) => item.total_orders > 0 || item.total_lines > 0)
    : items)
    .filter((item) => !ownOnly || ownerIds.get(item.id).includes(Number(user?.id)))
    .filter((item) => seesDrafts || item.status !== "draft");

  const summary = visibleItems.reduce((acc, item) => {
    acc.total_files += 1;
    acc.pending_extra += item.orders_pending_extra;
    acc.partial_dispatch += item.orders_partial;
    acc.ready_dispatch += item.orders_ready_dispatch;
    return acc;
  }, {
    total_files: 0,
    pending_extra: 0,
    partial_dispatch: 0,
    ready_dispatch: 0,
  });

  return {
    items: visibleItems,
    summary,
  };
}

async function createStandaloneFile({
  processName,
  processCode = null,
  clientId = null,
  contractingEntity = null,
  sameEntityAsClient = false,
  contractObject = null,
  equipmentIds = [],
  user,
}) {
  if (!hasAnyRole(user, STANDALONE_CREATE_ROLES)) {
    throw buildError("Solo el rol comercial puede crear expedientes de Control de Consumibles", {
      status: 403,
      code: "FORBIDDEN_CONSUMABLE_FILE_CREATE",
    });
  }
  const normalizedProcessName = normalizeText(processName);
  if (!normalizedProcessName) {
    throw buildError("process_name es requerido", {
      code: "PROCESS_NAME_REQUIRED",
    });
  }
  if (!normalizeText(contractObject)) {
    throw buildError("Debes ingresar el objeto de contratacion", {
      code: "STANDALONE_CONTRACT_OBJECT_REQUIRED",
    });
  }
  // El cliente es obligatorio: sin el, el expediente no se puede vincular a su cartera ni a LabControl.
  if (!Number.isInteger(Number(clientId)) || Number(clientId) <= 0) {
    throw buildError("Debes seleccionar el cliente del expediente", {
      code: "STANDALONE_CLIENT_REQUIRED",
    });
  }
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    const id = uuidv4();
    const standalonePayload = await buildStandaloneMetadata({
      processName: normalizedProcessName,
      clientId,
      contractingEntity,
      sameEntityAsClient,
      contractObject,
      advisorUserId: user.id,
      equipmentIds,
    }, client);
    await client.query(
      `INSERT INTO public.consumable_files (
         id,
         origin_type,
         purchase_type,
         equipment_purchase_request_id,
         private_purchase_request_id,
         business_case_id,
         client_id,
         process_name,
         process_code,
         status,
         metadata,
         created_by,
         created_at,
         updated_at
       ) VALUES (
         $1, 'standalone', NULL, NULL, NULL, NULL, $2, $3, $4, 'draft', '{}'::jsonb, $5, NOW(), NOW()
       )`,
      [id, standalonePayload.client_id, normalizedProcessName, normalizeText(processCode), user.id],
    );
    await client.query(
      `UPDATE public.consumable_files
          SET metadata = $1::jsonb,
              updated_at = NOW()
        WHERE id = $2`,
      [JSON.stringify(standalonePayload.metadata || {}), id],
    );
    await syncStandaloneEquipmentLines({
      fileId: id,
      userId: user.id,
      equipmentIds: standalonePayload.metadata?.standalone?.selected_equipment_ids || [],
    }, client);
    await client.query("COMMIT");
    return getFileDetail(id);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function getOpenCarryoverMap(consumableFileId, client = null) {
  const { rows } = await queryWithClient(
    client,
    `SELECT
       ol.consumable_file_line_id,
       COALESCE(SUM(dl.pending_units), 0)::numeric AS carryover_units
     FROM public.consumable_dispatch_lines dl
     INNER JOIN public.consumable_order_lines ol ON ol.id = dl.consumable_order_line_id
     INNER JOIN public.consumable_orders o ON o.id = dl.consumable_order_id
     WHERE o.consumable_file_id = $1
       AND dl.pending_units > 0
       AND dl.carried_forward_order_id IS NULL
     GROUP BY ol.consumable_file_line_id`,
    [consumableFileId],
  );
  const map = new Map(rows.map((row) => [Number(row.consumable_file_line_id), Number(row.carryover_units || 0)]));
  for (const row of await listOpenReplenishments(consumableFileId, client)) {
    map.set(Number(row.consumable_file_line_id), round3(Number(map.get(Number(row.consumable_file_line_id)) || 0) + Number(row.units)));
  }
  return map;
}

// Reposiciones por diferencias de recepcion aun no incluidas en un pedido (migracion 363).
async function listOpenReplenishments(consumableFileId, client = null, lock = false) {
  const { rows } = await queryWithClient(
    client,
    `SELECT r.id, r.consumable_file_line_id, r.units::float AS units
       FROM public.consumable_replenishments r
       JOIN public.consumable_file_lines l ON l.id = r.consumable_file_line_id
       JOIN public.consumable_file_sections s ON s.id = l.consumable_file_section_id
      WHERE s.consumable_file_id = $1 AND r.carried_forward_order_id IS NULL
      ORDER BY r.id${lock ? " FOR UPDATE OF r" : ""}`,
    [consumableFileId],
  );
  return rows;
}

async function getBaseConsumptionMap(consumableFileId, client = null) {
  const { rows } = await queryWithClient(
    client,
    `SELECT
       ol.consumable_file_line_id,
       COALESCE(SUM(ol.base_requested_units), 0)::numeric AS base_consumed_units
     FROM public.consumable_order_lines ol
     INNER JOIN public.consumable_orders o ON o.id = ol.consumable_order_id
     WHERE o.consumable_file_id = $1
       AND o.status <> 'cancelled'
     GROUP BY ol.consumable_file_line_id`,
    [consumableFileId],
  );
  return new Map(rows.map((row) => [Number(row.consumable_file_line_id), Number(row.base_consumed_units || 0)]));
}

async function getFileDetail(fileId, client = null) {
  const file = await getFileHeaderById(fileId, client);
  const { rows: sections } = await queryWithClient(
    client,
    `SELECT *
       FROM public.consumable_file_sections
      WHERE consumable_file_id = $1
      ORDER BY sort_order ASC, id ASC`,
    [fileId],
  );
  const { rows: lines } = await queryWithClient(
    client,
    `SELECT
       l.*,
       s.area_code,
       s.label AS section_label,
       cc.supplier_code AS product_code,
       se.eta::text AS supply_eta, se.note AS supply_note,
       lr.loose_codes, lr.kit_loose_total
     FROM public.consumable_file_lines l
     INNER JOIN public.consumable_file_sections s ON s.id = l.consumable_file_section_id
     LEFT JOIN public.catalog_consumables cc ON cc.id = l.catalog_consumable_id
     LEFT JOIN public.consumable_supply_eta se ON se.root_id = COALESCE(cc.product_root_id, cc.id)
     -- Como abre el kit en Silver (p. ej. 2 frascos nivel 1 + 2 nivel 2): explica cuantos frascos son 1 u del pedido.
     LEFT JOIN LATERAL (
       SELECT array_agg(r.product_code ORDER BY r.product_code) AS loose_codes, MAX(r.kit_loose_total)::float AS kit_loose_total
         FROM public.erp_unit_ratios r WHERE r.kit_code = cc.supplier_code
     ) lr ON TRUE
     WHERE s.consumable_file_id = $1
     ORDER BY s.sort_order ASC,
       CASE l.item_type
         WHEN 'reactivo' THEN 1
         WHEN 'control' THEN 2
         WHEN 'calibrador' THEN 3
         WHEN 'material' THEN 4
         WHEN 'consumible' THEN 5
         ELSE 6
       END ASC,
       l.item_name ASC, l.id ASC`,
    [fileId],
  );
  const { rows: orders } = await queryWithClient(
    client,
    `SELECT *
       FROM public.consumable_orders
      WHERE consumable_file_id = $1
      ORDER BY created_at DESC, id DESC`,
    [fileId],
  );
  const orderIds = orders.map((row) => Number(row.id));
  const { rows: orderLines } = orderIds.length
    ? await queryWithClient(
      client,
      `SELECT *
         FROM public.consumable_order_lines
        WHERE consumable_order_id = ANY($1::bigint[])
        ORDER BY id ASC`,
      [orderIds],
    )
    : { rows: [] };
  const { rows: dispatchLines } = orderIds.length
    ? await queryWithClient(
      client,
      `SELECT dl.*, u.fullname AS dispatched_by_name,
              r.status AS receipt_status, r.receiver_name AS receipt_receiver_name,
              r.responded_at AS receipt_responded_at, r.notes AS receipt_notes, r.token AS receipt_token,
              r.received_lines AS receipt_received_lines, r.resolution AS receipt_resolution,
              r.resolution_notes AS receipt_resolution_notes, r.resolved_at AS receipt_resolved_at,
              inv.invoice_number, inv.invoice_date, inv.invoiced_at, iu.fullname AS invoiced_by_name,
              ${FROM_SHEETS_SQL} AS from_sheets,
              sh.status AS shipment_status, sh.shipped_at AS shipment_shipped_at, sh.ship_date AS shipment_ship_date,
              sh.ship_notes AS shipment_notes, shu.fullname AS shipment_shipped_by_name, sh.egreso_at AS shipment_egreso_at,
              sh.egreso_pdf_file_id, sh.egreso_pdf_file_name, sh.egreso_pdf_url,
              sh.egreso_pdf_uploaded_at, epu.fullname AS egreso_pdf_uploaded_by_name,
              vc.supplier_code AS version_code, vc.version AS version_label,
              -- Sin presentacion revisada (p. ej. sueltas -FAM de Silver): la equivalencia sale de la linea del egreso de Silver.
              COALESCE(ep.presentation_kind, CASE WHEN sx.factor IS NOT NULL THEN CASE WHEN dl.erp_product_code ~* '-FAM[0-9]*$' THEN 'unit' ELSE 'kit' END END) AS erp_kind,
              COALESCE(ep.base_units_per_erp_unit::float, sx.factor) AS erp_factor,
              -- Nombre de Silver de las sueltas (-FAM1/-FAM2 traen el nivel: ".L1", "NIVEL 1"); del egreso o del inventario.
              CASE WHEN dl.erp_product_code ~* '-FAM[0-9]*$' THEN COALESCE(
                (SELECT sl.product_name FROM public.erp_dispatch_doc_lines sl WHERE sl.product_code = dl.erp_product_code AND sl.product_name IS NOT NULL LIMIT 1),
                (SELECT pl.product_name FROM public.product_inventory_lots pl WHERE pl.product_code = dl.erp_product_code AND pl.product_name IS NOT NULL LIMIT 1)
              ) END AS erp_name,
              ko.kit_product_code AS conversion_kit_code, ko.kits_opened AS conversion_kits, ko.units_left::float AS conversion_units_left, ko.unit_stock_before::float AS conversion_loose_before
         FROM public.consumable_dispatch_lines dl
         LEFT JOIN public.catalog_consumables vc ON vc.id = dl.catalog_consumable_id
         LEFT JOIN public.product_inventory_presentations ep ON ep.product_code = dl.erp_product_code
         LEFT JOIN LATERAL (
           SELECT (sl.base_units / NULLIF(sl.quantity, 0))::float AS factor
             FROM public.erp_dispatch_docs sd
             JOIN public.erp_dispatch_doc_lines sl ON sl.doc_id = sd.id AND sl.product_code = dl.erp_product_code
            WHERE ep.product_code IS NULL AND dl.dispatch_batch_id IS NOT NULL AND sl.base_units IS NOT NULL
              AND dl.dispatch_batch_id = ANY(sd.dispatch_batch_ids || sd.dispatch_batch_id)
            LIMIT 1
         ) sx ON TRUE
         LEFT JOIN public.consumable_kit_openings ko ON ko.dispatch_line_id = dl.id
         LEFT JOIN public.users u ON u.id = dl.dispatched_by
         LEFT JOIN public.consumable_dispatch_receipts r ON r.dispatch_batch_id = dl.dispatch_batch_id
         LEFT JOIN public.consumable_dispatch_invoices inv ON inv.dispatch_batch_id = dl.dispatch_batch_id
         LEFT JOIN public.users iu ON iu.id = inv.invoiced_by
         LEFT JOIN public.consumable_dispatch_shipments sh ON sh.dispatch_batch_id = dl.dispatch_batch_id
         LEFT JOIN public.users shu ON shu.id = sh.shipped_by
         LEFT JOIN public.users epu ON epu.id = sh.egreso_pdf_uploaded_by
        WHERE dl.consumable_order_id = ANY($1::bigint[])
        ORDER BY dl.dispatched_at DESC, dl.id DESC`,
      [orderIds],
    )
    : { rows: [] };

  const baseConsumption = await getBaseConsumptionMap(fileId, client);
  const openCarryovers = await getOpenCarryoverMap(fileId, client);
  const summary = await buildFileSummary(fileId, client);

  const unitFactorByCatalog = await getUnitFactorMap(lines.map((line) => line.catalog_consumable_id), client);
  const linesBySection = new Map();
  for (const line of lines) {
    const lineId = Number(line.id);
    const maxUnits = Number(line.max_units || 0);
    const baseConsumed = Number(baseConsumption.get(lineId) || 0);
    const availableUnits = Math.max(0, Number((maxUnits - baseConsumed).toFixed(3)));
    const carryoverUnits = Number(openCarryovers.get(lineId) || 0);
    const enriched = {
      id: lineId,
      section_id: Number(line.consumable_file_section_id),
      item_key: line.item_key,
      item_name: line.item_name,
      item_type: line.item_type,
      source_type: line.source_type,
      catalog_consumable_id: line.catalog_consumable_id || null,
      product_code: line.product_code || null,
      supply_eta: line.supply_eta || null,
      loose_codes: line.loose_codes || null,
      kit_loose_total: line.kit_loose_total == null ? null : Number(line.kit_loose_total),
      supply_note: line.supply_note || null,
      equipment_id: line.equipment_id || null,
      presentation_unit: line.presentation_unit,
      units_per_box: Number(line.units_per_box || 0),
      box_qty: Number(line.box_qty || 0),
      max_units: maxUnits,
      unit_price: line.unit_price !== null ? Number(line.unit_price) : null,
      business_case_item_key: line.business_case_item_key || null,
      snapshot: line.snapshot || {},
      created_at: line.created_at,
      updated_at: line.updated_at,
      available_units: availableUnits,
      base_consumed_units: baseConsumed,
      carryover_units: carryoverUnits,
      order_units: buildOrderUnits(line.units_per_box, unitFactorByCatalog.get(Number(line.catalog_consumable_id)), line.item_type),
      // Solo los reactivos se cuentan en determinaciones; calibradores, controles y materiales en unidades.
      base_unit_label: unitFactorByCatalog.get(Number(line.catalog_consumable_id)) === 1 || normalizeItemType(line.item_type) !== "reactivo" ? "unidades" : "det",
    };
    if (!linesBySection.has(enriched.section_id)) linesBySection.set(enriched.section_id, []);
    linesBySection.get(enriched.section_id).push(enriched);
  }

  const orderLinesByOrder = new Map();
  const dispatchedTotalsByOrderLine = new Map();
  const carriedTotalsByOrderLine = new Map();
  const valueByOrderLine = new Map();
  for (const row of orderLines) {
    const orderId = Number(row.consumable_order_id);
    if (!orderLinesByOrder.has(orderId)) orderLinesByOrder.set(orderId, []);
    const enrichedLine = {
      id: Number(row.id),
      consumable_file_line_id: Number(row.consumable_file_line_id),
      carryover_units: Number(row.carryover_units || 0),
      requested_new_units: Number(row.requested_new_units || 0),
      requested_units: Number(row.requested_units || 0),
      available_before_request: Number(row.available_before_request || 0),
      base_requested_units: Number(row.base_requested_units || 0),
      extra_requested_units: Number(row.extra_requested_units || 0),
      approved_extra_units: row.approved_extra_units !== null ? Number(row.approved_extra_units) : null,
      extra_status: row.extra_status || null,
      request_mode: row.request_mode || null,
      request_qty: row.request_qty !== null && row.request_qty !== undefined ? Number(row.request_qty) : null,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
    orderLinesByOrder.get(orderId).push(enrichedLine);
    dispatchedTotalsByOrderLine.set(enrichedLine.id, 0);
    carriedTotalsByOrderLine.set(enrichedLine.id, 0);
  }

  // Lineas del egreso de Silver que no se registraron en ningun pedido (producto fuera del expediente):
  // se muestran en la tarjeta del egreso, solo como informacion.
  const batchIds = [...new Set(dispatchLines.map((row) => row.dispatch_batch_id).filter(Boolean))];
  const { rows: outsideRows } = batchIds.length
    ? await queryWithClient(
      client,
      `SELECT DISTINCT b.batch_id::text AS batch_id, sl.id, sl.product_code, sl.product_name, sl.lot, sl.quantity::float AS quantity
         FROM public.erp_dispatch_docs sd
         CROSS JOIN LATERAL unnest(sd.dispatch_batch_ids || sd.dispatch_batch_id) AS b(batch_id)
         JOIN public.erp_dispatch_doc_lines sl ON sl.doc_id = sd.id
        WHERE b.batch_id = ANY($1::uuid[])
          AND NOT EXISTS (SELECT 1 FROM public.consumable_dispatch_lines x
                           WHERE x.dispatch_batch_id = ANY(sd.dispatch_batch_ids || sd.dispatch_batch_id)
                             AND x.erp_product_code = sl.product_code)`,
      [batchIds],
    )
    : { rows: [] };
  const outsideByBatch = {};
  for (const row of outsideRows) {
    (outsideByBatch[row.batch_id] ||= []).push({ product_code: row.product_code, product_name: row.product_name || null, lot: row.lot || null, quantity: Number(row.quantity || 0) });
  }

  const dispatchByOrder = new Map();
  for (const row of dispatchLines) {
    const orderId = Number(row.consumable_order_id);
    if (!dispatchByOrder.has(orderId)) dispatchByOrder.set(orderId, []);
    dispatchByOrder.get(orderId).push({
      id: Number(row.id),
      consumable_order_line_id: Number(row.consumable_order_line_id),
      sent_units: Number(row.sent_units || 0),
      pending_units: Number(row.pending_units || 0),
      notes: row.notes || null,
      dispatched_by: row.dispatched_by || null,
      dispatched_at: row.dispatched_at,
      carried_forward_order_id: row.carried_forward_order_id || null,
      carried_forward_at: row.carried_forward_at || null,
      dispatch_date: toDateOnly(row.dispatch_date),
      egreso_number: row.egreso_number || null,
      lot: row.lot || null,
      lot_expires_at: toDateOnly(row.lot_expires_at),
      receipt: row.receipt_status ? {
        status: row.receipt_status,
        receiver_name: row.receipt_receiver_name || null,
        responded_at: row.receipt_responded_at || null,
        notes: row.receipt_notes || null,
        token: row.receipt_token || null,
        received_lines: row.receipt_received_lines || null,
        resolution: row.receipt_resolution || null,
        resolution_notes: row.receipt_resolution_notes || null,
        resolved_at: row.receipt_resolved_at || null,
      } : null,
      invoice: row.invoice_number ? {
        number: row.invoice_number,
        date: toDateOnly(row.invoice_date),
        invoiced_at: row.invoiced_at,
        invoiced_by_name: row.invoiced_by_name || null,
      } : null,
      from_sheets: row.from_sheets === true,
      // Sin fila de despacho = egreso anterior al cambio de flujo (ya salio de bodega).
      shipment: {
        status: row.shipment_status || "shipped",
        egreso_at: row.shipment_egreso_at || row.dispatched_at,
        shipped_at: row.shipment_shipped_at || null,
        ship_date: toDateOnly(row.shipment_ship_date),
        shipped_by_name: row.shipment_shipped_by_name || null,
        notes: row.shipment_notes || null,
        egreso_pdf: row.egreso_pdf_file_id ? {
          file_id: row.egreso_pdf_file_id,
          file_name: row.egreso_pdf_file_name || "PDF del egreso",
          url: row.egreso_pdf_url || null,
          uploaded_at: row.egreso_pdf_uploaded_at || null,
          uploaded_by_name: row.egreso_pdf_uploaded_by_name || null,
        } : null,
      },
      dispatch_batch_id: row.dispatch_batch_id || null,
      dispatched_by_name: row.dispatched_by_name || null,
      catalog_consumable_id: row.catalog_consumable_id || null,
      version_code: row.version_code || null,
      version_label: row.version_label || null,
      units_per_box: row.units_per_box !== null && row.units_per_box !== undefined ? Number(row.units_per_box) : null,
      packages: row.packages !== null && row.packages !== undefined ? Number(row.packages) : null,
      unit_price: row.unit_price !== null && row.unit_price !== undefined ? Number(row.unit_price) : null,
      erp_product_code: row.erp_product_code || null,
      erp_kind: row.erp_kind || null,
      erp_factor: row.erp_factor || null,
      erp_name: row.erp_name || null,
      conversion: row.conversion_kits ? { kit_code: row.conversion_kit_code, kits: Number(row.conversion_kits), units_left: Number(row.conversion_units_left || 0), loose_before: Number(row.conversion_loose_before || 0) } : null,
    });
    if (Number(row.sent_units || 0) > 0) {
      const valueAcc = valueByOrderLine.get(Number(row.consumable_order_line_id)) || { value: 0, unpriced: 0 };
      if (row.unit_price !== null && row.unit_price !== undefined) valueAcc.value += Number(row.sent_units) * Number(row.unit_price);
      else valueAcc.unpriced += Number(row.sent_units);
      valueByOrderLine.set(Number(row.consumable_order_line_id), valueAcc);
    }
    const orderLineId = Number(row.consumable_order_line_id);
    dispatchedTotalsByOrderLine.set(
      orderLineId,
      Number((Number(dispatchedTotalsByOrderLine.get(orderLineId) || 0) + Number(row.sent_units || 0)).toFixed(3)),
    );
    if (row.carried_forward_order_id) {
      carriedTotalsByOrderLine.set(
        orderLineId,
        Number((Number(carriedTotalsByOrderLine.get(orderLineId) || 0) + Number(row.pending_units || 0)).toFixed(3)),
      );
    }
  }

  for (const linesForOrder of orderLinesByOrder.values()) {
    for (const line of linesForOrder) {
      const approvedExtra = line.extra_status === "approved"
        ? Number(line.approved_extra_units || 0)
        : 0;
      const approvedUnits = Number((Number(line.carryover_units || 0) + Number(line.base_requested_units || 0) + approvedExtra).toFixed(3));
      const dispatchedUnits = Number(dispatchedTotalsByOrderLine.get(Number(line.id)) || 0);
      line.approved_units = approvedUnits;
      const carriedUnits = Number(carriedTotalsByOrderLine.get(Number(line.id)) || 0);
      line.dispatched_units = dispatchedUnits;
      line.carried_forward_units = carriedUnits;
      const valueAcc = valueByOrderLine.get(Number(line.id)) || { value: 0, unpriced: 0 };
      line.dispatched_value = Math.round(valueAcc.value * 100) / 100;
      line.unpriced_dispatched_units = round3(valueAcc.unpriced);
      line.remaining_dispatch_units = Math.max(0, Number((approvedUnits - dispatchedUnits - carriedUnits).toFixed(3)));
    }
  }

  flagOrderAnomalies(orders.map((order) => ({ id: order.id, period: order.period, status: order.status, lines: orderLinesByOrder.get(Number(order.id)) || [] })));
  const control = buildControlLines(
    sections.map((section) => ({ label: section.label, lines: linesBySection.get(Number(section.id)) || [] })),
    orders.map((order) => ({ id: order.id, period: order.period, status: order.status, lines: orderLinesByOrder.get(Number(order.id)) || [] })),
    {
      start: toDateOnly(file.contract_start) || toDateOnly(file.registered_at),
      end: toDateOnly(file.contract_end),
      today: toDateOnly(new Date()),
    },
  );

  return {
    control,
    file: {
      ...file,
      contract_start: toDateOnly(file.contract_start),
      contract_end: toDateOnly(file.contract_end),
      summary,
    },
    sections: sections.map((section) => ({
      id: Number(section.id),
      consumable_file_id: section.consumable_file_id,
      area_code: section.area_code,
      label: section.label,
      sort_order: Number(section.sort_order || 0),
      created_at: section.created_at,
      updated_at: section.updated_at,
      lines: linesBySection.get(Number(section.id)) || [],
    })),
    orders: orders.map((order) => ({
      id: Number(order.id),
      order_number: order.order_number == null ? null : Number(order.order_number),
      consumable_file_id: order.consumable_file_id,
      period: order.period,
      status: order.status,
      notes: order.notes || null,
      dispatch_notes: order.dispatch_notes || null,
      extra_review_notes: order.extra_review_notes || null,
      cancellation_status: order.cancellation_status || "none",
      stock_status: order.stock_status || null,
      cancellation_requested_by: order.cancellation_requested_by || null,
      cancellation_requested_at: order.cancellation_requested_at || null,
      cancellation_reason: order.cancellation_reason || null,
      cancellation_reviewed_by: order.cancellation_reviewed_by || null,
      cancellation_reviewed_at: order.cancellation_reviewed_at || null,
      cancellation_review_notes: order.cancellation_review_notes || null,
      submitted_at: order.submitted_at,
      approved_at: order.approved_at,
      approved_by: order.approved_by || null,
      requested_by: order.requested_by || null,
      created_at: order.created_at,
      updated_at: order.updated_at,
      lines: orderLinesByOrder.get(Number(order.id)) || [],
      dispatches: dispatchByOrder.get(Number(order.id)) || [],
      erp_outside_by_batch: outsideByBatch,
    })),
  };
}

// pg entrega DATE como Date en hora local; se normaliza a AAAA-MM-DD sin desfase de zona.
function toDateOnly(value) {
  if (!value) return null;
  if (typeof value === "string") return value.slice(0, 10);
  const d = new Date(value);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const CONTROL_ALERT_RATIO = 0.8;
const { projectConsumption, suggestOrder, flagOrderAnomalies } = require("./consumableTrace.service");
const round3 = (value) => Number(Number(value || 0).toFixed(3));

// Factor de la presentacion "unidad" del ERP (unidades base por unidad suelta) por item del catalogo.
// Se busca en toda la familia (versiones) porque el codigo unidad puede estar enlazado a otra version.
async function getUnitFactorMap(catalogIds = [], client = null) {
  const ids = [...new Set(catalogIds.map(Number).filter(Boolean))];
  if (!ids.length) return new Map();
  const { rows } = await queryWithClient(
    client,
    `SELECT lc.id, MIN(p.base_units_per_erp_unit)::float AS unit_factor
       FROM public.catalog_consumables lc
       JOIN public.catalog_consumables pc ON COALESCE(pc.product_root_id, pc.id) = COALESCE(lc.product_root_id, lc.id)
       JOIN public.product_inventory_presentations p ON p.catalog_consumable_id = pc.id AND p.presentation_kind = 'unit'
      WHERE lc.id = ANY($1::int[])
      GROUP BY lc.id`,
    [ids],
  );
  return new Map(rows.map((row) => [Number(row.id), Number(row.unit_factor)]));
}

// Presentaciones en que el asesor puede pedir. Reactivos: el kit no se parte (como un cartucho de tinta: no
// se entregan 4.000 de sus 5.000 paginas), se piden en kits completos; por unidad solo si el ERP tiene un
// codigo de unidad suelta revisado. Calibradores, controles y materiales se piden en unidades (1 = 1 frasco):
// decision 2026-12-10, la bodega abre el kit al despachar.
function buildOrderUnits(unitsPerBox, unitFactor, itemType = "reactivo") {
  const perKit = Number(unitsPerBox || 0);
  if (perKit <= 1) return [];
  if (sellsByUnit(itemType)) return [{ mode: "unit", label: "Unidad", factor: 1, per_kit: round3(perKit) }];
  const kit = { mode: "kit", label: "Kit", factor: perKit };
  if (unitFactor > 0 && unitFactor < perKit) return [kit, { mode: "unit", label: "Unidad", factor: unitFactor, per_kit: round3(perKit / unitFactor) }];
  return [kit];
}

// Todo lo que no es reactivo se cuenta, se pide y se despacha por unidad (el kit se puede abrir).
const sellsByUnit = (itemType) => normalizeItemType(itemType) !== "reactivo";

const isWholeKits = (units, perKit) => {
  const kits = Number(units || 0) / Number(perKit || 1);
  return Math.abs(kits - Math.round(kits)) < 1e-6;
};

// Existencia por codigo ERP revisado (CSV vigente) y la presentacion de cada codigo con su familia.
async function loadErpPresentations(client, codes) {
  if (!codes.length) return new Map();
  const { rows } = await client.query(
    `SELECT p.product_code AS code, p.presentation_kind AS kind, p.base_units_per_erp_unit::float AS factor,
            COALESCE(c.product_root_id, c.id) AS root_id,
            COALESCE((SELECT MAX(l.product_stock) FROM public.product_inventory_lots l
                        JOIN public.product_inventory_imports i ON i.id = l.import_id AND i.is_current
                       WHERE l.product_code = p.product_code), 0)::float AS stock
       FROM public.product_inventory_presentations p
       JOIN public.catalog_consumables c ON c.id = p.catalog_consumable_id
      WHERE p.product_code = ANY($1::text[])
         OR COALESCE(c.product_root_id, c.id) IN (
              SELECT COALESCE(c2.product_root_id, c2.id) FROM public.product_inventory_presentations p2
                JOIN public.catalog_consumables c2 ON c2.id = p2.catalog_consumable_id WHERE p2.product_code = ANY($1::text[]))`,
    [codes],
  );
  return new Map(rows.map((row) => [row.code, row]));
}

// Reglas del egreso con codigos revisados (evita que SPI diga algo distinto al documento del ERP):
// - las unidades sueltas salen SOLO del codigo de unidad; del codigo kit solo salen kits completos;
// - si las sueltas no alcanzan, backoffice declara la conversion kit -> unidades hecha en el ERP;
// - nada sale por encima de la existencia del CSV vigente (mas lo convertido).
async function validateErpDispatch(client, rowsByLine) {
  const parts = [...rowsByLine.values()].flat().filter((part) => part.erpProductCode && part.sentUnits > 0);
  const codes = [...new Set(parts.flatMap((part) => [part.erpProductCode, part.convertFrom].filter(Boolean)))];
  const presentations = await loadErpPresentations(client, codes);
  const need = new Map();
  const extra = new Map();
  const add = (map, code, qty) => map.set(code, round3((map.get(code) || 0) + qty));
  for (const part of parts) {
    const p = presentations.get(part.erpProductCode);
    if (!p) continue;
    const familyUnit = [...presentations.values()].find((row) => row.kind === "unit" && Number(row.root_id) === Number(p.root_id));
    if (p.kind === "kit" && part.dispatchMode === "unit" && familyUnit) {
      throw buildError(`Las unidades sueltas salen del codigo ${familyUnit.code}, no del kit ${p.code}. Registra la conversion kit → unidades.`, { status: 409, code: "DISPATCH_UNITS_FROM_KIT" });
    }
    add(need, p.code, part.sentUnits / p.factor);
    if (part.convertKits > 0) {
      const kit = presentations.get(part.convertFrom);
      if (p.kind !== "unit" || !kit || kit.kind !== "kit" || Number(kit.root_id) !== Number(p.root_id)) {
        throw buildError("La conversion debe ser de un kit del mismo producto hacia su codigo de unidades", { status: 400, code: "DISPATCH_CONVERSION_INVALID" });
      }
      add(need, kit.code, part.convertKits);
      add(extra, p.code, part.convertKits * (kit.factor / p.factor));
      part.conversion = { kit, unit: p };
    }
  }
  for (const [code, qty] of need) {
    const available = round3(presentations.get(code).stock + (extra.get(code) || 0));
    if (qty > available + 0.0005) {
      throw buildError(`Supera la existencia del ERP del codigo ${code}: salen ${round3(qty)} y hay ${available}${presentations.get(code).kind === "unit" ? " (registra la conversion de kits si abriste alguno)" : ""}.`, { status: 409, code: "DISPATCH_OVER_ERP_STOCK" });
    }
  }
}

async function registerKitConversion({ client, dispatchLineId, part, user }) {
  const { kit, unit } = part.conversion;
  const perKit = round3(kit.factor / unit.factor);
  const unitsUsed = round3(part.sentUnits / unit.factor);
  const { rows: [current] } = await client.query("SELECT id FROM public.product_inventory_imports WHERE is_current");
  await client.query(
    `INSERT INTO public.consumable_kit_openings
       (dispatch_line_id, catalog_consumable_id, kit_product_code, unit_product_code, kits_opened, units_per_kit, units_used, units_left,
        opened_by, import_id, kit_stock_before, unit_stock_before)
     SELECT $1, p.catalog_consumable_id, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11
       FROM public.product_inventory_presentations p WHERE p.product_code = $2`,
    [dispatchLineId, kit.code, unit.code, part.convertKits, perKit, unitsUsed,
      Math.max(0, round3(unit.stock + part.convertKits * perKit - unitsUsed)), user?.id || null, current?.id || null, kit.stock, unit.stock],
  );
}

// Control por item (reemplaza la hoja del Apps Script): cuanto del maximo ya se pidio,
// cuanto salio fisicamente, cuanto falta despachar y el saldo libre. Una sola fuente para UI y Excel.
function buildControlLines(sections, orders, term = {}) {
  const byFileLine = new Map();
  // Un mes puede tener varios pedidos: el sugerido trabaja por mes, no por pedido.
  const currentPeriod = term.period || new Date().toLocaleDateString("en-CA", { timeZone: "America/Guayaquil" }).slice(0, 7);
  const chronological = [...orders].sort((a, b) => String(a.period || "").localeCompare(String(b.period || "")) || Number(a.id || 0) - Number(b.id || 0));
  for (const order of chronological) {
    if (order.status === "cancelled") continue;
    for (const line of order.lines) {
      const key = Number(line.consumable_file_line_id);
      const acc = byFileLine.get(key) || { approvedExtra: 0, dispatched: 0, pending: 0, pendingOther: 0, value: 0, unpriced: 0, byPeriod: new Map(), thisPeriod: 0 };
      const requested = Number(line.requested_new_units || 0);
      if (order.period === currentPeriod) acc.thisPeriod += requested;
      else acc.byPeriod.set(order.period, (acc.byPeriod.get(order.period) || 0) + requested);
      acc.value += Number(line.dispatched_value || 0);
      acc.unpriced += Number(line.unpriced_dispatched_units || 0);
      if (line.extra_status === "approved") acc.approvedExtra += Number(line.approved_extra_units || 0);
      acc.dispatched += Number(line.dispatched_units || 0);
      acc.pending += Number(line.remaining_dispatch_units || 0);
      if (order.period !== currentPeriod) acc.pendingOther += Number(line.remaining_dispatch_units || 0);
      byFileLine.set(key, acc);
    }
  }
  return sections.flatMap((section) => section.lines.map((line) => {
    const acc = byFileLine.get(Number(line.id)) || { approvedExtra: 0, dispatched: 0, pending: 0, pendingOther: 0, value: 0, unpriced: 0, byPeriod: new Map(), thisPeriod: 0 };
    const maxUnits = Number(line.max_units || 0);
    const orderedUnits = round3(Number(line.base_consumed_units || 0) + acc.approvedExtra);
    const usage = maxUnits > 0 ? orderedUnits / maxUnits : 0;
    const status = maxUnits > 0 && Number(line.available_units || 0) <= 0
      ? "agotado"
      : usage >= CONTROL_ALERT_RATIO ? "alerta" : "ok";
    return {
      file_line_id: Number(line.id),
      section_label: section.label,
      catalog_consumable_id: line.catalog_consumable_id || null,
      // Codigo Roche/ERP del catalogo: el mismo product_code del inventario de Silver.
      product_code: line.product_code || null,
      // Enlazado despues a mano por jefe de operaciones (se puede corregir desde Consumo y saldos).
      linked_manually: Boolean(line.snapshot?.catalog_link),
      units_per_box: Number(line.units_per_box || 1),
      base_unit_label: line.base_unit_label || "det",
      item_name: line.item_name,
      item_type: line.item_type,
      max_units: maxUnits,
      ordered_units: orderedUnits,
      extra_units: round3(acc.approvedExtra),
      extra_pct: maxUnits > 0 ? Math.round((acc.approvedExtra / maxUnits) * 1000) / 10 : 0,
      dispatched_units: round3(acc.dispatched),
      pending_dispatch_units: round3(acc.pending),
      available_units: Number(line.available_units || 0),
      usage_pct: Math.round(usage * 1000) / 10,
      status,
      unit_price: line.unit_price ?? null,
      dispatched_value: Math.round(acc.value * 100) / 100,
      unpriced_dispatched_units: round3(acc.unpriced),
      price_status: line.unit_price === null || line.unit_price === undefined
        ? "sin_precio"
        : acc.unpriced > 0 ? "parcial" : "con_precio",
      forecast: projectConsumption({ maxUnits, dispatchedUnits: acc.dispatched, ...term }),
      suggestion: suggestOrder({
        // Meses anteriores ya cerrados (el mes en curso puede estar a medias y bajaria el promedio).
        history: [...acc.byPeriod.values()],
        maxUnits,
        availableUnits: line.available_units,
        // Lo pendiente de meses anteriores + todo lo ya pedido este mes (enviado o no).
        pendingUnits: round3(acc.pendingOther + acc.thisPeriod),
        start: term.start,
        end: term.end,
      }),
    };
  // Sugeridos por equipo que quedaron en 0 y nunca se pidieron no aportan al control.
  })).filter((row) => row.max_units > 0 || row.ordered_units > 0 || row.dispatched_units > 0 || row.pending_dispatch_units > 0);
}

// Precios y valores: operaciones, gerencia y backoffice_comercial (factura con el precio del contrato).
const MONEY_ROLES = new Set(["jefe_operaciones", "operaciones", "jefe_financiero", "gerencia", "gerencia_general", "backoffice_comercial", "admin", "administrador"]);
const RECEIPT_LABELS = { pending: "Pendiente", received: "Recibido", discrepancy: "Diferencia" };

async function exportFileXlsx(fileId, user = null) {
  const detail = await getFileDetail(fileId);
  const showMoney = hasAnyRole(user, MONEY_ROLES);
  const moneyOnly = (row, keys) => {
    if (!showMoney) keys.forEach((key) => delete row[key]);
    return row;
  };
  const linesById = new Map(detail.sections.flatMap((s) => s.lines).map((l) => [l.id, l]));
  const control = detail.control.map((row) => moneyOnly({
    Area: row.section_label,
    Codigo: row.product_code || "",
    Item: row.item_name,
    Tipo: row.item_type,
    Maximo: row.max_units,
    Pedido: row.ordered_units,
    "Extra aprobado": row.extra_units,
    Enviado: row.dispatched_units,
    "Pendiente por enviar": row.pending_dispatch_units,
    "Saldo disponible": row.available_units,
    "% uso": row.usage_pct,
    Estado: row.status.toUpperCase(),
    "Precio unitario": row.unit_price ?? "",
    "Valor enviado": row.dispatched_value,
    "Unidades sin precio": row.unpriced_dispatched_units,
  }, ["Precio unitario", "Valor enviado", "Unidades sin precio"]));
  const despachos = detail.orders.flatMap((order) => {
    const fileLineByOrderLine = new Map(order.lines.map((l) => [l.id, l.consumable_file_line_id]));
    return order.dispatches
      .filter((d) => Number(d.sent_units) > 0)
      .map((d) => moneyOnly({
        Pedido: order.id,
        Periodo: order.period,
        "Fecha envio": d.dispatch_date || toDateOnly(d.dispatched_at) || "",
        Egreso: d.egreso_number || "",
        Item: linesById.get(fileLineByOrderLine.get(d.consumable_order_line_id))?.item_name || "",
        Version: d.version_code ? `${d.version_code}${d.version_label ? ` (${d.version_label})` : ""}` : "",
        Cajas: d.packages ?? "",
        "DET/KIT": d.units_per_box ?? "",
        Enviado: d.sent_units,
        Lote: d.lot || "",
        Vence: d.lot_expires_at || "",
        Recepcion: d.receipt ? `${RECEIPT_LABELS[d.receipt.status] || d.receipt.status}${d.receipt.receiver_name ? ` (${d.receipt.receiver_name})` : ""}` : "Sin acta",
        "Precio unitario": d.unit_price ?? "",
        Valor: d.unit_price !== null && d.unit_price !== undefined ? Math.round(d.sent_units * d.unit_price * 100) / 100 : "",
        Factura: d.invoice ? `${d.invoice.number} (${d.invoice.date})` : "Por facturar",
        "Registrado por": d.dispatched_by_name || "",
        Notas: d.notes || "",
      }, ["Precio unitario", "Valor"]));
  });
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(control), "Control");
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(despachos), "Despachos");
  return {
    buffer: XLSX.write(book, { type: "buffer", bookType: "xlsx" }),
    filename: `control-consumibles-${String(detail.file.process_name || fileId).replace(/[^\w-]+/g, "_").slice(0, 60)}.xlsx`,
  };
}

const PRICE_ROLES = new Set(["jefe_operaciones"]);
const EXHAUSTED_NOTIFY_ROLES = ["jefe_logistica", "jefe_operaciones", "jefe_comercial"];

// Equivalente al correo "SIN RESTANTE" del Apps Script: una sola vez por linea, al agotarse el maximo.
async function notifyExhaustedLines(detail, order = null) {
  try {
    const exhaustedIds = (detail?.control || [])
      .filter((row) => row.status === "agotado")
      .map((row) => row.file_line_id);
    if (!exhaustedIds.length) return;
    const { rows: newlyExhausted } = await db.query(
      `UPDATE public.consumable_file_lines
          SET exhausted_notified_at = NOW()
        WHERE id = ANY($1::bigint[])
          AND exhausted_notified_at IS NULL
        RETURNING id, item_name`,
      [exhaustedIds],
    );
    if (!newlyExhausted.length) return;
    const file = detail.file;
    const recipientIds = new Set();
    if (file?.created_by) recipientIds.add(String(file.created_by));
    if (order?.requested_by) recipientIds.add(String(order.requested_by));
    (await listUsersByRoles(EXHAUSTED_NOTIFY_ROLES)).forEach((user) => recipientIds.add(String(user.id)));
    const items = newlyExhausted.map((row) => row.item_name).join(", ");
    await Promise.all(Array.from(recipientIds).map((userId) => notificationManager.sendNotification({
      userId,
      customTitle: "Consumibles sin saldo",
      customMessage: `Proceso: ${file.process_name}. Agotaron su maximo contratado: ${items}. Nuevos pedidos de estos items requieren aprobacion de excedente. Abrir: ${buildWorkspacePath(file)}`,
      type: "warning",
      source: "consumable_files_exhausted",
      priority: 2,
      data: {
        consumable_file_id: file.id,
        file_line_ids: newlyExhausted.map((row) => Number(row.id)),
        workspace_path: buildWorkspacePath(file),
      },
      email: true,
      chat: false,
    })));
  } catch (error) {
    logger.warn({ error: error.message, fileId: detail?.file?.id || null }, "No se pudo notificar saldo agotado de consumibles");
  }
}

// Precio contractual por linea. Los despachos ya registrados conservan su precio congelado;
// solo los que nunca tuvieron precio toman este (primer precio cargado).
// Enlace con el catalogo de una linea escrita a mano (sin catalog_consumable_id): sin el enlace la linea no
// tiene codigo Roche/ERP ni stock de bodega. Solo cambia el enlace; maximo, unidades y pedidos quedan igual.
// Se puede corregir un enlace hecho por esta accion, nunca el de una linea que vino del catalogo.
async function linkLineToCatalog({ lineId, catalogId, user }) {
  if (!hasAnyRole(user, PRICE_ROLES)) {
    throw buildError("Solo jefe de operaciones puede enlazar items con el catalogo", { status: 403, code: "FORBIDDEN_CONSUMABLE_LINK" });
  }
  const targetId = Number(catalogId);
  if (!Number.isInteger(targetId) || targetId <= 0) {
    throw buildError("Elige un producto del catalogo", { status: 400, code: "INVALID_CATALOG_ID" });
  }
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    const { rows: [line] } = await client.query(
      `SELECT l.id, l.catalog_consumable_id, l.snapshot, s.consumable_file_id
         FROM public.consumable_file_lines l
         JOIN public.consumable_file_sections s ON s.id = l.consumable_file_section_id
        WHERE l.id = $1 FOR UPDATE OF l`,
      [lineId],
    );
    if (!line) throw buildError("Linea no encontrada", { status: 404, code: "CONSUMABLE_LINE_NOT_FOUND" });
    const previousLink = line.snapshot?.catalog_link || null;
    if (line.catalog_consumable_id && !previousLink) {
      throw buildError("Este item ya viene enlazado al catalogo", { status: 409, code: "CONSUMABLE_LINE_ALREADY_LINKED" });
    }
    const { rows: [catalog] } = await client.query(
      `SELECT id, name, supplier_code, (valid_to IS NOT NULL AND valid_to <= CURRENT_DATE) AS retired
         FROM public.catalog_consumables WHERE id = $1`,
      [targetId],
    );
    if (!catalog) throw buildError("Producto de catalogo no encontrado", { status: 404, code: "CATALOG_ITEM_NOT_FOUND" });
    if (catalog.retired) {
      throw buildError("Esa version del producto esta retirada; elige la vigente", { status: 400, code: "CATALOG_ITEM_RETIRED" });
    }
    const link = {
      catalog_id: catalog.id,
      name: catalog.name,
      code: catalog.supplier_code || null,
      by: user?.id || null,
      at: new Date().toISOString(),
      previous_catalog_id: line.catalog_consumable_id || null,
    };
    await client.query(
      `UPDATE public.consumable_file_lines
          SET catalog_consumable_id = $2,
              snapshot = COALESCE(snapshot, '{}'::jsonb) || jsonb_build_object('catalog_link', $3::jsonb),
              updated_at = NOW()
        WHERE id = $1`,
      [lineId, catalog.id, JSON.stringify(link)],
    );
    await client.query("COMMIT");
    return getFileDetail(line.consumable_file_id);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function setLinePrice({ lineId, unitPrice, user }) {
  if (!hasAnyRole(user, PRICE_ROLES)) {
    throw buildError("Tu rol no puede definir precios de consumibles", { status: 403, code: "FORBIDDEN_CONSUMABLE_PRICE" });
  }
  const price = Number(unitPrice);
  if (unitPrice === null || unitPrice === "" || !Number.isFinite(price) || price < 0) {
    throw buildError("Precio unitario invalido", { status: 400, code: "INVALID_UNIT_PRICE" });
  }
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    const { rows: [previous] } = await client.query("SELECT unit_price FROM public.consumable_file_lines WHERE id = $1 FOR UPDATE", [lineId]);
    const oldPrice = previous?.unit_price ?? null;
    const { rows } = await client.query(
      `UPDATE public.consumable_file_lines l
          SET unit_price = $2, updated_at = NOW()
         FROM public.consumable_file_sections s
        WHERE l.id = $1 AND s.id = l.consumable_file_section_id
        RETURNING s.consumable_file_id`,
      [lineId, price],
    );
    if (!rows.length) throw buildError("Linea no encontrada", { status: 404, code: "CONSUMABLE_LINE_NOT_FOUND" });
    await client.query(
      "INSERT INTO public.consumable_line_price_changes (consumable_file_line_id, old_price, new_price, changed_by) VALUES ($1, $2, $3, $4)",
      [lineId, oldPrice, price, user?.id || null],
    );
    await client.query(
      `UPDATE public.consumable_dispatch_lines dl
          SET unit_price = $2
         FROM public.consumable_order_lines ol
        WHERE ol.id = dl.consumable_order_line_id
          AND ol.consumable_file_line_id = $1
          AND dl.unit_price IS NULL`,
      [lineId, price],
    );
    await client.query("COMMIT");
    return getFileDetail(rows[0].consumable_file_id);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

// Precio desde la oferta del BC: completa SOLO las lineas sin precio (no pisa lo que fijo operaciones).
// Oferta vigente = aceptada > enviada > borrador, la version mas alta. Cruce por item_key, codigo o nombre.
// Precio de linea = precio del kit / unidades por caja. En comodato muchos reactivos se cobran por
// determinacion (sin precio de kit): esos quedan sin precio para que operaciones los defina.
async function applyBusinessCasePrices({ fileId, user, client = null, propagate = true }) {
  const q = (sql, params) => queryWithClient(client, sql, params);
  const { rows: [file] } = await q("SELECT business_case_id FROM public.consumable_files WHERE id = $1", [fileId]);
  if (!file?.business_case_id) return { applied: 0, offer_version: null };
  const { rows: [offer] } = await q(
    `SELECT version_number, status, pricing_payload FROM public.bc_offer_versions
      WHERE business_case_id = $1 AND status <> 'rejected' AND pricing_payload IS NOT NULL
      ORDER BY CASE status WHEN 'accepted' THEN 0 WHEN 'sent' THEN 1 ELSE 2 END, version_number DESC
      LIMIT 1`,
    [file.business_case_id],
  );
  if (!offer) return { applied: 0, offer_version: null };
  const norm = (value) => String(value || "").trim().toLowerCase();
  const prices = new Map();
  Object.values(offer.pricing_payload?.sections || {}).flat().forEach((row) => {
    const kitPrice = Number(row?.kitPrice);
    if (!Number.isFinite(kitPrice) || kitPrice <= 0) return;
    [["ik", row.itemKey], ["code", row.code], ["name", row.product]].forEach(([kind, value]) => {
      const key = `${kind}:${norm(value)}`;
      if (norm(value) && !prices.has(key)) prices.set(key, kitPrice);
    });
  });
  const { rows: lines } = await q(
    `SELECT l.id, l.business_case_item_key, l.item_name, l.units_per_box, cc.supplier_code
       FROM public.consumable_file_lines l
       JOIN public.consumable_file_sections s ON s.id = l.consumable_file_section_id
       LEFT JOIN public.catalog_consumables cc ON cc.id = l.catalog_consumable_id
      WHERE s.consumable_file_id = $1 AND l.unit_price IS NULL`,
    [fileId],
  );
  let applied = 0;
  for (const line of lines) {
    const kitPrice = prices.get(`ik:${norm(line.business_case_item_key)}`)
      ?? prices.get(`code:${norm(line.supplier_code)}`)
      ?? prices.get(`name:${norm(line.item_name)}`);
    if (kitPrice === undefined) continue;
    const unitPrice = Math.round((kitPrice / (Number(line.units_per_box) || 1)) * 10000) / 10000;
    await q(
      `UPDATE public.consumable_file_lines
          SET unit_price = $2, updated_at = NOW(),
              snapshot = COALESCE(snapshot, '{}'::jsonb) || jsonb_build_object('price_source', $3::jsonb)
        WHERE id = $1 AND unit_price IS NULL`,
      [line.id, unitPrice, JSON.stringify({ from: "bc_offer", offer_version: offer.version_number, offer_status: offer.status, kit_price: kitPrice, applied_by: user?.id || null, applied_at: new Date().toISOString() })],
    );
    if (propagate) {
      await q(
        `UPDATE public.consumable_dispatch_lines dl SET unit_price = $2
           FROM public.consumable_order_lines ol
          WHERE ol.id = dl.consumable_order_line_id AND ol.consumable_file_line_id = $1 AND dl.unit_price IS NULL`,
        [line.id, unitPrice],
      );
    }
    applied += 1;
  }
  return { applied, pending: lines.length - applied, offer_version: offer.version_number, offer_status: offer.status };
}

async function applyBusinessCasePricesToFile({ fileId, user }) {
  if (!hasAnyRole(user, PRICE_ROLES)) {
    throw buildError("Tu rol no puede definir precios de consumibles", { status: 403, code: "FORBIDDEN_CONSUMABLE_PRICE" });
  }
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    const result = await applyBusinessCasePrices({ fileId, user, client });
    await client.query("COMMIT");
    return { ...(await getFileDetail(fileId)), bc_prices: result };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

// Lista de precios en Excel/CSV (codigo o descripcion + precio por caja/kit). Sirve a los expedientes
// sin compra, cuyo BC no trae precios. Solo completa lineas sin precio: no pisa precios ya revisados.
async function importPriceListToFile({ fileId, user, fileBase64 }) {
  if (!hasAnyRole(user, PRICE_ROLES)) {
    throw buildError("Tu rol no puede definir precios de consumibles", { status: 403, code: "FORBIDDEN_CONSUMABLE_PRICE" });
  }
  if (!fileBase64) throw buildError("Adjunta la lista de precios (Excel o CSV)", { code: "PRICE_FILE_REQUIRED" });
  const workbook = XLSX.read(Buffer.from(String(fileBase64).replace(/^data:.*?;base64,/, ""), "base64"), { type: "buffer" });
  const prices = new Map();
  const toNumber = (value) => {
    const text = String(value ?? "").replace(/[^0-9.,-]/g, "");
    const normalized = /,\d{1,2}$/.test(text) ? text.replace(/\./g, "").replace(",", ".") : text.replace(/,/g, "");
    return Number(normalized);
  };
  for (const sheetName of workbook.SheetNames) {
    const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, raw: false, defval: "" });
    let cols = null;
    for (const row of rows) {
      const headers = row.map((cell) => _normalizeForMatch(cell));
      const priceCol = headers.findIndex((h) => h.startsWith("precio") || h === "pvp" || h.startsWith("valorunit"));
      if (priceCol >= 0) {
        cols = {
          price: priceCol,
          code: headers.findIndex((h) => ["codigo", "cod", "id", "referencia", "ref", "codigoproveedor"].includes(h)),
          name: headers.findIndex((h) => ["descripcion", "producto", "item", "nombre", "detalle"].includes(h)),
        };
        continue;
      }
      if (!cols) continue;
      const price = toNumber(row[cols.price]);
      if (!Number.isFinite(price) || price <= 0) continue;
      [["code", row[cols.code]], ["name", row[cols.name]]].forEach(([kind, value]) => {
        const key = _normalizeForMatch(value);
        if (key && !prices.has(`${kind}:${key}`)) prices.set(`${kind}:${key}`, price);
      });
    }
  }
  if (!prices.size) {
    throw buildError("No se encontro una columna PRECIO con codigo o descripcion en el archivo", { code: "PRICE_FILE_EMPTY" });
  }
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    const { rows: lines } = await client.query(
      `SELECT l.id, l.item_name, l.units_per_box, cc.supplier_code
         FROM public.consumable_file_lines l
         JOIN public.consumable_file_sections s ON s.id = l.consumable_file_section_id
         LEFT JOIN public.catalog_consumables cc ON cc.id = l.catalog_consumable_id
        WHERE s.consumable_file_id = $1 AND l.unit_price IS NULL`,
      [fileId],
    );
    const { rows: allNames } = await client.query(
      `SELECT l.item_name, l.catalog_consumable_id, l.units_per_box FROM public.consumable_file_lines l
         JOIN public.consumable_file_sections s ON s.id = l.consumable_file_section_id WHERE s.consumable_file_id = $1`,
      [fileId],
    );
    const nameCounts = new Map();
    allNames.forEach((row) => {
      const key = _normalizeForMatch(row.item_name);
      nameCounts.set(key, (nameCounts.get(key) || new Set()).add(`${row.catalog_consumable_id || ""}|${Number(row.units_per_box) || 1}`));
    });
    let applied = 0;
    for (const line of lines) {
      // Por nombre solo si apunta a un unico producto: un mismo nombre puede ser reactivo y calibrador.
      const nameKey = _normalizeForMatch(line.item_name);
      const kitPrice = prices.get(`code:${_normalizeForMatch(line.supplier_code)}`)
        ?? (nameCounts.get(nameKey)?.size === 1 ? prices.get(`name:${nameKey}`) : undefined);
      if (kitPrice === undefined) continue;
      const unitPrice = Math.round((kitPrice / (Number(line.units_per_box) || 1)) * 10000) / 10000;
      await client.query(
        `UPDATE public.consumable_file_lines
            SET unit_price = $2, updated_at = NOW(),
                snapshot = COALESCE(snapshot, '{}'::jsonb) || jsonb_build_object('price_source', $3::jsonb)
          WHERE id = $1 AND unit_price IS NULL`,
        [line.id, unitPrice, JSON.stringify({ from: "price_file", kit_price: kitPrice, applied_by: user?.id || null, applied_at: new Date().toISOString() })],
      );
      await client.query(
        `UPDATE public.consumable_dispatch_lines dl SET unit_price = $2
           FROM public.consumable_order_lines ol
          WHERE ol.id = dl.consumable_order_line_id AND ol.consumable_file_line_id = $1 AND dl.unit_price IS NULL`,
        [line.id, unitPrice],
      );
      applied += 1;
    }
    await client.query("COMMIT");
    return { ...(await getFileDetail(fileId)), price_import: { applied, pending: lines.length - applied } };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

// Resumen comercial: valor enviado por expediente y periodo (reemplaza RESUMEN_COMERCIAL del Sheets).
async function listEconomics() {
  const { rows } = await db.query(
    `SELECT
       f.id AS file_id,
       f.process_name,
       f.process_code,
       f.purchase_type,
       f.equipment_purchase_request_id,
       f.private_purchase_request_id,
       o.period,
       COALESCE(SUM(dl.sent_units), 0)::numeric AS sent_units,
       COALESCE(SUM(dl.sent_units * dl.unit_price) FILTER (WHERE dl.unit_price IS NOT NULL), 0)::numeric AS sent_value,
       COALESCE(SUM(dl.sent_units) FILTER (WHERE dl.unit_price IS NULL), 0)::numeric AS unpriced_units
     FROM public.consumable_dispatch_lines dl
     JOIN public.consumable_orders o ON o.id = dl.consumable_order_id
     JOIN public.consumable_files f ON f.id = o.consumable_file_id
     WHERE dl.sent_units > 0
     GROUP BY f.id, f.process_name, f.process_code, f.purchase_type,
              f.equipment_purchase_request_id, f.private_purchase_request_id, o.period
     ORDER BY o.period DESC, f.process_name ASC`,
  );
  return rows.map((row) => ({
    file_id: row.file_id,
    process_name: row.process_name,
    process_code: row.process_code || null,
    period: row.period,
    sent_units: round3(row.sent_units),
    sent_value: Math.round(Number(row.sent_value || 0) * 100) / 100,
    unpriced_units: round3(row.unpriced_units),
    workspace_path: buildWorkspacePath(row),
  }));
}

async function createFileFromPurchase({ purchaseType, purchaseRequestId, processName = null, user }) {
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    const { context, file } = await getFileHeaderByPurchase({ purchaseType, purchaseRequestId }, client);
    if (file) {
      await client.query("COMMIT");
      return getFileDetail(file.id);
    }
    const id = uuidv4();
    const finalProcessName = normalizeText(processName) || context.process_name;
    await client.query(
      `INSERT INTO public.consumable_files (
         id,
         origin_type,
         purchase_type,
         equipment_purchase_request_id,
         private_purchase_request_id,
         business_case_id,
         client_id,
         process_name,
         process_code,
         status,
         metadata,
         created_by,
         created_at,
         updated_at
       ) VALUES (
         $1, 'purchase_linked', $2, $3, $4, $5, $6, $7, $8, 'draft', '{}'::jsonb, $9, NOW(), NOW()
       )`,
      [
        id,
        context.purchase_type,
        context.equipment_purchase_request_id,
        context.private_purchase_request_id,
        context.business_case_id,
        context.client_id,
        finalProcessName,
        context.process_code,
        user.id,
      ],
    );
    await insertDefaultSections(id, client);
    await client.query("COMMIT");
    // Embudo CRM: con el expediente de consumibles la oportunidad termina su recorrido (ganada).
    try {
      await require("../crm-fam/crmPurchaseSync.service").syncConsumableFileCreated({
        privatePurchaseId: context.private_purchase_request_id,
        equipmentPurchaseId: context.equipment_purchase_request_id,
        businessCaseId: context.business_case_id,
      }, user);
    } catch (crmSyncError) {
      logger.warn({ error: crmSyncError.message, fileId: id }, "No se pudo sincronizar el expediente de consumibles con CRM");
    }
    return getFileDetail(id);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function updateFileHeader({
  fileId,
  processName,
  processCode = null,
  clientId = undefined,
  contractingEntity = undefined,
  sameEntityAsClient = undefined,
  contractObject = undefined,
  advisorUserId = undefined,
  equipmentIds = undefined,
  user,
}) {
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    const file = await ensureEditableFile(fileId, user, client);
    // ponytail: los datos identitarios de un expediente standalone (nombre, codigo, cliente,
    // entidad, objeto, equipos) quedan inmutables tras la creacion para no perder trazabilidad.
    // Solo se puede seguir subiendo documentos (uploadStandaloneDocument) y trabajar secciones/pedidos.
    if (file.origin_type === "standalone") {
      throw buildError("Los datos del expediente de Control de Consumibles no se pueden editar una vez creado", {
        status: 409,
        code: "STANDALONE_HEADER_IMMUTABLE",
      });
    }
  const normalizedProcessName = normalizeText(processName);
  if (!normalizedProcessName) {
    throw buildError("process_name es requerido", {
      code: "PROCESS_NAME_REQUIRED",
    });
  }
    let nextMetadata = file.metadata && typeof file.metadata === "object" ? file.metadata : {};
    let nextClientId = file.client_id || null;
    await client.query(
      `UPDATE public.consumable_files
          SET process_name = $1,
              process_code = $2,
              client_id = $3,
              metadata = $4::jsonb,
              updated_at = NOW()
        WHERE id = $5`,
      [normalizedProcessName, normalizeText(processCode), nextClientId, JSON.stringify(nextMetadata || {}), fileId],
    );
    if (file.origin_type === "standalone") {
      await syncStandaloneEquipmentLines({
        fileId,
        userId: user.id,
        equipmentIds: nextMetadata?.standalone?.selected_equipment_ids || [],
      }, client);
    }
    await client.query("COMMIT");
    return getFileDetail(fileId);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function createSection({ fileId, areaCode, label, sortOrder = 0, user }) {
  await ensureEditableFile(fileId, user);
  const normalizedAreaCode = normalizeText(areaCode);
  const normalizedLabel = normalizeText(label);
  if (!normalizedAreaCode || !normalizedLabel) {
    throw buildError("area_code y label son requeridos", {
      code: "SECTION_FIELDS_REQUIRED",
    });
  }
  const { rows } = await db.query(
    `INSERT INTO public.consumable_file_sections
       (consumable_file_id, area_code, label, sort_order, created_at, updated_at)
     VALUES ($1, $2, $3, $4, NOW(), NOW())
     ON CONFLICT (consumable_file_id, area_code)
     DO UPDATE SET label = EXCLUDED.label, sort_order = EXCLUDED.sort_order, updated_at = NOW()
     RETURNING *`,
    [fileId, normalizedAreaCode, normalizedLabel, Number(sortOrder || 0)],
  );
  return rows[0];
}

async function importBusinessCaseLines({ sectionId, user }) {
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    const section = await getSectionById(sectionId, client);
    const file = await ensureEditableFile(section.consumable_file_id, user, client);
    if (!file.business_case_id) {
      throw buildError("Este expediente no tiene business case vinculado", {
        status: 409,
        code: "CONSUMABLE_FILE_WITHOUT_BUSINESS_CASE",
      });
    }

    // Maximo = cajas x unidades por caja, igual que una linea agregada a mano (buildLinePayload).
    // Cajas = planned_qty (kits planificados por el motor del BC); annual_qty mezcla unidades
    // segun el item (ml, determinaciones o kits con decimales) y solo queda de respaldo.
    const { rows: items } = await client.query(
      `SELECT
         bci.item_key,
         bci.item_id,
         bci.name,
         bci.item_type,
         bci.source,
         bci.catalog_id,
         bci.annual_qty,
         COALESCE(NULLIF(bci.planned_qty, 0), bci.annual_qty) AS box_qty,
         COALESCE(NULLIF(bci.units_per_pack, 0), NULLIF(cc.units_per_kit, 0), 1) AS units_per_box,
         bci.equipment_id,
         bci.equipment_name
       FROM public.bc_consumption_items bci
       LEFT JOIN public.catalog_consumables cc ON cc.id = bci.catalog_id
       WHERE bci.business_case_id = $1
         AND COALESCE(NULLIF(bci.planned_qty, 0), bci.annual_qty, 0) > 0
       ORDER BY bci.name ASC`,
      [file.business_case_id],
    );
    if (!items.length) {
      throw buildError("El business case no tiene consumos configurados para importar", {
        status: 409,
        code: "BUSINESS_CASE_WITHOUT_CONSUMPTION_ITEMS",
      });
    }

    for (const item of items) {
      const boxQty = Number(item.box_qty || 0);
      const unitsPerBox = Number(item.units_per_box || 1);
      const maxUnits = Number((boxQty * unitsPerBox).toFixed(3));
      const snapshot = {
        imported_from: "business_case",
        business_case_id: file.business_case_id,
        source: item.source || "business_case",
        item_id: item.item_id || null,
        equipment_name: item.equipment_name || null,
        annual_qty: item.annual_qty !== null ? Number(item.annual_qty) : null,
        imported_at: new Date().toISOString(),
      };
      await client.query(
        `INSERT INTO public.consumable_file_lines (
           consumable_file_section_id,
           item_key,
           item_name,
           item_type,
           source_type,
           catalog_consumable_id,
           equipment_id,
           presentation_unit,
           units_per_box,
           box_qty,
           max_units,
           unit_price,
           business_case_item_key,
           snapshot,
           created_by,
           created_at,
           updated_at
         ) VALUES (
           $1, $2, $3, $4, 'business_case', $5, $6, 'unidad', $11, $12, $7, NULL, $8, $9::jsonb, $10, NOW(), NOW()
         )
         ON CONFLICT (consumable_file_section_id, item_key)
         DO UPDATE SET
           item_name = EXCLUDED.item_name,
           item_type = EXCLUDED.item_type,
           source_type = EXCLUDED.source_type,
           catalog_consumable_id = EXCLUDED.catalog_consumable_id,
           equipment_id = EXCLUDED.equipment_id,
           units_per_box = EXCLUDED.units_per_box,
           box_qty = EXCLUDED.box_qty,
           max_units = EXCLUDED.max_units,
           business_case_item_key = EXCLUDED.business_case_item_key,
           snapshot = EXCLUDED.snapshot,
           updated_at = NOW()`,
        [
          sectionId,
          `bc:${item.item_key}`,
          item.name,
          normalizeItemType(item.item_type),
          item.catalog_id || null,
          item.equipment_id || null,
          maxUnits,
          item.item_key,
          JSON.stringify(snapshot),
          user.id,
          unitsPerBox,
          boxQty,
        ],
      );
    }

    await applyBusinessCasePrices({ fileId: section.consumable_file_id, user, client, propagate: false });
    await client.query("COMMIT");
    return getFileDetail(section.consumable_file_id);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function resolveCatalogItem(catalogConsumableId, client = null) {
  if (!catalogConsumableId) return null;
  const { rows } = await queryWithClient(
    client,
    `SELECT id, name, type, supplier_code, units_per_kit, unit_price, metadata
       FROM public.catalog_consumables
      WHERE id = $1
      LIMIT 1`,
    [catalogConsumableId],
  );
  return rows[0] || null;
}

function buildLinePayload({
  catalogItem,
  payload,
}) {
  const itemName = normalizeText(payload.item_name) || catalogItem?.name;
  if (!itemName) {
    throw buildError("item_name es requerido", {
      code: "ITEM_NAME_REQUIRED",
    });
  }
  const itemType = normalizeItemType(payload.item_type || catalogItem?.type);
  const unitsPerBox = normalizeNumeric(
    payload.units_per_box ?? catalogItem?.units_per_kit ?? 1,
    "units_per_box",
    { min: 0, allowZero: false },
  );
  // ponytail: allowZero=true a proposito — una linea recien sincronizada desde equipo (sin
  // datos reales del BC todavia) debe quedar en 0 cantidades, no inventarse un 1.
  const boxQty = normalizeNumeric(payload.box_qty ?? 0, "box_qty", { min: 0, allowZero: true });
  const maxUnits = Number((unitsPerBox * boxQty).toFixed(3));
  const itemKey = normalizeText(payload.item_key)
    || `${itemType}:${catalogItem?.id || "manual"}:${itemName.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`;
  return {
    item_key: itemKey.slice(0, 180),
    item_name: itemName,
    item_type: itemType,
    source_type: normalizeText(payload.source_type, catalogItem ? "catalog" : "manual"),
    catalog_consumable_id: catalogItem?.id || payload.catalog_consumable_id || null,
    equipment_id: payload.equipment_id || null,
    presentation_unit: normalizeText(payload.presentation_unit, "unidad"),
    units_per_box: unitsPerBox,
    box_qty: boxQty,
    max_units: maxUnits,
    unit_price: payload.unit_price !== undefined && payload.unit_price !== null && payload.unit_price !== ""
      ? Number(payload.unit_price)
      : (catalogItem?.unit_price !== null && catalogItem?.unit_price !== undefined ? Number(catalogItem.unit_price) : null),
    business_case_item_key: normalizeText(payload.business_case_item_key),
    snapshot: {
      supplier_code: catalogItem?.supplier_code || null,
      metadata: catalogItem?.metadata || {},
      imported_at: new Date().toISOString(),
    },
  };
}

// Las cantidades maximas salen solo del business case (importacion del BC de la compra o del BC resuelto).
// Nadie las carga ni las edita a mano; despues del registro solo cambian por un canje aprobado.
function rejectManualMaxEdit() {
  throw buildError("Las cantidades maximas solo se cargan desde el business case", { status: 403, code: "MAX_FROM_BUSINESS_CASE_ONLY" });
}

async function addLine({ sectionId, payload, user }) {
  rejectManualMaxEdit();
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    const section = await getSectionById(sectionId, client);
    await ensureEditableFile(section.consumable_file_id, user, client);
    const catalogItem = payload.catalog_consumable_id
      ? await resolveCatalogItem(payload.catalog_consumable_id, client)
      : null;
    // Si el item de catalogo ya esta en la seccion (p. ej. sugerido por equipo en 0), se
    // actualiza esa linea en vez de crear un duplicado con otra item_key.
    let effectivePayload = payload;
    if (catalogItem && !normalizeText(payload.item_key)) {
      const { rows: existing } = await client.query(
        `SELECT item_key, equipment_id, source_type
           FROM public.consumable_file_lines
          WHERE consumable_file_section_id = $1 AND catalog_consumable_id = $2
          ORDER BY max_units DESC, id ASC
          LIMIT 1`,
        [sectionId, catalogItem.id],
      );
      if (existing[0]) {
        effectivePayload = {
          ...payload,
          item_key: existing[0].item_key,
          equipment_id: payload.equipment_id ?? existing[0].equipment_id,
          source_type: payload.source_type ?? existing[0].source_type,
        };
      }
    }
    const line = buildLinePayload({ catalogItem, payload: effectivePayload });
    const { rows } = await client.query(
      `INSERT INTO public.consumable_file_lines (
         consumable_file_section_id,
         item_key,
         item_name,
         item_type,
         source_type,
         catalog_consumable_id,
         equipment_id,
         presentation_unit,
         units_per_box,
         box_qty,
         max_units,
         unit_price,
         business_case_item_key,
         snapshot,
         created_by,
         created_at,
         updated_at
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, $15, NOW(), NOW()
       )
       ON CONFLICT (consumable_file_section_id, item_key)
       DO UPDATE SET
         item_name = EXCLUDED.item_name,
         item_type = EXCLUDED.item_type,
         source_type = EXCLUDED.source_type,
         catalog_consumable_id = EXCLUDED.catalog_consumable_id,
         equipment_id = EXCLUDED.equipment_id,
         presentation_unit = EXCLUDED.presentation_unit,
         units_per_box = EXCLUDED.units_per_box,
         box_qty = EXCLUDED.box_qty,
         max_units = EXCLUDED.max_units,
         unit_price = EXCLUDED.unit_price,
         business_case_item_key = EXCLUDED.business_case_item_key,
         snapshot = EXCLUDED.snapshot,
         updated_at = NOW()
       RETURNING *`,
      [
        sectionId,
        line.item_key,
        line.item_name,
        line.item_type,
        line.source_type,
        line.catalog_consumable_id,
        line.equipment_id,
        line.presentation_unit,
        line.units_per_box,
        line.box_qty,
        line.max_units,
        line.unit_price,
        line.business_case_item_key,
        JSON.stringify(line.snapshot || {}),
        user.id,
      ],
    );
    await client.query("COMMIT");
    return rows[0];
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function updateLine({ lineId, payload, user }) {
  rejectManualMaxEdit();
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    const existing = await getLineById(lineId, client);
    await ensureEditableFile(existing.consumable_file_id, user, client);
    const catalogItem = payload.catalog_consumable_id
      ? await resolveCatalogItem(payload.catalog_consumable_id, client)
      : (existing.catalog_consumable_id ? await resolveCatalogItem(existing.catalog_consumable_id, client) : null);
    const line = buildLinePayload({
      catalogItem,
      payload: {
        ...existing,
        ...payload,
      },
    });
    await client.query(
      `UPDATE public.consumable_file_lines
          SET item_key = $1,
              item_name = $2,
              item_type = $3,
              source_type = $4,
              catalog_consumable_id = $5,
              equipment_id = $6,
              presentation_unit = $7,
              units_per_box = $8,
              box_qty = $9,
              max_units = $10,
              unit_price = $11,
              business_case_item_key = $12,
              snapshot = $13::jsonb,
              updated_at = NOW()
        WHERE id = $14`,
      [
        line.item_key,
        line.item_name,
        line.item_type,
        line.source_type,
        line.catalog_consumable_id,
        line.equipment_id,
        line.presentation_unit,
        line.units_per_box,
        line.box_qty,
        line.max_units,
        line.unit_price,
        line.business_case_item_key,
        JSON.stringify(line.snapshot || {}),
        lineId,
      ],
    );
    await client.query("COMMIT");
    return getLineById(lineId);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function deleteLine({ lineId, user }) {
  rejectManualMaxEdit();
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    const line = await getLineById(lineId, client);
    await ensureEditableFile(line.consumable_file_id, user, client);
    await client.query(`DELETE FROM public.consumable_file_lines WHERE id = $1`, [lineId]);
    await client.query("COMMIT");
    return { id: Number(lineId) };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function importEquipmentLines({ sectionId, equipmentId, boxQty = 1, user }) {
  rejectManualMaxEdit();
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    const section = await getSectionById(sectionId, client);
    const file = await ensureEditableFile(section.consumable_file_id, user, client);
    const normalizedEquipmentId = Number(equipmentId);
    if (!Number.isFinite(normalizedEquipmentId) || normalizedEquipmentId < 1) {
      throw buildError("equipment_id invalido", {
        code: "INVALID_EQUIPMENT_ID",
      });
    }
    const { rows: equipmentRows } = await client.query(
      `SELECT id, servicio_equipo_id
         FROM public.equipment_models
        WHERE id = $1
        LIMIT 1`,
      [normalizedEquipmentId],
    );
    const resolvedLegacyEquipmentId = equipmentRows[0]?.servicio_equipo_id
      ? Number(equipmentRows[0].servicio_equipo_id)
      : normalizedEquipmentId;
    const { rows } = await client.query(
      `SELECT
         c.id,
         c.name,
         c.type,
         c.supplier_code,
         c.units_per_kit,
         c.unit_price,
         c.metadata
       FROM public.catalog_equipment_consumables ec
       INNER JOIN public.catalog_consumables c ON c.id = ec.consumable_id
       WHERE ec.equipment_id = $1
       ORDER BY c.name ASC`,
      [resolvedLegacyEquipmentId],
    );
    if (!rows.length) {
      throw buildError("El equipo no tiene consumibles vinculados", {
        status: 404,
        code: "EQUIPMENT_CONSUMABLES_NOT_FOUND",
      });
    }
    for (const row of rows) {
      const line = buildLinePayload({
        catalogItem: row,
        payload: {
          equipment_id: normalizedEquipmentId,
          source_type: file.business_case_id ? "business_case" : "equipment",
          box_qty: boxQty,
          item_key: `${normalizeItemType(row.type)}:${row.id}:eq:${normalizedEquipmentId}`,
        },
      });
      await client.query(
        `INSERT INTO public.consumable_file_lines (
           consumable_file_section_id,
           item_key,
           item_name,
           item_type,
           source_type,
           catalog_consumable_id,
           equipment_id,
           presentation_unit,
           units_per_box,
           box_qty,
           max_units,
           unit_price,
           business_case_item_key,
           snapshot,
           created_by,
           created_at,
           updated_at
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NULL, $13::jsonb, $14, NOW(), NOW()
         )
         ON CONFLICT (consumable_file_section_id, item_key)
         DO UPDATE SET
           box_qty = EXCLUDED.box_qty,
           max_units = EXCLUDED.max_units,
           unit_price = EXCLUDED.unit_price,
           updated_at = NOW()`,
        [
          sectionId,
          line.item_key,
          line.item_name,
          line.item_type,
          line.source_type,
          line.catalog_consumable_id,
          line.equipment_id,
          line.presentation_unit,
          line.units_per_box,
          line.box_qty,
          line.max_units,
          line.unit_price,
          JSON.stringify(line.snapshot || {}),
          user.id,
        ],
      );
    }
    await client.query("COMMIT");
    return getFileDetail(section.consumable_file_id);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function registerFile({ fileId, user }) {
  const file = await ensureEditableFile(fileId, user);
  if (file.origin_type === "standalone") validateStandaloneRegistration(file);
  // Sin plazo no hay ritmo de consumo ni proyeccion de quiebre: se pide antes de congelar el expediente.
  const { rows: [term] } = await db.query("SELECT contract_start, contract_end FROM public.consumable_files WHERE id = $1", [fileId]);
  if (!term?.contract_start || !term?.contract_end) {
    throw buildError("Registra el plazo del contrato (inicio y fin) antes de registrar el expediente", { code: "CONTRACT_TERM_REQUIRED" });
  }
  // Las lineas sugeridas por equipo nacen en 0: solo cuentan las que tienen cantidad maxima.
  const { rows: lineRows } = await db.query(
    `SELECT COUNT(*) FILTER (WHERE l.max_units > 0)::int AS total
       FROM public.consumable_file_lines l
       INNER JOIN public.consumable_file_sections s ON s.id = l.consumable_file_section_id
      WHERE s.consumable_file_id = $1`,
    [fileId],
  );
  if (!Number(lineRows[0]?.total || 0)) {
    throw buildError("No puedes registrar un expediente sin lineas con cantidad maxima", {
      code: "CONSUMABLE_FILE_EMPTY",
    });
  }
  await db.query(
    `UPDATE public.consumable_files
        SET status = 'registered',
            registered_at = NOW(),
            registered_by = $2,
            updated_at = NOW()
      WHERE id = $1`,
    [fileId, user?.id || null],
  );
  return getFileDetail(fileId);
}

async function previewStandaloneCatalog({ equipmentIds = [] }) {
  return buildStandaloneEquipmentPreview(equipmentIds);
}

async function ensureStandaloneDriveFolder(file, client = null) {
  const standalone = file?.metadata?.standalone && typeof file.metadata.standalone === "object"
    ? file.metadata.standalone
    : {};
  if (standalone.drive_folder_id) return standalone.drive_folder_id;

  const baseFolderId = process.env.DRIVE_ROOT_FOLDER_ID || process.env.DRIVE_FOLDER_ID || process.env.DRIVE_DOCS_FOLDER_ID || null;
  const root = await ensureFolder("Control de Consumibles", baseFolderId);
  const safeClient = String(standalone.client_name || file?.process_name || "Cliente")
    .trim()
    .replace(/[/:*?"<>|]/g, "-");
  const folder = await ensureFolder(`CC-${file.id}-${safeClient || "Cliente"}`, root?.id || null);

  const nextMetadata = {
    ...(file?.metadata && typeof file.metadata === "object" ? file.metadata : {}),
    standalone: { ...standalone, drive_folder_id: folder.id },
  };
  await queryWithClient(
    client,
    `UPDATE public.consumable_files SET metadata = $1::jsonb, updated_at = NOW() WHERE id = $2`,
    [JSON.stringify(nextMetadata), file.id],
  );
  return folder.id;
}

async function ensureConsumableDriveFolder(file, client = null) {
  const metadata = file?.metadata && typeof file.metadata === "object" ? file.metadata : {};
  const existingFolderId = metadata.drive_folder_id || metadata.standalone?.drive_folder_id;
  if (existingFolderId) return existingFolderId;

  const baseFolderId = process.env.DRIVE_ROOT_FOLDER_ID || process.env.DRIVE_FOLDER_ID || process.env.DRIVE_DOCS_FOLDER_ID || null;
  const root = await ensureFolder("Control de Consumibles", baseFolderId);
  const safeProcess = String(file?.process_name || "Expediente")
    .trim()
    .replace(/[/:*?"<>|]/g, "-");
  const folder = await ensureFolder(`CC-${file.id}-${safeProcess || "Expediente"}`, root?.id || null);
  await queryWithClient(
    client,
    `UPDATE public.consumable_files SET metadata = $1::jsonb, updated_at = NOW() WHERE id = $2`,
    [JSON.stringify({ ...metadata, drive_folder_id: folder.id }), file.id],
  );
  return folder.id;
}

async function uploadStandaloneDocument({ fileId, docType, fileBase64, fileName, mimeType, user }) {
  if (!STANDALONE_DOC_TYPES.has(docType)) {
    throw buildError("Tipo de documento invalido", { code: "INVALID_STANDALONE_DOC_TYPE" });
  }
  if (!fileBase64 || !fileName) {
    throw buildError("Archivo requerido", { code: "STANDALONE_DOC_FILE_REQUIRED" });
  }
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    // Expedientes migrados del Sheets entran registrados con los documentos pendientes: se pueden completar despues.
    const header = await getFileHeaderById(fileId, client);
    const file = header.status === "registered" && header.metadata?.legacy_import
      ? header
      : await ensureEditableFile(fileId, user, client);
    if (!hasAnyRole(user, FILE_EDIT_ROLES)) {
      throw buildError("Tu rol no puede editar este expediente", { status: 403, code: "FORBIDDEN_CONSUMABLE_FILE_EDIT" });
    }
    if (file.origin_type !== "standalone") {
      throw buildError("Este expediente no admite documentos previos", { code: "STANDALONE_DOC_NOT_APPLICABLE" });
    }
    const folderId = await ensureStandaloneDriveFolder(file, client);
    const stored = await uploadBase64File(fileName, fileBase64, mimeType || "application/pdf", folderId);

    const standalone = file.metadata?.standalone && typeof file.metadata.standalone === "object"
      ? file.metadata.standalone
      : {};
    const nextDocuments = {
      ...(standalone.documents && typeof standalone.documents === "object" ? standalone.documents : {}),
      [docType]: {
        file_id: stored.id,
        file_name: fileName,
        uploaded_at: new Date().toISOString(),
        uploaded_by: user.id,
      },
    };
    const nextMetadata = {
      ...(file.metadata && typeof file.metadata === "object" ? file.metadata : {}),
      standalone: {
        ...standalone,
        drive_folder_id: folderId,
        documents: nextDocuments,
      },
    };
    if (nextMetadata.legacy_import) {
      nextMetadata.legacy_import = {
        ...nextMetadata.legacy_import,
        documents_pending: STANDALONE_REQUIRED_DOC_TYPES.some((type) => !nextDocuments[type]?.file_id),
      };
    }
    await client.query(
      `UPDATE public.consumable_files SET metadata = $1::jsonb, updated_at = NOW() WHERE id = $2`,
      [JSON.stringify(nextMetadata), fileId],
    );
    await client.query("COMMIT");
    return getFileDetail(fileId);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

// ponytail: mismo heuristico de deteccion de columnas que
// businessCase.controller.js#_detectXlsxColumns (parse-quantities-file). Duplicado a proposito:
// son modulos sin relacion, no vale la pena acoplar business-case <-> consumable-files por esto.
function _normalizeForMatch(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .toLowerCase();
}

// ponytail: "producto a entregar" / "producto a enviar" es el encabezado real que usa la
// plantilla de Business Case (ver businessCaseSheetSyncLocal.service.js#findHeaderRow) para la
// cantidad maxima comprometida — se prioriza sobre "cantidad"/"anual" (que es consumo anual,
// no el maximo). Si no aparece, se cae a los sinonimos genericos para Excel sueltos.
//
// Las pestanas de equipo del BC tienen 5+ filas de metadata (CLIENTE, FECHA, MODALIDAD...)
// ANTES de la tabla real de items (fila ~8+), asi que hay que evaluar cada fila candidata
// buscando nameCol+qtyCol juntas, no solo "la primera fila con 2 celdas de texto" (eso
// atrapaba la fila de metadata y nunca llegaba a la tabla real).
function _detectColumnsInRow(row) {
  const headers = (row || []).map((h) => _normalizeForMatch(String(h || "")));
  let nameCol = null;
  let qtyCol = null;
  let fallbackQtyCol = null;
  let detKitCol = null;
  headers.forEach((h, i) => {
    if (nameCol === null && (h === "nombre" || h === "reactivo" || h === "descripcion" || h === "producto" || h === "item" || h === "name" || h === "material" || h === "control" || h === "calibrador")) nameCol = i;
    if (qtyCol === null && (h.includes("productoaentregar") || h.includes("productoaenviar") || h.includes("maxima"))) qtyCol = i;
    if (fallbackQtyCol === null && (h.includes("anual") || h.includes("cantidad") || h === "qty")) fallbackQtyCol = i;
    // "DET/KIT" (determinaciones por kit/caja) — token real de la plantilla BC, ver
    // GENERIC_SHEET_TOKENS en businessCaseSheetSyncLocal.service.js.
    if (detKitCol === null && h === "detkit") detKitCol = i;
  });
  if (qtyCol === null) qtyCol = fallbackQtyCol;
  return { nameCol, qtyCol, detKitCol };
}

function _detectXlsxColumns(data) {
  const maxRows = Math.min(30, data.length);
  for (let i = 0; i < maxRows; i++) {
    const { nameCol, qtyCol, detKitCol } = _detectColumnsInRow(data[i]);
    if (nameCol !== null && qtyCol !== null) {
      return { headerRowIdx: i, nameCol, qtyCol, detKitCol };
    }
  }
  // ninguna fila tenia ambas columnas: usar la vieja heuristica generica como ultimo recurso.
  let headerRowIdx = 0;
  for (let i = 0; i < Math.min(6, data.length); i++) {
    const textCount = (data[i] || []).filter((c) => typeof c === "string" && c.trim().length > 1).length;
    if (textCount >= 2) { headerRowIdx = i; break; }
  }
  const { nameCol, qtyCol, detKitCol } = _detectColumnsInRow(data[headerRowIdx]);
  return { headerRowIdx, nameCol, qtyCol, detKitCol };
}

// ponytail: escaneo de la columna A buscando las etiquetas de la hoja "BC" del template de
// Business Case (mismas etiquetas que BC_LABEL_FIELD_MAP en businessCaseSheetSyncLocal.service.js,
// solo los 4 campos que le sirven a Control de Consumibles). A diferencia del parser de ese
// modulo (que busca la celda VACIA para escribir), aqui buscamos la celda CON VALOR para leer.
const BC_HEADER_LABEL_MAP = new Map([
  ["cliente", "client_name"],
  ["entidadcontratante", "contracting_entity"],
  ["codigodelproceso", "process_code"],
  ["objetodecontratacion", "contract_object"],
]);

function _readFilledCell(ws, rowNumber, startColumn = 2, endColumn = 5) {
  for (let col = startColumn; col <= endColumn; col += 1) {
    const address = `${String.fromCharCode(64 + col)}${rowNumber}`;
    const value = ws?.[address]?.v;
    if (value !== undefined && value !== null && String(value).trim()) return String(value).trim();
  }
  return "";
}

function _extractBcHeaderFields(workbook) {
  const result = {};
  for (const sheetName of workbook.SheetNames) {
    const ws = workbook.Sheets[sheetName];
    const data = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: "" });
    for (let row = 0; row < data.length; row++) {
      const label = _normalizeForMatch(String(data[row]?.[0] || ""));
      const fieldKey = BC_HEADER_LABEL_MAP.get(label);
      if (fieldKey && !result[fieldKey]) {
        result[fieldKey] = _readFilledCell(ws, row + 1);
      }
    }
    if (Object.keys(result).length === BC_HEADER_LABEL_MAP.size) break;
  }
  return result;
}

// ponytail: no existe un flujo de "solicitud de asignacion" en el sistema (solo asignacion
// directa restringida a jefe_operaciones, ver clients.service.js#assignClient). En vez de
// construir una entidad de aprobacion nueva, se reutiliza el mismo mecanismo de notificacion
// que ya usa este modulo (notifyOrderRecipients) para avisar a jefe_operaciones y que asigne
// desde la pantalla de Clientes que ya existe.
async function requestClientAssignment({ clientId, clientLabel, user }) {
  if (!hasAnyRole(user, STANDALONE_CREATE_ROLES)) {
    throw buildError("Tu rol no puede solicitar asignacion de clientes", {
      status: 403,
      code: "FORBIDDEN_CLIENT_ASSIGNMENT_REQUEST",
    });
  }
  const normalizedClientId = Number(clientId);
  if (!Number.isInteger(normalizedClientId)) {
    throw buildError("client_id invalido", { code: "INVALID_CLIENT_ID" });
  }
  const recipients = await listUsersByRoles(["jefe_operaciones", "jefe_de_operaciones"]);
  if (!recipients.length) {
    throw buildError("No hay jefe de operaciones activo para recibir la solicitud", {
      status: 409,
      code: "NO_ASSIGNMENT_RECIPIENTS",
    });
  }
  const requesterName = user.fullname || user.name || user.email || `Usuario #${user.id}`;
  await Promise.all(recipients.map((recipient) => notificationManager.sendNotification({
    userId: recipient.id,
    customTitle: "Solicitud de asignacion de cliente",
    customMessage: `${requesterName} solicita que se le asigne el cliente "${clientLabel || normalizedClientId}" (id ${normalizedClientId}) para un expediente de Control de Consumibles.`,
    type: "info",
    source: "consumable_files_client_assignment_request",
    priority: 2,
    data: {
      client_id: normalizedClientId,
      client_label: clientLabel || null,
      requested_by: user.id,
    },
    email: true,
    chat: false,
  })));
  return { ok: true, notified: recipients.length };
}

async function previewStandaloneBusinessCaseFile({ fileBase64, fileName, user }) {
  if (!hasAnyRole(user, STANDALONE_CREATE_ROLES)) {
    throw buildError("Tu rol no puede leer un business case resuelto", {
      status: 403,
      code: "FORBIDDEN_STANDALONE_BC_PREVIEW",
    });
  }
  if (!fileBase64 || !fileName) {
    throw buildError("Archivo requerido", { code: "STANDALONE_DOC_FILE_REQUIRED" });
  }
  let workbook;
  try {
    workbook = XLSX.read(Buffer.from(fileBase64, "base64"), { type: "buffer", raw: false });
  } catch {
    throw buildError("No se pudo leer el archivo. Verifica que sea un Excel o CSV valido.", { code: "STANDALONE_BC_FILE_UNREADABLE" });
  }

  const header = _extractBcHeaderFields(workbook);

  let clientMatch = null;
  if (header.client_name) {
    const { rows } = await db.query(
      `SELECT
         cr.id,
         cr.commercial_name,
         ca.assigned_to_email AS advisor_email,
         COALESCE(u.fullname, u.name, ca.assigned_to_email) AS advisor_name
       FROM public.client_requests cr
       LEFT JOIN public.client_assignments ca
         ON ca.client_request_id = cr.id
        AND ca.is_active = TRUE
        AND (ca.starts_at IS NULL OR ca.starts_at <= NOW())
        AND (ca.ends_at IS NULL OR ca.ends_at >= NOW())
       LEFT JOIN public.users u ON LOWER(u.email) = LOWER(ca.assigned_to_email)
       WHERE cr.commercial_name ILIKE $1
       LIMIT 2`,
      [`%${header.client_name}%`],
    );
    if (rows.length === 1) {
      clientMatch = {
        id: rows[0].id,
        label: rows[0].commercial_name,
        advisor_email: rows[0].advisor_email || null,
        advisor_name: rows[0].advisor_name || null,
      };
    }
  }

  const sheetItems = [];
  const sheetDiagnostics = [];
  for (const sheetName of workbook.SheetNames) {
    const ws = workbook.Sheets[sheetName];
    const data = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: "" });
    if (!data.length) {
      sheetDiagnostics.push({ sheet_name: sheetName, empty: true });
      continue;
    }
    const { headerRowIdx, nameCol, qtyCol, detKitCol } = _detectXlsxColumns(data);
    const diag = {
      sheet_name: sheetName,
      header_row_index: headerRowIdx,
      header_row_raw: data[headerRowIdx] || [],
      name_col: nameCol,
      qty_col: qtyCol,
      det_kit_col: detKitCol,
      rows_after_header: Math.max(0, data.length - (headerRowIdx + 1)),
    };
    if (nameCol === null || qtyCol === null) {
      diag.item_count_gt0 = 0;
      diag.item_count_total = 0;
      sheetDiagnostics.push(diag);
      continue;
    }
    const items = [];
    let totalRowsSeen = 0;
    for (let i = headerRowIdx + 1; i < data.length; i++) {
      const row = data[i];
      const rawName = String(row[nameCol] || "").trim();
      if (!rawName) continue;
      totalRowsSeen++;
      const qtyRaw = String(row[qtyCol] || "").replace(",", ".").replace(/[^0-9.]/g, "");
      const qty = parseFloat(qtyRaw);
      // solo cuenta si de verdad sincronizaria una cantidad maxima (>0); una hoja con
      // filas en 0 no aporta nada real y no deberia mostrarse como "equipo detectado".
      if (!Number.isFinite(qty) || qty <= 0) continue;
      items.push({ item_name: rawName, max_units: Math.round(qty) });
    }
    diag.item_count_gt0 = items.length;
    diag.item_count_total = totalRowsSeen;
    sheetDiagnostics.push(diag);
    if (items.length) sheetItems.push({ sheet_name: sheetName, item_count: items.length });
  }

  const equipmentMatches = [];
  if (sheetItems.length) {
    const { rows: equipmentRows } = await db.query(
      `SELECT id, COALESCE(NULLIF(name, ''), NULLIF(model, ''), NULLIF(description, ''), CONCAT('Equipo #', id)) AS label
         FROM public.equipment_models`,
    );
    // ponytail: una pestana puede representar varios equipos combinados (ej. "C303 C503"
    // cubre cobas Pure 303 + cobas Pro 503). El nombre corto de la pestana no hace substring
    // match contra el nombre largo del catalogo, asi que se matchea por codigo numerico
    // (3+ digitos) compartido en vez de texto completo.
    // Los codigos se extraen del texto ORIGINAL (sin normalizar) porque normalizeForMatch
    // quita espacios/simbolos primero y eso fusiona numeros separados (ej. "8000 <801>" ->
    // "8000801" en vez de "8000" y "801" por separado).
    // IMPORTANTE: el match exige que TODOS los codigos del equipo esten en la hoja (subconjunto),
    // no que "alguno" coincida. El catalogo tiene equipos "combo" (ej. "cobas Pure <303 + 402>",
    // codigos {303,402}) que integran dos modulos — con un match por "algun codigo comparte" ese
    // combo terminaba marcando match parcial con AMBAS hojas individuales (303 con la hoja de
    // 303, 402 con la de 402), aunque el combo nunca aparece completo en ninguna de las dos.
    // Exigir subconjunto excluye esos falsos positivos: el combo solo matchea si su nombre de
    // hoja trae sus dos codigos juntos.
    // El codigo real siempre va entre "< >" en este catalogo (ej. "cobas Pure <303>"). El resto
    // del nombre puede traer otro numero que NO es codigo (ej. "cobas 8000 <801>": 8000 es la
    // serie del modelo, no un codigo) — si se extraen digitos de todo el texto, ese numero de
    // serie rompe el subconjunto y da falso negativo. Por eso se extrae solo lo que esta dentro
    // de los "< >"; si no hay brackets, se cae a extraer del texto completo.
    const equipmentWithCodes = equipmentRows.map((row) => {
      const bracketMatch = String(row.label).match(/<([^>]+)>/);
      const codeSource = bracketMatch ? bracketMatch[1] : String(row.label);
      return { ...row, codes: new Set((codeSource.match(/\d{3,}/g)) || []) };
    });
    for (const sheet of sheetItems) {
      const sheetCodes = new Set((String(sheet.sheet_name).match(/\d{3,}/g)) || []);
      const matches = equipmentWithCodes.filter((row) => (
        row.codes.size && Array.from(row.codes).every((code) => sheetCodes.has(code))
      ));
      equipmentMatches.push({
        sheet_name: sheet.sheet_name,
        item_count: sheet.item_count,
        equipment_ids: matches.map((row) => row.id),
        equipment_labels: matches.map((row) => row.label),
      });
    }
  }

  return {
    process_code: header.process_code || null,
    contracting_entity: header.contracting_entity || null,
    contract_object: header.contract_object || null,
    client_name_raw: header.client_name || null,
    client_match: clientMatch,
    equipment_matches: equipmentMatches,
    sheet_diagnostics: sheetDiagnostics,
  };
}

async function importStandaloneBusinessCaseFile({ fileId, sectionId, fileBase64, fileName, mimeType, user }) {
  if (!fileBase64 || !fileName) {
    throw buildError("Archivo requerido", { code: "STANDALONE_DOC_FILE_REQUIRED" });
  }
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    const file = await ensureEditableFile(fileId, user, client);
    if (file.origin_type !== "standalone") {
      throw buildError("Este expediente no admite carga de business case", { code: "STANDALONE_DOC_NOT_APPLICABLE" });
    }
    if (sectionId) {
      const section = await getSectionById(sectionId, client);
      if (!section || section.consumable_file_id !== fileId) {
        throw buildError("Subexpediente invalido", { code: "SECTION_NOT_FOUND" });
      }
    }

    let workbook;
    try {
      workbook = XLSX.read(Buffer.from(fileBase64, "base64"), { type: "buffer", raw: false });
    } catch {
      throw buildError("No se pudo leer el archivo. Verifica que sea un Excel o CSV valido.", { code: "STANDALONE_BC_FILE_UNREADABLE" });
    }

    // ponytail: sin sectionId (ej. justo tras crear el expediente) se aplica sobre todas
    // las lineas del expediente en vez de exigir subir el archivo una vez por subexpediente.
    const { rows: existingLines } = sectionId
      ? await client.query(
        `SELECT id, item_name, units_per_box, box_qty, max_units FROM public.consumable_file_lines WHERE consumable_file_section_id = $1`,
        [sectionId],
      )
      : await client.query(
        `SELECT l.id, l.item_name, l.units_per_box, l.box_qty, l.max_units
           FROM public.consumable_file_lines l
           INNER JOIN public.consumable_file_sections s ON s.id = l.consumable_file_section_id
          WHERE s.consumable_file_id = $1`,
        [fileId],
      );
    const byNormName = new Map();
    existingLines.forEach((line) => {
      const key = _normalizeForMatch(line.item_name);
      if (key && !byNormName.has(key)) byNormName.set(key, line);
    });

    const matched = [];
    const unmatchedNames = [];
    for (const sheetName of workbook.SheetNames) {
      const ws = workbook.Sheets[sheetName];
      const data = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: "" });
      if (!data.length) continue;
      const { headerRowIdx, nameCol, qtyCol, detKitCol } = _detectXlsxColumns(data);
      if (nameCol === null || qtyCol === null) continue;
      for (let i = headerRowIdx + 1; i < data.length; i++) {
        const row = data[i];
        const rawName = String(row[nameCol] || "").trim();
        if (!rawName) continue;
        // qty = "CANTIDADES MAXIMAS / CAJA" (columna PRODUCTO A ENTREGAR/ENVIAR del BC).
        // qty <= 0 se salta: no hay nada real que sincronizar para esa fila.
        const qtyRaw = String(row[qtyCol] || "").replace(",", ".").replace(/[^0-9.]/g, "");
        const qty = parseFloat(qtyRaw);
        if (!Number.isFinite(qty) || qty <= 0) continue;
        // Algunos BC traen los encabezados DESCRIPCION / I.D invertidos respecto de los datos:
        // si el nombre no coincide, se prueba con las demas celdas previas a la cantidad.
        const line = byNormName.get(_normalizeForMatch(rawName))
          || row.slice(0, qtyCol).map((cell) => byNormName.get(_normalizeForMatch(String(cell || "")))).find(Boolean);
        if (!line) {
          unmatchedNames.push(rawName);
          continue;
        }
        // DET/KIT tambien se lee del archivo; si la fila no lo trae, se conserva lo que ya
        // tenia la linea (nunca se inventa un valor).
        const detKitRaw = detKitCol !== null ? String(row[detKitCol] || "").replace(",", ".").replace(/[^0-9.]/g, "") : "";
        const detKit = parseFloat(detKitRaw);
        const unitsPerBox = Number.isFinite(detKit) && detKit > 0 ? detKit : Number(line.units_per_box || 1);
        const boxQty = Math.round(qty);
        const maxUnits = Number((unitsPerBox * boxQty).toFixed(3));
        await client.query(
          `UPDATE public.consumable_file_lines
              SET units_per_box = $1, box_qty = $2, max_units = $3, updated_at = NOW()
            WHERE id = $4`,
          [unitsPerBox, boxQty, maxUnits, line.id],
        );
        matched.push({ line_id: line.id, item_name: line.item_name, units_per_box: unitsPerBox, box_qty: boxQty, max_units: maxUnits });
      }
    }

    const folderId = await ensureStandaloneDriveFolder(file, client);
    const stored = await uploadBase64File(fileName, fileBase64, mimeType || "application/octet-stream", folderId);
    const standalone = file.metadata?.standalone && typeof file.metadata.standalone === "object"
      ? file.metadata.standalone
      : {};
    const nextMetadata = {
      ...(file.metadata && typeof file.metadata === "object" ? file.metadata : {}),
      standalone: {
        ...standalone,
        drive_folder_id: folderId,
        business_case_file: {
          file_id: stored.id,
          file_name: fileName,
          uploaded_at: new Date().toISOString(),
          uploaded_by: user.id,
          matched_count: matched.length,
          unmatched_count: unmatchedNames.length,
        },
      },
    };
    await client.query(
      `UPDATE public.consumable_files SET metadata = $1::jsonb, updated_at = NOW() WHERE id = $2`,
      [JSON.stringify(nextMetadata), fileId],
    );

    await client.query("COMMIT");
    const detail = await getFileDetail(fileId);
    return { ...detail, import_summary: { matched, unmatched_names: unmatchedNames } };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function cancelFile({ fileId, user, reason = null }) {
  if (!hasAnyRole(user, LIFECYCLE_ROLES)) {
    throw buildError("Tu rol no puede cancelar expedientes de consumibles", {
      status: 403,
      code: "FORBIDDEN_CONSUMABLE_FILE_CANCEL",
    });
  }
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    const file = await getFileHeaderById(fileId, client);
    if (file.status === "cancelled") {
      throw buildError("El expediente ya se encuentra cancelado", {
        status: 409,
        code: "CONSUMABLE_FILE_ALREADY_CANCELLED",
      });
    }
    const { rows: orders } = await client.query(
      `SELECT id, status
         FROM public.consumable_orders
        WHERE consumable_file_id = $1
        FOR UPDATE`,
      [fileId],
    );
    const blockedOrder = orders.find((order) => ["approved", "partially_dispatched", "dispatched"].includes(String(order.status || "").toLowerCase()));
    if (blockedOrder) {
      throw buildError("No se puede cancelar el expediente porque tiene pedidos aprobados o despachados", {
        status: 409,
        code: "CONSUMABLE_FILE_CANCEL_BLOCKED_BY_ORDER",
      });
    }
    if (orders.length) {
      await client.query(
        `UPDATE public.consumable_orders
            SET status = 'cancelled',
                notes = COALESCE(notes, '') || CASE WHEN $2::text IS NOT NULL THEN CONCAT(E'\\n\\nCancelado administrativamente: ', $2::text) ELSE '' END,
                updated_at = NOW()
          WHERE consumable_file_id = $1`,
        [fileId, normalizeText(reason)],
      );
    }
    await client.query(
      `UPDATE public.consumable_files
          SET status = 'cancelled',
              metadata = jsonb_set(COALESCE(metadata, '{}'::jsonb), '{cancellation_reason}', to_jsonb(COALESCE($2::text, 'cancelled')), true),
              updated_at = NOW()
        WHERE id = $1`,
      [fileId, normalizeText(reason)],
    );
    await client.query("COMMIT");
    return getFileDetail(fileId);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function searchCatalog({ q = "", type = null, limit = 20 }) {
  const params = [];
  const where = [];
  const normalizedQ = normalizeText(q);
  if (normalizedQ) {
    params.push(`%${normalizedQ.toLowerCase()}%`);
    where.push(`(LOWER(name) LIKE $${params.length} OR LOWER(COALESCE(supplier_code, '')) LIKE $${params.length})`);
  }
  const normalizedType = normalizeText(type);
  if (normalizedType) {
    params.push(normalizeItemType(normalizedType));
    where.push(`type = $${params.length}`);
  }
  params.push(Math.min(100, Math.max(1, Number(limit || 20))));
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const { rows } = await db.query(
    `SELECT id, name, type, supplier_code, units_per_kit, unit_price, metadata
       FROM public.catalog_consumables
       ${whereSql}
      ORDER BY name ASC
      LIMIT $${params.length}`,
    params,
  );
  return rows;
}

async function notifyOrderRecipients({ file, order, hasExtra, detail = null }) {
  try {
    // Con excedente, backoffice espera la aprobacion de operaciones (se le avisa al aprobar).
    const rows = await listUsersByRoles(hasExtra ? ["jefe_operaciones"] : ["jefe_operaciones", ...BILLING_ROLES]);
    if (!rows.length) return;
    const orderSummary = buildOrderLinesSummary(file, order, detail);
    await Promise.all(rows.map((user) => notificationManager.sendNotification({
      userId: user.id,
      customTitle: hasExtra ? "Pedido de consumibles con excedente" : "Nuevo pedido de consumibles",
      customMessage: `Proceso: ${file.process_name}. Periodo: ${order.period}. Pedido #${order.order_number ?? order.id}. ${orderSummary}. Abrir: ${buildWorkspacePath(file)}`,
      type: hasExtra ? "warning" : "info",
      source: "consumable_files_order",
      priority: 2,
      data: {
        consumable_file_id: file.id,
        consumable_order_id: order.id,
        period: order.period,
        has_extra: hasExtra,
        workspace_path: buildWorkspacePath(file),
      },
      email: true,
      chat: false,
    })));
  } catch (error) {
    logger.warn({ error: error.message, fileId: file.id, orderId: order.id }, "No se pudo notificar pedido de consumibles");
  }
}

async function notifyExtraReviewed({ file, order, decision, detail = null }) {
  try {
    const recipientIds = new Set();
    if (order?.requested_by) recipientIds.add(String(order.requested_by));
    const logisticsUsers = decision === "approved"
      ? await listUsersByRoles(BILLING_ROLES)
      : [];
    logisticsUsers.forEach((user) => recipientIds.add(String(user.id)));
    if (!recipientIds.size) return;
    const title = decision === "approved"
      ? "Excedente de consumibles aprobado"
      : "Excedente de consumibles rechazado";
    const message = `Proceso: ${file.process_name}. Pedido #${order.order_number ?? order.id}. El excedente fue ${decision === "approved" ? "aprobado" : "rechazado"}. ${buildOrderLinesSummary(file, order, detail)}. Abrir: ${buildWorkspacePath(file)}`;
    await Promise.all(Array.from(recipientIds).map((userId) => notificationManager.sendNotification({
      userId,
      customTitle: title,
      customMessage: message,
      type: decision === "approved" ? "info" : "warning",
      source: "consumable_files_extra_review",
      priority: 2,
      data: {
        consumable_file_id: file.id,
        consumable_order_id: order.id,
        decision,
        workspace_path: buildWorkspacePath(file),
      },
      email: true,
      chat: false,
    })));
  } catch (error) {
    logger.warn({ error: error.message, fileId: file?.id || null, orderId: order?.id || null }, "No se pudo notificar revision de excedente");
  }
}

async function notifyDispatchRegistered({ file, order, detail = null }) {
  try {
    const recipientIds = new Set();
    if (order?.requested_by) recipientIds.add(String(order.requested_by));
    const opsUsers = await listUsersByRoles(["jefe_operaciones", ...BILLING_ROLES]);
    opsUsers.forEach((user) => recipientIds.add(String(user.id)));
    if (!recipientIds.size) return;
    await Promise.all(Array.from(recipientIds).map((userId) => notificationManager.sendNotification({
      userId,
      customTitle: "Despacho de consumibles registrado",
      customMessage: `Proceso: ${file.process_name}. Pedido #${order.order_number ?? order.id}. Estado actual: ${String(order.status || "").replace(/_/g, " ")}. ${buildOrderLinesSummary(file, order, detail)}. Abrir: ${buildWorkspacePath(file)}`,
      type: order.status === "dispatched" ? "success" : "info",
      source: "consumable_files_dispatch",
      priority: 1,
      data: {
        consumable_file_id: file.id,
        consumable_order_id: order.id,
        order_status: order.status,
        workspace_path: buildWorkspacePath(file),
      },
      // Correo solo a quien pidio; operaciones y backoffice lo ven en push/SPI (evita saturar el correo).
      email: String(userId) === String(order?.requested_by || ""),
      chat: false,
    })));
  } catch (error) {
    logger.warn({ error: error.message, fileId: file?.id || null, orderId: order?.id || null }, "No se pudo notificar despacho de consumibles");
  }
}

async function createOrder({ fileId, period, notes = null, extraReason = null, lines = [], user }) {
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    const file = await getFileHeaderById(fileId, client);
    if (file.status !== "registered") {
      throw buildError("El expediente debe estar registrado para crear pedidos", {
        status: 409,
        code: "CONSUMABLE_FILE_NOT_REGISTERED",
      });
    }
    // Crédito del cliente en FAM ERP: aplica a los pedidos del SPI y a los de LabControl (el puente llega aquí). Apagado por omisión.
    if (erpCredit.isEnabled()) {
      const clientId = file.client_id || file.metadata?.standalone?.client_id || null;
      const ruc = clientId ? (await client.query("SELECT ruc_cedula FROM public.client_requests WHERE id = $1", [clientId])).rows[0]?.ruc_cedula : null;
      await erpCredit.assertClientCredit({ ruc, context: `SPI · pedido ${normalizeText(period) || ""} · expediente ${fileId}` });
    }
    if (!canOrderOnFile(user, file)) {
      throw buildError("Tu rol no puede crear pedidos en este expediente", {
        status: 403,
        code: "FORBIDDEN_CONSUMABLE_ORDER_CREATE",
      });
    }
    const normalizedPeriod = normalizeText(period);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(normalizedPeriod || "")) {
      throw buildError("El periodo debe tener formato AAAA-MM", {
        code: "ORDER_PERIOD_REQUIRED",
      });
    }
    const normalizedLines = Array.isArray(lines)
      ? lines
        .map((row) => ({
          consumable_file_line_id: Number(row.consumable_file_line_id || row.file_line_id || row.id),
          requested_new_units: Number(row.requested_new_units ?? row.requested_units ?? 0),
          request_mode: ["kit", "unit", "det"].includes(row.request_mode) ? row.request_mode : null,
          request_qty: Number.isFinite(Number(row.request_qty)) && row.request_qty !== null && row.request_qty !== "" ? Number(row.request_qty) : null,
        }))
        .filter((row) => Number.isFinite(row.consumable_file_line_id) && Number.isFinite(row.requested_new_units) && row.requested_new_units >= 0)
      : [];
    if (!normalizedLines.length) {
      throw buildError("Debes enviar al menos una linea para el pedido", {
        code: "ORDER_LINES_REQUIRED",
      });
    }

    const openCarryover = await getOpenCarryoverMap(fileId, client);
    for (const lineId of openCarryover.keys()) {
      if (!normalizedLines.some((row) => row.consumable_file_line_id === lineId)) normalizedLines.push({ consumable_file_line_id: lineId, requested_new_units: 0 });
    }
    const lineIds = normalizedLines.map((row) => row.consumable_file_line_id);
    const { rows: fileLines } = await client.query(
      `SELECT
         l.*,
         s.consumable_file_id
       FROM public.consumable_file_lines l
       INNER JOIN public.consumable_file_sections s ON s.id = l.consumable_file_section_id
       WHERE s.consumable_file_id = $1
         AND l.id = ANY($2::bigint[])
       ORDER BY l.id ASC
       FOR UPDATE`,
      [fileId, lineIds],
    );
    if (fileLines.length !== lineIds.length) {
      throw buildError("Una o mas lineas no pertenecen al expediente", {
        code: "ORDER_LINE_NOT_ALLOWED",
      });
    }

    const splittableInOrder = await getUnitFactorMap(fileLines.map((row) => row.catalog_consumable_id), client);
    for (const requested of normalizedLines) {
      const fileLine = fileLines.find((row) => Number(row.id) === requested.consumable_file_line_id);
      const perKit = Number(fileLine?.units_per_box || 0);
      if (requested.requested_new_units > 0 && perKit > 1 && !splittableInOrder.has(Number(fileLine.catalog_consumable_id))
        && !sellsByUnit(fileLine.item_type) && !isWholeKits(requested.requested_new_units, perKit)) {
        throw buildError(`${fileLine.item_name} se pide en kits completos de ${round3(perKit)} ${normalizeItemType(fileLine.item_type) === "reactivo" ? "det" : "u"}: un kit no se puede partir`, {
          status: 400,
          code: "ORDER_PARTIAL_KIT",
        });
      }
    }

    const baseConsumption = await getBaseConsumptionMap(fileId, client);
    const { rows: carryoverRows } = await client.query(
      `SELECT
         dl.id AS dispatch_line_id,
         ol.consumable_file_line_id,
         dl.pending_units
       FROM public.consumable_dispatch_lines dl
       INNER JOIN public.consumable_order_lines ol ON ol.id = dl.consumable_order_line_id
       INNER JOIN public.consumable_orders o ON o.id = dl.consumable_order_id
       WHERE o.consumable_file_id = $1
         AND dl.pending_units > 0
         AND dl.carried_forward_order_id IS NULL
       FOR UPDATE`,
      [fileId],
    );
    const carryoverByLine = new Map();
    const carryoverDispatchIdsByLine = new Map();
    for (const row of carryoverRows) {
      const lineId = Number(row.consumable_file_line_id);
      carryoverByLine.set(lineId, Number((Number(carryoverByLine.get(lineId) || 0) + Number(row.pending_units || 0)).toFixed(3)));
      if (!carryoverDispatchIdsByLine.has(lineId)) carryoverDispatchIdsByLine.set(lineId, []);
      carryoverDispatchIdsByLine.get(lineId).push(Number(row.dispatch_line_id));
    }
    const replenishRows = await listOpenReplenishments(fileId, client, true);
    for (const row of replenishRows) {
      const lineId = Number(row.consumable_file_line_id);
      carryoverByLine.set(lineId, round3(Number(carryoverByLine.get(lineId) || 0) + Number(row.units)));
    }

    const { rows: orderRows } = await client.query(
      `INSERT INTO public.consumable_orders (
         consumable_file_id,
         period,
         status,
         notes,
         submitted_at,
         requested_by,
         created_at,
         updated_at
       ) VALUES ($1, $2, 'draft', $3, NOW(), $4, NOW(), NOW())
       RETURNING *`,
      [fileId, normalizedPeriod, normalizeText(notes), user.id],
    );
    const order = orderRows[0];

    let hasExtra = false;
    for (const requested of normalizedLines) {
      const fileLine = fileLines.find((row) => Number(row.id) === requested.consumable_file_line_id);
      const carryoverUnits = Number(carryoverByLine.get(requested.consumable_file_line_id) || 0);
      const maxUnits = Number(fileLine.max_units || 0);
      const baseConsumed = Number(baseConsumption.get(requested.consumable_file_line_id) || 0);
      const availableBefore = Math.max(0, Number((maxUnits - baseConsumed).toFixed(3)));
      const baseRequested = Math.min(availableBefore, Number(requested.requested_new_units || 0));
      const extraRequested = Math.max(0, Number((requested.requested_new_units - baseRequested).toFixed(3)));
      if (extraRequested > 0) hasExtra = true;
      const requestedUnits = Number((carryoverUnits + requested.requested_new_units).toFixed(3));

      await client.query(
        `INSERT INTO public.consumable_order_lines (
           consumable_order_id,
           consumable_file_line_id,
           carryover_units,
           requested_new_units,
           requested_units,
           available_before_request,
           base_requested_units,
           extra_requested_units,
           approved_extra_units,
           extra_status,
           request_mode,
           request_qty,
           created_at,
           updated_at
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW(), NOW()
         )`,
        [
          order.id,
          requested.consumable_file_line_id,
          carryoverUnits,
          Number(requested.requested_new_units.toFixed(3)),
          requestedUnits,
          availableBefore,
          Number(baseRequested.toFixed(3)),
          extraRequested,
          // Por linea: hasExtra se acumula en el bucle y dejaba pendientes las lineas sin excedente.
          extraRequested > 0 ? null : 0,
          extraRequested > 0 ? "pending" : null,
          requested.request_mode,
          requested.request_mode ? requested.request_qty : null,
        ],
      );
    }

    if (replenishRows.length) {
      await client.query(
        "UPDATE public.consumable_replenishments SET carried_forward_order_id = $1 WHERE id = ANY($2::int[])",
        [order.id, replenishRows.map((row) => Number(row.id))],
      );
    }
    if (carryoverRows.length) {
      await client.query(
        `UPDATE public.consumable_dispatch_lines
            SET carried_forward_order_id = $1,
                carried_forward_at = NOW()
          WHERE id = ANY($2::bigint[])`,
        [order.id, carryoverRows.map((row) => Number(row.dispatch_line_id))],
      );
      // El pendiente ya vive en el pedido nuevo: el pedido origen se cierra para que no
      // pueda despacharse dos veces el mismo faltante.
      await client.query(
        `UPDATE public.consumable_orders o
            SET status = 'dispatched',
                updated_at = NOW()
          WHERE o.status = 'partially_dispatched'
            AND o.id IN (
              SELECT DISTINCT dl.consumable_order_id
                FROM public.consumable_dispatch_lines dl
               WHERE dl.id = ANY($1::bigint[])
            )`,
        [carryoverRows.map((row) => Number(row.dispatch_line_id))],
      );
    }

    // Pasar del saldo del contrato solo es posible como excedente justificado, que aprueba operaciones.
    if (hasExtra) {
      const reason = normalizeText(extraReason);
      if (!reason || reason.length < 10) {
        throw buildError("El excedente necesita un motivo (minimo 10 caracteres) para que operaciones lo apruebe", {
          status: 400, code: "EXTRA_REASON_REQUIRED",
        });
      }
      await client.query(
        "UPDATE public.consumable_orders SET notes = $2 WHERE id = $1",
        [order.id, [`Motivo del excedente: ${reason.slice(0, 1000)}`, normalizeText(notes)].filter(Boolean).join("\n")],
      );
    }

    const nextStatus = hasExtra ? "extra_pending" : "approved";
    await client.query(
      `UPDATE public.consumable_orders
          SET status = $2,
              approved_at = CASE WHEN $2 = 'approved' THEN NOW() ELSE NULL END,
              approved_by = CASE WHEN $2 = 'approved' THEN $3::integer ELSE NULL END,
              updated_at = NOW()
        WHERE id = $1`,
      [order.id, nextStatus, hasExtra ? null : user.id],
    );

    await client.query("COMMIT");
    const detail = await getFileDetail(fileId);
    const refreshedOrder = detail.orders.find((row) => row.id === Number(order.id)) || { id: Number(order.id), period: normalizedPeriod };
    await notifyOrderRecipients({ file, order: refreshedOrder, hasExtra, detail });
    await notifyExhaustedLines(detail, refreshedOrder);
    return detail;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function reviewExtra({ orderId, decision, lines = [], notes = null, user }) {
  if (!hasAnyRole(user, ORDER_REVIEW_ROLES)) {
    throw buildError("Tu rol no puede revisar excedentes", {
      status: 403,
      code: "FORBIDDEN_EXTRA_REVIEW",
    });
  }
  const normalizedDecision = String(decision || "").trim().toLowerCase();
  if (!["approved", "rejected"].includes(normalizedDecision)) {
    throw buildError("decision invalida", {
      code: "INVALID_EXTRA_DECISION",
    });
  }
  const reviewNotes = normalizeText(notes);
  if (!reviewNotes || reviewNotes.length < 5) {
    throw buildError("Indica el motivo de la decision (minimo 5 caracteres): el asesor lo ve en el pedido", { code: "EXTRA_REVIEW_NOTES_REQUIRED" });
  }
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query(
      `SELECT *
         FROM public.consumable_orders
        WHERE id = $1
        FOR UPDATE`,
      [orderId],
    );
    if (!rows.length) {
      throw buildError("Pedido no encontrado", {
        status: 404,
        code: "CONSUMABLE_ORDER_NOT_FOUND",
      });
    }
    const order = rows[0];
    if (order.status !== "extra_pending") {
      throw buildError("El pedido no esta pendiente de revision de excedentes", {
        status: 409,
        code: "ORDER_NOT_EXTRA_PENDING",
      });
    }
    const requestedLines = Array.isArray(lines) ? lines : [];
    const customById = new Map(
      requestedLines
        .map((line) => [Number(line.order_line_id || line.id), line])
        .filter(([lineId]) => Number.isFinite(lineId)),
    );
    const { rows: orderLines } = await client.query(
      `SELECT *
         FROM public.consumable_order_lines
        WHERE consumable_order_id = $1
        FOR UPDATE`,
      [orderId],
    );
    // Lo nuevo del pedido (base + excedente aprobado) sale en kits completos, como al pedir:
    // si la revision deja una fraccion de kit se redondea hacia abajo y lo sobrante vuelve al saldo.
    const { rows: kitRows } = await client.query(
      `SELECT ol.id, l.item_name, l.item_type, l.units_per_box, l.catalog_consumable_id
         FROM public.consumable_order_lines ol
         JOIN public.consumable_file_lines l ON l.id = ol.consumable_file_line_id
        WHERE ol.consumable_order_id = $1`,
      [orderId],
    );
    const kitByLine = new Map(kitRows.map((row) => [Number(row.id), row]));
    const splittable = await getUnitFactorMap(kitRows.map((row) => row.catalog_consumable_id), client);
    const adjustments = [];
    for (const line of orderLines) {
      const extraRequested = Number(line.extra_requested_units || 0);
      if (extraRequested <= 0) continue;
      const custom = customById.get(Number(line.id));
      let approvedExtraUnits = 0;
      if (normalizedDecision === "approved") {
        approvedExtraUnits = custom && custom.approved_extra_units !== undefined
          ? Math.max(0, Math.min(extraRequested, Number(custom.approved_extra_units || 0)))
          : extraRequested;
      }
      let baseUnits = Number(line.base_requested_units || 0);
      const kit = kitByLine.get(Number(line.id));
      const perKit = Number(kit?.units_per_box || 0);
      if (perKit > 1 && !splittable.has(Number(kit.catalog_consumable_id)) && !sellsByUnit(kit.item_type) && !isWholeKits(baseUnits + approvedExtraUnits, perKit)) {
        const wholeTotal = Math.floor((baseUnits + approvedExtraUnits) / perKit + 1e-6) * perKit;
        const before = baseUnits + approvedExtraUnits;
        if (wholeTotal >= baseUnits) approvedExtraUnits = round3(wholeTotal - baseUnits);
        else { baseUnits = wholeTotal; approvedExtraUnits = 0; }
        adjustments.push(`${kit.item_name}: ${round3(before)} -> ${round3(wholeTotal)} (kits completos de ${round3(perKit)})`);
      }
      const nextStatus = approvedExtraUnits > 0 ? "approved" : "rejected";
      await client.query(
        `UPDATE public.consumable_order_lines
            SET approved_extra_units = $2,
                extra_status = $3,
                base_requested_units = $4,
                updated_at = NOW()
          WHERE id = $1`,
        [line.id, approvedExtraUnits, nextStatus, baseUnits],
      );
    }
    const finalNotes = adjustments.length ? `${reviewNotes} · Ajustado a kits completos: ${adjustments.join("; ")}` : reviewNotes;
    await client.query(
      `UPDATE public.consumable_orders
          SET status = 'approved',
              approved_at = NOW(),
              approved_by = $2,
              extra_review_notes = $3,
              extra_reviewed_by = $2,
              extra_reviewed_at = NOW(),
              updated_at = NOW()
        WHERE id = $1`,
      [orderId, user.id, finalNotes],
    );
    await client.query("COMMIT");
    const detail = await getFileDetail(order.consumable_file_id);
    const refreshedOrder = detail.orders.find((row) => row.id === Number(orderId)) || { id: Number(orderId), requested_by: order.requested_by };
    await notifyExtraReviewed({
      file: detail.file,
      order: refreshedOrder,
      decision: normalizedDecision,
      detail,
    });
    await notifyExhaustedLines(detail, refreshedOrder);
    return detail;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Inventario del ERP para registrar un egreso: la carga vigente debe ser posterior al pedido y al ultimo
 * egreso registrado (cada egreso cambia las existencias). Devuelve { ready, uploaded_at, required_after, import_id }.
 */
async function getEgresoInventoryCheck(orderId, client = null) {
  const { rows: [row] } = await queryWithClient(
    client,
    `SELECT i.id AS import_id, i.uploaded_at,
            GREATEST(o.created_at,
                     (SELECT MAX(egreso_at) FROM public.consumable_dispatch_shipments),
                     (SELECT MAX(dispatched_at) FROM public.consumable_dispatch_lines)) AS required_after
       FROM public.consumable_orders o
       LEFT JOIN public.product_inventory_imports i ON i.is_current
      WHERE o.id = $1`,
    [orderId],
  );
  if (!row) throw buildError("Pedido no encontrado", { status: 404, code: "CONSUMABLE_ORDER_NOT_FOUND" });
  const ready = Boolean(row.uploaded_at) && new Date(row.uploaded_at) > new Date(row.required_after);
  return { ready, import_id: row.import_id ? Number(row.import_id) : null, uploaded_at: row.uploaded_at || null, required_after: row.required_after };
}

// Egreso + factura (backoffice_comercial). Lo despacha despues jefe_logistica (shipDispatch).
function validateEgresoPdf({ base64, name, mimeType }) {
  const content = String(base64 || "").replace(/^data:[^;]+;base64,/i, "").replace(/\s/g, "");
  const fileName = normalizeText(name);
  if (!content || !fileName) {
    throw buildError("Debes subir el PDF del egreso", { status: 400, code: "EGRESO_PDF_REQUIRED" });
  }
  if (mimeType !== "application/pdf" || !/\.pdf$/i.test(fileName)) {
    throw buildError("El comprobante del egreso debe ser un archivo PDF", { status: 400, code: "EGRESO_PDF_INVALID" });
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(content) || content.length % 4 !== 0) {
    throw buildError("El PDF del egreso no tiene un formato valido", { status: 400, code: "EGRESO_PDF_INVALID" });
  }
  const buffer = Buffer.from(content, "base64");
  if (buffer.length < 5 || buffer.subarray(0, 5).toString("ascii") !== "%PDF-") {
    throw buildError("El comprobante del egreso debe ser un PDF valido", { status: 400, code: "EGRESO_PDF_INVALID" });
  }
  return { base64: content, fileName: fileName.slice(0, 180), mimeType };
}

async function dispatchOrder({ orderId, lines = [], notes = null, egresoNumber = null, egresoDate = null, invoiceNumber = null, invoiceDate = null,
  egresoPdfBase64 = null, egresoPdfName = null, egresoPdfMimeType = null, manualReason = null, erpDispatchId = null, erpAppend = false, user }) {
  // erpDispatchId: egreso de Oracle Silver (ADR-005). La salida ya ocurrio en el ERP: sin PDF, sin comprobar el
  // inventario contra la foto (el stock ya bajo) y los datos vienen de Silver. user.system = vinculacion automatica.
  const fromSilver = erpDispatchId !== null && erpDispatchId !== undefined;
  if (!(fromSilver && user?.system) && !hasAnyRole(user, EGRESO_ROLES)) {
    throw buildError("Solo backoffice comercial registra egresos", {
      status: 403,
      code: "FORBIDDEN_ORDER_EGRESO",
    });
  }
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query(
      `SELECT *
         FROM public.consumable_orders
        WHERE id = $1
        FOR UPDATE`,
      [orderId],
    );
    if (!rows.length) {
      throw buildError("Pedido no encontrado", {
        status: 404,
        code: "CONSUMABLE_ORDER_NOT_FOUND",
      });
    }
    const order = rows[0];
    if (!["approved", "partially_dispatched"].includes(order.status)) {
      throw buildError("El pedido no esta listo para despacho", {
        status: 409,
        code: "ORDER_NOT_DISPATCHABLE",
      });
    }
    const egreso = normalizeText(egresoNumber);
    if (!egreso) {
      throw buildError("Debes registrar el numero de egreso", { status: 400, code: "DISPATCH_EGRESO_REQUIRED" });
    }
    // La factura es opcional: sin ella el egreso queda en "Por facturar" y se registra despues (invoiceDispatch).
    const invoice = normalizeText(invoiceNumber);
    if (invoice && invoice.length < 3) {
      throw buildError("El numero de factura no es valido", { status: 400, code: "EGRESO_INVOICE_INVALID" });
    }
    // Fecha del egreso (y de la factura si viene); logistica la reemplaza por la fecha real de envio al despachar.
    const dispatchDay = String(egresoDate || invoiceDate || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dispatchDay) || Number.isNaN(Date.parse(dispatchDay))) {
      throw buildError("Debes registrar la fecha del egreso", { status: 400, code: "EGRESO_DATE_REQUIRED" });
    }
    // El PDF ya no es obligatorio (decision 2026-12-10): si se adjunta, se valida y se guarda.
    const egresoPdf = egresoPdfBase64 ? validateEgresoPdf({ base64: egresoPdfBase64, name: egresoPdfName, mimeType: egresoPdfMimeType }) : null;
    let erpDoc = null;
    if (fromSilver) {
      const { rows: docRows } = await client.query("SELECT * FROM public.erp_dispatch_docs WHERE id = $1 FOR UPDATE", [erpDispatchId]);
      erpDoc = docRows[0];
      if (!erpDoc) throw buildError("Egreso de Silver no encontrado", { status: 404, code: "ERP_DISPATCH_NOT_FOUND" });
      // erpAppend: segundo pedido de un reparto (el egreso ya quedo vinculado al primero en esta misma operacion).
      if (erpDoc.match_status === "linked" && !erpAppend) throw buildError(`El egreso ${erpDoc.doc_type} ${erpDoc.doc_number} ya esta vinculado a otro pedido`, { status: 409, code: "ERP_DISPATCH_ALREADY_LINKED" });
      if (erpDoc.status === "AN") throw buildError("El egreso esta anulado en Silver", { status: 409, code: "ERP_DISPATCH_ANNULLED" });
    } else {
      // Con Silver sincronizando, el egreso se vincula desde Silver; a mano solo con motivo (agente caido, etc.).
      const { rows: syncRows } = await client.query(
        "SELECT synced_at FROM public.erp_dispatch_sync_state WHERE id = 1 AND synced_at > NOW() - INTERVAL '30 minutes'",
      ).catch(() => ({ rows: [] }));
      if (syncRows.length && String(manualReason || "").trim().length < 10) {
        throw buildError("Silver esta sincronizando: vincula el egreso desde Silver o explica por que lo registras a mano (minimo 10 caracteres)", { status: 400, code: "EGRESO_MANUAL_REASON_REQUIRED" });
      }
    }
    const inventory = await getEgresoInventoryCheck(orderId, client);
    if (!fromSilver && !inventory.ready) {
      throw buildError("Sube el inventario del ERP actualizado antes de registrar el egreso: la ultima carga es anterior al pedido o al ultimo egreso.", {
        status: 409,
        code: "EGRESO_INVENTORY_OUTDATED",
      });
    }
    // Solo se despacha lo que llega explicitamente; una linea ausente cuenta como 0 (antes se despachaba completa).
    // Una linea del pedido puede llegar en varias filas (una por version/lote). Con version + cajas,
    // las determinaciones se calculan con el DET/KIT de la version (docs/plans/versionamiento_producto.md).
    const rowsByLine = new Map();
    for (const row of Array.isArray(lines) ? lines : []) {
      const lineId = Number(row.order_line_id || row.id);
      const versionId = row.catalog_consumable_id ? Number(row.catalog_consumable_id) : null;
      const packages = row.packages !== undefined && row.packages !== null && row.packages !== "" ? Number(row.packages) : null;
      const sentUnits = Number(row.sent_units || 0);
      if (!Number.isFinite(lineId) || !Number.isFinite(sentUnits) || sentUnits < 0
        || (packages !== null && (!Number.isFinite(packages) || packages < 0)) || (versionId !== null && !Number.isInteger(versionId))) {
        throw buildError("Cantidad enviada invalida", { status: 400, code: "DISPATCH_INVALID_UNITS" });
      }
      const lot = normalizeText(row.lot);
      const lotExpires = row.lot_expires_at ? String(row.lot_expires_at).slice(0, 10) : null;
      if (lotExpires && (!/^\d{4}-\d{2}-\d{2}$/.test(lotExpires) || Number.isNaN(Date.parse(lotExpires)))) {
        throw buildError("Fecha de vencimiento del lote invalida", { status: 400, code: "DISPATCH_INVALID_LOT_EXPIRY" });
      }
      if (!rowsByLine.has(lineId)) rowsByLine.set(lineId, []);
      const erpProductCode = normalizeText(row.erp_product_code);
      const dispatchMode = normalizeText(row.dispatch_mode);
      if (dispatchMode && !["kit", "unit"].includes(dispatchMode)) throw buildError("Modo de salida invalido", { code: "DISPATCH_MODE_INVALID" });
      const convertKits = row.kit_conversion_kits ? Number(row.kit_conversion_kits) : 0;
      if (!Number.isInteger(convertKits) || convertKits < 0) throw buildError("Cantidad de kits a convertir invalida", { status: 400, code: "DISPATCH_CONVERSION_INVALID" });
      const convertFrom = convertKits > 0 ? normalizeText(row.kit_conversion_code) : null;
      rowsByLine.get(lineId).push({ sentUnits, packages, versionId, lot, lotExpires, erpProductCode, dispatchMode, convertKits, convertFrom });
    }
    const batchId = uuidv4();
    const file = await getFileHeaderById(order.consumable_file_id, client);
    const storedEgresoPdf = egresoPdf
      ? await uploadBase64File(
        `Egreso-${egreso.replace(/[^a-zA-Z0-9._-]/g, "-")}-${batchId}.pdf`,
        egresoPdf.base64,
        egresoPdf.mimeType,
        await ensureConsumableDriveFolder(file, client),
      )
      : null;
    const { rows: orderLines } = await client.query(
      `SELECT ol.*, COALESCE(l.unit_price, c.unit_price) AS current_unit_price,
              l.catalog_consumable_id AS file_catalog_id, l.units_per_box AS file_units_per_box, l.item_name AS file_item_name, l.item_type AS file_item_type
         FROM public.consumable_order_lines ol
         LEFT JOIN public.consumable_file_lines l ON l.id = ol.consumable_file_line_id
         LEFT JOIN public.catalog_consumables c ON c.id = l.catalog_consumable_id
        WHERE ol.consumable_order_id = $1
        ORDER BY ol.id ASC
        FOR UPDATE OF ol`,
      [orderId],
    );
    const { rows: dispatchSums } = await client.query(
      `SELECT
         consumable_order_line_id,
         COALESCE(SUM(sent_units), 0)::numeric AS sent_units,
         COALESCE(SUM(pending_units) FILTER (WHERE carried_forward_order_id IS NOT NULL), 0)::numeric AS carried_units
       FROM public.consumable_dispatch_lines
       WHERE consumable_order_id = $1
       GROUP BY consumable_order_line_id`,
      [orderId],
    );
    const sentByLine = new Map(
      dispatchSums.map((row) => [Number(row.consumable_order_line_id), Number(row.sent_units || 0) + Number(row.carried_units || 0)]),
    );
    const missingLot = [];
    for (const line of orderLines) {
      for (const part of rowsByLine.get(Number(line.id)) || []) {
        const sends = part.sentUnits > 0 || (part.packages !== null && part.packages > 0);
        const catalogId = part.versionId || line.file_catalog_id;
        if (sends && !part.lot && catalogId) missingLot.push({ catalogId: Number(catalogId), name: line.file_item_name });
      }
    }
    if (missingLot.length && !fromSilver) {
      const { rows: withLots } = await client.query(
        `SELECT DISTINCT l.catalog_consumable_id AS id
           FROM public.product_inventory_lots l
           JOIN public.product_inventory_imports i ON i.id = l.import_id AND i.is_current
          WHERE l.catalog_consumable_id = ANY($1::int[]) AND l.lot_stock > 0 AND l.lot IS NOT NULL`,
        [missingLot.map((row) => row.catalogId)],
      );
      const tracked = new Set(withLots.map((row) => Number(row.id)));
      const names = [...new Set(missingLot.filter((row) => tracked.has(row.catalogId)).map((row) => row.name))];
      if (names.length) {
        throw buildError(`Falta el lote de ${names.join(", ")}: el inventario del ERP tiene lotes de estos items y sin lote no se puede rastrear un retiro.`, {
          status: 400,
          code: "DISPATCH_LOT_REQUIRED",
        });
      }
    }
    if (!fromSilver) await validateErpDispatch(client, rowsByLine);
    // Sin codigo ERP revisado igual se respeta la existencia del CSV vigente por producto (como el modal):
    // un producto que no figura en el inventario tiene 0 y no puede salir.
    const plainNeed = new Map();
    for (const line of orderLines) {
      const catalogId = Number(line.file_catalog_id);
      if (!catalogId) continue;
      for (const part of rowsByLine.get(Number(line.id)) || []) {
        if (part.erpProductCode || part.versionId || !(part.sentUnits > 0)) continue;
        const entry = plainNeed.get(catalogId) || { units: 0, perBox: Number(line.file_units_per_box) > 0 ? Number(line.file_units_per_box) : 1, name: line.file_item_name };
        entry.units += part.sentUnits;
        plainNeed.set(catalogId, entry);
      }
    }
    if (plainNeed.size && !fromSilver) {
      const { rows: stockRows } = await client.query(
        `SELECT catalog_id, SUM(stock)::float AS stock
           FROM (SELECT l.catalog_consumable_id AS catalog_id, l.product_code, MAX(l.product_stock) AS stock
                   FROM public.product_inventory_lots l
                   JOIN public.product_inventory_imports i ON i.id = l.import_id AND i.is_current
                  WHERE l.catalog_consumable_id = ANY($1::int[])
                  GROUP BY 1, 2) per_code
          GROUP BY catalog_id`,
        [[...plainNeed.keys()]],
      );
      const stockBy = new Map(stockRows.map((row) => [Number(row.catalog_id), Number(row.stock || 0)]));
      for (const [catalogId, entry] of plainNeed) {
        const available = round3((stockBy.get(catalogId) || 0) * entry.perBox);
        if (entry.units > available + 0.0005) {
          throw buildError(`Supera la existencia del ERP de ${entry.name}: salen ${round3(entry.units)} y hay ${available}`, { status: 409, code: "DISPATCH_EXCEEDS_ERP_STOCK" });
        }
      }
    }
    const splittableInDispatch = await getUnitFactorMap(orderLines.map((row) => row.file_catalog_id), client);
    let hasPending = false;
    let dispatchedAnyUnits = false;
    for (const line of orderLines) {
      const approvedExtra = line.extra_status === "approved"
        ? Number(line.approved_extra_units || 0)
        : 0;
      const approvedTotal = Number((Number(line.carryover_units || 0) + Number(line.base_requested_units || 0) + approvedExtra).toFixed(3));
      const alreadySent = Number(sentByLine.get(Number(line.id)) || 0);
      const remainingBeforeDispatch = Math.max(0, Number((approvedTotal - alreadySent).toFixed(3)));
      const parts = [];
      for (const part of rowsByLine.get(Number(line.id)) || []) {
        let { sentUnits } = part;
        let upb = Number(line.file_units_per_box) || null;
        let versionId = null;
        if (part.versionId) {
          if (!line.file_catalog_id) {
            throw buildError("La linea no esta enlazada al catalogo: no se puede elegir version", { status: 409, code: "DISPATCH_VERSION_MISMATCH" });
          }
          const version = await resolveDispatchVersion(client, line.file_catalog_id, part.versionId);
          versionId = Number(version.id);
          upb = Number(version.units_per_kit) || 1;
        }
        if (part.packages !== null) sentUnits = Number((part.packages * (upb || 1)).toFixed(3));
        if (sentUnits > 0 || part.packages) parts.push({ ...part, sentUnits, upb, versionId });
      }
      const sentUnits = Number(parts.reduce((sum, p) => sum + p.sentUnits, 0).toFixed(3));
      if (sentUnits > remainingBeforeDispatch + 0.0005) {
        throw buildError("No puedes enviar mas de lo pendiente en una linea del pedido", {
          status: 409,
          code: "DISPATCH_EXCEEDS_REMAINING",
        });
      }
      if (remainingBeforeDispatch <= 0) continue;
      // Egreso de Silver: la salida ya ocurrio en el ERP (se abrio el kit alli); no se rechaza por kit partido.
      if (!fromSilver && sentUnits > 0 && !splittableInDispatch.has(Number(line.file_catalog_id)) && !sellsByUnit(line.file_item_type)) {
        const closesLegacy = Math.abs(sentUnits - remainingBeforeDispatch) < 0.0005;
        const broken = parts.find((p) => p.sentUnits > 0 && Number(p.upb) > 1 && !isWholeKits(p.sentUnits, p.upb));
        if (broken && !closesLegacy) {
          throw buildError(`${line.file_item_name} se despacha en kits completos de ${round3(broken.upb)}: un kit no se puede partir`, {
            status: 409,
            code: "DISPATCH_PARTIAL_KIT",
          });
        }
      }
      const pendingUnits = Math.max(0, Number((remainingBeforeDispatch - sentUnits).toFixed(3)));
      if (sentUnits > 0) dispatchedAnyUnits = true;
      if (pendingUnits > 0) hasPending = true;
      await client.query(
        `UPDATE public.consumable_dispatch_lines
            SET pending_units = 0
          WHERE consumable_order_id = $1
            AND consumable_order_line_id = $2
            AND pending_units > 0
            AND carried_forward_order_id IS NULL`,
        [orderId, line.id],
      );
      if (!parts.length) parts.push({ sentUnits: 0, packages: null, upb: null, versionId: null, lot: null, lotExpires: null });
      for (const [index, part] of parts.entries()) {
        const isLast = index === parts.length - 1;
        await client.query(
          `INSERT INTO public.consumable_dispatch_lines (
             consumable_order_id, consumable_order_line_id, sent_units, pending_units, notes, dispatched_by,
             dispatched_at, created_at, dispatch_date, egreso_number, dispatch_batch_id, unit_price, lot, lot_expires_at,
             catalog_consumable_id, units_per_box, packages, erp_product_code, dispatch_mode
           ) VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW(), $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
           RETURNING id`,
          [orderId, line.id, part.sentUnits, isLast ? pendingUnits : 0, normalizeText(notes), user.id ?? null, dispatchDay, egreso, batchId,
            line.current_unit_price !== null && line.current_unit_price !== undefined ? Number(line.current_unit_price) : null,
            part.sentUnits > 0 ? part.lot || null : null,
            part.sentUnits > 0 ? part.lotExpires || null : null,
            part.versionId, part.sentUnits > 0 ? part.upb : null,
            part.sentUnits > 0 ? (part.packages ?? null) : null, part.erpProductCode || null, part.dispatchMode || null],
        ).then(async (result) => {
          if (part.conversion && part.sentUnits > 0) {
            await registerKitConversion({ client, dispatchLineId: result.rows[0].id, part, user });
          }
        });
      }
    }
    if (!dispatchedAnyUnits) {
      throw buildError("Debes registrar al menos una unidad enviada para continuar", {
        status: 409,
        code: "DISPATCH_WITHOUT_SENT_UNITS",
      });
    }
    await client.query(
      `UPDATE public.consumable_orders
          SET status = $2,
              dispatch_notes = $3,
              updated_at = NOW()
        WHERE id = $1`,
      [orderId, hasPending ? "partially_dispatched" : "dispatched",
        normalizeText([notes, !fromSilver && manualReason ? `Registrado a mano: ${String(manualReason).trim()}` : null].filter(Boolean).join(" · "))],
    );
    await client.query(
      `INSERT INTO public.consumable_dispatch_shipments (
         dispatch_batch_id, consumable_order_id, status, egreso_number, inventory_import_id, egreso_by,
         egreso_pdf_file_id, egreso_pdf_file_name, egreso_pdf_url, egreso_pdf_uploaded_by, egreso_pdf_uploaded_at
       ) VALUES ($1, $2, 'pending', $3, $4, $5, $6, $7, $8, $9, CASE WHEN $6::text IS NULL THEN NULL ELSE NOW() END)`,
      [batchId, orderId, egreso, inventory.import_id, user.id ?? null, storedEgresoPdf?.id || null, egresoPdf?.fileName || null,
        storedEgresoPdf ? storedEgresoPdf.webViewLink || storedEgresoPdf.webContentLink || null : null, egresoPdf ? user.id ?? null : null],
    );
    if (fromSilver) {
      await client.query(
        `UPDATE public.erp_dispatch_docs SET match_status = 'linked',
                dispatch_batch_id = CASE WHEN $6 THEN COALESCE(dispatch_batch_id, $2) ELSE $2 END,
                dispatch_batch_ids = CASE WHEN $6 THEN array_append(dispatch_batch_ids, $2) ELSE ARRAY[$2]::uuid[] END,
                match_order_id = CASE WHEN $6 THEN COALESCE(match_order_id, $3) ELSE $3 END,
                match_file_id = $4, linked_by = $5, linked_at = NOW() WHERE id = $1`,
        [erpDoc.id, batchId, orderId, order.consumable_file_id, user.id ?? null, Boolean(erpAppend)],
      );
    }
    if (invoice) {
      await client.query(
        `INSERT INTO public.consumable_dispatch_invoices (dispatch_batch_id, consumable_order_id, invoice_number, invoice_date, invoiced_by)
         VALUES ($1, $2, $3, $4, $5)`,
        [batchId, orderId, invoice.slice(0, 60), dispatchDay, user.id ?? null],
      );
    }
    await client.query("COMMIT");
    const detail = await getFileDetail(order.consumable_file_id);
    // El egreso ya quedo registrado: un fallo de notificacion no debe reportarse como error.
    await notifyShipmentEvent({ file: detail.file, orderId: orderNumberOf(detail, orderId), egreso, kind: "ready" })
      .catch((notifyError) => logger.error({ err: notifyError }, "[consumable-files] notifyShipmentEvent"));
    return detail;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

// Crea el enlace publico de recepcion del egreso y lo envia al correo del cliente (si tiene).
async function sendReceiptLinkToClient({ batchId, file, egreso, user }) {
  const receipt = await require("./consumableReceipts.service").ensureReceipt({ batchId, user });
  const clientId = file?.client_id || file?.metadata?.standalone?.client_id || null;
  if (!receipt?.token || !clientId) return;
  const { rows: [client] } = await db.query(
    "SELECT commercial_name, COALESCE(NULLIF(client_email, ''), NULLIF(consent_recipient_email, '')) AS email FROM public.client_requests WHERE id = $1",
    [clientId],
  );
  if (!client?.email) return;
  const base = String(process.env.APP_FRONTEND_URL || process.env.FRONTEND_URL || "").replace(/\/$/, "");
  const link = `${base}/recepcion-consumibles/${receipt.token}`;
  const { sendMail } = require("../../utils/mailer");
  await sendMail({
    to: client.email,
    subject: `Confirma la recepcion de consumibles · egreso ${egreso}`,
    text: `Estimado cliente: le enviamos consumibles del proceso ${file.process_name} (egreso ${egreso}). Confirme lo recibido o reporte una diferencia en: ${link}`,
    html: `<p>Estimado cliente:</p><p>Le enviamos consumibles del proceso <strong>${file.process_name}</strong> (egreso <strong>${egreso}</strong>).</p><p>Por favor confirme lo recibido o reporte una diferencia aqui:</p><p><a href="${link}">${link}</a></p>`,
  });
}

// Numero visible del pedido: correlativo dentro del expediente (mig 382); el id global queda de respaldo.
function orderNumberOf(detail, orderId) {
  const order = (detail?.orders || []).find((row) => Number(row.id) === Number(orderId));
  return order?.order_number ?? orderId;
}

// Avisos del egreso: ready -> logistica (hay que despachar); returned -> quien registro el egreso.
async function notifyShipmentEvent({ file, orderId, egreso, kind, reason = null, recipientId = null }) {
  const recipients = kind === "returned" ? (recipientId ? [{ id: recipientId }] : []) : await listUsersByRoles(SHIP_NOTIFY_ROLES);
  if (!recipients.length) return;
  const ready = kind === "ready";
  await Promise.all(recipients.map((target) => notificationManager.sendNotification({
    userId: target.id,
    customTitle: ready ? "Egreso de consumibles listo para despachar" : "Egreso de consumibles devuelto por logistica",
    customMessage: ready
      ? `Proceso: ${file.process_name}. Pedido #${orderId}. Egreso ${egreso} registrado y facturado: confirma el despacho. Abrir: ${buildWorkspacePath(file)}`
      : `Proceso: ${file.process_name}. Pedido #${orderId}. El egreso ${egreso} fue devuelto: ${reason}. Corrige el egreso en el ERP y registralo otra vez. Abrir: ${buildWorkspacePath(file)}`,
    type: ready ? "info" : "warning",
    source: "consumable_files_shipment",
    priority: 2,
    data: { consumable_file_id: file.id, consumable_order_id: Number(orderId), workspace_path: buildWorkspacePath(file) },
    email: true,
    chat: false,
  })));
}

async function lockPendingShipment(client, batchId) {
  if (!/^[0-9a-f-]{36}$/i.test(String(batchId || ""))) throw buildError("Egreso no encontrado", { status: 404, code: "SHIPMENT_NOT_FOUND" });
  const { rows: [shipment] } = await client.query(
    `SELECT sh.*, o.consumable_file_id, o.requested_by
       FROM public.consumable_dispatch_shipments sh
       JOIN public.consumable_orders o ON o.id = sh.consumable_order_id
      WHERE sh.dispatch_batch_id = $1
      FOR UPDATE OF sh`,
    [batchId],
  );
  if (!shipment) throw buildError("Egreso no encontrado", { status: 404, code: "SHIPMENT_NOT_FOUND" });
  if (shipment.status !== "pending") throw buildError("Este egreso ya fue despachado o devuelto", { status: 409, code: "SHIPMENT_NOT_PENDING" });
  return shipment;
}

/** Despacho fisico de un egreso (jefe_logistica): fecha real de envio; recien aqui se avisa al cliente. */
async function shipDispatch({ batchId, shipDate, notes = null, user }) {
  if (!hasAnyRole(user, DISPATCH_ROLES)) {
    throw buildError("Solo el jefe de logistica confirma despachos", { status: 403, code: "FORBIDDEN_ORDER_DISPATCH" });
  }
  const day = String(shipDate || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) {
    throw buildError("Debes registrar una fecha de envio valida", { status: 400, code: "DISPATCH_DATE_REQUIRED" });
  }
  const client = await db.getClient();
  let shipment;
  try {
    await client.query("BEGIN");
    shipment = await lockPendingShipment(client, batchId);
    // La fecha de envio va al acta del cliente: no puede ser futura ni anterior al egreso.
    const { rows: [range] } = await client.query(
      `SELECT MIN(dispatch_date)::text AS egreso_date, (NOW() AT TIME ZONE 'America/Guayaquil')::date::text AS today
         FROM public.consumable_dispatch_lines WHERE dispatch_batch_id = $1`,
      [batchId],
    );
    if (day > range.today) throw buildError("La fecha de envio no puede ser futura", { code: "DISPATCH_DATE_FUTURE" });
    if (range.egreso_date && day < range.egreso_date) {
      throw buildError(`La fecha de envio no puede ser anterior al egreso (${range.egreso_date})`, { code: "DISPATCH_DATE_BEFORE_EGRESO" });
    }
    await client.query(
      `UPDATE public.consumable_dispatch_shipments
          SET status = 'shipped', shipped_by = $2, shipped_at = NOW(), ship_date = $3, ship_notes = $4
        WHERE dispatch_batch_id = $1`,
      [batchId, user.id, day, normalizeText(notes)],
    );
    await client.query("UPDATE public.consumable_dispatch_lines SET dispatch_date = $2 WHERE dispatch_batch_id = $1", [batchId, day]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  const detail = await getFileDetail(shipment.consumable_file_id);
  const order = detail.orders.find((row) => row.id === Number(shipment.consumable_order_id))
    || { id: Number(shipment.consumable_order_id), status: "dispatched", requested_by: shipment.requested_by };
  await notifyDispatchRegistered({ file: detail.file, order, detail })
    .catch((notifyError) => logger.error({ err: notifyError }, "[consumable-files] notifyDispatchRegistered"));
  await sendReceiptLinkToClient({ batchId, file: detail.file, egreso: shipment.egreso_number, user })
    .catch((mailError) => logger.error({ err: mailError }, "[consumable-files] sendReceiptLinkToClient"));
  return getFileDetail(shipment.consumable_file_id);
}

/**
 * Logistica devuelve un egreso que no puede despachar (falta producto, lote distinto...): se anulan sus lineas
 * y su factura en el sistema, el pedido vuelve a quedar pendiente y backoffice registra un egreso nuevo.
 */
async function returnDispatch({ batchId, reason, user }) {
  if (!hasAnyRole(user, DISPATCH_ROLES)) {
    throw buildError("Solo el jefe de logistica devuelve egresos", { status: 403, code: "FORBIDDEN_ORDER_DISPATCH" });
  }
  const why = normalizeText(reason);
  if (!why || why.length < 5) throw buildError("Explica por que se devuelve el egreso (minimo 5 caracteres)", { status: 400, code: "RETURN_REASON_REQUIRED" });
  const client = await db.getClient();
  let shipment;
  try {
    await client.query("BEGIN");
    shipment = await lockPendingShipment(client, batchId);
    const orderId = shipment.consumable_order_id;
    await client.query("SELECT id FROM public.consumable_orders WHERE id = $1 FOR UPDATE", [orderId]);
    const { rows: removed } = await client.query(
      `DELETE FROM public.consumable_dispatch_lines WHERE dispatch_batch_id = $1
       RETURNING id, consumable_order_line_id, sent_units, lot, catalog_consumable_id, packages`,
      [batchId],
    );
    await client.query("DELETE FROM public.consumable_dispatch_invoices WHERE dispatch_batch_id = $1", [batchId]);
    // El egreso borro el pendiente del despacho anterior de cada linea: se recalcula en su ultima fila.
    const { rows: lines } = await client.query(
      `SELECT ol.id,
              ol.carryover_units + ol.base_requested_units
                + CASE WHEN ol.extra_status = 'approved' THEN COALESCE(ol.approved_extra_units, 0) ELSE 0 END AS approved_total,
              COALESCE(SUM(dl.sent_units), 0) + COALESCE(SUM(dl.pending_units) FILTER (WHERE dl.carried_forward_order_id IS NOT NULL), 0) AS covered,
              MAX(dl.id) FILTER (WHERE dl.carried_forward_order_id IS NULL) AS last_line_id
         FROM public.consumable_order_lines ol
         LEFT JOIN public.consumable_dispatch_lines dl ON dl.consumable_order_line_id = ol.id
        WHERE ol.consumable_order_id = $1
        GROUP BY ol.id`,
      [orderId],
    );
    for (const line of lines) {
      if (!line.last_line_id) continue;
      const remaining = Math.max(0, Number((Number(line.approved_total) - Number(line.covered)).toFixed(3)));
      await client.query("UPDATE public.consumable_dispatch_lines SET pending_units = $2 WHERE id = $1", [line.last_line_id, remaining]);
    }
    const { rows: [left] } = await client.query(
      "SELECT COUNT(*)::int AS n FROM public.consumable_dispatch_lines WHERE consumable_order_id = $1 AND sent_units > 0",
      [orderId],
    );
    await client.query(
      "UPDATE public.consumable_orders SET status = $2, updated_at = NOW() WHERE id = $1",
      [orderId, left.n > 0 ? "partially_dispatched" : "approved"],
    );
    await client.query(
      `UPDATE public.consumable_dispatch_shipments
          SET status = 'returned', returned_by = $2, returned_at = NOW(), return_reason = $3, returned_lines = $4::jsonb
        WHERE dispatch_batch_id = $1`,
      [batchId, user.id, why, JSON.stringify(removed.filter((row) => Number(row.sent_units) > 0))],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  const detail = await getFileDetail(shipment.consumable_file_id);
  await notifyShipmentEvent({ file: detail.file, orderId: orderNumberOf(detail, shipment.consumable_order_id), egreso: shipment.egreso_number, kind: "returned", reason: why, recipientId: shipment.egreso_by })
    .catch((notifyError) => logger.error({ err: notifyError }, "[consumable-files] notifyShipmentEvent"));
  return detail;
}

const CANCELLATION_REQUESTABLE_ORDER_STATUSES = new Set(["draft", "submitted", "extra_pending", "approved"]);

function assertOrderCanBeCancelled(order) {
  if (order.status === "cancelled") {
    throw buildError("El pedido ya esta cancelado", { status: 409, code: "CONSUMABLE_ORDER_ALREADY_CANCELLED" });
  }
  if (!CANCELLATION_REQUESTABLE_ORDER_STATUSES.has(String(order.status || "").toLowerCase())) {
    throw buildError("No se puede cancelar un pedido con despacho registrado", {
      status: 409,
      code: "CONSUMABLE_ORDER_CANCEL_BLOCKED_BY_DISPATCH",
    });
  }
}

async function releaseCancelledOrderCarryovers(client, orderId) {
  await client.query("UPDATE public.consumable_dispatch_lines SET carried_forward_order_id = NULL, carried_forward_at = NULL WHERE carried_forward_order_id = $1", [orderId]);
  await client.query("UPDATE public.consumable_replenishments SET carried_forward_order_id = NULL WHERE carried_forward_order_id = $1", [orderId]);
}

async function notifyOrderCancellationRequested({ file, order, requester }) {
  try {
    const recipients = await listUsersByRoles(["jefe_operaciones"]);
    if (!recipients.length) return;
    const requesterName = requester?.fullname || requester?.name || requester?.email || `Usuario #${requester?.id}`;
    await Promise.all(recipients.map((recipient) => notificationManager.sendNotification({
      userId: recipient.id,
      customTitle: "Cancelacion de pedido por revisar",
      customMessage: `${requesterName} solicita cancelar el pedido #${order.order_number ?? order.id} del proceso ${file.process_name}. Motivo: ${order.cancellation_reason}. Abrir: ${buildWorkspacePath(file)}`,
      type: "warning",
      source: "consumable_files_cancellation_request",
      priority: 2,
      data: { consumable_file_id: file.id, consumable_order_id: order.id, workspace_path: buildWorkspacePath(file) },
      // Campana SPI + push inmediato; no correo para no duplicar alertas operativas.
      email: false,
      push: true,
      chat: false,
      meta: { target_path: buildWorkspacePath(file), cta_label: "Revisar cancelacion" },
    })));
  } catch (error) {
    logger.warn({ error: error.message, orderId: order?.id }, "No se pudo notificar solicitud de cancelacion de consumibles");
  }
}

async function notifyOrderCancellationReviewed({ file, order, decision }) {
  try {
    if (!order?.requested_by) return;
    await notificationManager.sendNotification({
      userId: order.requested_by,
      customTitle: decision === "approved" ? "Cancelacion de pedido aprobada" : "Cancelacion de pedido rechazada",
      customMessage: `El pedido #${order.order_number ?? order.id} del proceso ${file.process_name} fue ${decision === "approved" ? "cancelado" : "mantenido activo"}. Revision: ${order.cancellation_review_notes}. Abrir: ${buildWorkspacePath(file)}`,
      type: decision === "approved" ? "info" : "warning",
      source: "consumable_files_cancellation_review",
      priority: 2,
      data: { consumable_file_id: file.id, consumable_order_id: order.id, decision, workspace_path: buildWorkspacePath(file) },
      // Campana SPI + push inmediato; no correo para no duplicar alertas operativas.
      email: false,
      push: true,
      chat: false,
      meta: { target_path: buildWorkspacePath(file), cta_label: "Ver pedido" },
    });
  } catch (error) {
    logger.warn({ error: error.message, orderId: order?.id }, "No se pudo notificar revision de cancelacion de consumibles");
  }
}

async function requestOrderCancellation({ orderId, user, reason = null }) {
  // jefe_comercial pasa aqui; mas abajo solo quien hizo el pedido o el dueno del expediente puede pedirla.
  if (!hasAnyRole(user, FILE_EDIT_ROLES) && !hasAnyRole(user, new Set(["jefe_comercial"]))) {
    throw buildError("Tu rol no puede cancelar pedidos de consumibles", {
      status: 403,
      code: "FORBIDDEN_CONSUMABLE_ORDER_CANCEL",
    });
  }
  const normalizedReason = normalizeText(reason);
  if (!normalizedReason || normalizedReason.length < 5) {
    throw buildError("Indica el motivo de la solicitud de cancelacion (minimo 5 caracteres)", {
      code: "CONSUMABLE_ORDER_CANCELLATION_REASON_REQUIRED",
    });
  }
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query(
      `SELECT *
         FROM public.consumable_orders
        WHERE id = $1
        FOR UPDATE`,
      [orderId],
    );
    if (!rows.length) {
      throw buildError("Pedido no encontrado", {
        status: 404,
        code: "CONSUMABLE_ORDER_NOT_FOUND",
      });
    }
    const order = rows[0];
    // Quien hizo el pedido o el asesor dueno del expediente (un ACP puede pedir en su nombre).
    const { rows: [owner] } = await client.query(OWNER_LOOKUP_SQL.orderId, [String(orderId)]);
    const uid = Number(user?.id);
    if (Number(order.requested_by) !== uid && Number(owner?.created_by) !== uid && Number(owner?.advisor) !== uid) {
      throw buildError("Solo quien creo el pedido o el asesor del expediente puede solicitar su cancelacion", {
        status: 403,
        code: "FORBIDDEN_CONSUMABLE_ORDER_CANCELLATION_REQUEST",
      });
    }
    assertOrderCanBeCancelled(order);
    if (order.cancellation_status === "pending") {
      throw buildError("La cancelacion del pedido ya esta pendiente de autorizacion", {
        status: 409,
        code: "CONSUMABLE_ORDER_CANCELLATION_ALREADY_PENDING",
      });
    }
    await client.query(
      `UPDATE public.consumable_orders
          SET cancellation_status = 'pending',
              cancellation_requested_by = $2,
              cancellation_requested_at = NOW(),
              cancellation_reason = $3,
              cancellation_reviewed_by = NULL,
              cancellation_reviewed_at = NULL,
              cancellation_review_notes = NULL,
              updated_at = NOW()
        WHERE id = $1`,
      [orderId, user.id, normalizedReason],
    );
    await client.query("COMMIT");
    const detail = await getFileDetail(order.consumable_file_id);
    const refreshedOrder = detail.orders.find((item) => item.id === Number(orderId));
    await notifyOrderCancellationRequested({ file: detail.file, order: refreshedOrder, requester: user });
    return detail;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function reviewOrderCancellation({ orderId, user, decision, notes = null }) {
  if (!hasAnyRole(user, LIFECYCLE_ROLES)) {
    throw buildError("Tu rol no puede revisar cancelaciones de pedidos", { status: 403, code: "FORBIDDEN_CONSUMABLE_ORDER_CANCELLATION_REVIEW" });
  }
  const normalizedDecision = String(decision || "").trim().toLowerCase();
  if (!["approved", "rejected"].includes(normalizedDecision)) {
    throw buildError("Decision de cancelacion invalida", { code: "INVALID_CONSUMABLE_ORDER_CANCELLATION_DECISION" });
  }
  const reviewNotes = normalizeText(notes);
  if (!reviewNotes || reviewNotes.length < 5) {
    throw buildError("Indica el motivo de la decision (minimo 5 caracteres)", { code: "CONSUMABLE_ORDER_CANCELLATION_REVIEW_NOTES_REQUIRED" });
  }
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    const { rows: [order] } = await client.query("SELECT * FROM public.consumable_orders WHERE id = $1 FOR UPDATE", [orderId]);
    if (!order) throw buildError("Pedido no encontrado", { status: 404, code: "CONSUMABLE_ORDER_NOT_FOUND" });
    if (order.cancellation_status !== "pending") {
      throw buildError("El pedido no tiene una cancelacion pendiente de autorizacion", { status: 409, code: "CONSUMABLE_ORDER_CANCELLATION_NOT_PENDING" });
    }
    assertOrderCanBeCancelled(order);
    await client.query(
      `UPDATE public.consumable_orders
          SET status = CASE WHEN $2 = 'approved' THEN 'cancelled' ELSE status END,
              cancellation_status = $2,
              cancellation_reviewed_by = $3,
              cancellation_reviewed_at = NOW(),
              cancellation_review_notes = $4,
              notes = CASE WHEN $2 = 'approved' THEN COALESCE(notes, '') || CONCAT(E'\\n\\nCancelado con autorizacion: ', COALESCE(cancellation_reason, 'sin motivo')) ELSE notes END,
              updated_at = NOW()
        WHERE id = $1`,
      [orderId, normalizedDecision, user.id, reviewNotes],
    );
    if (normalizedDecision === "approved") await releaseCancelledOrderCarryovers(client, orderId);
    await client.query("COMMIT");
    const detail = await getFileDetail(order.consumable_file_id);
    const refreshedOrder = detail.orders.find((item) => item.id === Number(orderId));
    await notifyOrderCancellationReviewed({ file: detail.file, order: refreshedOrder, decision: normalizedDecision });
    return detail;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function cancelOrder({ orderId, user, reason = null }) {
  if (!hasAnyRole(user, LIFECYCLE_ROLES)) {
    throw buildError("Solo el jefe de operaciones cancela un pedido directamente: usa Solicitar cancelacion y el lo aprueba", {
      status: 403,
      code: "FORBIDDEN_CONSUMABLE_ORDER_CANCEL",
    });
  }
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    const { rows: [order] } = await client.query("SELECT * FROM public.consumable_orders WHERE id = $1 FOR UPDATE", [orderId]);
    if (!order) throw buildError("Pedido no encontrado", { status: 404, code: "CONSUMABLE_ORDER_NOT_FOUND" });
    assertOrderCanBeCancelled(order);
    await client.query(
      `UPDATE public.consumable_orders
          SET status = 'cancelled',
              cancellation_status = 'approved',
              cancellation_requested_by = $2,
              cancellation_requested_at = NOW(),
              cancellation_reason = $3,
              cancellation_reviewed_by = $2,
              cancellation_reviewed_at = NOW(),
              cancellation_review_notes = 'Cancelacion administrativa por jefe de operaciones',
              notes = COALESCE(notes, '') || CASE WHEN $3::text IS NOT NULL THEN CONCAT(E'\\n\\nCancelado administrativamente: ', $3::text) ELSE '' END,
              updated_at = NOW()
        WHERE id = $1`,
      [orderId, user.id, normalizeText(reason)],
    );
    await releaseCancelledOrderCarryovers(client, orderId);
    await client.query("COMMIT");
    return getFileDetail(order.consumable_file_id);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

module.exports = {
  listUsersByRoles,
  buildWorkspacePath,
  FILE_EDIT_ROLES,
  isOwnFilesOnly,
  assertOwnFileAccess,
  normalizeText,
  normalizeNumeric,
  normalizeItemType,
  normalizeBoolean,
  hasAnyRole,
  cancelFile,
  cancelOrder,
  requestOrderCancellation,
  reviewOrderCancellation,
  assertOrderCanBeCancelled,
  createStandaloneFile,
  validateStandaloneRegistration,
  createFileFromPurchase,
  getFileDetail,
  listFilesOverview,
  getFileHeaderByPurchase,
  previewStandaloneCatalog,
  updateFileHeader,
  createSection,
  importBusinessCaseLines,
  addLine,
  updateLine,
  deleteLine,
  importEquipmentLines,
  registerFile,
  searchCatalog,
  createOrder,
  getBaseConsumptionMap,
  reviewExtra,
  dispatchOrder,
  validateEgresoPdf,
  getEgresoInventoryCheck,
  shipDispatch,
  returnDispatch,
  exportFileXlsx,
  setLinePrice,
  linkLineToCatalog,
  applyBusinessCasePricesToFile,
  importPriceListToFile,
  _validateErpDispatch: validateErpDispatch,
  listEconomics,
  buildControlLines,
  uploadStandaloneDocument,
  importStandaloneBusinessCaseFile,
  previewStandaloneBusinessCaseFile,
  requestClientAssignment,
  STANDALONE_REQUIRED_DOC_TYPES,
  STANDALONE_OPTIONAL_DOC_TYPES,
  STANDALONE_DOC_LABELS,
};
