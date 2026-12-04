import React, { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { FiCalendar, FiEye, FiFilter, FiSave, FiTarget, FiType, FiX } from "react-icons/fi";
import {
  createTiKpiDefinition,
  getTiKpiMetricCatalog,
  listTiKpiDefinitions,
  updateTiKpiDefinition,
} from "../../../core/api/supportTicketsApi";
import { getUsers } from "../../../core/api/usersApi";
import { useUI } from "../../../core/ui/UIContext";
import { WORKSPACE_PAGE_CLASS } from "../../../core/ui/workspaceLayout";
import { toStatusLabel } from "../../../core/utils/workflowUi";
import { HeroButton, PageHero, SectionCard } from "../../../core/ui/components/PageKit";

const TI_TECHNICIAN_ROLES = new Set([
  "ti", "jefe_ti", "admin_ti", "jefe_de_ti", "tecnico", "ing_servicio", "esp_app",
  "jefe_tecnico", "jefe_servicio", "servicio_tecnico", "jefe_servicio_tecnico",
]);

const PERIOD_OPTIONS = [
  { value: "current_month", label: "Mes actual" },
  { value: "last_7_days", label: "Últimos 7 días" },
  { value: "last_30_days", label: "Últimos 30 días" },
  { value: "last_n_months", label: "Últimos N meses" },
  { value: "all_time", label: "Todo el histórico" },
];

const fieldClass =
  "w-full min-h-[40px] rounded-xl border bg-white px-3 py-2 text-sm text-slate-800 outline-none transition focus:ring-2 disabled:opacity-60";
const fieldOk = "border-slate-200 focus:border-blue-400 focus:ring-blue-100";
const fieldBad = "border-rose-300 focus:border-rose-400 focus:ring-rose-100";

function Field({ label, children, helper, error }) {
  return (
    <label className="flex flex-col gap-1.5 text-sm">
      <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</span>
      {children}
      {error ? <span className="text-xs text-rose-700">{error}</span> : helper ? <span className="text-xs text-slate-600">{helper}</span> : null}
    </label>
  );
}

// Boton tipo pastilla para elegir uno o varios valores de un filtro.
function Pill({ active, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`min-h-[40px] rounded-full border px-3.5 py-2 text-xs font-semibold transition active:scale-[0.97] sm:min-h-0 sm:px-3 sm:py-1 ${
        active ? "border-blue-300 bg-blue-50 text-blue-700" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
      }`}
    >
      {children}
    </button>
  );
}

function Check({ checked, onChange, children }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-800">
      <input type="checkbox" checked={checked} onChange={onChange} className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-200" />
      {children}
    </label>
  );
}

const emptyForm = {
  name: "",
  description: "",
  metric_type: "",
  filters: {},
  period_type: "current_month",
  period_months: 3,
  goal_value: "",
  goal_direction: "gte",
  hasGoal: false,
  show_in_workspace: true,
  show_in_reports: true,
  is_active: true,
};

const BACK = "/dashboard/ti/workspace/reportes";

const TicketKpiForm = () => {
  const navigate = useNavigate();
  const { id } = useParams();
  const isEditing = Boolean(id);
  const { showToast } = useUI();

  const [catalog, setCatalog] = useState({ metrics: [], filterableFields: [] });
  const [technicians, setTechnicians] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    (async () => {
      setLoading(true);
      setLoadError(false);
      try {
        const [catalogData, users] = await Promise.all([
          getTiKpiMetricCatalog(),
          getUsers().catch(() => []),
        ]);
        setCatalog(catalogData || { metrics: [], filterableFields: [] });
        setTechnicians((Array.isArray(users) ? users : []).filter((u) => TI_TECHNICIAN_ROLES.has(String(u.role || "").toLowerCase())));

        if (isEditing) {
          const definitions = await listTiKpiDefinitions();
          const existing = definitions.find((def) => String(def.id) === String(id));
          if (!existing) {
            showToast("Ese KPI ya no existe", "error");
            navigate(BACK);
            return;
          }
          setForm({
            name: existing.name,
            description: existing.description || "",
            metric_type: existing.metric_type,
            filters: existing.filters || {},
            period_type: existing.period_type,
            period_months: existing.period_months || 3,
            goal_value: existing.goal_value ?? "",
            goal_direction: existing.goal_direction || "gte",
            hasGoal: existing.goal_value !== null && existing.goal_value !== undefined,
            show_in_workspace: existing.show_in_workspace,
            show_in_reports: existing.show_in_reports,
            is_active: existing.is_active,
          });
        }
      } catch (error) {
        setLoadError(true);
        showToast(error?.response?.data?.message || "No se pudo cargar el formulario", "error");
      } finally {
        setLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const selectedMetric = catalog.metrics.find((m) => m.value === form.metric_type);

  const toggleFilterValue = (fieldKey, value) => {
    setForm((prev) => {
      const current = new Set(prev.filters[fieldKey] || []);
      if (current.has(value)) current.delete(value);
      else current.add(value);
      const nextFilters = { ...prev.filters };
      if (current.size) nextFilters[fieldKey] = Array.from(current);
      else delete nextFilters[fieldKey];
      return { ...prev, filters: nextFilters };
    });
  };

  const summary = useMemo(() => {
    if (!form.metric_type) return "Elige qué mide el KPI y aquí verás cómo queda.";
    const metricLabel = selectedMetric?.label || form.metric_type;
    const filterParts = Object.entries(form.filters || {}).map(([key, values]) => {
      const field = catalog.filterableFields.find((f) => f.value === key);
      const labels = (values || []).map((v) => {
        if (key === "assigned_ti_user_id") {
          const tech = technicians.find((t) => String(t.id) === String(v));
          return tech?.fullname || tech?.email || v;
        }
        return toStatusLabel(v);
      });
      return `${field?.label || key}: ${labels.join(", ")}`;
    });
    const periodLabel = PERIOD_OPTIONS.find((p) => p.value === form.period_type)?.label || form.period_type;
    return [
      metricLabel,
      filterParts.length ? `filtrado por ${filterParts.join(" · ")}` : "sin filtros adicionales",
      `periodo: ${form.period_type === "last_n_months" ? `últimos ${form.period_months} meses` : periodLabel.toLowerCase()}`,
    ].join(" — ");
  }, [form, selectedMetric, catalog.filterableFields, technicians]);

  const nameError = submitted && form.name.trim().length < 3 ? "El nombre debe tener al menos 3 caracteres." : "";
  const metricError = submitted && !form.metric_type ? "Elige qué va a medir este KPI." : "";
  const goalError = submitted && form.hasGoal && form.goal_value === "" ? "Escribe el valor de la meta o quita la meta." : "";

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitted(true);
    if (form.name.trim().length < 3 || !form.metric_type || (form.hasGoal && form.goal_value === "")) return;

    const payload = {
      name: form.name.trim(),
      description: form.description.trim() || null,
      metric_type: form.metric_type,
      filters: form.filters,
      period_type: form.period_type,
      period_months: form.period_type === "last_n_months" ? Number(form.period_months) : null,
      goal_value: form.hasGoal && form.goal_value !== "" ? Number(form.goal_value) : null,
      goal_direction: form.hasGoal && form.goal_value !== "" ? form.goal_direction : null,
      show_in_workspace: form.show_in_workspace,
      show_in_reports: form.show_in_reports,
      is_active: form.is_active,
    };

    setSaving(true);
    try {
      if (isEditing) {
        await updateTiKpiDefinition(id, payload);
        showToast("KPI actualizado", "success");
      } else {
        await createTiKpiDefinition(payload);
        showToast("KPI creado", "success");
      }
      navigate(BACK);
    } catch (error) {
      showToast(error?.response?.data?.message || "No se pudo guardar el KPI", "error");
    } finally {
      setSaving(false);
    }
  };

  const hero = (
    <PageHero
      eyebrow="Workspace TI · Reportes y KPIs"
      title={isEditing ? "Editar KPI" : "Nuevo KPI"}
      subtitle="Un KPI es un número con meta que el equipo de TI ve en su tablero. Cuatro pasos y listo."
      icon={FiTarget}
      accents={[FiFilter, FiCalendar, FiEye]}
      actions={<HeroButton icon={FiX} onClick={() => navigate(BACK)}>Volver</HeroButton>}
    />
  );

  if (loading) {
    return (
      <div className={`${WORKSPACE_PAGE_CLASS} mx-auto w-full max-w-5xl gap-5`} aria-busy="true">
        {hero}
        {[0, 1, 2].map((i) => <div key={i} className="h-40 animate-pulse rounded-3xl bg-slate-100" />)}
      </div>
    );
  }

  return (
    <div className={`${WORKSPACE_PAGE_CLASS} mx-auto w-full max-w-5xl gap-5`}>
      {hero}

      {loadError ? (
        <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          No se pudo cargar todo el formulario. Vuelve atrás e inténtalo de nuevo.
        </div>
      ) : null}

      <form onSubmit={handleSubmit} noValidate className="grid gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(260px,1fr)]">
        <div className="space-y-5">
          <SectionCard index={1} icon={FiType} tone="bg-blue-50 text-blue-600" title="1. Nombre y qué mide">
            <div className="space-y-4 p-5">
              <Field label="Nombre del KPI" error={nameError}>
                <input
                  value={form.name}
                  onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                  className={`${fieldClass} ${nameError ? fieldBad : fieldOk}`}
                  placeholder="Ej. Tickets críticos abiertos"
                  aria-invalid={Boolean(nameError)}
                />
              </Field>
              <Field label="Descripción (opcional)">
                <textarea value={form.description} onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))} rows={2} className={`${fieldClass} ${fieldOk} resize-none`} />
              </Field>
              <Field label="Qué mide" error={metricError}>
                <select value={form.metric_type} onChange={(e) => setForm((p) => ({ ...p, metric_type: e.target.value }))} className={`${fieldClass} ${metricError ? fieldBad : fieldOk}`} aria-invalid={Boolean(metricError)}>
                  <option value="">Elige una métrica</option>
                  {catalog.metrics.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                </select>
              </Field>
            </div>
          </SectionCard>

          <SectionCard index={2} icon={FiFilter} tone="bg-sky-50 text-sky-600" title="2. Filtros" subtitle="Opcional: mide solo una parte de los tickets">
            <div className="space-y-4 p-5">
              {catalog.filterableFields.length === 0 ? <p className="text-sm text-slate-600">No hay filtros disponibles para este KPI.</p> : null}
              {catalog.filterableFields.map((field) => (
                <div key={field.value} className="space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{field.label}</p>
                  {field.type === "enum" ? (
                    <div className="flex flex-wrap gap-2">
                      {(field.options || []).map((option) => (
                        <Pill key={option} active={(form.filters[field.value] || []).includes(option)} onClick={() => toggleFilterValue(field.value, option)}>
                          {toStatusLabel(option)}
                        </Pill>
                      ))}
                    </div>
                  ) : field.value === "assigned_ti_user_id" ? (
                    <div className="flex flex-wrap gap-2">
                      {technicians.map((tech) => (
                        <Pill key={tech.id} active={(form.filters[field.value] || []).includes(String(tech.id))} onClick={() => toggleFilterValue(field.value, String(tech.id))}>
                          {tech.fullname || tech.email}
                        </Pill>
                      ))}
                    </div>
                  ) : (
                    <input
                      placeholder="Separa los valores con coma"
                      aria-label={field.label}
                      value={(form.filters[field.value] || []).join(", ")}
                      onChange={(e) => {
                        const values = e.target.value.split(",").map((v) => v.trim()).filter(Boolean);
                        setForm((p) => ({ ...p, filters: { ...p.filters, [field.value]: values } }));
                      }}
                      className={`${fieldClass} ${fieldOk}`}
                    />
                  )}
                </div>
              ))}
            </div>
          </SectionCard>

          <SectionCard index={3} icon={FiCalendar} tone="bg-amber-50 text-amber-600" title="3. Periodo y meta">
            <div className="space-y-4 p-5">
              <Field label="Periodo">
                <select value={form.period_type} onChange={(e) => setForm((p) => ({ ...p, period_type: e.target.value }))} className={`${fieldClass} ${fieldOk}`}>
                  {PERIOD_OPTIONS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                </select>
              </Field>
              {form.period_type === "last_n_months" ? (
                <Field label="Cantidad de meses">
                  <input type="number" min={1} max={24} value={form.period_months} onChange={(e) => setForm((p) => ({ ...p, period_months: e.target.value }))} className={`${fieldClass} ${fieldOk}`} />
                </Field>
              ) : null}

              <Check checked={form.hasGoal} onChange={(e) => setForm((p) => ({ ...p, hasGoal: e.target.checked }))}>
                Definir una meta o umbral
              </Check>
              {form.hasGoal ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label="Valor de la meta" error={goalError}>
                    <input type="number" step="0.01" value={form.goal_value} onChange={(e) => setForm((p) => ({ ...p, goal_value: e.target.value }))} className={`${fieldClass} ${goalError ? fieldBad : fieldOk}`} aria-invalid={Boolean(goalError)} />
                  </Field>
                  <Field label="Se cumple cuando…" helper={form.goal_direction === "lte" ? "El valor es menor o igual a la meta" : "El valor es mayor o igual a la meta"}>
                    <select value={form.goal_direction} onChange={(e) => setForm((p) => ({ ...p, goal_direction: e.target.value }))} className={`${fieldClass} ${fieldOk}`}>
                      <option value="gte">Mayor o igual (≥)</option>
                      <option value="lte">Menor o igual (≤)</option>
                    </select>
                  </Field>
                </div>
              ) : null}
            </div>
          </SectionCard>

          <SectionCard index={4} icon={FiEye} tone="bg-indigo-50 text-indigo-600" title="4. Dónde se ve">
            <div className="space-y-3 p-5">
              <Check checked={form.show_in_workspace} onChange={(e) => setForm((p) => ({ ...p, show_in_workspace: e.target.checked }))}>
                En el tablero de tickets (lo ve todo TI)
              </Check>
              <Check checked={form.show_in_reports} onChange={(e) => setForm((p) => ({ ...p, show_in_reports: e.target.checked }))}>
                En el reporte mensual
              </Check>
              <Check checked={form.is_active} onChange={(e) => setForm((p) => ({ ...p, is_active: e.target.checked }))}>
                Activo
              </Check>
            </div>
          </SectionCard>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => navigate(BACK)} disabled={saving} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 active:scale-[0.97] disabled:opacity-60">
              <FiX size={14} /> Cancelar
            </button>
            <button type="submit" disabled={saving} className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 active:scale-[0.97] disabled:opacity-60">
              <FiSave size={14} /> {saving ? "Guardando…" : "Guardar KPI"}
            </button>
          </div>
        </div>

        <SectionCard index={2} icon={FiEye} tone="bg-sky-50 text-sky-600" title="Así quedará" className="h-fit lg:sticky lg:top-4">
          <p className="p-5 text-sm leading-relaxed text-slate-700">{summary}</p>
        </SectionCard>
      </form>
    </div>
  );
};

export default TicketKpiForm;
