import React, { useCallback, useEffect, useMemo, useState } from "react";
import { FiAlertTriangle, FiCheckCircle, FiClock, FiLock, FiPlus, FiSave, FiTrash2 } from "react-icons/fi";
import api from "../../../../../core/api";
import { useParams } from "react-router-dom";
import { useUI } from "../../../../../core/ui/UIContext";
import { useAuth } from "../../../../../core/auth/AuthContext";
import { useAutoEditSection } from "../BusinessCaseWorkspaceContext";
import Modal from "../../../../../core/ui/components/Modal";
import SectionEditorBadge from "../SectionEditorBadge";
import TiAssetReservationPanel from "./TiAssetReservationPanel";
import { getActiveTriggersFor, getPendingRequiredItems, normalizeInvestmentName } from "./investmentRequiredItems";

// "Otros" ya no es una sola fila: agrupa items propios del BC (parent_catalog_id),
// cada uno con su fila en la UI y en el Sheet.
const OTROS_NAME = "otros";
const isOtrosParent = (item) => item?.parent_catalog_id == null && normalizeInvestmentName(item?.name) === OTROS_NAME;
const EMPTY_OTHER_DRAFT = { open: false, name: "", characteristics: "", quantity: "1", notes: "" };

// Edicion en paralelo: sin carrito ni dueno por item. Estos son los unicos
// roles que pueden agregar items o cambiar cantidades/caracteristicas (debe
// coincidir con INVESTMENT_EDIT_ROLES en businessCase.controller.js).
const EDIT_ROLES = new Set([
  "acp_comercial",
  "jefe_comercial",
  "jefe_operaciones",
  "jefe_servicio",
  "jefe_logistica",
  "jefe_ti", // BC-10: puede ver y agregar items al carrito
  "jefe_financiero", // 2026-09-23: rol completo abierto (antes solo alexandra.molina via EDIT_EXTRA_ROLE)
]);
// Capacidad puntual otorgada a un usuario especifico via extra_roles del JWT
// (mismo patron que "bc_quality_summary" para lorena.loaiza) sin cambiar su
// rol principal ni extender EDIT_ROLES a todo su rol. Debe coincidir con
// INVESTMENT_EDIT_EXTRA_ROLE en investmentEditAccess.js (backend).
const EDIT_EXTRA_ROLE = "bc_investment_edit";

const isSameEmail = (a, b) =>
  Boolean(a && b && String(a).trim().toLowerCase() === String(b).trim().toLowerCase());

const getNaturalErrorMessage = (err, fallback) => {
  const raw = String(err?.response?.data?.message || "").trim();
  const code = String(err?.response?.data?.code || "").trim();
  if (code === "INVESTMENT_STAT_DOCUMENT_REQUIRED") {
    return "Primero se debe cargar el documento de estadistica para habilitar las inversiones.";
  }
  if (code === "INVESTMENT_ROLE_REQUIRED") {
    return "No tienes permisos para editar la lista de inversiones.";
  }
  if (code === "INVESTMENT_WINDOW_CLOSED") {
    return "Pasaron las 48 horas del Business Case: ya no se pueden agregar ni cambiar cantidades.";
  }
  if (!raw) return fallback;
  if (/\b(4\d\d|5\d\d)\b/.test(raw) || /forbidden|unauthorized|status/i.test(raw)) return fallback;
  return raw;
};

const formatWindowDate = (value) =>
  new Date(value).toLocaleString("es-EC", { weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

const buildInvestmentBlocker = ({ permissions = {}, ownership = {}, requiresStatDocument, statDocumentUploaded, canEditRole, windowClosed }) => {
  if (windowClosed) {
    const deadline = ownership?.metadata?.investment_window_deadline_at;
    return {
      code: "INVESTMENT_WINDOW_CLOSED",
      title: "Inversiones cerradas: pasaron las 48 horas",
      message: `La ventana de 48 horas hábiles del Business Case ${deadline ? `venció el ${formatWindowDate(deadline)}` : "venció"}: ya no se pueden agregar inversiones ni cambiar cantidades.`,
    };
  }
  if (requiresStatDocument && !statDocumentUploaded) {
    return {
      code: "INVESTMENT_STAT_DOCUMENT_REQUIRED",
      title: "Documento de estadistica pendiente",
      message: "La lista se habilita cuando el usuario comercial carga el documento de estadistica.",
      detail: "Bloqueante recibido desde ownership.metadata.stat_document_uploaded=false.",
    };
  }
  if (!canEditRole) {
    return {
      code: "INVESTMENT_ROLE_REQUIRED",
      title: "Tu rol no edita inversiones",
      message: "Solo ACP Comercial, Jefe Comercial, Jefe de Operaciones, Jefe de Servicio, Jefe de Logistica, Jefe de TI y Jefe Financiero pueden editar la lista.",
      detail: "Puedes ver la lista en modo lectura.",
    };
  }
  if (permissions?.canEditInvestments === false) {
    return {
      code: "UI_GUIDANCE_CAN_EDIT_INVESTMENTS_FALSE",
      title: "Gate de inversiones no habilitado",
      message: "El backend no habilito la edicion de inversiones para este Business Case.",
      detail: `permissions.canEditInvestments=${String(permissions?.canEditInvestments)}`,
    };
  }
  if (ownership?.canUserEdit === false) {
    return {
      code: "SECTION_OWNERSHIP_BLOCKED",
      title: "Ownership de seccion bloqueado",
      message: "La regla de ownership de la seccion inversiones esta bloqueando la edicion.",
      detail: `ownership.canUserEdit=${String(ownership?.canUserEdit)}`,
    };
  }
  return {
    code: "UNKNOWN_INVESTMENT_BLOCKER",
    title: "Bloqueo no clasificado",
    message: "La UI no puede editar inversiones, pero no recibio un bloqueante especifico.",
    detail: "Revisar ui-guidance, ownership y respuesta del endpoint de inversiones.",
  };
};

const InvestmentsSection = ({ businessCase = {}, permissions = {}, ownership = {}, onSave = () => {} }) => {
  const { id: bcId } = useParams();
  const { showToast } = useUI();
  const { user } = useAuth();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [savingDraft, setSavingDraft] = useState(false);
  const [closingWithoutItems, setClosingWithoutItems] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [showOnlyWithQuantity, setShowOnlyWithQuantity] = useState(false);
  const [dirtyMap, setDirtyMap] = useState({});
  // Items nuevos de "Otros" aun sin guardar (se crean en el backend al guardar).
  const [newOtherItems, setNewOtherItems] = useState([]);
  const [otherDraft, setOtherDraft] = useState(EMPTY_OTHER_DRAFT);
  const [isEditing, setIsEditing] = useState(false);
  // La ventana de 48 h vencio mientras se editaba: se pasa a solo lectura y se muestra lo que no se guardo.
  const [windowClosedNow, setWindowClosedNow] = useState(false);
  const [unsavedOnClose, setUnsavedOnClose] = useState([]);
  useAutoEditSection("investments", () => setIsEditing(true));

  const [qtyModal, setQtyModal] = useState({
    open: false,
    item: null,
    quantity: "",
    characteristics: "",
    notes: "",
    submitting: false,
  });

  const requiresStatDocument = ownership?.metadata?.requires_stat_document === true;
  const statDocumentUploaded = ownership?.metadata?.stat_document_uploaded === true;
  const currentRole = String(user?.role || user?.scope || user?.role_name || "").trim().toLowerCase();
  const canEditRole = EDIT_ROLES.has(currentRole)
    || (Array.isArray(user?.extra_roles) && user.extra_roles.includes(EDIT_EXTRA_ROLE));
  const explicitCanEditInvestments = permissions.canEditInvestments;
  const windowClosed = windowClosedNow || ownership?.metadata?.investment_window_closed === true;
  const windowHoursLeft = ownership?.metadata?.investment_window_hours_left;
  const windowDeadlineAt = ownership?.metadata?.investment_window_deadline_at;
  const canEdit = canEditRole
    && !windowClosed
    && ownership?.canUserEdit !== false
    && explicitCanEditInvestments !== false
    && (!requiresStatDocument || statDocumentUploaded);

  const investmentBlocker = useMemo(
    () => !canEdit
      ? buildInvestmentBlocker({ permissions, ownership, requiresStatDocument, statDocumentUploaded, canEditRole, windowClosed })
      : null,
    [canEdit, permissions, ownership, requiresStatDocument, statDocumentUploaded, canEditRole, windowClosed],
  );

  const loadCatalog = useCallback(async () => {
    if (!bcId) return;
    try {
      setLoading(true);
      const res = await api.get(`/business-case/${bcId}/investments/catalog`);
      const payload = res?.data?.data || res?.data || [];
      const list = Array.isArray(payload) ? payload : (Array.isArray(payload?.items) ? payload.items : []);
      setItems(Array.isArray(list) ? list : []);
      setDirtyMap({});
      setNewOtherItems([]);
    } catch (err) {
      console.error("Error loading investment catalog", err);
      showToast("No se pudo cargar el catalogo de inversiones", "error");
    } finally {
      setLoading(false);
    }
  }, [bcId, showToast]);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  const markDirty = (id) => {
    setDirtyMap((prev) => ({ ...prev, [String(id)]: true }));
  };

  const openQtyModal = (item) => {
    setQtyModal({
      open: true,
      item,
      quantity: String(item.quantity ?? ""),
      characteristics: item.characteristics || "",
      notes: item.notes || "",
      submitting: false,
    });
  };

  const closeQtyModal = () => {
    if (qtyModal.submitting) return;
    setQtyModal((prev) => ({ ...prev, open: false }));
  };

  const submitQtyModal = () => {
    if (!qtyModal.item) return;
    const isOwner = isSameEmail(qtyModal.item.owner_email, user?.email);
    const currentQty = Number(qtyModal.item.quantity ?? 0);
    const nextQty = Number(qtyModal.quantity);
    if (!Number.isFinite(nextQty) || nextQty < 0 || (!isOwner && nextQty <= 0)) {
      showToast("Ingresa una cantidad valida.", "warning");
      return;
    }
    if (!isOwner && currentQty > 0 && nextQty < currentQty) {
      showToast("Solo quien agregó esta inversión puede disminuirla, usted solo puede aumentarla.", "warning");
      return;
    }
    // Cantidad 0 es valida (solo para el dueno): retira el item de la lista (selected pasa a false en el backend).
    const characteristics = qtyModal.characteristics.trim();
    if (nextQty > 0 && !characteristics) {
      showToast("Ingresa las caracteristicas de la inversion.", "warning");
      return;
    }
    // Un accesorio obligatorio no se puede retirar mientras su disparador siga en la lista.
    const blockingTriggers = getActiveTriggersFor(items, qtyModal.item);
    if (nextQty <= 0 && blockingTriggers.length) {
      showToast(`${qtyModal.item.name} es obligatorio mientras haya ${blockingTriggers.map((t) => t.name).join(" / ")} en la lista.`, "warning");
      return;
    }
    const targetId = qtyModal.item.id;
    const updated = items.map((row) => (row.id === targetId
      ? { ...row, quantity: nextQty, characteristics, notes: qtyModal.notes.trim() || null, selected: nextQty > 0 }
      : row));
    setItems(updated);
    markDirty(targetId);
    const newlyPending = getPendingRequiredItems(updated).filter(({ trigger }) => trigger.id === targetId);
    if (newlyPending.length) {
      showToast(
        `${newlyPending.map(({ item }) => item.name).join(" y ")} queda pendiente de cantidad (obligatorio con ${newlyPending[0].trigger.name}).`,
        "info",
      );
    }
    setQtyModal({ open: false, item: null, quantity: "", characteristics: "", notes: "", submitting: false });
  };

  const openOtherDraft = () => setOtherDraft({ ...EMPTY_OTHER_DRAFT, open: true });
  const closeOtherDraft = () => setOtherDraft(EMPTY_OTHER_DRAFT);

  const submitOtherDraft = () => {
    const name = otherDraft.name.trim();
    const characteristics = otherDraft.characteristics.trim();
    const quantity = Number(otherDraft.quantity);
    if (!name) {
      showToast("Ingresa el nombre del item.", "warning");
      return;
    }
    if (!Number.isInteger(quantity) || quantity <= 0) {
      showToast("La cantidad debe ser un numero entero mayor a 0.", "warning");
      return;
    }
    if (!characteristics) {
      showToast("Ingresa las caracteristicas del item.", "warning");
      return;
    }
    setNewOtherItems((prev) => [
      ...prev,
      { tempId: `${Date.now()}-${prev.length}`, name, characteristics, quantity, notes: otherDraft.notes.trim() || null },
    ]);
    closeOtherDraft();
  };

  const removeNewOtherItem = (tempId) => setNewOtherItems((prev) => prev.filter((item) => item.tempId !== tempId));

  const handleSaveDraft = async () => {
    if (!canEdit || !bcId) return;

    const dirtyItems = items.filter((row) => Boolean(dirtyMap[String(row.id)]));
    if (!dirtyItems.length && !newOtherItems.length) {
      showToast("No hay cambios pendientes por guardar", "info");
      return;
    }

    try {
      setSavingDraft(true);
      const payload = {
        selections: dirtyItems.map((row) => ({
          catalog_id: row.id,
          notes: row.notes || null,
          quantity: row.quantity ?? null,
          characteristics: row.characteristics || null,
        })),
        other_items: newOtherItems.map(({ name, characteristics, quantity, notes }) => ({ name, characteristics, quantity, notes })),
      };

      const response = await api.post(`/business-case/${bcId}/investments/selections`, payload);
      await loadCatalog();
      setIsEditing(false);
      const savedCount = dirtyItems.length + newOtherItems.length;
      const notified = Number(response?.data?.data?.notification?.sent || 0);
      showToast(
        `Borrador guardado: ${savedCount} inversion(es)${notified ? `. Se notifico a ${notified} persona(s).` : ""}`,
        "success",
      );
      onSave();
    } catch (err) {
      console.error("[BusinessCase][Investments] Error saving draft", {
        status: err?.response?.status,
        code: err?.response?.data?.code,
        message: err?.response?.data?.message,
        err,
      });
      if (err?.response?.data?.code === "INVESTMENT_WINDOW_CLOSED") {
        setUnsavedOnClose([
          ...dirtyItems.map((row) => ({ name: row.name, quantity: row.quantity })),
          ...newOtherItems.map((row) => ({ name: row.name, quantity: row.quantity })),
        ]);
        setWindowClosedNow(true);
        setIsEditing(false);
      }
      showToast(getNaturalErrorMessage(err, "No se pudo guardar el borrador"), "error");
    } finally {
      setSavingDraft(false);
    }
  };

  const handleCancelEdit = () => {
    setIsEditing(false);
    setOtherDraft(EMPTY_OTHER_DRAFT);
    loadCatalog();
  };

  const normalizedSearch = searchTerm.trim().toLowerCase();
  const matchesSearch = useCallback((item) => {
    if (!normalizedSearch) return true;
    const name = String(item.name || "").toLowerCase();
    const category = String(item.category || "").toLowerCase();
    const characteristics = String(item.characteristics || "").toLowerCase();
    return name.includes(normalizedSearch) || category.includes(normalizedSearch) || characteristics.includes(normalizedSearch);
  }, [normalizedSearch]);

  // Items de "Otros" guardados, por id del padre: se muestran dentro del grupo "Otros".
  const otherItemsByParent = useMemo(() => {
    const map = new Map();
    items.filter((item) => item.parent_catalog_id != null).forEach((item) => {
      const key = String(item.parent_catalog_id);
      map.set(key, [...(map.get(key) || []), item]);
    });
    return map;
  }, [items]);

  // Obligatorios (tinta, papel, etiquetas) con su disparador en la lista pero sin cantidad.
  const pendingRequired = useMemo(() => getPendingRequiredItems(items), [items]);
  const pendingIds = useMemo(() => new Set(pendingRequired.map(({ item }) => item.id)), [pendingRequired]);

  const filteredItems = useMemo(() => items.filter((item) => {
    if (item.parent_catalog_id != null) return false;
    if (isOtrosParent(item)) {
      const children = otherItemsByParent.get(String(item.id)) || [];
      const hasContent = Number(item.quantity) > 0 || children.length > 0 || newOtherItems.length > 0;
      if (showOnlyWithQuantity && !hasContent) return false;
      return matchesSearch(item) || children.some(matchesSearch) || newOtherItems.some(matchesSearch);
    }
    if (showOnlyWithQuantity && !(Number(item.quantity) > 0) && !pendingIds.has(item.id)) return false;
    return matchesSearch(item);
  }), [items, otherItemsByParent, newOtherItems, matchesSearch, showOnlyWithQuantity, pendingIds]);

  const withQuantityCount = useMemo(
    () => items.filter((item) => Number(item.quantity) > 0).length + newOtherItems.length,
    [items, newOtherItems],
  );
  const dirtyCount = useMemo(() => Object.keys(dirtyMap).length + newOtherItems.length, [dirtyMap, newOtherItems]);
  const isClosedWithoutInvestments = Boolean(ownership?.metadata?.no_additional_investments);
  const canCloseWithoutItems = Boolean(canEdit && !isClosedWithoutInvestments && withQuantityCount === 0 && dirtyCount === 0);

  const handleCloseWithoutItems = async () => {
    if (!bcId || !canCloseWithoutItems) return;
    try {
      setClosingWithoutItems(true);
      await api.post(`/business-case/${bcId}/investments/close-without-items`);
      await loadCatalog();
      setIsEditing(false);
      showToast("Inversiones y precios cerrados como no aplica", "success");
      onSave();
    } catch (err) {
      showToast(err?.response?.data?.message || "No se pudo cerrar sin inversiones adicionales", "error");
    } finally {
      setClosingWithoutItems(false);
    }
  };

  const renderInvestmentRow = (item, { label = null } = {}) => {
    const isDirty = Boolean(dirtyMap[String(item.id)]);
    const hasQuantity = Number(item.quantity) > 0;
    const requiredBy = getActiveTriggersFor(items, item);
    const isPendingQty = !hasQuantity && requiredBy.length > 0;
    return (
      <div key={item.id} className="p-4 flex flex-col gap-2 border-b last:border-b-0 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-gray-900">{label || item.name}</div>
          {requiredBy.length > 0 && (
            <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700">
              <FiLock size={10} />
              Obligatorio con {requiredBy.map((trigger) => trigger.name).join(" / ")}
            </span>
          )}
          {item.parent_catalog_id == null && (
            <div className="text-xs text-gray-500">Categoria: {item.category || "Sin categoria"}</div>
          )}
          {item.updated_by_role && (
            <div className="text-xs text-gray-500">
              Ultima actualizacion por: {item.updated_by_role}
              {item.updated_by_email ? ` (${item.updated_by_email})` : ""}
            </div>
          )}
          {item.characteristics && (
            <div className="mt-1 text-xs text-gray-600">Caracteristicas: {item.characteristics}</div>
          )}
          {item.notes && (
            <div className="text-xs text-gray-400">Obs: {item.notes}</div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-3">
          <span
            className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-1 rounded-full ${
              isDirty || isPendingQty
                ? "text-amber-700 bg-amber-50"
                : hasQuantity
                ? "text-emerald-700 bg-emerald-50"
                : "text-gray-600 bg-gray-100"
            }`}
          >
            {isDirty ? (
              <>
                <FiClock size={12} />
                Pendiente de guardar
              </>
            ) : hasQuantity ? (
              <>
                <FiCheckCircle size={12} />
                En la lista
              </>
            ) : isPendingQty ? (
              <>
                <FiAlertTriangle size={12} />
                Pendiente de cantidad
              </>
            ) : (
              "Sin cantidad"
            )}
          </span>
          <div className="text-center">
            <div className="text-lg font-bold text-gray-900">{item.quantity ?? 0}</div>
            <div className="text-xs font-semibold uppercase tracking-wide text-gray-400">cantidad</div>
          </div>
          <button
            type="button"
            onClick={() => openQtyModal(item)}
            disabled={!canEdit || !isEditing || savingDraft}
            className="inline-flex items-center justify-center px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold disabled:bg-gray-200 disabled:text-gray-500"
          >
            {hasQuantity ? "Cambiar cantidad" : "Agregar cantidad"}
          </button>
        </div>
      </div>
    );
  };

  const canAddOtherItems = canEdit && isEditing && !savingDraft;

  const renderOtrosGroup = (parent) => {
    const children = otherItemsByParent.get(String(parent.id)) || [];
    const hasLegacyEntry = Number(parent.quantity) > 0;
    return (
      <div key={parent.id} className="border-b last:border-b-0">
        <div className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-gray-900">{parent.name}</div>
            <p className="text-xs text-gray-500">
              Agrega aqui cada inversion que no esta en el catalogo. Cada item tiene su propia fila, en la lista y en el Sheet debajo de "Otros".
            </p>
          </div>
          {canAddOtherItems && (
            <button
              type="button"
              onClick={openOtherDraft}
              disabled={otherDraft.open}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:bg-gray-200 disabled:text-gray-500"
            >
              <FiPlus size={13} />
              Agregar item
            </button>
          )}
        </div>

        <div className="ml-4 border-l-2 border-emerald-100 sm:ml-8">
          {hasLegacyEntry && renderInvestmentRow(parent, { label: `${parent.name} (registro anterior)` })}
          {children.map((child) => renderInvestmentRow(child))}
          {newOtherItems.map((draft) => (
            <div key={draft.tempId} className="flex flex-col gap-2 border-b p-4 last:border-b-0 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-gray-900">{draft.name}</div>
                <div className="mt-1 text-xs text-gray-600">Caracteristicas: {draft.characteristics}</div>
                {draft.notes && <div className="text-xs text-gray-400">Obs: {draft.notes}</div>}
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-700">
                  <FiClock size={12} />
                  Nuevo, pendiente de guardar
                </span>
                <div className="text-center">
                  <div className="text-lg font-bold text-gray-900">{draft.quantity}</div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-gray-400">cantidad</div>
                </div>
                <button
                  type="button"
                  onClick={() => removeNewOtherItem(draft.tempId)}
                  disabled={savingDraft}
                  title="Quitar item"
                  className="rounded-lg p-2 text-gray-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
                >
                  <FiTrash2 size={14} />
                </button>
              </div>
            </div>
          ))}
          {!hasLegacyEntry && !children.length && !newOtherItems.length && !otherDraft.open && (
            <p className="px-4 py-3 text-xs text-gray-400">Sin items en Otros.</p>
          )}
          {otherDraft.open && (
            <div className="grid grid-cols-1 gap-3 bg-emerald-50/50 p-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1 sm:col-span-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Nombre del item</span>
                <input
                  type="text"
                  value={otherDraft.name}
                  maxLength={200}
                  onChange={(event) => setOtherDraft((prev) => ({ ...prev, name: event.target.value }))}
                  placeholder="Ej. Capacitacion al personal"
                  className="min-h-[40px] rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                />
              </label>
              <label className="flex flex-col gap-1 sm:col-span-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Caracteristicas</span>
                <textarea
                  rows={2}
                  value={otherDraft.characteristics}
                  onChange={(event) => setOtherDraft((prev) => ({ ...prev, characteristics: event.target.value }))}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Cantidad</span>
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={otherDraft.quantity}
                  onChange={(event) => setOtherDraft((prev) => ({ ...prev, quantity: event.target.value }))}
                  className="min-h-[40px] rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Observaciones (opcional)</span>
                <input
                  type="text"
                  value={otherDraft.notes}
                  onChange={(event) => setOtherDraft((prev) => ({ ...prev, notes: event.target.value }))}
                  className="min-h-[40px] rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                />
              </label>
              <div className="flex justify-end gap-2 sm:col-span-2">
                <button
                  type="button"
                  onClick={closeOtherDraft}
                  className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-white"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={submitOtherDraft}
                  className="rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  Agregar a Otros
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="p-4 sm:p-5 bg-white border border-gray-100 rounded-2xl shadow-sm">
          <div className="animate-pulse space-y-3">
            <div className="h-4 bg-gray-100 rounded w-3/4"></div>
            <div className="h-3 bg-gray-100 rounded w-1/2"></div>
            <div className="h-3 bg-gray-100 rounded w-5/6"></div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold text-gray-900 tracking-tight">Inversiones adicionales</h2>
          <p className="text-sm text-gray-500">
            Lista completa de inversiones. ACP Comercial, Jefe Comercial, Jefe de Operaciones, Jefe de Servicio,
            Jefe de Logistica, Jefe de TI y Jefe Financiero pueden editarla en paralelo — la cantidad de cada item puede subir o bajar, incluido 0.
          </p>
          <div className="mt-2">
            <SectionEditorBadge ownership={ownership} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canEdit && !isEditing && (
            <button
              type="button"
              onClick={() => setIsEditing(true)}
              className="inline-flex items-center justify-center gap-2 rounded-full bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-emerald-700"
            >
              Editar lista
            </button>
          )}
          <div className="text-xs sm:text-sm font-semibold text-emerald-700 bg-emerald-50 px-3 py-1 rounded-full w-fit">
            {withQuantityCount} en la lista
          </div>
          <div className="text-xs sm:text-sm font-semibold text-amber-700 bg-amber-50 px-3 py-1 rounded-full w-fit">
            {dirtyCount} pendientes
          </div>
          {!windowClosed && windowDeadlineAt && Number.isFinite(Number(windowHoursLeft)) && (
            <div
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold sm:text-sm w-fit ${
                Number(windowHoursLeft) <= 8 ? "bg-amber-50 text-amber-800" : "bg-sky-50 text-sky-700"
              }`}
              title="Pasado este plazo ya no se pueden agregar inversiones ni cambiar cantidades."
            >
              <FiClock size={12} aria-hidden="true" />
              Se cierra el {formatWindowDate(windowDeadlineAt)} · quedan {Math.max(1, Math.floor(Number(windowHoursLeft)))} h hábiles
            </div>
          )}
          {isClosedWithoutInvestments && (
            <div className="text-xs sm:text-sm font-semibold text-slate-700 bg-slate-100 px-3 py-1 rounded-full w-fit">
              Cerrado sin inversiones
            </div>
          )}
        </div>
      </div>

      {investmentBlocker && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
            <div className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-white text-amber-700 shadow-sm">
              <FiAlertTriangle size={18} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="font-semibold text-amber-950">{investmentBlocker.title}</div>
              <p className="mt-1 leading-6">{investmentBlocker.message}</p>
              {investmentBlocker.code === "INVESTMENT_WINDOW_CLOSED" && unsavedOnClose.length > 0 && (
                <div className="mt-3 rounded-xl border border-amber-200 bg-white p-3">
                  <p className="font-semibold text-amber-950">Estos cambios no alcanzaron a guardarse:</p>
                  <ul className="mt-1 list-disc pl-5 leading-6">
                    {unsavedOnClose.map((row, index) => (
                      <li key={`${row.name}-${index}`}>{row.name || "Ítem sin nombre"}: {row.quantity ?? 0}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="rounded-2xl border border-emerald-100 bg-emerald-50 p-4 text-sm leading-6 text-emerald-900">
        El catalogo de inversiones es fijo. Si necesitas registrar algo que no aparece en la lista, agregalo como un
        item nuevo dentro de <span className="font-bold">Otros</span> (puedes agregar varios). Al elegir una impresora
        sus consumibles obligatorios (tinta y papel; etiquetas para la Zebra) quedan pendientes de cantidad hasta que
        alguien la registre.
      </div>

      {pendingRequired.length > 0 && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <FiAlertTriangle className="mt-0.5 shrink-0" size={18} aria-hidden="true" />
          <p>
            <span className="font-semibold">
              {pendingRequired.length} {pendingRequired.length === 1 ? "obligatorio pendiente" : "obligatorios pendientes"} de cantidad:
            </span>{" "}
            {pendingRequired.map(({ item, trigger }) => `${item.name} (con ${trigger.name})`).join(", ")}.
            Registra la cantidad real; jefe financiero recibe el aviso al guardar.
          </p>
        </div>
      )}

      {canEdit && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">
          <FiAlertTriangle className="mt-0.5 shrink-0" size={18} />
          <p>
            Edita <span className="font-bold">un item a la vez</span> y guarda antes de continuar con el siguiente.
            Varios roles pueden editar esta lista al mismo tiempo; si dos personas cambian el mismo item sin guardar
            entre medio, el ultimo guardado sobrescribe al anterior.
          </p>
        </div>
      )}

      {canCloseWithoutItems && (
        <div className="rounded-2xl border border-blue-200 bg-blue-50 p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <p className="text-sm font-bold text-blue-950">Este BC no requiere inversiones adicionales</p>
              <p className="mt-1 text-xs leading-5 text-blue-800">
                Si no se necesita ningun item, cierra esta seccion. Tambien se cerraran automaticamente los precios de inversiones porque no aplican.
              </p>
            </div>
            <button
              type="button"
              onClick={handleCloseWithoutItems}
              disabled={closingWithoutItems}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-blue-700 disabled:bg-blue-200"
            >
              <FiCheckCircle size={16} />
              {closingWithoutItems ? "Cerrando..." : "Cerrar sin inversiones adicionales"}
            </button>
          </div>
        </div>
      )}

      <div className="bg-white border border-gray-100 rounded-2xl p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-end gap-3 mb-3">
          <div className="flex flex-col gap-2 flex-1">
            <label className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Buscar inversiones</label>
            <input
              type="search"
              placeholder="Nombre o categoria"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="border border-gray-200 rounded-2xl px-3 py-2 text-sm focus:ring-2 focus:ring-emerald-100 focus:border-emerald-400"
            />
          </div>
          <div className="flex rounded-xl overflow-hidden border border-gray-200 self-end">
            <button
              type="button"
              onClick={() => setShowOnlyWithQuantity(false)}
              className={`px-3 py-2 text-xs font-semibold transition-colors ${
                !showOnlyWithQuantity ? "bg-emerald-600 text-white" : "bg-white text-gray-600 hover:bg-gray-50"
              }`}
            >
              Todas
            </button>
            <button
              type="button"
              onClick={() => setShowOnlyWithQuantity(true)}
              className={`px-3 py-2 text-xs font-semibold transition-colors ${
                showOnlyWithQuantity ? "bg-emerald-600 text-white" : "bg-white text-gray-600 hover:bg-gray-50"
              }`}
            >
              En la lista ({withQuantityCount})
            </button>
          </div>
        </div>

        {!items.length && !loading && (
          <div className="p-6 text-center text-gray-500 text-sm">El catalogo no contiene inversiones adicionales por el momento.</div>
        )}

        {items.length > 0 && (
          filteredItems.length ? (
            filteredItems.map((item) => (isOtrosParent(item) ? renderOtrosGroup(item) : renderInvestmentRow(item)))
          ) : (
            <div className="p-6 text-center text-gray-500 text-sm">
              {showOnlyWithQuantity
                ? "No hay inversiones con cantidad asignada aun."
                : "No se encontraron coincidencias. Intenta con otra palabra clave."}
            </div>
          )
        )}
      </div>

      {canEdit && (
        <div className="sticky bottom-0 z-10 -mx-4 sm:-mx-5 lg:-mx-6 -mb-4 sm:-mb-5 lg:-mb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-t border-gray-100 bg-white px-4 sm:px-5 lg:px-6 py-3 shadow-[0_-4px_12px_rgba(15,23,42,0.06)]">
          <p className="text-xs text-gray-400 font-medium">
            {isEditing ? "Cambia cantidades o caracteristicas antes de guardar." : "Sección en modo solo lectura."}
          </p>
          {isEditing ? (
            <div className="flex flex-wrap gap-2 sm:justify-end">
              <button
                type="button"
                onClick={handleCancelEdit}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-gray-300 text-gray-700 text-sm font-semibold hover:bg-gray-50 transition-all"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSaveDraft}
                disabled={savingDraft || dirtyCount === 0}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold shadow-sm disabled:bg-gray-200 disabled:text-gray-500 transition-colors"
              >
                <FiSave size={16} />
                {savingDraft ? "Guardando..." : "Guardar borrador"}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setIsEditing(true)}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-gray-300 bg-white text-gray-700 text-sm font-semibold hover:bg-gray-50 transition-all w-full sm:w-auto"
            >
              Editar
            </button>
          )}
        </div>
      )}

      <Modal
        open={qtyModal.open}
        onClose={closeQtyModal}
        title="Cantidad y caracteristicas"
        maxWidth="max-w-xl"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            {qtyModal.item?.name || "Ítem"}
            {Number(qtyModal.item?.quantity) > 0 && (
              <> — cantidad actual: <span className="font-semibold text-slate-900">{Number(qtyModal.item?.quantity)}</span></>
            )}
          </p>
          {isSameEmail(qtyModal.item?.owner_email, user?.email) ? (
            <p className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700">
              Agregaste esta inversion: puedes aumentarla, disminuirla o dejarla en 0.
            </p>
          ) : Number(qtyModal.item?.quantity) > 0 ? (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-700">
              Solo quien agregó esta inversión puede disminuirla, usted solo puede aumentarla.
            </p>
          ) : null}
          <div className="space-y-2">
            <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">Cantidad</label>
            <input
              type="number"
              min={isSameEmail(qtyModal.item?.owner_email, user?.email) ? 0 : Number(qtyModal.item?.quantity ?? 0)}
              value={qtyModal.quantity}
              onChange={(event) => setQtyModal((prev) => ({ ...prev, quantity: event.target.value }))}
              className="min-h-[44px] w-full rounded-2xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-sky-200"
            />
          </div>
          <div className="space-y-2">
            <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">Caracteristicas</label>
            <textarea
              rows={3}
              value={qtyModal.characteristics}
              onChange={(event) => setQtyModal((prev) => ({ ...prev, characteristics: event.target.value }))}
              className="min-h-[88px] w-full rounded-2xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-sky-200"
              placeholder="Especificaciones solicitadas para esta inversion"
            />
          </div>
          {/* Vinculacion de activos TI: solo jefe_ti la ve; para el resto es ruido visual. */}
          {currentRole !== "jefe_ti" ? null : Number(qtyModal.item?.quantity) > 0 ? (
            <TiAssetReservationPanel
              bcId={bcId}
              catalogId={qtyModal.item.id}
              quantity={qtyModal.item.quantity}
              showToast={showToast}
              canManage
            />
          ) : (
            <p className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-500">
              Guarda este item con una cantidad mayor a 0 (botón "Guardar borrador") para poder reservar activos TI concretos.
            </p>
          )}

          <div className="space-y-2">
            <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">Observaciones (opcional)</label>
            <textarea
              rows={2}
              value={qtyModal.notes}
              onChange={(event) => setQtyModal((prev) => ({ ...prev, notes: event.target.value }))}
              className="min-h-[64px] w-full rounded-2xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:ring-2 focus:ring-sky-200"
              placeholder="Detalles adicionales"
            />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={closeQtyModal}
              className="min-h-[44px] rounded-2xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 transition-transform active:scale-[0.97]"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={submitQtyModal}
              className="min-h-[44px] rounded-2xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition-transform active:scale-[0.97]"
            >
              Confirmar
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

export default InvestmentsSection;
