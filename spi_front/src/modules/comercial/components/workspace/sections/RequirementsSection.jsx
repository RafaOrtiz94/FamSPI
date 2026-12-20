import React, { useEffect, useState } from "react";
import { FiSave } from "react-icons/fi";
import { useParams } from "react-router-dom";
import api from "../../../../../core/api";
import { useUI } from "../../../../../core/ui/UIContext";
import { useAutoEditSection } from "../BusinessCaseWorkspaceContext";
import SectionEditorBadge from "../SectionEditorBadge";

const DELIVERY_OPTIONS = [
  { value: "total", label: "Total" },
  { value: "partial_time", label: "Parcial - Tiempo" },
  { value: "partial_need", label: "Parcial a necesidad" }
];

// Mismos roles que ya autoriza el backend en POST /sections/:section/unlock.
const REQUIREMENT_REOPEN_ROLES = new Set(["acp_comercial", "backoffice", "backoffice_comercial", "jefe_comercial"]);

const defaultForm = {
  deadlineMonths: "",
  projectedDeadlineMonths: "",
  deliveryType: "total",
  partialDeliveries: "",
  effectiveDetermination: false,
  observations: ""
};

// Mismo dato que el backend (bcDeliveries.service): con objeto de contrato en Datos generales,
// "Determinación efectiva" sale de ahí y no se elige aquí. Sin objeto de contrato -> null (se elige).
const effectiveFromContract = (businessCase) => {
  const metadata = businessCase?.modern_bc_metadata || {};
  const raw = metadata?.general_data?.contract_object_type || metadata?.contract_object_type || businessCase?.contract_object_type || "";
  const type = String(raw).trim().toUpperCase();
  return type ? type === "DETERMINACION EFECTIVA" : null;
};

const RequirementsSection = ({ businessCase, permissions = {}, ownership = {}, onSave }) => {
  const { id: bcId } = useParams();
  const { showToast } = useUI();
  const [form, setForm] = useState(defaultForm);
  const [savedForm, setSavedForm] = useState(defaultForm);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  useAutoEditSection("requirement", () => setIsEditing(true));

  const canEdit = permissions.canEdit !== false && ownership?.canUserEdit !== false;
  const contractEffective = effectiveFromContract(businessCase);
  const effectiveDetermination = contractEffective ?? form.effectiveDetermination;

  // Reabrir "requirement" tras el auto-bloqueo al guardar comercial (ver
  // saveDeliveries en businessCase.controller.js).
  const canReopenRequirement = ownership?.isLocked === true && REQUIREMENT_REOPEN_ROLES.has(permissions?.userRole || "");
  const handleReopenRequirement = async () => {
    if (!bcId || saving) return;
    setSaving(true);
    try {
      await api.post(`/business-case/${bcId}/sections/requirement/unlock`);
      if (onSave) onSave();
      showToast("Sección reabierta para edición.", "success");
    } catch (err) {
      showToast("No se pudo reabrir la sección.", "error");
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    const loadRequirementData = async () => {
      if (!bcId) return;
      try {
        setLoading(true);
        const [requirementsRes, deliveriesRes] = await Promise.all([
          api.get(`/business-case/${bcId}/requirements`),
          api.get(`/business-case/${bcId}/deliveries`)
        ]);

        const requirements = requirementsRes?.data?.data || requirementsRes?.data || {};
        const deliveries = deliveriesRes?.data?.data || deliveriesRes?.data || {};

        const loaded = {
          deadlineMonths: requirements.deadline_months ?? "",
          projectedDeadlineMonths: requirements.projected_deadline_months ?? "",
          observations: requirements.observations ?? "",
          deliveryType: deliveries.delivery_type || "total",
          partialDeliveries: deliveries.partial_deliveries ?? "",
          effectiveDetermination: deliveries.effective_determination ?? false
        };
        setForm(loaded);
        setSavedForm(loaded);
      } catch (error) {
        console.error("RequirementsSection: Error fetching data", error);
        showToast("No se pudieron cargar los datos del requerimiento", "error");
      } finally {
        setLoading(false);
      }
    };

    loadRequirementData();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bcId]);

  const handleSave = async () => {
    if (!bcId) {
      showToast("No se encontó el Business Case", "error");
      return;
    }

    try {
      setSaving(true);
      await api.post(`/business-case/${bcId}/requirements`, {
        deadline_months: form.deadlineMonths ? Number(form.deadlineMonths) : null,
        projected_deadline_months: form.projectedDeadlineMonths ? Number(form.projectedDeadlineMonths) : null,
        observations: form.observations || null
      });

      await api.post(`/business-case/${bcId}/deliveries`, {
        delivery_type: form.deliveryType,
        partial_deliveries: form.deliveryType === "partial_time" && form.partialDeliveries ? Number(form.partialDeliveries) : null,
        effective_determination: Boolean(effectiveDetermination)
      });

      setSavedForm({ ...form, effectiveDetermination });
      setForm((prev) => ({ ...prev, effectiveDetermination }));
      setIsEditing(false);
      showToast("Requerimiento guardado", "success");
      if (onSave) onSave();
    } catch (error) {
      console.error("RequirementsSection: Error saving", error);
      showToast(error.response?.data?.message || "No se pudo guardar el requerimiento", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = () => {
    setForm(savedForm);
    setIsEditing(false);
  };

  const inputClasses =
    "w-full border rounded-xl px-4 py-2.5 outline-none transition-all bg-gray-50 border-gray-200 focus:bg-white focus:ring-2 focus:ring-blue-100 focus:border-blue-400 text-gray-900 placeholder-gray-400 disabled:bg-gray-100 disabled:text-gray-500";

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="p-6 bg-white border border-gray-100 rounded-2xl shadow-sm">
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
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-4">
          <div>
            <h2 className="text-2xl font-bold text-gray-900 tracking-tight">Condiciones del BC</h2>
            <p className="text-sm text-gray-500 mt-1">Plazos, entregas y observaciones antes del cálculo</p>
            <div className="mt-2">
              <SectionEditorBadge ownership={ownership} />
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white border border-gray-100 rounded-2xl shadow-sm p-6 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium text-gray-700">Plazo (meses)</label>
            <input
              type="number"
              min={1}
              value={form.deadlineMonths}
              onChange={(e) => setForm((prev) => ({ ...prev, deadlineMonths: e.target.value }))}
              className={inputClasses}
              disabled={!isEditing}
              placeholder="Ej. 6"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium text-gray-700">Proyección del plazo (meses)</label>
            <input
              type="number"
              min={1}
              value={form.projectedDeadlineMonths}
              onChange={(e) => setForm((prev) => ({ ...prev, projectedDeadlineMonths: e.target.value }))}
              className={inputClasses}
              disabled={!isEditing}
              placeholder="Ej. 12"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium text-gray-700">Tipo de entrega</label>
            <select
              value={form.deliveryType}
              onChange={(e) => setForm((prev) => ({ ...prev, deliveryType: e.target.value }))}
              className={inputClasses}
              disabled={!isEditing}
            >
              {DELIVERY_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </div>

          {form.deliveryType === "partial_time" && (
            <div className="flex flex-col gap-1">
              <label className="text-sm font-medium text-gray-700">Número de entregas parciales</label>
              <input
                type="number"
                min={1}
                value={form.partialDeliveries}
                onChange={(e) => setForm((prev) => ({ ...prev, partialDeliveries: e.target.value }))}
                className={inputClasses}
                disabled={!isEditing}
                placeholder="Ej. 4"
                aria-label="Número de entregas parciales"
              />
              <span className="text-xs text-gray-500">Cada entrega va en presentaciones completas: el motor lo usa para el producto a entregar.</span>
            </div>
          )}

          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium text-gray-700">Determinación efectiva</label>
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 text-sm text-gray-700">
                <input
                  type="radio"
                  name="effectiveDetermination"
                  value="yes"
                  checked={effectiveDetermination === true}
                  onChange={() => setForm((prev) => ({ ...prev, effectiveDetermination: true }))}
                  disabled={!isEditing || contractEffective !== null}
                  className="accent-indigo-600"
                />
                Sí
              </label>
              <label className="inline-flex items-center gap-2 text-sm text-gray-700">
                <input
                  type="radio"
                  name="effectiveDetermination"
                  value="no"
                  checked={effectiveDetermination === false}
                  onChange={() => setForm((prev) => ({ ...prev, effectiveDetermination: false }))}
                  disabled={!isEditing || contractEffective !== null}
                  className="accent-indigo-600"
                />
                No
              </label>
            </div>
            {contractEffective !== null && (
              <span className="text-xs text-slate-600">Sale del objeto de contrato en Datos generales.</span>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <label className="text-sm font-medium text-gray-700">Observaciones</label>
          <textarea
            rows={3}
            value={form.observations}
            onChange={(e) => setForm((prev) => ({ ...prev, observations: e.target.value }))}
            className={`${inputClasses} resize-none`}
            placeholder="Notas importantes del laboratorio"
            disabled={!isEditing}
          />
        </div>
      </div>

      {canEdit && (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-4 border-t border-gray-100">
          <p className="text-xs text-gray-400 font-medium">
            {isEditing ? "Los cambios se guardan al presionar Guardar." : "Sección en modo solo lectura."}
          </p>
          {isEditing ? (
            <div className="flex gap-2 sm:justify-end">
              <button
                type="button"
                onClick={handleCancel}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-gray-300 text-gray-700 text-sm font-semibold hover:bg-gray-50 transition-all w-full sm:w-auto"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-blue-600 text-white text-sm font-semibold rounded-xl hover:bg-blue-700 active:scale-[0.99] shadow-sm transition-all disabled:opacity-50 disabled:scale-100 w-full sm:w-auto"
              >
                <FiSave size={16} />
                {saving ? "Guardando..." : "Guardar"}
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

      {!canEdit && ownership?.isLocked && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <span className="text-sm text-amber-800 font-medium">
            Comercial ya guardó esta sección y quedó en solo lectura.
          </span>
          {canReopenRequirement && (
            <button
              type="button"
              onClick={handleReopenRequirement}
              disabled={saving}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50 w-full sm:w-auto"
            >
              Reabrir para edición
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export default RequirementsSection;
