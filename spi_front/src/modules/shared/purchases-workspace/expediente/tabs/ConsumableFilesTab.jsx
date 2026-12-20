import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FiActivity,
  FiAlertCircle,
  FiArchive,
  FiCheckCircle,
  FiClock,
  FiLoader,
  FiPackage,
  FiPlus,
  FiRefreshCw,
  FiSend,
  FiShield,
  FiTruck,
  FiUpload,
} from "react-icons/fi";

import { Link } from "react-router-dom";
import { useUI } from "../../../../../core/ui/UIContext";
import {
  linkConsumableLineToCatalog,
  cancelConsumableFile,
  cancelConsumableOrder,
  requestConsumableOrderCancellation,
  reviewConsumableOrderCancellation,
  createConsumableFileFromPurchase,
  createConsumableFileSection,
  createConsumableOrder,
  dispatchConsumableOrder,
  linkErpDispatch,
  downloadConsumableFileExport,
  setConsumableLinePrice,
  applyConsumableBusinessCasePrices,
  importConsumablePriceList,
  setConsumableContractTerm,
  getConsumableFile,
  getConsumableFileByPurchase,
  importConsumableFileBusinessCase,
  registerConsumableFile,
  reviewConsumableOrderExtra,
  updateConsumableFile,
  uploadStandaloneConsumableDocument,
} from "../../../../../core/api/consumableFilesApi";
import { buildStandaloneFormStateFromFile } from "../../components/StandaloneConsumableForm";
import TabBadge from "../../components/TabBadge";
import { StageHeader } from "../components/StageKit";
import { EmptyIllustrated } from "../../../../../core/ui/components/PageKit";
import Modal from "../../../../../core/ui/components/Modal";
import ConfirmDialog from "../../../../../core/ui/components/ConfirmDialog";
import ConsumableDispatchModal from "../components/ConsumableDispatchModal";
import ProductVersionsModal from "../components/ProductVersionsModal";
import LinkCatalogModal from "../components/LinkCatalogModal";
import ConsumableDispatchHistory from "../components/ConsumableDispatchHistory";
import ConsumableControlPanel from "../components/ConsumableControlPanel";
import ConsumableSwapsPanel from "../components/ConsumableSwapsPanel";
import ConsumableTimeline from "../components/ConsumableTimeline";
import { getStockByCatalog } from "../../../../../core/api/productInventoryApi";
import { getConsumableStockStatus } from "../../../../../core/api/consumableFilesApi";
import { KitSize, UnitEq, kitEquivalence, baseUnitShort, fmtQty, packText, isWholePacks } from "../../../consumables/UnitEquivalence";
import { useAuth } from "../../../../../core/auth/AuthContext";
import { ContractTerm } from "../components/ConsumableControlPanel";
import ConsumableEmptyState from "../../../consumables/ConsumableVisuals";

const STOCK_ROLES = new Set([
  "jefe_operaciones", "operaciones", "jefe_de_operaciones", "analista_operaciones",
  "jefe_logistica", "logistica", "jefe_financiero",
  "comercial", "jefe_comercial", "backoffice_comercial", "asesor_comercial", "analista_comercial", "acp_comercial", "backoffice",
  "gerencia", "gerencia_general", "gerente_general", "director", "gerente",
  "admin", "administrador",
]);
const ELEVATED_CARD = "rounded-3xl border border-slate-200 bg-white";

// Documentos previos al Control de Consumibles: el proceso (oferta, contrato, inspeccion,
// entrega) ya ocurrio fuera del sistema. Aqui solo se sube evidencia; debe reflejar
// STANDALONE_REQUIRED_DOC_TYPES / STANDALONE_OPTIONAL_DOC_TYPES en consumableFiles.service.js.
const STANDALONE_DOC_SLOTS = [
  { docType: "signed_offer", label: "Oferta firmada por el cliente", required: true },
  { docType: "contract_client_signed", label: "Contrato firmado por el cliente", required: true },
  { docType: "site_inspection_fst07", label: "Inspeccion de ambiente (F.ST-07)", required: true },
  { docType: "delivery_act_fst10", label: "Acta de entrega (F.ST-10)", required: true },
  { docType: "visual_reception_fst14", label: "Evidencia de recepcion visual (F.ST-14)", required: false },
];

const readFileAsBase64 = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
  reader.onerror = reject;
  reader.readAsDataURL(file);
});

const FILE_STATUS_BADGE = {
  draft: 'pending',
  registered: 'done',
  cancelled: 'blocked',
};

const ORDER_STATUS_BADGE = {
  draft: 'pending',
  submitted: 'pending',
  extra_pending: 'pending',
  approved: 'active',
  partially_dispatched: 'active',
  dispatched: 'done',
  cancelled: 'blocked',
};

// Stock de bodega (Silver) para lo pendiente del pedido; se recalcula en cada sincronizacion.
const STOCK_BADGE = {
  complete: { variant: 'done', label: 'Stock completo', title: 'La bodega cubre todo lo pendiente de este pedido' },
  partial: { variant: 'pending', label: 'Stock parcial', title: 'La bodega cubre solo una parte de lo pendiente' },
  none: { variant: 'blocked', label: 'Sin stock', title: 'No hay existencia en bodega para lo pendiente de este pedido' },
  unknown: { variant: 'na', label: 'Stock sin verificar', title: 'Hay productos sin enlace al catalogo: no se sabe que codigo de Silver son' },
};

// Desde el flujo de egreso, "despachado" se marca al registrar el egreso; mientras logistica no lo envia se muestra asi.
const orderBadge = (order) => {
  const waiting = (order.dispatches || []).some((row) => Number(row.sent_units || 0) > 0 && row.shipment?.status === 'pending');
  if (waiting && order.status === 'dispatched') return { variant: 'pending', label: 'egresado · por despachar' };
  if (waiting && order.status === 'partially_dispatched') return { variant: 'pending', label: 'egreso parcial · por despachar' };
  return { variant: ORDER_STATUS_BADGE[order.status] || 'na', label: formatStatus(order.status) };
};

const formatMoney = (value) => Number(value || 0).toLocaleString("es-EC", { style: "currency", currency: "USD" });
const formatNumber = fmtQty;

// Frascos de Silver que son N unidades del pedido, cuando el kit se abre en sueltas -FAM1/-FAM2 (niveles).
// Ej. PreciControl: kit = 4 frascos (2 nivel 1 + 2 nivel 2) y en SPI kit = 2 u => 1 u = 1 frasco nivel 1 + 1 nivel 2.
const looseText = (fileLine, units) => {
  const codes = fileLine?.loose_codes || [];
  const perUnit = Number(fileLine?.kit_loose_total || 0) / Number(fileLine?.units_per_box || 0);
  const n = Number(units || 0);
  if (!codes.length || !(perUnit > 0) || !(n > 0)) return null;
  const total = Math.round(perUnit * n * 1000) / 1000;
  if (!Number.isInteger(total)) return null;
  const each = total / codes.length;
  const level = (code) => { const m = /FAM(\d+)$/i.exec(code); return m ? `nivel ${m[1]}` : "suelto"; };
  if (codes.length > 1 && Number.isInteger(each)) return codes.map((c) => `${each} frasco${each === 1 ? "" : "s"} ${level(c)}`).join(" + ");
  return `${total} frasco${total === 1 ? "" : "s"}`;
};

// Regla de abastecimiento: lo que no hay en bodega se pide al proveedor; si el pedido entra hasta el lunes a las
// 12:00 (hora de Ecuador) probablemente llegue el miercoles de esa semana; despues del corte puede demorar mas de 8 dias.
const supplyHint = (when = new Date()) => {
  const t = new Date(new Date(when).toLocaleString("en-US", { timeZone: "America/Guayaquil" }));
  if (t.getDay() === 1 && t.getHours() < 12) {
    const wednesday = new Date(t);
    wednesday.setDate(t.getDate() + 2);
    return { onTime: true, text: `Antes del corte del lunes 12:00: lo que no hay en bodega probablemente llegue el miércoles ${wednesday.toLocaleDateString("es-EC", { day: "numeric", month: "long" })}.` };
  }
  return { onTime: false, text: "Después del corte (lunes 12:00): lo que no hay en bodega puede demorar más de 8 días." };
};

const STATUS_LABELS = {
  draft: "borrador",
  registered: "registrado",
  cancelled: "cancelado",
  submitted: "enviado",
  extra_pending: "excedente por aprobar",
  approved: "aprobado",
  partially_dispatched: "despacho parcial",
  dispatched: "despachado",
};
const formatStatus = (value) => STATUS_LABELS[value] || String(value || "").replace(/_/g, " ");

const SOURCE_LABELS = { equipment: "Sugerido por equipo", catalog: "Catalogo", business_case: "Business case", manual: "Manual" };

const slugifySectionCode = (value) => String(value || "")
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, "_")
  .replace(/^_+|_+$/g, "")
  .slice(0, 60);

const currentPeriod = () => {
  const now = new Date();
  const month = `${now.getMonth() + 1}`.padStart(2, "0");
  return `${now.getFullYear()}-${month}`;
};

const CREATE_FILE_ROLES = new Set(["comercial", "asesor_comercial", "analista_comercial", "acp_comercial", "backoffice", "admin", "administrador"]);

const EmptyBlock = ({ title, detail, action = null, icon = FiArchive, tone = "sky" }) => (
  <div className={ELEVATED_CARD}>
    <EmptyIllustrated icon={icon} accents={[FiPackage, FiTruck]} tone={tone} title={title} description={detail} action={action} />
  </div>
);

const SummaryField = ({ label, value, className = "" }) => (
  <div className={className}>
    <span className="text-[11px] font-medium uppercase tracking-[0.04em] text-warm-ash">{label}</span>
    <p className="mt-1 text-sm text-ink-slate">{value || "Sin dato"}</p>
  </div>
);

const SectionPill = ({ active, label, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className={`inline-flex min-h-11 cursor-pointer items-center rounded-full px-4 text-sm font-medium transition-colors duration-150 active:scale-[0.97] ${
      active
        ? "bg-action-blue/10 text-action-blue"
        : "bg-slate-100 text-ink-slate hover:bg-slate-200"
    }`}
  >
    {label}
  </button>
);

const ConsumableFilesTab = ({ purchase, type, userRoles = [], fileId = null, onChanged = null }) => {
  const { showToast } = useUI();
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [detail, setDetail] = useState(null);
  // Tras cada cambio (registrar, pedir, aprobar, despachar) avisa al listado para que no quede desactualizado.
  const firstDetailRef = useRef(true);
  useEffect(() => {
    if (!detail) return;
    if (firstDetailRef.current) { firstDetailRef.current = false; return; }
    onChanged?.();
  }, [detail]); // eslint-disable-line react-hooks/exhaustive-deps
  const [error, setError] = useState(null);
  const [activeSectionId, setActiveSectionId] = useState(null);
  const [processNameDraft, setProcessNameDraft] = useState("");
  const [processCodeDraft, setProcessCodeDraft] = useState("");
  const [orderPeriod, setOrderPeriod] = useState(currentPeriod);
  const [orderNotes, setOrderNotes] = useState("");
  const [orderDrafts, setOrderDrafts] = useState({});
  // Excedente: solo por la ventana "Solicitar excedente", con motivo; lo aprueba operaciones.
  const [extraDrafts, setExtraDrafts] = useState({});
  const [extraReason, setExtraReason] = useState("");
  const [excessLine, setExcessLine] = useState(null);
  const [excessUnits, setExcessUnits] = useState("");
  const [dispatchModalOrder, setDispatchModalOrder] = useState(null);
  const [versionsItem, setVersionsItem] = useState(null);
  const [linkItem, setLinkItem] = useState(null);
  const [sectionLabelDraft, setSectionLabelDraft] = useState("");
  const [extraApprovalDrafts, setExtraApprovalDrafts] = useState({});
  const [standaloneDraft, setStandaloneDraft] = useState(() => buildStandaloneFormStateFromFile(null));
  const [sectionModalOpen, setSectionModalOpen] = useState(false);
  const [orderModalOpen, setOrderModalOpen] = useState(false);
  const [orderSearch, setOrderSearch] = useState("");
  // Presentacion en que pide el asesor por linea (kit / unidad / determinaciones). El borrador sigue en unidades base.
  const [orderModes, setOrderModes] = useState({});
  // Ultima presentacion pedida por linea (los pedidos llegan del mas nuevo al mas viejo o al reves: se ordena por id).
  const lastModeByLine = new Map();
  [...(detail?.orders || [])].sort((a, b) => Number(b.id) - Number(a.id)).forEach((order) => (order.lines || []).forEach((row) => {
    if (row.request_mode && !lastModeByLine.has(Number(row.consumable_file_line_id))) lastModeByLine.set(Number(row.consumable_file_line_id), row.request_mode);
  }));
  // Kit / Unidad no se preselecciona (es la confusion mas cara: 3 kits = 12 unidades); se usa la del ultimo pedido si existe.
  // Calibradores, controles y materiales solo tienen Unidad (decision 2026-12-10): 1 = 1 frasco.
  // Kit / Determinaciones arranca en Kit, como el sugerido.
  const orderModeOf = (line) => {
    const options = line.order_units || [];
    // Una sola presentacion (p. ej. calibradores/controles/materiales: solo Unidad) no se pregunta.
    if (options.length === 1) return options[0];
    const chosen = orderModes[line.id] || lastModeByLine.get(Number(line.id));
    const hasUnit = options.some((option) => option.mode === "unit");
    return options.find((option) => option.mode === chosen) || (hasUnit ? null : options[0]) || null;
  };
  // Requerimiento 2026-12-02: el pedido no muestra determinaciones. Reactivos en kits; productos por unidad, en unidades.
  const inDet = (line) => (line?.base_unit_label || "det") !== "unidades" && Number(line?.units_per_box || 0) > 1;
  // Cantidad en una sola linea de texto (notas y botones): "2 kits" o "600 det (= 2 kits)".
  const qtyText = (line, units) => {
    if (inDet(line)) {
      const kits = Math.floor(Number(units || 0) / Number(line.units_per_box) + 1e-9);
      return `${formatNumber(kits)} ${kits === 1 ? "kit" : "kits"}`;
    }
    const eq = kitEquivalence(units, line?.units_per_box, line?.base_unit_label);
    return `${formatNumber(units)}${eq ? ` (= ${eq})` : ""}`;
  };
  // Estado de bodega (ultimo inventario del ERP) de un producto del pedido.
  const stockChip = (line) => {
    const chip = { ok: ["Hay en bodega", "bg-emerald-100 text-emerald-800"], low: ["Bodega no alcanza", "bg-amber-100 text-amber-800"], none: ["Sin stock en bodega", "bg-red-100 text-red-700"] }[stockLevels?.[line.id]];
    return chip
      ? <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${chip[1]}`}>{chip[0]}</span>
      : <span className="text-xs text-warm-ash">{stockLevels ? "—" : "…"}</span>;
  };
  const OrderQty = ({ line, units, color }) => {
    if (units === null || units === undefined) return <span className={color}>—</span>;
    if (!inDet(line)) {
      return <span className={`whitespace-nowrap ${color || ""}`}>{formatNumber(units)}<UnitEq units={units} perKit={line?.units_per_box} baseLabel={line?.base_unit_label} /></span>;
    }
    const perKit = Number(line.units_per_box);
    const kits = Math.floor(Number(units || 0) / perKit + 1e-9);
    const rest = Number(units || 0) - kits * perKit;
    return (
      <span className={`whitespace-nowrap ${color || ""}`}>
        {formatNumber(kits)} {kits === 1 ? "kit" : "kits"}
        {rest > 0.0005 && <span className="block font-sans text-xs font-normal text-warm-ash">+ saldo que no completa un kit</span>}
      </span>
    );
  };
  const isKitOnly = (line) => (line.order_units || []).length === 1 && line.order_units[0].mode === "kit";
  const needsModeChoice = (line) => (line.order_units || []).length > 1 && !orderModeOf(line);
  const baseUnitOf = (line) => line.base_unit_label || "det";
  const presentationText = (line, baseUnits) => {
    const mode = orderModeOf(line);
    if (!mode || mode.mode === "det") return `${formatNumber(baseUnits)} ${baseUnitOf(line)}`;
    return packText(baseUnits, mode.factor, baseUnitOf(line), mode.mode === "kit" ? ["kit", "kits"] : ["unidad", "unidades"]);
  };
  const [orderSection, setOrderSection] = useState("");
  const { user: authUser } = useAuth();
  const [extraReviewNotes, setExtraReviewNotes] = useState({});
  const [orderConfirmOpen, setOrderConfirmOpen] = useState(false);
  const [cancellationRequestOrder, setCancellationRequestOrder] = useState(null);
  const [cancellationRequestReason, setCancellationRequestReason] = useState("");
  const [cancellationMode, setCancellationMode] = useState("request");
  const [cancellationReviewNotes, setCancellationReviewNotes] = useState({});
  const [stockLevels, setStockLevels] = useState(null);
  // Vistas del expediente registrado: una tarea por pantalla en lugar de un scroll largo.
  const [detailView, setDetailView] = useState(null);
  const [expandedOrders, setExpandedOrders] = useState({});
  const [docsOpen, setDocsOpen] = useState(false);

  // Mismo criterio que el backend: excedentes/cancelacion = jefe_operaciones, despacho = jefe_logistica.
  const isOpsReviewer = userRoles.includes("jefe_operaciones");
  const isLogisticsReviewer = userRoles.includes("jefe_logistica");
  // jefe_financiero ve el expediente como jefe_operaciones (consulta, sin aprobar ni cancelar).
  const isFinanceViewer = userRoles.includes("jefe_financiero");
  // Existencia en bodega (inventario del ERP): mismos roles que el modulo de inventario.
  // Mismo guard que GET /product-inventory/by-catalog: operaciones, logistica, comercial, finanzas y gerencia.
  const canSeeStock = userRoles.some((role) => STOCK_ROLES.has(role));
  // Valores y precios: operaciones, gerencia y backoffice_comercial (factura en el ERP).
  const canSeeMoney = userRoles.some((role) => ["jefe_operaciones", "operaciones", "jefe_financiero", "gerencia", "gerencia_general", "backoffice_comercial", "admin", "administrador"].includes(role));
  const isBilling = userRoles.includes("backoffice_comercial");
  const canManageLifecycle = isOpsReviewer;

  const purchaseLink = useMemo(() => ({
    purchaseType: type,
    purchaseRequestId: purchase?.id,
  }), [purchase?.id, type]);
  const isStandaloneMode = Boolean(fileId);

  const activeSection = useMemo(
    () => detail?.sections?.find((section) => section.id === activeSectionId) || detail?.sections?.[0] || null,
    [activeSectionId, detail?.sections],
  );
  // Solo se muestran reactivos/calibradores/controles/materiales con cantidad maxima
  // confirmada; los que quedaron en 0 (sincronizados desde equipo, sin BC aplicado todavia)
  // no aportan nada visible hasta tener un dato real.
  const linesWithMaxQuantity = useMemo(
    () => (activeSection?.lines || []).filter((line) => Number(line.max_units) > 0),
    [activeSection?.lines],
  );
  // En borrador el comercial puede desplegar los sugeridos en 0 para cargarles cajas directamente.
  const visibleLines = linesWithMaxQuantity;
  const linesWithMaxQuantityTotal = (detail?.sections || [])
    .reduce((total, section) => total + (section.lines || []).filter((line) => Number(line.max_units) > 0).length, 0);

  const loadDetail = useCallback(async () => {
    if (isStandaloneMode) {
      setLoading(true);
      setError(null);
      try {
        const data = await getConsumableFile(fileId);
        setDetail(data);
        const nextFile = data?.file || null;
        setProcessNameDraft(nextFile?.process_name || "");
        setProcessCodeDraft(nextFile?.process_code || "");
        setStandaloneDraft(buildStandaloneFormStateFromFile(nextFile));
        setActiveSectionId((current) => {
          if (current && data?.sections?.some((section) => section.id === current)) return current;
          return data?.sections?.[0]?.id || null;
        });
      } catch (loadError) {
        setError(loadError?.response?.data?.message || loadError?.message || "No se pudo cargar el expediente de consumibles");
      } finally {
        setLoading(false);
      }
      return;
    }
    if (!purchaseLink.purchaseRequestId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await getConsumableFileByPurchase(purchaseLink);
      setDetail(data);
      const nextFile = data?.file || null;
      setProcessNameDraft(nextFile?.process_name || "");
      setProcessCodeDraft(nextFile?.process_code || "");
      setStandaloneDraft(buildStandaloneFormStateFromFile(nextFile));
      setActiveSectionId((current) => {
        if (current && data?.sections?.some((section) => section.id === current)) return current;
        return data?.sections?.[0]?.id || null;
      });
    } catch (loadError) {
      setError(loadError?.response?.data?.message || loadError?.message || "No se pudo cargar el expediente de consumibles");
    } finally {
      setLoading(false);
    }
  }, [fileId, isStandaloneMode, purchaseLink]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  const handleCreate = async () => {
    if (isStandaloneMode) return;
    setSubmitting(true);
    try {
      const nextDetail = await createConsumableFileFromPurchase({
        ...purchaseLink,
        processName: processNameDraft || undefined,
      });
      setDetail(nextDetail);
      setProcessNameDraft(nextDetail.file.process_name || "");
      setProcessCodeDraft(nextDetail.file.process_code || "");
      setActiveSectionId(nextDetail.sections?.[0]?.id || null);
      showToast("Expediente de consumibles creado", "success");
    } catch (createError) {
      showToast(createError?.response?.data?.message || createError?.message || "No se pudo crear el expediente", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const refreshDetailState = (nextDetail) => {
    setDetail(nextDetail);
    setProcessNameDraft(nextDetail?.file?.process_name || "");
    setProcessCodeDraft(nextDetail?.file?.process_code || "");
    setStandaloneDraft(buildStandaloneFormStateFromFile(nextDetail?.file || null));
    setActiveSectionId((current) => {
      if (current && nextDetail?.sections?.some((section) => section.id === current)) return current;
      return nextDetail?.sections?.[0]?.id || null;
    });
  };

  const handleSaveHeader = async () => {
    if (!detail?.file?.id) return;
    if (isStandaloneMode) {
      if (!standaloneDraft.processName.trim()) {
        showToast("Debes ingresar un nombre de proceso", "error");
        return;
      }
      if (!standaloneDraft.contractingEntity.trim() && !(standaloneDraft.sameEntityAsClient && standaloneDraft.clientId)) {
        showToast("Debes completar la entidad contratante o vincularla con el cliente", "error");
        return;
      }
      if (!standaloneDraft.contractObject.trim()) {
        showToast("Debes ingresar el objeto de contratacion", "error");
        return;
      }
      if (!standaloneDraft.equipmentIds.length) {
        showToast("Debes seleccionar al menos un equipo", "error");
        return;
      }
    }
    setSubmitting(true);
    try {
      const nextDetail = await updateConsumableFile(detail.file.id, {
        process_name: isStandaloneMode ? standaloneDraft.processName : processNameDraft,
        process_code: isStandaloneMode ? standaloneDraft.processCode : processCodeDraft,
        ...(isStandaloneMode ? {
          client_id: standaloneDraft.clientId,
          contracting_entity: standaloneDraft.contractingEntity,
          same_entity_as_client: standaloneDraft.sameEntityAsClient,
          contract_object: standaloneDraft.contractObject,
          equipment_ids: standaloneDraft.equipmentIds,
        } : {}),
      });
      refreshDetailState(nextDetail);
      showToast("Cabecera actualizada", "success");
    } catch (saveError) {
      showToast(saveError?.response?.data?.message || saveError?.message || "No se pudo guardar la cabecera", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const [registerConfirmOpen, setRegisterConfirmOpen] = useState(false);
  const handleSaveTerm = async (term) => {
    try {
      await setConsumableContractTerm(detail.file.id, { contractStart: term.start, contractEnd: term.end });
      refreshDetailState(await getConsumableFile(detail.file.id));
      showToast("Plazo del contrato actualizado", "success");
    } catch (termError) {
      showToast(termError?.response?.data?.message || "No se pudo guardar el plazo", "error");
      throw termError;
    }
  };
  // El plazo se valida antes de mostrar la confirmacion (antes fallaba despues de confirmar).
  const openRegisterConfirm = () => {
    if (!detail?.file?.contract_start || !detail?.file?.contract_end) {
      showToast("Registra primero el plazo del contrato (inicio y fin) en la seccion Plazo del contrato", "error");
      return;
    }
    setRegisterConfirmOpen(true);
  };
  const handleRegister = async () => {
    setRegisterConfirmOpen(false);
    if (!detail?.file?.id) return;
    setSubmitting(true);
    try {
      const nextDetail = await registerConsumableFile(detail.file.id);
      refreshDetailState(nextDetail);
      showToast("Expediente registrado. Ahora queda congelado.", "success");
    } catch (registerError) {
      showToast(registerError?.response?.data?.message || registerError?.message || "No se pudo registrar el expediente", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateSection = async () => {
    if (!detail?.file?.id) return;
    const label = sectionLabelDraft.trim();
    const areaCode = slugifySectionCode(label);
    if (!label || !areaCode) {
      showToast("Debes ingresar un nombre valido para el subexpediente", "error");
      return;
    }
    setSubmitting(true);
    try {
      await createConsumableFileSection(detail.file.id, {
        label,
        area_code: areaCode,
        sort_order: (detail.sections?.length || 0) * 10 + 10,
      });
      await loadDetail();
      setSectionLabelDraft("");
      showToast("Subexpediente creado", "success");
    } catch (sectionError) {
      showToast(sectionError?.response?.data?.message || sectionError?.message || "No se pudo crear el subexpediente", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleImportBusinessCase = async () => {
    if (!activeSection?.id) return;
    setSubmitting(true);
    try {
      const nextDetail = await importConsumableFileBusinessCase(activeSection.id);
      refreshDetailState(nextDetail);
      showToast("Consumos del business case importados al subexpediente", "success");
    } catch (importError) {
      showToast(importError?.response?.data?.message || importError?.message || "No se pudo importar desde business case", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateOrder = async () => {
    if (!detail?.file?.id) return;
    const withoutMode = orderableLines.filter((line) => Number(orderDrafts[line.id] || 0) > 0 && needsModeChoice(line));
    if (withoutMode.length) {
      showToast(`Elige Kit o Unidad en: ${withoutMode.map((line) => line.item_name).join(", ")}`, "error");
      return;
    }
    const payloadLines = (detail.sections || [])
      .flatMap((section) => section.lines || [])
      .map((line) => ({
        consumable_file_line_id: line.id,
        ...(orderModeOf(line) && Number(orderDrafts[line.id] || 0) > 0 && !(Number(extraDrafts[line.id] || 0) > 0)
          ? { request_mode: orderModeOf(line).mode, request_qty: Number((Number(orderDrafts[line.id]) / orderModeOf(line).factor).toFixed(3)) }
          : {}),
        // Con excedente se pide todo el disponible mas el extra; sin el, nunca mas que el disponible.
        requested_new_units: Number(extraDrafts[line.id] || 0) > 0
          ? Number(line.available_units || 0) + Number(extraDrafts[line.id])
          : Math.min(Number(orderDrafts[line.id] || 0), Number(line.available_units || 0)),
      }))
      .filter((line) => line.requested_new_units > 0 || Number((detail.sections || []).flatMap((section) => section.lines || []).find((row) => row.id === line.consumable_file_line_id)?.carryover_units || 0) > 0);

    if (!payloadLines.length) {
      showToast("Debes ingresar cantidades para el pedido", "error");
      return;
    }

    setSubmitting(true);
    try {
      const nextDetail = await createConsumableOrder(detail.file.id, {
        period: orderPeriod,
        notes: orderNotes,
        extra_reason: Object.values(extraDrafts).some((units) => Number(units) > 0) ? extraReason.trim() : undefined,
        lines: payloadLines,
      });
      refreshDetailState(nextDetail);
      setOrderDrafts({});
      setOrderModes({});
      setExtraDrafts({});
      setExtraReason("");
      setOrderNotes("");
      setOrderModalOpen(false);
      showToast("Pedido enviado", "success");
    } catch (orderError) {
      showToast(orderError?.response?.data?.message || orderError?.message || "No se pudo crear el pedido", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleReviewExtra = async (orderId, decision) => {
    const notes = String(extraReviewNotes[orderId] || "").trim();
    if (notes.length < 5) {
      showToast("Escribe el motivo de la decision: el asesor lo vera en el pedido", "error");
      return;
    }
    setSubmitting(true);
    try {
      const order = detail?.orders?.find((row) => row.id === orderId);
      const lines = (order?.lines || [])
        .filter((line) => Number(line.extra_requested_units || 0) > 0)
        .map((line) => ({
          order_line_id: line.id,
          approved_extra_units: Number(
            extraApprovalDrafts[`${orderId}:${line.id}`]
            ?? line.extra_requested_units
            ?? 0,
          ),
        }));
      const nextDetail = await reviewConsumableOrderExtra(orderId, { decision, lines, notes });
      refreshDetailState(nextDetail);
      showToast(
        decision === "approved" ? "Excedente aprobado" : "Excedente rechazado",
        "success",
      );
    } catch (reviewError) {
      showToast(reviewError?.response?.data?.message || reviewError?.message || "No se pudo revisar el excedente", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDispatch = async (payload) => {
    if (!dispatchModalOrder) return;
    setSubmitting(true);
    try {
      const nextDetail = await dispatchConsumableOrder(dispatchModalOrder.id, payload);
      refreshDetailState(nextDetail);
      setDispatchModalOrder(null);
      showToast("Egreso registrado: logistica ya puede despacharlo", "success");
    } catch (dispatchError) {
      showToast(dispatchError?.response?.data?.message || dispatchError?.message || "No se pudo registrar el egreso", "error");
    } finally {
      setSubmitting(false);
    }
  };

  // Fase 2 ADR-005: vincular un egreso de Silver registra el egreso con los datos de Silver (sin digitar ni PDF).
  const handleLinkSilver = async (doc) => {
    if (!dispatchModalOrder || !doc) return;
    setSubmitting(true);
    try {
      // Egreso que cubre varios pedidos del expediente: se reparte entre todos los del cotejo.
      const split = (doc.match_candidates || []).find((c) => c.split && c.order_ids?.map(Number).includes(Number(dispatchModalOrder.id)));
      const nextDetail = await linkErpDispatch(doc.id, split ? split.order_ids : dispatchModalOrder.id);
      refreshDetailState(nextDetail);
      setDispatchModalOrder(null);
      showToast(`Egreso ${doc.number} de Silver vinculado: logistica ya puede despacharlo`, "success");
    } catch (linkError) {
      showToast(linkError?.response?.data?.message || linkError?.message || "No se pudo vincular el egreso de Silver", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleUploadStandaloneDocument = async (docType, file) => {
    if (!detail?.file?.id || !file) return;
    setSubmitting(true);
    try {
      const fileBase64 = await readFileAsBase64(file);
      const nextDetail = await uploadStandaloneConsumableDocument(detail.file.id, {
        docType,
        fileBase64,
        fileName: file.name,
        mimeType: file.type || "application/pdf",
      });
      refreshDetailState(nextDetail);
      showToast("Documento subido", "success");
    } catch (uploadError) {
      showToast(uploadError?.response?.data?.message || uploadError?.message || "No se pudo subir el documento", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelFile = async () => {
    if (!detail?.file?.id) return;
    const reason = window.prompt("Motivo de cancelacion del expediente");
    if (reason === null) return;
    setSubmitting(true);
    try {
      const nextDetail = await cancelConsumableFile(detail.file.id, { reason });
      refreshDetailState(nextDetail);
      showToast("Expediente cancelado", "success");
    } catch (cancelError) {
      showToast(cancelError?.response?.data?.message || cancelError?.message || "No se pudo cancelar el expediente", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitOrderCancellation = async () => {
    if (!cancellationRequestOrder) return;
    const reason = cancellationRequestReason.trim();
    if (reason.length < 5) {
      showToast("Indica un motivo de al menos 5 caracteres", "error");
      return;
    }
    setSubmitting(true);
    try {
      const nextDetail = cancellationMode === "direct"
        ? await cancelConsumableOrder(cancellationRequestOrder.id, { reason })
        : await requestConsumableOrderCancellation(cancellationRequestOrder.id, { reason });
      refreshDetailState(nextDetail);
      setCancellationRequestOrder(null);
      setCancellationRequestReason("");
      showToast(cancellationMode === "direct" ? "Pedido cancelado" : "Solicitud de cancelacion enviada a Operaciones", "success");
    } catch (cancelError) {
      showToast(cancelError?.response?.data?.message || cancelError?.message || (cancellationMode === "direct" ? "No se pudo cancelar el pedido" : "No se pudo solicitar la cancelacion"), "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleReviewOrderCancellation = async (orderId, decision) => {
    const notes = String(cancellationReviewNotes[orderId] || "").trim();
    if (notes.length < 5) {
      showToast("Indica el motivo de la decision (minimo 5 caracteres)", "error");
      return;
    }
    setSubmitting(true);
    try {
      const nextDetail = await reviewConsumableOrderCancellation(orderId, { decision, notes });
      refreshDetailState(nextDetail);
      setCancellationReviewNotes((previous) => ({ ...previous, [orderId]: "" }));
      showToast(decision === "approved" ? "Cancelacion aprobada y pedido cancelado" : "Cancelacion rechazada; el pedido sigue activo", "success");
    } catch (reviewError) {
      showToast(reviewError?.response?.data?.message || reviewError?.message || "No se pudo revisar la cancelacion", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const fileStatus = detail?.file?.status || "draft";
  const isStandaloneOrigin = detail?.file?.origin_type === "standalone";
  const actionableOrders = (detail?.orders || []).filter((order) => (isOpsReviewer
    ? order.status === "extra_pending" || order.cancellation_status === "pending"
    : ["approved", "partially_dispatched"].includes(order.status))).length;
  const detailViews = [
    { id: "pedidos", label: "Pedidos y despachos", badge: actionableOrders },
    { id: "consumo", label: "Consumo y saldos", badge: (detail?.control || []).filter((row) => row.forecast?.projection === "quiebre").length },
    { id: "historial", label: "Historial" },
    ...(isOpsReviewer || isLogisticsReviewer || isFinanceViewer ? [{ id: "operativo", label: "Tablero operativo" }] : []),
  ];
  // Cada rol abre en su tarea: operaciones revisa consumo; comercial y logistica, pedidos.
  // Si hay excedentes por aprobar, operaciones abre directo en pedidos.
  const opsHasPendingExtra = isOpsReviewer && (detail?.orders || []).some((order) => order.status === "extra_pending" || order.cancellation_status === "pending");
  const activeView = detailViews.some((view) => view.id === detailView) ? detailView : (isOpsReviewer && !opsHasPendingExtra ? "consumo" : "pedidos");
  const showView = (view) => fileStatus !== "registered" || activeView === view;
  // Debe reflejar FILE_EDIT_ROLES en consumableFiles.service.js: antes solo
  // se chequeaba el status, asi que operaciones/logistica (viewerRoles) veian
  // y podian click los botones de editar/crear/pedido aunque el backend
  // siempre los rechaza con 403.
  const isFileEditor = userRoles.some((role) => [
    "comercial", "asesor_comercial", "analista_comercial",
    "backoffice", "acp_comercial",
  ].includes(role));
  const canEditFile = fileStatus === "draft" && isFileEditor;
  // jefe_comercial con clientes propios: pide solo en los expedientes que creó o donde es el asesor
  // (mismo criterio que canOrderOnFile en el backend).
  const isOwnFile = [detail?.file?.created_by, detail?.file?.metadata?.standalone?.advisor_user_id]
    .some((id) => id != null && Number(id) === Number(authUser?.id));
  const canOrder = isFileEditor || (userRoles.includes("jefe_comercial") && isOwnFile);
  // Migrados del Sheets: registrados con documentos previos pendientes que el asesor completa despues.
  const legacyImport = detail?.file?.metadata?.legacy_import || null;
  const canUploadDocs = canEditFile || (fileStatus === "registered" && Boolean(legacyImport) && isFileEditor);
  const allLines = (detail?.sections || []).flatMap((section) => (section.lines || []).map((line) => ({ ...line, section_label: section.label })));
  const linesById = new Map(allLines.map((line) => [line.id, line]));
  // Facturacion: existencia en bodega (ultimo inventario del ERP) de los items del expediente.
  const [billingStock, setBillingStock] = useState(null);
  const billingCatalogKey = isBilling ? [...new Set(allLines.map((line) => line.catalog_consumable_id).filter(Boolean))].sort().join(",") : "";
  useEffect(() => {
    if (!billingCatalogKey) return undefined;
    let alive = true;
    getStockByCatalog(billingCatalogKey.split(",").map(Number)).then((data) => alive && setBillingStock(data)).catch(() => alive && setBillingStock({}));
    return () => { alive = false; };
  }, [billingCatalogKey]);
  // Solo se piden lineas con maximo o con pendiente arrastrado (los sugeridos en 0 no aplican).
  const orderableLines = allLines.filter((line) => Number(line.max_units || 0) > 0 || Number(line.carryover_units || 0) > 0);
  const orderSections = [...new Set(orderableLines.map((line) => line.section_label || line.item_type).filter(Boolean))];
  const visibleOrderLines = orderableLines.filter((line) => (!orderSection || (line.section_label || line.item_type) === orderSection)
    && (!orderSearch.trim() || String(line.item_name || "").toLowerCase().includes(orderSearch.trim().toLowerCase())));
  // Redondea hacia arriba a cajas completas sin pasar del disponible (el ERP despacha cajas, no determinaciones sueltas).
  const toWholeBoxes = (line, units) => {
    const perBox = Number(line.units_per_box || 0);
    const available = Number(line.available_units || 0);
    if (perBox <= 1 || units <= 0) return units;
    const up = Math.ceil(units / perBox - 1e-9) * perBox;
    if (up <= available) return up;
    return Math.floor(available / perBox + 1e-9) * perBox;
  };
  const controlByLine = new Map((detail?.control || []).map((row) => [row.file_line_id, row]));
  // Semaforo de stock al abrir el pedido (se consulta cada vez: el inventario cambia durante el dia).
  const stockFileId = orderModalOpen ? detail?.file?.id : null;
  useEffect(() => {
    if (!stockFileId) return undefined;
    let alive = true;
    setStockLevels(null);
    getConsumableStockStatus(stockFileId)
      .then((rows) => alive && setStockLevels(Object.fromEntries(rows.map((row) => [row.file_line_id, row.level]))))
      .catch(() => alive && setStockLevels({}));
    return () => { alive = false; };
  }, [stockFileId]);
  const operationalInsights = useMemo(() => {
    const sectionById = new Map((detail?.sections || []).map((section) => [section.id, section.label]));
    const maxedLines = allLines
      .filter((line) => Number(line.max_units || 0) > 0 && Number(line.available_units || 0) <= 0)
      .map((line) => ({
        ...line,
        section_label: sectionById.get(line.section_id) || "Sin area",
      }));
    const carryoverLines = allLines
      .filter((line) => Number(line.carryover_units || 0) > 0)
      .map((line) => ({
        ...line,
        section_label: sectionById.get(line.section_id) || "Sin area",
      }))
      .sort((a, b) => Number(b.carryover_units || 0) - Number(a.carryover_units || 0));
    const extraPendingOrders = (detail?.orders || []).filter((order) => order.status === "extra_pending");
    const dispatchQueue = (detail?.orders || []).filter((order) => ["approved", "partially_dispatched"].includes(order.status));
    const remainingDispatchLines = dispatchQueue
      .flatMap((order) => (order.lines || []).map((line) => {
        const sourceLine = allLines.find((row) => row.id === line.consumable_file_line_id);
        return {
          order_id: order.id,
          order_number: order.order_number ?? order.id,
          order_period: order.period,
          item_name: sourceLine?.item_name || `Linea ${line.consumable_file_line_id}`,
          section_label: sourceLine ? sectionById.get(sourceLine.section_id) || "Sin area" : "Sin area",
          remaining_dispatch_units: Number(line.remaining_dispatch_units || 0),
        };
      }))
      .filter((line) => line.remaining_dispatch_units > 0)
      .sort((a, b) => b.remaining_dispatch_units - a.remaining_dispatch_units);
    return {
      maxedLines,
      carryoverLines,
      extraPendingOrders,
      dispatchQueue,
      remainingDispatchLines,
    };
  }, [allLines, detail?.orders, detail?.sections]);

  const standaloneDocuments = detail?.file?.metadata?.standalone?.documents || {};
  const missingRequiredDocs = STANDALONE_DOC_SLOTS.filter((slot) => slot.required && !standaloneDocuments[slot.docType]?.file_id);

  // Mismos roles que POST /consumable-files/from-purchase (editRoles del backend); admin pasa siempre.
  const canCreateFile = userRoles.some((r) => CREATE_FILE_ROLES.has(String(r).toLowerCase()));
  const STAGE_WRAP = isStandaloneMode ? "" : "flex min-w-0 flex-col gap-4";
  const tabHeader = (
    <StageHeader stage="insumos" title="Control de insumos" subtitle="Consumibles del contrato, pedidos y despachos." badgeVariant={detail?.file ? FILE_STATUS_BADGE[fileStatus] || 'na' : undefined} badgeLabel={detail?.file ? formatStatus(fileStatus) : undefined} />
  );

  if (loading) {
    return (
      <div className={STAGE_WRAP}>
        {!isStandaloneMode && tabHeader}
        <div className={`${ELEVATED_CARD} space-y-3 p-5`} aria-label="Cargando expediente de consumibles">
          <div className="h-5 w-1/3 animate-pulse rounded-xl bg-slate-100" />
          <div className="h-16 animate-pulse rounded-2xl bg-slate-100" />
          <div className="h-16 animate-pulse rounded-2xl bg-slate-100" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className={STAGE_WRAP}>
        {!isStandaloneMode && tabHeader}
        <div className="flex flex-col items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 sm:flex-row sm:items-center">
          <FiAlertCircle size={18} className="shrink-0" />
          <p className="flex-1">No se pudo cargar el expediente de consumibles. Intenta con «Reintentar».</p>
          <button
            type="button"
            onClick={loadDetail}
            className="inline-flex min-h-11 items-center gap-2 rounded-2xl border border-soft-border bg-white px-4 text-sm font-medium text-ink-slate hover:bg-paper-white active:scale-[0.97]"
          >
            <FiRefreshCw size={14} />
            Reintentar
          </button>
        </div>
      </div>
    );
  }

  if (!detail?.file) {
    return (
      <div className={STAGE_WRAP}>
        {!isStandaloneMode && tabHeader}
        <EmptyBlock
          title="Aún no hay expediente de consumibles"
          detail={isStandaloneMode
            ? "No se encontró el expediente de Control de Consumibles solicitado."
            : canCreateFile
              ? "Créalo aquí para ligarlo a esta compra; después se arman las áreas y se congela la base de los pedidos."
              : "Lo crea el equipo comercial (asesor, ACP o backoffice). Cuando exista, aquí verás su estado."}
          action={(
            !isStandaloneMode && canCreateFile && (
            <button
              type="button"
              onClick={handleCreate}
              disabled={submitting}
              className="inline-flex min-h-11 items-center gap-2 rounded-2xl bg-action-blue px-4 text-sm font-semibold text-white hover:bg-blue-700 active:scale-[0.97] disabled:cursor-wait disabled:opacity-60"
            >
              {submitting ? <FiLoader className="animate-spin" size={14} /> : <FiPlus size={14} />}
              Crear expediente
            </button>
            )
          )}
        />
      </div>
    );
  }

  // Lugar unico: el expediente ligado a una compra se gestiona en Control de Consumibles.
  if (!isStandaloneMode) {
    return (
      <div className={STAGE_WRAP}>
        {tabHeader}
        <EmptyBlock
          icon={FiCheckCircle}
          tone="emerald"
          title={detail.file.process_name || `Expediente de consumibles: ${formatStatus(fileStatus)}`}
          detail={`Estado: ${formatStatus(fileStatus)}. Cantidades, pedidos, despachos y control de consumo se gestionan en Control de Consumibles.`}
          action={(
            <Link
              to={`/dashboard/purchases/workspace/consumibles?tab=${fileStatus === "draft" ? "drafts" : "files"}&file=${detail.file.id}`}
              className="inline-flex min-h-11 items-center gap-2 rounded-2xl bg-action-blue px-4 text-sm font-semibold text-white hover:bg-blue-700 active:scale-[0.97]"
            >
              Abrir en Control de Consumibles
            </Link>
          )}
        />
      </div>
    );
  }

  return (
    <div className={STAGE_WRAP}>
      {!isStandaloneMode && tabHeader}
      <div className="space-y-6">
      <section className={`${ELEVATED_CARD} overflow-hidden`}>
        <div className="border-b border-soft-border bg-paper-white px-5 py-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-[0.12em] text-warm-ash">Expediente de consumibles</span>
                <TabBadge variant={FILE_STATUS_BADGE[fileStatus] || 'na'} label={formatStatus(fileStatus)} />
                {legacyImport && (
                  <span title="Historial de pedidos y envios traido del Sheets anterior" className="rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-700">
                    Migrado del Sheets
                  </span>
                )}
              </div>
              <h3 className="text-[20px] font-semibold tracking-tight text-ink-slate">{detail.file.process_name}</h3>
              {(detail.file.metadata?.standalone?.advisor_name || (detail.sections || []).some((s) => s.lines?.length)) && (
                <p className="text-sm text-ink-slate">
                  {detail.file.metadata?.standalone?.advisor_name && <>Responsable: <strong className="font-semibold">{detail.file.metadata.standalone.advisor_name}</strong> · </>}
                  <span className="text-warm-ash">{(detail.sections || []).filter((s) => s.lines?.length).map((s) => s.label).join(" · ")}</span>
                </p>
              )}
              <p className="text-xs text-warm-ash">
                {detail.file.origin_type === "standalone" ? "Sin compra vinculada" : detail.file.purchase_type === "public" ? "Compra publica" : "Compra privada"} · {formatNumber(linesWithMaxQuantityTotal)} lineas con cantidad · {formatNumber(detail.file.summary?.total_orders || 0)} pedidos
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-2xl border border-soft-border bg-white px-4 py-3">
                <p className="text-xs uppercase tracking-[0.08em] text-warm-ash">Productos</p>
                <p className="mt-1 text-lg font-semibold text-ink-slate">{formatNumber(linesWithMaxQuantityTotal)}</p>
              </div>
              <div className="rounded-2xl border border-soft-border bg-white px-4 py-3">
                <p className="text-xs uppercase tracking-[0.08em] text-warm-ash">Pedidos</p>
                <p className="mt-1 text-lg font-semibold text-ink-slate">{formatNumber(detail.file.summary?.total_orders || 0)}</p>
              </div>
              <div className="rounded-2xl border border-soft-border bg-white px-4 py-3">
                <p className="text-xs uppercase tracking-[0.08em] text-warm-ash" title="Pedidos con excedente esperando aprobacion de operaciones">Excedente por aprobar</p>
                <p className="mt-1 text-lg font-semibold text-ink-slate">{formatNumber(detail.file.summary?.orders_pending_extra || 0)}</p>
              </div>
              <div className="rounded-2xl border border-soft-border bg-white px-4 py-3">
                <p className="text-xs uppercase tracking-[0.08em] text-warm-ash" title="Pedidos enviados solo en parte">Pedidos a medio enviar</p>
                <p className="mt-1 text-lg font-semibold text-ink-slate">{formatNumber(detail.file.summary?.orders_partial || 0)}</p>
              </div>
            </div>
          </div>
        </div>

        <div className="space-y-5 p-5">
          {isStandaloneOrigin && isFileEditor && (
            <div className={`${ELEVATED_CARD} space-y-3 p-4`}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h4 className="text-sm font-semibold text-ink-slate">Documentos previos (proceso realizado fuera del sistema)</h4>
                  <p className="text-xs text-warm-ash">
                    Sube la evidencia de lo ya ocurrido. El Control de Consumibles solo se habilita cuando estan los obligatorios.
                  </p>
                </div>
                {missingRequiredDocs.length ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-700">
                    <FiAlertCircle size={12} /> Faltan {missingRequiredDocs.length}
                  </span>
                ) : (
                  <span className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
                      <FiCheckCircle size={12} /> Completo
                    </span>
                    <button type="button" onClick={() => setDocsOpen((v) => !v)} aria-expanded={docsOpen}
                      className="text-xs font-semibold text-action-blue hover:underline">
                      {docsOpen ? "Ocultar" : "Ver documentos"}
                    </button>
                  </span>
                )}
              </div>
              {(missingRequiredDocs.length > 0 || docsOpen) && (
              <div className="grid gap-2 sm:grid-cols-2">
                {STANDALONE_DOC_SLOTS.map((slot) => {
                  const uploaded = standaloneDocuments[slot.docType];
                  return (
                    <div key={slot.docType} className="flex items-center justify-between gap-2 rounded-xl border border-soft-border bg-paper-white px-3 py-2">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-ink-slate">
                          {slot.label}{slot.required ? " *" : " (opcional)"}
                        </p>
                        <p className="truncate text-[11px] text-warm-ash">
                          {uploaded?.file_name || "Sin subir"}
                        </p>
                      </div>
                      {canUploadDocs && (
                        <label className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-full border border-soft-border bg-white px-3 text-[11px] font-medium text-ink-slate hover:bg-paper-white active:scale-[0.97]">
                          <FiUpload size={12} />
                          {uploaded ? "Reemplazar" : "Subir"}
                          <input
                            type="file"
                            className="hidden"
                            disabled={submitting}
                            onChange={(event) => {
                              const file = event.target.files?.[0];
                              event.target.value = "";
                              if (file) handleUploadStandaloneDocument(slot.docType, file);
                            }}
                          />
                        </label>
                      )}
                    </div>
                  );
                })}
              </div>
              )}
            </div>
          )}
          {isStandaloneOrigin ? (
            <div className="grid gap-4 rounded-2xl border border-soft-border bg-paper-white p-4 sm:grid-cols-2 lg:grid-cols-3">
              {isFileEditor && <SummaryField label="Codigo del proceso" value={detail.file.process_code} />}
              <SummaryField label="Entidad contratante" value={standaloneDraft.contractingEntity} />
              <SummaryField label="Cliente" value={standaloneDraft.clientLabel || "Sin cliente vinculado"} />
              {isFileEditor && <SummaryField label="Objeto de contratacion" value={standaloneDraft.contractObject} className="sm:col-span-2 lg:col-span-3" />}
              <div className={isFileEditor ? "sm:col-span-2 lg:col-span-3" : ""}>
                <span className="text-[11px] font-medium uppercase tracking-[0.04em] text-warm-ash">Equipos vinculados</span>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {(detail.file.metadata?.standalone?.selected_equipment || []).map((equipment) => (
                    <span key={equipment.id} className="inline-flex items-center gap-2 rounded-full border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-700">
                      <FiPackage size={12} />
                      {equipment.label}
                    </span>
                  ))}
                  {!(detail.file.metadata?.standalone?.selected_equipment || []).length && (
                    <span className="text-xs text-warm-ash">Sin equipos vinculados.</span>
                  )}
                </div>
              </div>
              {canEditFile && (
                <p className="sm:col-span-2 lg:col-span-3 text-[11px] text-warm-ash">
                  Estos datos quedan fijos desde la creacion del expediente para preservar la trazabilidad.
                </p>
              )}
            </div>
          ) : canEditFile ? (
            <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr_auto]">
              <label className="space-y-2">
                <span className="text-xs font-medium text-ink-slate">Nombre del proceso</span>
                <input
                  value={processNameDraft}
                  onChange={(event) => setProcessNameDraft(event.target.value)}
                  disabled={!canEditFile || submitting}
                  className="min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm text-ink-slate focus:border-action-blue focus:outline-none focus:ring-2 focus:ring-sky-signal/20 disabled:bg-paper-white disabled:text-warm-ash"
                />
              </label>
              <label className="space-y-2">
                <span className="text-xs font-medium text-ink-slate">Codigo del proceso</span>
                <input
                  value={processCodeDraft}
                  onChange={(event) => setProcessCodeDraft(event.target.value)}
                  disabled={!canEditFile || submitting}
                  className="min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm text-ink-slate focus:border-action-blue focus:outline-none focus:ring-2 focus:ring-sky-signal/20 disabled:bg-paper-white disabled:text-warm-ash"
                />
              </label>
              <div className="flex items-end gap-2">
                {canEditFile && (
                  <>
                    <button
                      type="button"
                      onClick={handleSaveHeader}
                      disabled={submitting}
                      className="inline-flex min-h-11 items-center gap-2 rounded-2xl border border-soft-border bg-white px-4 text-sm font-medium text-ink-slate hover:bg-paper-white active:scale-[0.97] disabled:cursor-wait disabled:opacity-60"
                    >
                      {submitting ? <FiLoader className="animate-spin" size={14} /> : <FiCheckCircle size={14} />}
                      Guardar
                    </button>
                    <button
                      type="button"
                      onClick={openRegisterConfirm}
                      disabled={submitting}
                      className="inline-flex min-h-11 items-center gap-2 rounded-2xl bg-action-blue px-4 text-sm font-semibold text-white hover:bg-blue-700 active:scale-[0.97] disabled:cursor-wait disabled:opacity-60"
                    >
                      <FiShield size={14} />
                      Registrar
                    </button>
                    {canManageLifecycle && (
                      <button
                        type="button"
                        onClick={handleCancelFile}
                        disabled={submitting}
                        className="inline-flex min-h-11 items-center gap-2 rounded-2xl border border-red-200 bg-white px-4 text-sm font-semibold text-red-700 hover:bg-red-50 active:scale-[0.97] disabled:cursor-wait disabled:opacity-60"
                      >
                        <FiAlertCircle size={14} />
                        Cancelar
                      </button>
                    )}
                  </>
                )}
                {!canEditFile && canManageLifecycle && fileStatus !== "cancelled" && (
                  <button
                    type="button"
                    onClick={handleCancelFile}
                    disabled={submitting}
                    className="inline-flex min-h-11 items-center gap-2 rounded-2xl border border-red-200 bg-white px-4 text-sm font-semibold text-red-700 hover:bg-red-50 active:scale-[0.97] disabled:cursor-wait disabled:opacity-60"
                  >
                    <FiAlertCircle size={14} />
                    Cancelar expediente
                  </button>
                )}
              </div>
            </div>
          ) : canManageLifecycle && fileStatus !== "cancelled" ? (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleCancelFile}
                disabled={submitting}
                className="inline-flex min-h-11 items-center gap-2 rounded-2xl border border-red-200 bg-white px-4 text-sm font-semibold text-red-700 hover:bg-red-50 active:scale-[0.97] disabled:cursor-wait disabled:opacity-60"
              >
                <FiAlertCircle size={14} />
                Cancelar expediente
              </button>
            </div>
          ) : null}
          {isStandaloneOrigin && (
            <div className="flex flex-wrap justify-end gap-2">
              {canEditFile && (
                <>
                  <button
                    type="button"
                    onClick={openRegisterConfirm}
                    disabled={submitting || missingRequiredDocs.length > 0}
                    title={missingRequiredDocs.length ? "Completa los documentos obligatorios antes de registrar" : undefined}
                    className="inline-flex min-h-11 items-center gap-2 rounded-2xl bg-action-blue px-4 text-sm font-semibold text-white hover:bg-blue-700 active:scale-[0.97] disabled:cursor-wait disabled:opacity-60"
                  >
                    <FiShield size={14} />
                    Registrar
                  </button>
                  {canManageLifecycle && (
                    <button
                      type="button"
                      onClick={handleCancelFile}
                      disabled={submitting}
                      className="inline-flex min-h-11 items-center gap-2 rounded-2xl border border-red-200 bg-white px-4 text-sm font-semibold text-red-700 hover:bg-red-50 active:scale-[0.97] disabled:cursor-wait disabled:opacity-60"
                    >
                      <FiAlertCircle size={14} />
                      Cancelar
                    </button>
                  )}
                </>
              )}
              {!canEditFile && canManageLifecycle && fileStatus !== "cancelled" && (
                <button
                  type="button"
                  onClick={handleCancelFile}
                  disabled={submitting}
                  className="inline-flex min-h-11 items-center gap-2 rounded-2xl border border-red-200 bg-white px-4 text-sm font-semibold text-red-700 hover:bg-red-50 active:scale-[0.97] disabled:cursor-wait disabled:opacity-60"
                >
                  <FiAlertCircle size={14} />
                  Cancelar expediente
                </button>
              )}
            </div>
          )}

          {canEditFile && (
          <div className="flex flex-wrap gap-2">
            {(detail.sections || []).map((section) => (
              <SectionPill
                key={section.id}
                active={section.id === activeSection?.id}
                label={`${section.label} (${(section.lines || []).filter((line) => Number(line.max_units) > 0).length})`}
                onClick={() => {
                  setActiveSectionId(section.id);
                  setSectionModalOpen(true);
                }}
              />
            ))}
          </div>
          )}

          {canEditFile && (
            <div className="grid gap-3 rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-4 lg:grid-cols-[minmax(0,1fr)_auto]">
              <label className="space-y-2">
                <span className="text-xs font-medium text-ink-slate">Nuevo subexpediente</span>
                <input
                  value={sectionLabelDraft}
                  onChange={(event) => setSectionLabelDraft(event.target.value)}
                  placeholder="Ej. Hematologia, gases arteriales, microbiologia"
                  className="min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm text-ink-slate focus:border-action-blue focus:outline-none focus:ring-2 focus:ring-sky-signal/20"
                />
              </label>
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={handleCreateSection}
                  disabled={!sectionLabelDraft.trim() || submitting}
                  className="inline-flex min-h-11 items-center gap-2 rounded-2xl border border-soft-border bg-white px-4 text-sm font-medium text-ink-slate hover:bg-paper-white active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <FiPlus size={14} />
                  Agregar subexpediente
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      <Modal
        open={sectionModalOpen && Boolean(activeSection)}
        onClose={() => setSectionModalOpen(false)}
        title={activeSection ? `Subexpediente: ${activeSection.label}` : "Subexpediente"}
        maxWidth="max-w-6xl"
      >
      <div className="space-y-5">
      {detail?.file && (
        <TabBadge variant={FILE_STATUS_BADGE[fileStatus] || 'na'} label={formatStatus(fileStatus)} />
      )}
      {/* Las cantidades maximas solo vienen del business case: no hay carga ni edicion manual. */}
      {canEditFile && activeSection && detail.file.business_case_id && (
        <section className="grid gap-5">
            <div className={`${ELEVATED_CARD} p-5`}>
              <div className="mb-4 flex items-center gap-2">
                <FiRefreshCw className="text-action-blue" size={16} />
                <h4 className="text-base font-semibold text-ink-slate">Traer consumos del business case</h4>
              </div>
              <div className="space-y-3">
                <p className="text-sm leading-relaxed text-slate-600">
                  Usa los consumos ya definidos en el business case como base del subexpediente activo. La importacion actualiza cantidades maximas y conserva el vinculo para trazabilidad.
                </p>
                <div className="rounded-2xl border border-soft-border bg-paper-white px-4 py-3 text-xs text-warm-ash">
                  BC vinculado: <span className="font-mono text-ink-slate">{detail.file.business_case_id}</span>
                </div>
                <button
                  type="button"
                  onClick={handleImportBusinessCase}
                  disabled={submitting}
                  className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl bg-teal-600 px-4 text-sm font-semibold text-white hover:bg-teal-700 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <FiRefreshCw size={14} />
                  Importar consumos BC
                </button>
              </div>
            </div>
        </section>
      )}

      <section className={`${ELEVATED_CARD} overflow-hidden`}>
        <div className="border-b border-soft-border bg-paper-white px-5 py-4">
          <div className="flex items-center gap-2">
            <FiPackage className="text-action-blue" size={16} />
            <h4 className="text-base font-semibold text-ink-slate">Lineas base</h4>
          </div>
        </div>

        {!visibleLines.length ? (
          <div className="px-5 py-10">
            <EmptyBlock
              title="Este subexpediente aun no tiene lineas con cantidad maxima"
              detail="Las cantidades maximas se cargan solo desde el business case: importa los consumos del BC vinculado o lee el business case resuelto."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-paper-white text-warm-ash">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold">Item</th>
                  <th className="px-4 py-3 text-right font-semibold" title="Determinaciones o unidades por kit">Unid. por kit</th>
                  <th className="px-4 py-3 text-right font-semibold" title="Maximo del contrato en cajas">Maximo (cajas)</th>
                  <th className="px-4 py-3 text-right font-semibold" title="Maximo del contrato en unidades">Maximo (unidades)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-soft-border">
                {visibleLines.map((line) => (
                  <tr key={line.id} className="hover:bg-paper-white">
                    <td className="px-4 py-3">
                      <div className="font-medium text-ink-slate">{line.item_name}</div>
                      <div className="text-xs text-warm-ash">{SOURCE_LABELS[line.source_type] || line.source_type}</div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-ink-slate">{formatNumber(line.units_per_box)}</td>
                    <td className="px-4 py-3 text-right font-mono text-ink-slate">
                      {formatNumber(line.box_qty)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-ink-slate">{formatNumber(line.max_units)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      </div>
      </Modal>

      <ConfirmDialog
        open={orderConfirmOpen}
        title="Enviar pedido"
        message={(() => {
          const units = (line) => (Number(extraDrafts[line.id] || 0) > 0 ? Number(line.available_units || 0) + Number(extraDrafts[line.id]) : Number(orderDrafts[line.id] || 0));
          const asked = orderableLines.filter((line) => units(line) > 0);
          const extra = asked.filter((line) => Number(extraDrafts[line.id] || 0) > 0).length;
          const detailText = asked.slice(0, 8).map((line) => `${line.item_name}: ${presentationText(line, units(line))}`).join("; ");
          const noStock = asked.some((line) => ["none", "low"].includes(stockLevels?.[line.id]));
          return `Periodo ${orderPeriod}: ${asked.length} item(s). ${detailText}${asked.length > 8 ? ` y ${asked.length - 8} mas` : ""}${extra ? `. ${extra} con excedente (espera la aprobacion de operaciones)` : ""}.${noStock ? ` Lleva productos sin stock. ${supplyHint().text}` : ""} El pedido no se puede editar; podras cancelarlo mientras no tenga despachos.`;
        })()}
        onConfirm={() => { setOrderConfirmOpen(false); handleCreateOrder(); }}
        onCancel={() => setOrderConfirmOpen(false)}
      />

      {fileStatus === "draft" && canEditFile && (
        <section className={`${ELEVATED_CARD} p-5`}>
          <h4 className="text-sm font-semibold text-ink-slate">Plazo del contrato <span className="font-normal text-warm-ash">(obligatorio para registrar)</span></h4>
          <p className="text-xs text-warm-ash">Con el inicio y el fin, el sistema calcula el ritmo de consumo y avisa si el saldo se acabara antes de tiempo.</p>
          <ContractTerm start={detail?.file?.contract_start} end={detail?.file?.contract_end} canEdit onSave={handleSaveTerm} />
        </section>
      )}

      <ConfirmDialog
        open={registerConfirmOpen}
        title="Registrar expediente"
        message={`Se congelaran ${linesWithMaxQuantityTotal} linea(s) con cantidad maxima${(detail?.file?.summary?.total_lines || 0) > linesWithMaxQuantityTotal ? `; ${(detail?.file?.summary?.total_lines || 0) - linesWithMaxQuantityTotal} sugerido(s) sin cantidad quedaran fuera del control` : ""}. Despues no se podran editar cantidades ni lineas.`}
        onConfirm={handleRegister}
        onCancel={() => setRegisterConfirmOpen(false)}
      />

      {fileStatus === "registered" && (
        <nav aria-label="Vistas del expediente" className="flex flex-wrap gap-2 rounded-2xl border border-soft-border bg-white p-2 shadow-ambient">
          {detailViews.map((view) => (
            <button key={view.id} type="button" onClick={() => setDetailView(view.id)} aria-pressed={activeView === view.id}
              className={`inline-flex min-h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold ${activeView === view.id ? "bg-action-blue text-white" : "text-ink-slate hover:bg-paper-white"}`}>
              {view.label}
              {view.badge > 0 && <span className={`rounded-full px-2 text-[11px] ${activeView === view.id ? "bg-white/25" : "bg-amber-100 text-amber-800"}`}>{view.badge}</span>}
            </button>
          ))}
        </nav>
      )}

      {fileStatus === "registered" && showView("consumo") && (
        <ConsumableControlPanel
          control={detail.control || []}
          onExport={() => downloadConsumableFileExport(detail.file.id, detail.file.process_name)
            .catch(() => showToast("No se pudo exportar el control", "error"))}
          canEditPrice={isOpsReviewer}
          showStock={canSeeStock}
          onVersions={isOpsReviewer ? setVersionsItem : null}
          onLinkCatalog={isOpsReviewer ? setLinkItem : null}
          showMoney={canSeeMoney}
          contractStart={detail.file.contract_start}
          contractEnd={detail.file.contract_end}
          canEditTerm={isFileEditor || isOpsReviewer}
          onSaveTerm={handleSaveTerm}
          onApplyBcPrices={detail.file.business_case_id ? async () => {
            try {
              const next = await applyConsumableBusinessCasePrices(detail.file.id);
              refreshDetailState(next);
              const r = next.bc_prices || {};
              showToast(r.offer_version
                ? `${r.applied} precio(s) tomados de la oferta v${r.offer_version}; ${r.pending} sin precio de kit en la oferta`
                : "El business case no tiene oferta con precios", r.applied ? "success" : "warning");
            } catch (bcError) {
              showToast(bcError?.response?.data?.message || "No se pudieron tomar los precios del BC", "error");
            }
          } : null}
          onImportPrices={async (file) => {
            try {
              const next = await importConsumablePriceList(detail.file.id, await readFileAsBase64(file));
              refreshDetailState(next);
              const r = next.price_import || {};
              showToast(`${r.applied} precio(s) cargados de la lista; ${r.pending} item(s) siguen sin precio`, r.applied ? "success" : "warning");
            } catch (fileError) {
              showToast(fileError?.response?.data?.message || "No se pudo leer la lista de precios", "error");
            }
          }}
          onSetPrice={async (lineId, price) => {
            try {
              refreshDetailState(await setConsumableLinePrice(lineId, price));
              showToast("Precio actualizado", "success");
            } catch (priceError) {
              showToast(priceError?.response?.data?.message || "No se pudo guardar el precio", "error");
            }
          }}
        />
      )}

      {fileStatus === "registered" && showView("consumo") && (
        <ConsumableSwapsPanel
          fileId={detail.file.id}
          lines={allLines}
          canRequest={isFileEditor}
          canReview={isOpsReviewer}
          showMoney={canSeeMoney}
          onApplied={(nextDetail) => nextDetail && refreshDetailState(nextDetail)}
        />
      )}

      {detail?.file?.id && fileStatus !== "draft" && showView("historial") && <ConsumableTimeline key={detail.file.id} fileId={detail.file.id} />}

      {(isOpsReviewer || isLogisticsReviewer || isFinanceViewer) && showView("operativo") && (
        <section className={`${ELEVATED_CARD} p-5`}>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <FiActivity className="text-action-blue" size={16} />
                <h4 className="text-base font-semibold text-ink-slate">Tablero operativo</h4>
              </div>
              <p className="mt-1 text-sm text-warm-ash">
                Resumen de faltantes, excedentes y lineas que ya agotaron su cupo base dentro de este expediente.
              </p>
            </div>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3">
              <p className="text-[11px] uppercase tracking-[0.08em] text-amber-700">Extras pendientes</p>
              <p className="mt-1 text-lg font-semibold text-amber-900">{operationalInsights.extraPendingOrders.length}</p>
            </div>
            <div className="rounded-2xl border border-blue-200 bg-blue-50 px-4 py-3">
              <p className="text-[11px] uppercase tracking-[0.08em] text-blue-700">Pedidos por despachar</p>
              <p className="mt-1 text-lg font-semibold text-blue-900">{operationalInsights.dispatchQueue.length}</p>
            </div>
            <div className="rounded-2xl border border-orange-200 bg-orange-50 px-4 py-3">
              <p className="text-[11px] uppercase tracking-[0.08em] text-orange-700">Faltantes acumulados</p>
              <p className="mt-1 text-lg font-semibold text-orange-900">{operationalInsights.remainingDispatchLines.length}</p>
            </div>
            <div className="rounded-2xl border border-green-200 bg-green-50 px-4 py-3">
              <p className="text-[11px] uppercase tracking-[0.08em] text-green-700">Lineas al maximo</p>
              <p className="mt-1 text-lg font-semibold text-green-800">{operationalInsights.maxedLines.length}</p>
            </div>
          </div>

          <div className="mt-5 grid gap-4 xl:grid-cols-3">
            <div className="rounded-2xl border border-soft-border bg-white p-4">
              <h5 className="text-sm font-semibold text-ink-slate">Excedentes en revision</h5>
              <div className="mt-3 space-y-2">
                {operationalInsights.extraPendingOrders.length ? operationalInsights.extraPendingOrders.map((order) => (
                  <div key={order.id} className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-amber-900">Pedido #{order.order_number ?? order.id}</span>
                      <span className="text-xs text-amber-700">Periodo {order.period}</span>
                    </div>
                    <p className="mt-1 text-xs text-amber-900">
                      {(order.lines || []).filter((line) => Number(line.extra_requested_units || 0) > 0).length} lineas con excedente.
                    </p>
                  </div>
                )) : (
                  <p className="text-sm text-warm-ash">No hay excedentes pendientes en este expediente.</p>
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-soft-border bg-white p-4">
              <h5 className="text-sm font-semibold text-ink-slate">Faltantes por entregar</h5>
              <div className="mt-3 space-y-2">
                {operationalInsights.remainingDispatchLines.length ? operationalInsights.remainingDispatchLines.slice(0, 6).map((line) => (
                  <div key={`${line.order_id}:${line.item_name}`} className="rounded-xl border border-orange-200 bg-orange-50 px-3 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium text-orange-900">{line.item_name}</span>
                      <span className="font-mono text-xs text-orange-700">{formatNumber(line.remaining_dispatch_units)}</span>
                    </div>
                    <p className="mt-1 text-xs text-orange-900">
                      Pedido #{line.order_number ?? line.order_id} · {line.order_period} · {line.section_label}
                    </p>
                  </div>
                )) : (
                  <p className="text-sm text-warm-ash">No existen faltantes acumulados por despacho.</p>
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-soft-border bg-white p-4">
              <h5 className="text-sm font-semibold text-ink-slate">Lineas maximizadas</h5>
              <div className="mt-3 space-y-2">
                {operationalInsights.maxedLines.length ? operationalInsights.maxedLines.slice(0, 6).map((line) => (
                  <div key={line.id} className="rounded-xl border border-green-200 bg-green-50 px-3 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium text-green-800">{line.item_name}</span>
                      <span className="font-mono text-xs text-green-700">{formatNumber(line.max_units)}</span>
                    </div>
                    <p className="mt-1 text-xs text-green-800">
                      {line.section_label} · saldo del contrato {formatNumber(line.available_units)} · faltante de pedidos anteriores {formatNumber(line.carryover_units)}
                    </p>
                  </div>
                )) : (
                  <p className="text-sm text-warm-ash">Todavia no hay lineas que hayan agotado el maximo base.</p>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {fileStatus === "registered" && canOrder && showView("pedidos") && (
        <section className={`${ELEVATED_CARD} flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between`}>
          <div className="flex items-center gap-2">
            <FiSend className="text-action-blue" size={16} />
            <div>
              <h4 className="text-base font-semibold text-ink-slate">Pedidos</h4>
              <p className="text-xs text-warm-ash">Pide lo que necesites; puedes hacer varios pedidos en el mismo mes.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              // Un mes puede tener varios pedidos: se propone el mes en curso.
              setOrderPeriod(currentPeriod());
              setOrderModalOpen(true);
            }}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl bg-action-blue px-4 text-sm font-semibold text-white hover:bg-blue-700 active:scale-[0.97]"
          >
            <FiSend size={14} />
            Nuevo pedido
          </button>
        </section>
      )}

      <Modal
        open={orderModalOpen}
        onClose={() => setOrderModalOpen(false)}
        title="Nuevo pedido"
        maxWidth="max-w-6xl"
      >
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-[180px_minmax(0,1fr)]">
            <label className="space-y-2">
              <span className="text-xs font-medium text-ink-slate">Periodo</span>
              <input
                type="month"
                value={orderPeriod}
                onChange={(event) => setOrderPeriod(event.target.value)}
                className="min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm text-ink-slate focus:border-action-blue focus:outline-none focus:ring-2 focus:ring-sky-signal/20"
              />
            </label>
            <label className="space-y-2">
              <span className="text-xs font-medium text-ink-slate">Notas del pedido</span>
              <input
                value={orderNotes}
                onChange={(event) => setOrderNotes(event.target.value)}
                className="min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm text-ink-slate focus:border-action-blue focus:outline-none focus:ring-2 focus:ring-sky-signal/20"
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-paper-white px-3 py-2 text-xs text-warm-ash">
            <span title="Promedio de los ultimos meses, o maximo / meses del contrato si aun no hay historial; menos lo ya pedido este mes y lo pendiente de envio; redondeado a cajas completas.">Sugerido = consumo de un mes, menos lo ya pedido y lo pendiente de envio.</span>
            <button
              type="button"
              onClick={() => setOrderDrafts(Object.fromEntries(orderableLines
                .map((line) => [line.id, toWholeBoxes(line, Math.min(controlByLine.get(line.id)?.suggestion?.suggested_units || 0, Number(line.available_units || 0)))])
                .filter(([, units]) => units > 0)
                .map(([id, units]) => [id, String(units)])))}
              className="font-semibold text-action-blue hover:underline"
            >
              Usar sugeridos
            </button>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input value={orderSearch} onChange={(event) => setOrderSearch(event.target.value)} placeholder="Buscar item..." aria-label="Buscar item"
              className="min-h-10 flex-1 rounded-xl border border-slate-300 px-3 text-sm text-ink-slate focus:border-action-blue focus:outline-none" />
            {orderSections.length > 1 && (
              <select value={orderSection} onChange={(event) => setOrderSection(event.target.value)} aria-label="Filtrar por area"
                className="min-h-10 rounded-xl border border-slate-300 bg-white px-3 text-sm text-ink-slate focus:border-action-blue focus:outline-none">
                <option value="">Todas las areas ({orderableLines.length})</option>
                {orderSections.map((section) => <option key={section} value={section}>{section}</option>)}
              </select>
            )}
          </div>
          <div className="max-h-[55vh] overflow-auto rounded-2xl border border-soft-border">
            <table className="w-full text-sm sm:min-w-[620px]">
              <thead className="sticky top-0 z-10 hidden bg-paper-white text-warm-ash sm:table-header-group">
                <tr>
                  <th className="px-3 py-3 text-left font-semibold sm:min-w-[14rem]">Producto</th>
                  <th className="px-4 py-3 text-right font-semibold" title="Lo que aun se puede pedir dentro del maximo del contrato">Saldo del contrato</th>
                  <th className="hidden px-4 py-3 text-center font-semibold sm:table-cell" title="Existencia en bodega segun el ultimo inventario del ERP">Bodega</th>
                  <th className="px-4 py-3 text-right font-semibold">Solicitar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-soft-border">
                {!visibleOrderLines.length && (
                  <tr><td colSpan={4} className="px-4 py-6 text-center text-sm text-warm-ash">Ningun producto coincide con la busqueda.</td></tr>
                )}
                {visibleOrderLines.map((line) => (
                  <tr key={line.id} className="grid grid-cols-[1fr_auto] items-start sm:table-row">
                    <td className="col-span-2 px-[16px] pb-[4px] pt-[12px] sm:col-span-1 sm:py-4">
                      <div className="font-medium text-ink-slate">{line.item_name}</div>
                      <div className="text-xs text-warm-ash">{line.item_type}{line.section_label ? ` · ${line.section_label}` : ""} · {inDet(line) ? <span className="text-xs text-warm-ash">Se pide en kits completos</span> : <KitSize perKit={line.units_per_box} baseLabel={line.base_unit_label} />}</div>
                      {/* En movil la columna Bodega se oculta: el estado va bajo el producto. */}
                      {["ok", "low", "none"].includes(stockLevels?.[line.id]) && <div className="mt-1 sm:hidden">Bodega: {stockChip(line)}</div>}
                      {Number(line.carryover_units || 0) > 0 && (
                        <div className="mt-1 text-xs font-semibold text-caution-amber">
                          Faltan {qtyText(line, line.carryover_units)} del pedido anterior: se agregan solos a este pedido
                        </div>
                      )}
                    </td>
                    <td className="px-[16px] pb-[12px] text-left font-mono sm:px-6 sm:py-4 sm:text-right"><span className="block font-sans text-xs font-normal text-warm-ash sm:hidden">Saldo del contrato</span><OrderQty line={line} units={line.available_units} color="text-operative-green" /></td>
                    <td className="hidden px-4 py-3 text-center sm:table-cell">{stockChip(line)}</td>
                    <td className="px-[16px] pb-[12px] text-right sm:px-6 sm:py-4">
                      {(line.order_units || []).length > 1 && (
                        <select
                          value={orderModeOf(line)?.mode || ""}
                          onChange={(event) => setOrderModes((prev) => ({ ...prev, [line.id]: event.target.value }))}
                          aria-label={`Presentacion de ${line.item_name}`}
                          className="mb-1 min-h-9 w-28 rounded-xl border border-slate-300 bg-white px-2 text-xs text-ink-slate focus:border-action-blue focus:outline-none"
                        >
                          {!orderModeOf(line) && <option value="">Elegir...</option>}
                          {line.order_units.map((option) => <option key={option.mode} value={option.mode}>{option.label}</option>)}
                        </select>
                      )}
                      <input
                        type="number"
                        min="0"
                        max={Number(line.available_units || 0) / (orderModeOf(line)?.factor || 1)}
                        step={orderModeOf(line) && orderModeOf(line).mode !== "det" ? "1" : "0.001"}
                        value={Number(extraDrafts[line.id] || 0) > 0
                          ? String(Number(((Number(line.available_units || 0) + Number(extraDrafts[line.id])) / (orderModeOf(line)?.factor || 1)).toFixed(3)))
                          : (orderDrafts[line.id] ? String(Number((Number(orderDrafts[line.id]) / (orderModeOf(line)?.factor || 1)).toFixed(3))) : "")}
                        disabled={Number(line.available_units || 0) <= 0 || Number(extraDrafts[line.id] || 0) > 0 || needsModeChoice(line)}
                        title={needsModeChoice(line) ? "Elige primero Kit o Unidad" : undefined}
                        placeholder={Number(line.available_units || 0) <= 0 ? "Maximo" : needsModeChoice(line) ? "Elegir" : ""}
                        onChange={(event) => {
                          const factor = orderModeOf(line)?.factor || 1;
                          const available = Number(line.available_units || 0);
                          const max = orderModeOf(line)?.mode === "kit" ? Math.floor(available / factor + 1e-9) * factor : available;
                          const value = event.target.value === "" ? "" : String(Number((Number(event.target.value) * factor).toFixed(3)));
                          setOrderDrafts((prev) => ({ ...prev, [line.id]: Number(value) > max ? String(max) : value }));
                        }}
                        aria-label={`Solicitar ${line.item_name}`}
                        className="min-h-11 w-24 rounded-xl sm:w-28 border border-slate-300 px-3 text-right font-mono text-sm text-ink-slate focus:border-action-blue focus:outline-none focus:ring-2 focus:ring-sky-signal/20"
                      />
                      {(line.order_units || []).length === 1 && (
                        <span className="mt-0.5 block text-xs text-warm-ash">
                          {line.order_units[0].mode === "unit" ? "en unidades" : "en kits"}
                        </span>
                      )}
                      {(() => {
                        // Sugerido: antes era una columna; ahora es una ayuda bajo la casilla que se aplica con un clic.
                        const suggestion = controlByLine.get(line.id)?.suggestion;
                        const units = toWholeBoxes(line, Math.min(Number(suggestion?.suggested_units || 0), Number(line.available_units || 0)));
                        // Si el saldo no completa un kit, el sugerido seria "0 kits": no se muestra.
                        if (!(units > 0) || Number(extraDrafts[line.id] || 0) > 0) return null;
                        return (
                          <button
                            type="button"
                            onClick={() => setOrderDrafts((prev) => ({ ...prev, [line.id]: String(toWholeBoxes(line, units)) }))}
                            title={suggestion.basis === "historico" ? "Segun el historial de pedidos" : "Segun el plan del contrato"}
                            className="mt-1 block w-full text-right text-xs text-action-blue hover:underline"
                          >
                            Sugerido: {qtyText(line, units)} · usar
                          </button>
                        );
                      })()}
                      {(() => {
                        const perBox = Number(line.units_per_box || 0);
                        const value = Number(orderDrafts[line.id] || 0);
                        if (perBox <= 1 || value <= 0) return null;
                        const mode = orderModeOf(line);
                        if (mode && mode.mode !== "det") {
                          return (
                            <div className="mt-1 text-xs text-warm-ash">
                              {(() => {
                                const unit = (line.order_units || []).find((option) => option.mode === "unit");
                                if (unit && unit.factor === 1) return mode.mode === "kit" ? `${packText(value, mode.factor, "u", ["kit", "kits"])} = ${formatNumber(value)} unidades` : `Kit de ${formatNumber(unit.per_kit)} unidades`;
                                if (mode.mode === "kit") return inDet(line) ? packText(value, mode.factor, line.base_unit_label, ["kit", "kits"]) : `${packText(value, mode.factor, line.base_unit_label, ["kit", "kits"])} = ${formatNumber(value)} ${baseUnitShort(line.base_unit_label)}`;
                                return `= ${formatNumber(value)} det${unit ? ` · kit de ${formatNumber(unit.per_kit)} unidades` : ""}`;
                              })()}
                            </div>
                          );
                        }
                        const whole = isWholePacks(value, perBox);
                        return (
                          <div className={`mt-1 text-xs ${whole ? "text-warm-ash" : "font-semibold text-caution-amber"}`}>
                            = {packText(value, perBox, line.base_unit_label)}{whole ? "" : " · no es caja completa"}
                            {!whole && <button type="button" className="ml-1 underline" onClick={() => setOrderDrafts((prev) => ({ ...prev, [line.id]: String(toWholeBoxes(line, value)) }))}>Redondear</button>}
                          </div>
                        );
                      })()}
                      {isKitOnly(line) && Number(line.available_units || 0) > 0 && Number(line.available_units) < Number(line.units_per_box) && !Number(extraDrafts[line.id] || 0) && (
                        <div className="mt-1 text-xs font-semibold text-caution-amber">
                          El saldo del contrato no completa un kit: pide el kit con Solicitar excedente
                        </div>
                      )}
                      {Number(line.available_units || 0) <= 0 && !Number(extraDrafts[line.id] || 0) && (
                        <div className="mt-1 text-[11px] font-semibold text-alert-red">Maximo del contrato alcanzado</div>
                      )}
                      {Number(extraDrafts[line.id] || 0) > 0 ? (
                        <div className="mt-1 text-[11px] font-semibold text-alert-red">
                          +{formatNumber(extraDrafts[line.id])} excedente por aprobar ·{" "}
                          <button type="button" className="underline" onClick={() => setExtraDrafts((prev) => ({ ...prev, [line.id]: 0 }))}>Quitar</button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => { setExcessLine(line); setExcessUnits(""); }}
                          className="mt-1 block w-full text-right text-[11px] font-semibold text-action-blue hover:underline"
                        >
                          Solicitar excedente
                        </button>
                      )}
                      {(() => {
                        const ref = controlByLine.get(line.id)?.suggestion;
                        const value = Number(orderDrafts[line.id] || 0);
                        return ref?.basis === "historico" && ref.monthly_reference > 0 && value > ref.monthly_reference * 2 ? (
                          <div className="mt-1 text-[11px] text-caution-amber">Inusual: {(value / ref.monthly_reference).toFixed(1)}x el promedio</div>
                        ) : null;
                      })()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {orderableLines.some((line) => ["none", "low"].includes(stockLevels?.[line.id]) && (Number(orderDrafts[line.id] || 0) > 0 || Number(extraDrafts[line.id] || 0) > 0)) && (() => {
            const hint = supplyHint();
            return (
              <p className={`mt-4 flex items-start gap-2 rounded-2xl border px-4 py-3 text-sm ${hint.onTime ? "border-sky-200 bg-sky-50 text-sky-800" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
                <FiAlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>Este pedido lleva productos sin stock en bodega. {hint.text}</span>
              </p>
            );
          })()}
          <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
            {orderableLines.some((line) => Number(extraDrafts[line.id] || 0) > 0) && (
              <p className="text-xs text-alert-red">El pedido lleva excedente: quedara en "excedente por aprobar" hasta que operaciones lo revise.</p>
            )}
            <button
              type="button"
              onClick={() => setOrderConfirmOpen(true)}
              disabled={submitting || !orderableLines.some((line) => Number(orderDrafts[line.id] || 0) > 0 || Number(extraDrafts[line.id] || 0) > 0 || Number(line.carryover_units || 0) > 0)}
              className="inline-flex min-h-11 items-center gap-2 rounded-2xl bg-action-blue px-4 text-sm font-semibold text-white hover:bg-blue-700 active:scale-[0.97] disabled:cursor-wait disabled:opacity-60"
            >
              {submitting ? <FiLoader className="animate-spin" size={14} /> : <FiSend size={14} />}
              Enviar pedido
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={!!excessLine}
        onClose={() => setExcessLine(null)}
        title={excessLine ? `Solicitar excedente · ${excessLine.item_name}` : ""}
        maxWidth="max-w-lg"
      >
        {excessLine && (
          <div className="space-y-4">
            <p className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              Saldo del contrato: <strong><OrderQty line={excessLine} units={excessLine.available_units} color="" /></strong>. El pedido llevara todo el saldo mas el excedente,
              y quedara en espera hasta que operaciones lo apruebe o lo rechace.
            </p>
            <label className="block space-y-2">
              <span className="text-xs font-medium text-ink-slate">{isKitOnly(excessLine) ? "Kits adicionales *" : "Unidades por encima del maximo *"}</span>
              <input type="number" min="0" step={isKitOnly(excessLine) ? "1" : "0.001"} value={excessUnits} onChange={(event) => setExcessUnits(event.target.value)}
                className="min-h-11 w-full rounded-xl border border-slate-300 px-3 text-right font-mono text-sm focus:border-action-blue focus:outline-none focus:ring-2 focus:ring-sky-signal/20" />
              {isKitOnly(excessLine) && Number(excessUnits) > 0 && (() => {
                const perKit = Number(excessLine.units_per_box);
                const totalKits = Math.floor(Number(excessLine.available_units || 0) / perKit + 1e-9) + Math.floor(Number(excessUnits));
                return <span className="block text-xs text-warm-ash">El pedido de este item sera de {formatNumber(totalKits)} kit(s){inDet(excessLine) ? "" : ` = ${formatNumber(totalKits * perKit)} ${baseUnitShort(excessLine.base_unit_label)}`}. El kit no se parte.</span>;
              })()}
            </label>
            <label className="block space-y-2">
              <span className="text-xs font-medium text-ink-slate">Motivo del excedente * <span className="font-normal text-warm-ash">(minimo 10 caracteres; lo ve operaciones)</span></span>
              <textarea rows={3} value={extraReason} onChange={(event) => setExtraReason(event.target.value)}
                placeholder="Ej. El hospital abrio una campana de diabetes y duplico las pruebas de HbA1c."
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-action-blue focus:outline-none focus:ring-2 focus:ring-sky-signal/20" />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setExcessLine(null)} className="min-h-11 rounded-2xl border border-slate-300 px-4 text-sm font-semibold text-ink-slate">Cancelar</button>
              <button
                type="button"
                disabled={!(Number(excessUnits) > 0) || extraReason.trim().length < 10 || (isKitOnly(excessLine) && !Number.isInteger(Number(excessUnits)))}
                onClick={() => {
                  // En kits: el total del item (disponible + excedente) queda en kits completos.
                  const extra = isKitOnly(excessLine)
                    ? (() => {
                      const perKit = Number(excessLine.units_per_box);
                      const available = Number(excessLine.available_units || 0);
                      return Number(((Math.floor(available / perKit + 1e-9) + Number(excessUnits)) * perKit - available).toFixed(3));
                    })()
                    : Number(excessUnits);
                  setExtraDrafts((prev) => ({ ...prev, [excessLine.id]: extra }));
                  setExcessLine(null);
                }}
                className="min-h-11 rounded-2xl bg-action-blue px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Agregar excedente
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(cancellationRequestOrder)}
        onClose={() => { if (!submitting) setCancellationRequestOrder(null); }}
        title={cancellationRequestOrder ? `${cancellationMode === "direct" ? "Cancelar" : "Solicitar cancelacion del"} pedido #${cancellationRequestOrder.order_number ?? cancellationRequestOrder.id}` : "Solicitar cancelacion"}
        maxWidth="max-w-lg"
      >
        <div className="space-y-4">
          <p className="text-sm text-warm-ash">{cancellationMode === "direct" ? "Esta cancelacion administrativa se aplicara de inmediato." : "La cancelacion requiere autorizacion de Jefe de Operaciones. El pedido seguira activo hasta que se apruebe."}</p>
          <label className="block space-y-2">
            <span className="text-sm font-medium text-ink-slate">Motivo de la cancelacion</span>
            <textarea
              rows={4}
              value={cancellationRequestReason}
              onChange={(event) => setCancellationRequestReason(event.target.value)}
              placeholder="Describe por que debe cancelarse este pedido"
              aria-describedby="cancellation-reason-hint"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-ink-slate focus:border-action-blue focus:outline-none focus:ring-2 focus:ring-sky-signal/20"
            />
            <span id="cancellation-reason-hint" className="text-xs text-slate-500">Minimo 5 caracteres. Este motivo quedara registrado en el historial.</span>
          </label>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => setCancellationRequestOrder(null)} disabled={submitting} className="inline-flex min-h-10 items-center rounded-2xl border border-soft-border bg-white px-4 text-sm font-medium text-ink-slate hover:bg-paper-white disabled:opacity-60">
              Volver
            </button>
            <button type="button" onClick={handleSubmitOrderCancellation} disabled={submitting || cancellationRequestReason.trim().length < 5} className="inline-flex min-h-10 items-center gap-2 rounded-2xl bg-amber-600 px-4 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-60">
              {submitting && <FiLoader className="animate-spin" size={14} />}
              {cancellationMode === "direct" ? "Cancelar pedido" : "Enviar solicitud"}
            </button>
          </div>
        </div>
      </Modal>

      <ProductVersionsModal item={versionsItem} onClose={() => setVersionsItem(null)} showToast={showToast} />
      <LinkCatalogModal
        row={linkItem}
        onClose={() => setLinkItem(null)}
        onLink={async (row, item) => {
          refreshDetailState(await linkConsumableLineToCatalog(row.file_line_id, item.id));
          showToast(`${row.item_name} enlazado con ${item.name}${item.supplier_code ? ` (${item.supplier_code})` : ""}`, "success");
        }}
      />
      <ConsumableDispatchModal
        order={dispatchModalOrder}
        linesById={linesById}
        submitting={submitting}
        onClose={() => setDispatchModalOrder(null)}
        onSubmit={handleDispatch}
        onLinkSilver={handleLinkSilver}
      />

      {fileStatus !== "draft" && showView("pedidos") && (
      <section className={`${ELEVATED_CARD} p-5`}>
        <div className="mb-4 flex items-center gap-2">
          <FiClock className="text-action-blue" size={16} />
          <h4 className="text-base font-semibold text-ink-slate">Historial de pedidos</h4>
        </div>
        {!detail.orders?.length ? (
          <ConsumableEmptyState compact variant="orders" title="Todavia no hay pedidos" hint="El primer pedido aparecera aqui con su aprobacion y sus despachos." />
        ) : (
          <div className="space-y-4">
            {detail.orders.map((order, orderIndex) => {
              const collapsible = orderIndex > 0 && ["dispatched", "cancelled"].includes(order.status);
              const orderOpen = !collapsible || expandedOrders[order.id];
              return (
              <div key={order.id} className="rounded-2xl border border-soft-border">
                <div className="flex flex-col gap-3 border-b border-soft-border bg-paper-white px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-ink-slate">Pedido #{order.order_number ?? order.id}</span>
                      <TabBadge variant={orderBadge(order).variant} label={orderBadge(order).label} />
                      {['approved', 'partially_dispatched'].includes(order.status) && STOCK_BADGE[order.stock_status] && (
                        <span title={STOCK_BADGE[order.stock_status].title}>
                          <TabBadge variant={STOCK_BADGE[order.stock_status].variant} label={STOCK_BADGE[order.stock_status].label} />
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-warm-ash">Periodo {order.period}</p>
                    {['approved', 'partially_dispatched'].includes(order.status) && ['none', 'partial'].includes(order.stock_status) && (() => {
                      const hint = supplyHint(order.submitted_at || order.created_at);
                      return <p className={`mt-1 max-w-xl text-xs font-semibold ${hint.onTime ? "text-sky-700" : "text-amber-700"}`}>{hint.text}</p>;
                    })()}
                    {order.notes && (() => {
                      // El backend agrega la cancelacion al final de las notas: se muestra aparte de la nota del asesor.
                      const [advisorNote, ...rest] = String(order.notes).split(/\n\n(?=Cancelado )/);
                      return (
                        <>
                          {advisorNote.trim() && <p className="mt-1 max-w-xl text-xs text-ink-slate">Nota del asesor: <span className="italic">“{advisorNote.trim()}”</span></p>}
                          {rest.map((text) => <p key={text} className="mt-1 max-w-xl text-xs font-semibold text-rose-700">{text.trim()}</p>)}
                        </>
                      );
                    })()}
                    {order.status === "extra_pending" && (order.lines || []).some((line) => Number(line.extra_requested_units) > 0) && (
                      <div className="mt-2 max-w-xl rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                        <p className="font-semibold">Excedente solicitado</p>
                        <ul className="mt-0.5 list-disc pl-4">
                          {(order.lines || []).filter((line) => Number(line.extra_requested_units) > 0).map((line) => (
                            <li key={line.id}>
                              {(() => {
                                const src = allLines.find((row) => row.id === line.consumable_file_line_id);
                                const eq = kitEquivalence(line.extra_requested_units, src?.units_per_box, src?.base_unit_label);
                                return `${src?.item_name || `Linea ${line.consumable_file_line_id}`}: +${formatNumber(line.extra_requested_units)} ${baseUnitShort(src?.base_unit_label)}${eq ? ` (= ${eq})` : ""} sobre el maximo`;
                              })()}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {order.extra_review_notes && (
                      <p className="mt-1 max-w-xl text-xs text-ink-slate">Revision de operaciones: <span className="italic">“{order.extra_review_notes}”</span></p>
                    )}
                    {order.cancellation_status === "pending" && (
                      <div className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                        <p className="font-semibold">Cancelacion pendiente de autorizacion</p>
                        <p className="mt-0.5">Motivo: {order.cancellation_reason || "Sin motivo registrado"}</p>
                      </div>
                    )}
                    {order.cancellation_status === "rejected" && order.cancellation_review_notes && (
                      <p className="mt-1 max-w-xl text-xs text-alert-red">Cancelacion rechazada: <span className="italic">{order.cancellation_review_notes}</span></p>
                    )}
                    {isOpsReviewer && order.cancellation_status === "pending" && (
                      <textarea
                        rows={2}
                        value={cancellationReviewNotes[order.id] || ""}
                        onChange={(event) => setCancellationReviewNotes((previous) => ({ ...previous, [order.id]: event.target.value }))}
                        placeholder="Motivo de la decision de cancelacion (obligatorio)"
                        aria-label={`Motivo de la revision de cancelacion del pedido ${order.order_number ?? order.id}`}
                        className="mt-2 w-full min-w-[18rem] rounded-xl border border-fog px-3 py-2 text-xs text-ink-slate focus:border-action-blue focus:outline-none"
                      />
                    )}
                    {isOpsReviewer && order.status === "extra_pending" && (
                      <textarea
                        rows={2}
                        value={extraReviewNotes[order.id] || ""}
                        onChange={(event) => setExtraReviewNotes((prev) => ({ ...prev, [order.id]: event.target.value }))}
                        placeholder="Motivo de la decision (obligatorio). Ej. campana de salud confirmada por el cliente"
                        aria-label={`Motivo de la revision del pedido ${order.order_number ?? order.id}`}
                        className="mt-2 w-full min-w-[18rem] rounded-xl border border-fog px-3 py-2 text-xs text-ink-slate focus:border-action-blue focus:outline-none"
                      />
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {collapsible && (
                      <button type="button" aria-expanded={Boolean(orderOpen)}
                        onClick={() => setExpandedOrders((prev) => ({ ...prev, [order.id]: !prev[order.id] }))}
                        className="inline-flex min-h-9 items-center rounded-xl border border-soft-border px-3 text-xs font-semibold text-ink-slate hover:bg-white">
                        {orderOpen ? "Ocultar detalle" : "Ver detalle"}
                      </button>
                    )}
                    {isOpsReviewer && order.status === "extra_pending" && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleReviewExtra(order.id, "approved")}
                          disabled={submitting}
                          className="inline-flex min-h-10 items-center gap-2 rounded-2xl bg-operative-green px-4 text-xs font-semibold text-white hover:bg-green-700 active:scale-[0.97] disabled:opacity-60"
                        >
                          <FiCheckCircle size={13} />
                          Aprobar excedente
                        </button>
                        <button
                          type="button"
                          onClick={() => handleReviewExtra(order.id, "rejected")}
                          disabled={submitting}
                          className="inline-flex min-h-10 items-center gap-2 rounded-2xl border border-red-soft bg-white text-xs font-semibold text-alert-red hover:bg-red-soft active:scale-[0.97] disabled:opacity-60 px-4"
                        >
                          <FiAlertCircle size={13} />
                          Rechazar excedente
                        </button>
                      </>
                    )}
                    {isOpsReviewer && order.cancellation_status === "pending" && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleReviewOrderCancellation(order.id, "approved")}
                          disabled={submitting}
                          className="inline-flex min-h-10 items-center gap-2 rounded-2xl bg-operative-green px-4 text-xs font-semibold text-white hover:bg-green-700 active:scale-[0.97] disabled:opacity-60"
                        >
                          <FiCheckCircle size={13} />
                          Aprobar cancelacion
                        </button>
                        <button
                          type="button"
                          onClick={() => handleReviewOrderCancellation(order.id, "rejected")}
                          disabled={submitting}
                          className="inline-flex min-h-10 items-center gap-2 rounded-2xl border border-red-soft bg-white px-4 text-xs font-semibold text-alert-red hover:bg-red-soft active:scale-[0.97] disabled:opacity-60"
                        >
                          <FiAlertCircle size={13} />
                          Rechazar cancelacion
                        </button>
                      </>
                    )}
                    {isBilling && ["approved", "partially_dispatched"].includes(order.status) && (
                      <button
                        type="button"
                        onClick={() => setDispatchModalOrder(order)}
                        disabled={submitting}
                        className="inline-flex min-h-10 items-center gap-2 rounded-2xl bg-action-blue px-4 text-xs font-semibold text-white hover:bg-blue-700 active:scale-[0.97] disabled:opacity-60"
                      >
                        <FiTruck size={13} />
                        {order.status === "partially_dispatched" ? "Registrar otro egreso" : "Registrar egreso"}
                      </button>
                    )}
                    {canManageLifecycle
                      && ["draft", "submitted", "extra_pending", "approved"].includes(order.status)
                      && !(order.dispatches || []).some((row) => Number(row.sent_units || 0) > 0) && (
                      <button
                        type="button"
                        onClick={() => { setCancellationRequestOrder(order); setCancellationRequestReason(""); setCancellationMode("direct"); }}
                        disabled={submitting}
                        className="inline-flex min-h-10 items-center gap-2 rounded-2xl border border-red-200 bg-white px-4 text-xs font-semibold text-red-700 hover:bg-red-50 active:scale-[0.97] disabled:opacity-60"
                      >
                        <FiAlertCircle size={13} />
                        Cancelar pedido
                      </button>
                    )}
                    {(canOrder && Number(order.requested_by) === Number(authUser?.id))
                      && ["draft", "submitted", "extra_pending", "approved"].includes(order.status)
                      && order.cancellation_status !== "pending"
                      && !(order.dispatches || []).some((row) => Number(row.sent_units || 0) > 0) && (
                      <button
                        type="button"
                        onClick={() => { setCancellationRequestOrder(order); setCancellationRequestReason(""); setCancellationMode("request"); }}
                        disabled={submitting}
                        className="inline-flex min-h-10 items-center gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-4 text-xs font-semibold text-amber-900 hover:bg-amber-100 active:scale-[0.97] disabled:opacity-60"
                      >
                        <FiAlertCircle size={13} />
                        Solicitar cancelacion
                      </button>
                    )}
                  </div>
                </div>
                {orderOpen && (<>
                <div className="overflow-x-auto">
                  <table className="min-w-full text-sm">
                    <thead className="hidden text-warm-ash sm:table-header-group">
                      <tr>
                        <th className="min-w-[16rem] px-4 py-3 text-left font-semibold">Producto</th>
                        <th className="px-4 py-3 text-right font-semibold" title="Lo pedido ahora + lo que faltaba del pedido anterior + el excedente aprobado">Pidió</th>
                        <th className="px-4 py-3 text-right font-semibold" title="Lo que ya salió de bodega en Silver (egreso)">Egresó</th>
                        <th className="px-4 py-3 text-right font-semibold" title="Lo que logística ya despachó al cliente">Despachado</th>
                        <th className="px-4 py-3 text-right font-semibold" title="Ya egresado, esperando que logística lo despache">Por despachar</th>
                        <th className="px-4 py-3 text-right font-semibold" title="Lo que aún no tiene egreso en Silver">Falta egresar</th>
                        {isBilling && <>
                          <th className="px-4 py-3 text-right font-semibold" title="Enviado x precio de lista. El precio es referencial">Valor ref.</th>
                          <th className="px-4 py-3 text-right font-semibold" title="Existencia del ultimo inventario del ERP, en empaques">Bodega</th>
                        </>}
                        {isOpsReviewer && order.status === "extra_pending" && <th className="px-4 py-3 text-right font-semibold">Aprobar extra</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-soft-border">
                      {order.lines.map((line) => {
                        const sourceLine = allLines.find((row) => row.id === line.consumable_file_line_id);
                        // Egresado en Silver pero logistica aun no lo despacha: no cuenta como enviado.
                        const awaitingShip = (order.dispatches || [])
                          .filter((row) => Number(row.consumable_order_line_id) === Number(line.id) && row.shipment?.status === "pending")
                          .reduce((sum, row) => sum + Number(row.sent_units || 0), 0);
                        const shippedUnits = Math.max(Number(line.dispatched_units || 0) - awaitingShip, 0);
                        return (
                          <tr key={line.id} className="grid grid-cols-2 gap-x-2 pb-[8px] sm:table-row sm:pb-0">
                            <td className="col-span-2 px-[8px] pt-[12px] sm:col-span-1 sm:px-6 sm:py-4">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-medium text-ink-slate">
                                <span>{sourceLine?.item_name || `Linea ${line.consumable_file_line_id}`}</span>
                                {sourceLine?.product_code && (
                                  <span className="whitespace-nowrap rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-xs font-normal text-slate-600" title="Codigo Roche/ERP (el mismo de Silver)">
                                    {sourceLine.product_code}
                                  </span>
                                )}
                              </div>
                              <div className="text-xs text-warm-ash">{sourceLine?.item_type || "sin tipo"}{sourceLine?.section_label ? ` · ${sourceLine.section_label}` : ""} · <KitSize perKit={sourceLine?.units_per_box} baseLabel={sourceLine?.base_unit_label} /></div>
                              {sourceLine?.supply_eta && Number(line.remaining_dispatch_units || 0) > 0 && (
                                <div className="mt-1 inline-flex rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800" title={sourceLine.supply_note || "Fecha informada por operaciones"}>
                                  Sin stock · llega aprox. {new Date(`${sourceLine.supply_eta}T12:00:00`).toLocaleDateString("es-EC", { day: "numeric", month: "short" })}
                                </div>
                              )}
                            </td>
                            {/* A entregar = nuevo + pendiente del pedido anterior + extra aprobado; el desglose va en notas solo si aplica. */}
                            <td className="px-[8px] py-[6px] text-left font-mono text-ink-slate sm:px-6 sm:py-4 sm:text-right"><span className="block font-sans text-xs font-normal text-warm-ash sm:hidden">Pidió</span>
                              <OrderQty line={sourceLine} units={line.approved_units} />
                              {looseText(sourceLine, line.approved_units) && <div className="font-sans text-xs font-normal text-warm-ash">= {looseText(sourceLine, line.approved_units)}</div>}
                              {Number(line.carryover_units || 0) > 0 && (
                                <div className="font-sans text-xs text-caution-amber">incluye {formatNumber(line.carryover_units)} del pedido anterior</div>
                              )}
                              {Number(line.extra_requested_units || 0) > 0 && (
                                <div className={`font-sans text-xs font-semibold ${line.extra_status === "approved" ? "text-emerald-700" : line.extra_status === "rejected" ? "text-warm-ash line-through" : "text-alert-red"}`}>
                                  {line.extra_status === "approved"
                                    ? `incluye ${formatNumber(line.approved_extra_units)} de excedente aprobado`
                                    : line.extra_status === "rejected"
                                      ? `excedente de ${formatNumber(line.extra_requested_units)} rechazado`
                                      : `+${formatNumber(line.extra_requested_units)} de excedente por aprobar`}
                                </div>
                              )}
                              {line.anomaly && (
                                <div className="mt-0.5 inline-block rounded-full bg-amber-100 px-2 font-sans text-xs font-semibold text-amber-800" title={`Promedio previo: ${formatNumber(line.anomaly.average_units)}`}>
                                  Inusual x{Number(line.anomaly.ratio).toFixed(1)}
                                </div>
                              )}
                            </td>
                            <td className="px-[8px] py-[6px] text-left font-mono sm:px-6 sm:py-4 sm:text-right"><span className="block font-sans text-xs font-normal text-warm-ash sm:hidden">Egresó</span><OrderQty line={sourceLine} units={line.dispatched_units} color={"text-ink-slate"} />
                              {looseText(sourceLine, line.dispatched_units) && <div className="font-sans text-xs font-normal text-warm-ash">= {looseText(sourceLine, line.dispatched_units)}</div>}</td>
                            <td className="px-[8px] py-[6px] text-left font-mono sm:px-6 sm:py-4 sm:text-right"><span className="block font-sans text-xs font-normal text-warm-ash sm:hidden">Despachado</span><OrderQty line={sourceLine} units={shippedUnits} color={"text-teal-700"} /></td>
                            <td className="px-[8px] py-[6px] text-left font-mono sm:px-6 sm:py-4 sm:text-right"><span className="block font-sans text-xs font-normal text-warm-ash sm:hidden">Por despachar</span><OrderQty line={sourceLine} units={awaitingShip} color={awaitingShip > 0 ? "font-semibold text-caution-amber" : "text-warm-ash"} /></td>
                            <td className="px-[8px] py-[6px] text-left font-mono sm:px-6 sm:py-4 sm:text-right"><span className="block font-sans text-xs font-normal text-warm-ash sm:hidden">Falta egresar</span>
                              {order.status === "cancelled" ? (
                                <span className="font-sans text-sm text-warm-ash" title="El pedido se cancelo: lo pendiente vuelve al saldo o pasa al siguiente pedido">Cancelado</span>
                              ) : <OrderQty line={sourceLine} units={line.remaining_dispatch_units} color={Number(line.remaining_dispatch_units || 0) > 0 ? "font-semibold text-caution-amber" : "text-warm-ash"} />}
                              {Number(line.carried_forward_units || 0) > 0 && (
                                <div className="font-sans text-xs text-warm-ash">{formatNumber(line.carried_forward_units)} pasa al siguiente pedido</div>
                              )}
                            </td>
                            {isBilling && (() => {
                              const price = sourceLine?.unit_price;
                              const catalogId = sourceLine?.catalog_consumable_id;
                              const stockRow = catalogId && billingStock ? billingStock[catalogId] : null;
                              // Falta stock si lo que queda por enviar supera la existencia (empaques x unidades por caja).
                              const short = stockRow ? stockRow.stock * (sourceLine?.units_per_box || 1) < Number(line.remaining_dispatch_units || 0) : Boolean(billingStock && catalogId);
                              return <>
                                <td className="px-[8px] py-[6px] text-left font-mono text-ink-slate sm:px-6 sm:py-4 sm:text-right"><span className="block font-sans text-xs font-normal text-warm-ash sm:hidden">Valor ref.</span>
                                  {price !== null && price !== undefined ? (<>
                                    {formatMoney(line.dispatched_value)}
                                    <div className="font-sans text-xs text-warm-ash">{formatMoney(price)} c/u (lista)</div>
                                  </>) : <span className="font-sans text-xs text-caution-amber">Sin precio</span>}
                                </td>
                                <td className={`px-[8px] py-[6px] text-left font-mono sm:px-6 sm:py-4 sm:text-right ${short ? "text-alert-red" : "text-ink-slate"}`}>
                                  <span className="block font-sans text-xs font-normal text-warm-ash sm:hidden">Bodega</span>
                                  {!catalogId ? <span className="font-sans text-xs text-warm-ash">sin enlace</span> : !billingStock ? "…" : `${formatNumber(stockRow?.stock || 0)} emp.`}
                                </td>
                              </>;
                            })()}
                            {isOpsReviewer && order.status === "extra_pending" && (
                              <td className="px-[8px] py-[6px] text-left sm:px-6 sm:py-4 sm:text-right"><span className="block font-sans text-xs font-normal text-warm-ash sm:hidden">Aprobar extra</span>
                                {Number(line.extra_requested_units || 0) > 0 ? (
                                  <input
                                    type="number"
                                    min="0"
                                    step="0.001"
                                    max={line.extra_requested_units}
                                    value={extraApprovalDrafts[`${order.id}:${line.id}`] ?? line.extra_requested_units}
                                    onChange={(event) => setExtraApprovalDrafts((prev) => ({
                                      ...prev,
                                      [`${order.id}:${line.id}`]: event.target.value,
                                    }))}
                                    className="min-h-11 w-28 rounded-xl border border-slate-300 px-3 text-right font-mono text-sm text-ink-slate focus:border-action-blue focus:outline-none focus:ring-2 focus:ring-sky-signal/20"
                                  />
                                ) : null}
                                {Number(line.extra_requested_units || 0) > 0 && (() => {
                                  // El backend deja lo nuevo (base + extra) en kits completos, redondeando hacia abajo.
                                  const perKit = Number(sourceLine?.units_per_box || 0);
                                  if (perKit <= 1 || (sourceLine?.order_units || []).length > 1) return null;
                                  const extra = Number(extraApprovalDrafts[`${order.id}:${line.id}`] ?? line.extra_requested_units) || 0;
                                  const total = Number(line.base_requested_units || 0) + Math.min(extra, Number(line.extra_requested_units));
                                  const kits = Math.floor(total / perKit + 1e-6);
                                  // Se muestra como quedara "A entregar" (incluye lo pendiente del pedido anterior).
                                  const carry = Number(line.carryover_units || 0);
                                  if (Math.abs(total / perKit - Math.round(total / perKit)) < 1e-6) {
                                    return <div className="mt-1 font-sans text-xs text-warm-ash">A entregar quedara en {formatNumber(carry + total)}</div>;
                                  }
                                  return (
                                    <div className="mt-1 font-sans text-xs font-semibold text-caution-amber" title="Lo nuevo del pedido sale en kits completos: se redondea hacia abajo y lo sobrante vuelve al saldo">
                                      No completa kit: a entregar quedara en {formatNumber(carry + kits * perKit)}
                                    </div>
                                  );
                                })()}
                                {Number(line.extra_requested_units || 0) > 0 ? null : (
                                  <span className="text-xs text-slate-400">No aplica</span>
                                )}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <ConsumableDispatchHistory
                  dispatches={order.dispatches} orderLines={order.lines} linesById={linesById} file={detail?.file} order={order}
                  showMoney={canSeeMoney} canInvoice={isBilling} canResolve={isLogisticsReviewer} canShip={isLogisticsReviewer}
                  onDetail={refreshDetailState} onError={(message) => showToast(message, "error")}
                />
                </>)}
              </div>
              );
            })}
          </div>
        )}
      </section>
      )}
      </div>
    </div>
  );
};

export default ConsumableFilesTab;
