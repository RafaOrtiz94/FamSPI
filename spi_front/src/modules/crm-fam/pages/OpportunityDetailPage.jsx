// Expediente de la oportunidad: identidad y estado arriba, la línea de fases como firma de
// trazabilidad (DESIGN.md §3.3), indicadores del negocio y, debajo, datos, actividades, Blue Sheet,
// compra y acciones. Cada cierre explica su consecuencia antes de confirmarse.
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { FiBriefcase, FiCalendar, FiCheck, FiCheckSquare, FiFileText, FiMap, FiPlus } from "react-icons/fi";
import Modal from "../../../core/ui/components/Modal";
import {
  changeOpportunityStage, closeOpportunityLost, closeOpportunityWon, fetchAccounts, fetchActivities, fetchLostReasons,
  fetchOpportunityById, fetchPipelineStages, suspendOpportunity, updateOpportunity,
} from "../../../core/api/crmFamApi";
import { createProjectFromOpportunity, fetchWorkspaces } from "../../../core/api/workManagementApi";
import { useUI } from "../../../core/ui/UIContext";
import { ActivityFormModal } from "../components/ActivityModals";
import ContactFormModal from "../components/ContactFormModal";
import {
  AccountLinkModal, ContactsModal, missingFields, OpportunityFieldsModal, opportunitySource, PurchasePickerModal,
} from "../components/OpportunityDialogs";
import { JourneyPanel } from "../components/OpportunityJourney";
import { ReasonDialog } from "../ui/dialogs";
import {
  Badge, Btn, cx, DefList, ErrorNote, Field, Menu, PageHeader, Panel, SelectInput, Skeleton, StatStrip, StatusBadge, TextArea, TextInput,
} from "../ui/kit";
import { date, daysFromToday, errorMessage, money, relativeDay } from "../ui/format";
import { activityStatus, activityType, blueSheetStatus, health as healthOf, opportunityStatus } from "../ui/status";
import { blueSheetPathFor } from "../ui/paths";
import { listOf, useLoad } from "../ui/useLoad";

const BASE = "/dashboard/crm-fam";
const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

// ─── Línea de fases ──────────────────────────────────────────────────────────
// Fases reales del embudo: completadas, actual y pendientes. Si la oportunidad sigue abierta,
// cada fase es un botón para moverla (con su nombre visible; no depende del color).
function StageTrack({ stages, currentId, canMove, movingId, onMove }) {
  const currentIndex = stages.findIndex((s) => s.id === currentId);
  if (!stages.length) return null;
  return (
    <nav aria-label="Fases de la oportunidad" className="mb-6 rounded-3xl border border-slate-200 bg-white p-4 sm:px-5">
      {/* Móvil: resumen de la fase actual + selector */}
      <div className="sm:hidden">
        <p className="mb-2 text-[13px] text-slate-600">Fase {currentIndex >= 0 ? currentIndex + 1 : "—"} de {stages.length}</p>
        {canMove ? (
          <SelectInput aria-label="Cambiar fase" value={currentId || ""} disabled={Boolean(movingId)} onChange={(e) => { const s = stages.find((x) => x.id === e.target.value); if (s) onMove(s); }}>
            {currentIndex < 0 && <option value="">Sin fase</option>}
            {stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </SelectInput>
        ) : <p className="text-sm font-semibold text-slate-900">{stages[currentIndex]?.name || "Sin fase"}</p>}
      </div>
      <ol className="hidden sm:flex">
        {stages.map((s, i) => {
          const state = i < currentIndex ? "done" : i === currentIndex ? "current" : "pending";
          const node = (
            <span className="flex min-w-0 flex-col items-start gap-1.5">
              <span className="flex w-full items-center">
                <span className={cx(
                  "flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-xs font-semibold",
                  state === "done" && "border-emerald-200 bg-emerald-50 text-emerald-700",
                  state === "current" && "border-blue-600 bg-blue-600 text-white",
                  state === "pending" && "border-slate-200 bg-white text-slate-600",
                )}>
                  {state === "done" ? <FiCheck className="h-3.5 w-3.5" aria-hidden="true" /> : i + 1}
                </span>
                {i < stages.length - 1 && <span className={cx("h-px flex-1", i < currentIndex ? "bg-emerald-200" : "bg-slate-200")} aria-hidden="true" />}
              </span>
              <span className={cx("pr-3 text-left text-[13px] leading-tight", state === "current" ? "font-semibold text-slate-900" : "text-slate-600")}>
                {s.name}
                <span className="sr-only">{state === "done" ? " (completada)" : state === "current" ? " (fase actual)" : " (pendiente)"}</span>
              </span>
            </span>
          );
          return (
            <li key={s.id} className="min-w-0 flex-1" aria-current={state === "current" ? "step" : undefined}>
              {canMove && state !== "current" ? (
                <button type="button" disabled={Boolean(movingId)} onClick={() => onMove(s)} title={`Mover a ${s.name}`} className="w-full rounded-xl px-1 py-1 text-left transition-colors duration-100 hover:bg-slate-50 disabled:opacity-60">
                  {node}
                </button>
              ) : <div className="px-1 py-1">{node}</div>}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

// ─── Diálogos de cierre ──────────────────────────────────────────────────────
function WonModal({ opp, onClose, onDone }) {
  const [form, setForm] = useState({ won_amount: opp.estimated_amount ?? "", actual_close_date: todayISO(), notes: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (name) => (e) => setForm((f) => ({ ...f, [name]: e.target.value }));
  const submit = async (e) => {
    e.preventDefault();
    if (form.won_amount === "" || Number(form.won_amount) < 0) { setError("Indica el monto ganado."); return; }
    setBusy(true); setError("");
    try {
      const res = await closeOpportunityWon(opp.id, { won_amount: Number(form.won_amount), actual_close_date: form.actual_close_date, notes: form.notes.trim() || undefined });
      onDone(res);
    } catch (err) { setError(errorMessage(err, "No se pudo cerrar la oportunidad.")); setBusy(false); }
  };
  return (
    <Modal open title="Cerrar como ganada" onClose={onClose} maxWidth="max-w-md" disableClose={busy}>
      <form onSubmit={submit} noValidate>
        <p className="mb-4 text-sm text-slate-600">“{opp.name}” quedará cerrada y su monto contará como vendido en la cuenta. No se puede reabrir desde aquí.</p>
        <ErrorNote message={error} className="mb-4" />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Monto ganado (USD)">{(p) => <TextInput {...p} type="number" min="0" step="0.01" value={form.won_amount} onChange={set("won_amount")} className="fam-numeric" autoFocus />}</Field>
          <Field label="Fecha de cierre">{(p) => <TextInput {...p} type="date" value={form.actual_close_date} onChange={set("actual_close_date")} />}</Field>
          <div className="sm:col-span-2"><Field label="Nota" optional>{(p) => <TextArea {...p} rows={2} value={form.notes} onChange={set("notes")} />}</Field></div>
        </div>
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <Btn onClick={onClose} disabled={busy}>Cancelar</Btn>
          <Btn type="submit" variant="primary" loading={busy}>{busy ? "Cerrando…" : "Cerrar como ganada"}</Btn>
        </div>
      </form>
    </Modal>
  );
}

function LostModal({ opp, onClose, onDone }) {
  const [reasons, setReasons] = useState(null);
  const [form, setForm] = useState({ lost_reason_id: "", lost_reason_detail: "", lesson_learned: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (name) => (e) => setForm((f) => ({ ...f, [name]: e.target.value }));

  useEffect(() => {
    let cancelled = false;
    fetchLostReasons().then((r) => { if (!cancelled) setReasons(Array.isArray(r) ? r : []); }).catch(() => { if (!cancelled) setReasons([]); });
    return () => { cancelled = true; };
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    if (!form.lost_reason_id) { setError("Elige el motivo de la pérdida."); return; }
    setBusy(true); setError("");
    try {
      await closeOpportunityLost(opp.id, {
        lost_reason_id: form.lost_reason_id,
        lost_reason_detail: form.lost_reason_detail.trim() || null,
        lesson_learned: form.lesson_learned.trim() || null,
      });
      onDone();
    } catch (err) { setError(errorMessage(err, "No se pudo cerrar la oportunidad.")); setBusy(false); }
  };

  return (
    <Modal open title="Cerrar como perdida" onClose={onClose} maxWidth="max-w-md" disableClose={busy}>
      <form onSubmit={submit} noValidate>
        <p className="mb-4 text-sm text-slate-600">“{opp.name}” saldrá del embudo. El motivo alimenta los reportes de pérdidas.</p>
        <ErrorNote message={error} className="mb-4" />
        {reasons !== null && reasons.length === 0 && <ErrorNote message="No hay motivos de pérdida configurados. Pide a un administrador que los cree en Configuración." className="mb-4" />}
        <div className="space-y-4">
          <Field label="Motivo">
            {(p) => (
              <SelectInput {...p} value={form.lost_reason_id} onChange={set("lost_reason_id")} disabled={reasons === null}>
                <option value="">{reasons === null ? "Cargando…" : "Seleccionar"}</option>
                {(reasons || []).map((r) => <option key={r.id} value={r.id}>{r.reason_name}</option>)}
              </SelectInput>
            )}
          </Field>
          <Field label="Detalle" optional>{(p) => <TextArea {...p} value={form.lost_reason_detail} onChange={set("lost_reason_detail")} placeholder="Qué pasó, contra quién se perdió…" />}</Field>
          <Field label="Lección aprendida" optional>{(p) => <TextArea {...p} rows={2} value={form.lesson_learned} onChange={set("lesson_learned")} />}</Field>
        </div>
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <Btn onClick={onClose} disabled={busy}>Cancelar</Btn>
          <Btn type="submit" variant="danger" loading={busy}>{busy ? "Cerrando…" : "Cerrar como perdida"}</Btn>
        </div>
      </form>
    </Modal>
  );
}

function WorkProjectModal({ opp, onClose }) {
  const navigate = useNavigate();
  const [workspaces, setWorkspaces] = useState(null);
  const [form, setForm] = useState({ workspace_id: "", name: `WM · ${opp.name || ""}`, description: opp.description || "", priority: "medium", status: "draft", default_board_name: "Seguimiento comercial" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (name) => (e) => setForm((f) => ({ ...f, [name]: e.target.value }));

  useEffect(() => {
    let cancelled = false;
    fetchWorkspaces()
      .then((rows) => {
        if (cancelled) return;
        const list = Array.isArray(rows) ? rows : [];
        setWorkspaces(list);
        setForm((f) => ({ ...f, workspace_id: f.workspace_id || list[0]?.id || "" }));
      })
      .catch((err) => { if (!cancelled) { setWorkspaces([]); setError(errorMessage(err, "No se pudieron cargar los espacios de trabajo.")); } });
    return () => { cancelled = true; };
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    if (!form.workspace_id) { setError("Elige un espacio de trabajo."); return; }
    setBusy(true); setError("");
    try {
      const project = await createProjectFromOpportunity(opp.id, form);
      navigate(`/dashboard/work-management/projects/${project.id}`);
    } catch (err) { setError(errorMessage(err, "No se pudo crear el proyecto.")); setBusy(false); }
  };

  return (
    <Modal open title="Crear proyecto en Work Management" onClose={onClose} maxWidth="max-w-lg" disableClose={busy}>
      <form onSubmit={submit} noValidate>
        <ErrorNote message={error} className="mb-4" />
        {workspaces === null ? <Skeleton className="h-40 w-full" /> : (
          <div className="grid gap-4 sm:grid-cols-2">
            {workspaces.length === 0 && <p className="rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-700 sm:col-span-2">No tienes espacios de trabajo. Crea uno primero en Work Management.</p>}
            <div className="sm:col-span-2">
              <Field label="Espacio de trabajo">
                {(p) => (
                  <SelectInput {...p} value={form.workspace_id} onChange={set("workspace_id")}>
                    {workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                  </SelectInput>
                )}
              </Field>
            </div>
            <div className="sm:col-span-2"><Field label="Nombre del proyecto">{(p) => <TextInput {...p} value={form.name} onChange={set("name")} />}</Field></div>
            <div className="sm:col-span-2"><Field label="Descripción" optional>{(p) => <TextArea {...p} value={form.description} onChange={set("description")} />}</Field></div>
            <Field label="Prioridad">
              {(p) => (
                <SelectInput {...p} value={form.priority} onChange={set("priority")}>
                  <option value="low">Baja</option><option value="medium">Media</option><option value="high">Alta</option><option value="critical">Crítica</option>
                </SelectInput>
              )}
            </Field>
            <Field label="Estado inicial">
              {(p) => (
                <SelectInput {...p} value={form.status} onChange={set("status")}>
                  <option value="draft">Borrador</option><option value="active">Activo</option>
                </SelectInput>
              )}
            </Field>
          </div>
        )}
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <Btn onClick={onClose} disabled={busy}>Cancelar</Btn>
          <Btn type="submit" variant="primary" loading={busy} disabled={!workspaces?.length}>{busy ? "Creando…" : "Crear proyecto"}</Btn>
        </div>
      </form>
    </Modal>
  );
}

// ─── Página ──────────────────────────────────────────────────────────────────
export default function OpportunityDetailPage() {
  const { id } = useParams();
  const { showToast } = useUI();
  const { loading, data: opp, error, reload } = useLoad(() => fetchOpportunityById(id), [id], { fallback: "No se pudo cargar la oportunidad." });
  const [stages, setStages] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [activities, setActivities] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [movingId, setMovingId] = useState(null);
  const [purchaseKey, setPurchaseKey] = useState(0);

  useEffect(() => {
    fetchPipelineStages()
      .then((s) => setStages((Array.isArray(s) ? s : []).filter((x) => x.is_active !== false).sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0))))
      .catch(() => setStages([]));
  }, []);

  const loadActivities = useCallback(() => {
    fetchActivities({ opportunity_id: id, limit: 30 }).then((res) => setActivities(listOf(res))).catch(() => setActivities([]));
  }, [id]);
  useEffect(() => { loadActivities(); }, [loadActivities]);

  // Las cuentas solo hacen falta para completar datos o vincular: se cargan al abrir ese diálogo.
  useEffect(() => {
    if (!["complete", "account-link"].includes(dialog) || accounts.length) return;
    fetchAccounts({ limit: 500 }).then((res) => setAccounts(listOf(res))).catch(() => {});
  }, [dialog, accounts.length]);

  if (loading && !opp) {
    return <div className="space-y-4"><Skeleton className="h-4 w-48" /><Skeleton className="h-8 w-96 max-w-full" /><Skeleton className="h-16 w-full" /><Skeleton className="h-48 w-full" /></div>;
  }
  if (error || !opp) {
    return (
      <div className="flex min-w-0 flex-col">
        <PageHeader title="Oportunidad" context={<Link to={`${BASE}/opportunities`} className="underline underline-offset-2">Embudo</Link>} />
        <ErrorNote message={error || "Esta oportunidad no existe o no tienes acceso."} onRetry={reload} />
      </div>
    );
  }

  const isOpen = opp.status === "open";
  const stage = stages.find((s) => s.id === opp.stage_id);
  const probability = Number(opp.probability_override ?? opp.probability_default ?? stage?.probability_default ?? 0);
  const amount = opp.estimated_amount != null ? Number(opp.estimated_amount) : null;
  const missing = missingFields(opp);
  const h = healthOf(opp.health_status);
  const closeIn = opp.estimated_close_date ? daysFromToday(opp.estimated_close_date) : null;
  const pending = (activities || []).filter((a) => !["completed", "cancelled"].includes(a.status));
  const done = (activities || []).filter((a) => ["completed", "cancelled"].includes(a.status));
  const actionItems = Array.isArray(opp.open_action_items) ? opp.open_action_items : [];
  const close = () => setDialog(null);

  const move = async (target) => {
    setMovingId(target.id);
    try {
      const res = await changeOpportunityStage(opp.id, { stage_id: target.id });
      showToast(res?.warning ? `Movida a ${target.name}. ${res.warning}.` : `Movida a ${target.name}`, res?.warning ? "warning" : "success");
      await reload();
    } catch (err) {
      showToast(errorMessage(err, "No se pudo cambiar la fase."), "error");
    } finally { setMovingId(null); }
  };

  return (
    <div className="flex min-w-0 flex-col">
      <PageHeader
        title={opp.name}
        context={<><Link to={`${BASE}/opportunities`} className="underline underline-offset-2">Embudo</Link> / Oportunidad</>}
        actions={(
          <>
            <Menu
              label="Más"
              items={[
                isOpen && { label: "Cerrar como perdida", danger: true, onSelect: () => setDialog("lost") },
                isOpen && { label: "Suspender", onSelect: () => setDialog("suspend") },
                { label: "Requerimiento de compra", onSelect: () => setDialog("purchase") },
                { label: "Contactos de la cuenta", disabled: !opp.account_id, onSelect: () => setDialog("contacts") },
                !opp.account_id && { label: "Vincular cuenta", onSelect: () => setDialog("account-link") },
                { label: "Crear proyecto en Work Management", onSelect: () => setDialog("work-project") },
              ]}
            />
            {opp.account_id && <Btn icon={FiFileText} to={blueSheetPathFor(opp)}>{opp.blue_sheet_id ? "Blue Sheet" : "Iniciar Blue Sheet"}</Btn>}
            {isOpen && <Btn variant="primary" icon={FiCheck} onClick={() => setDialog("won")}>Cerrar como ganada</Btn>}
          </>
        )}
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] text-slate-600">
          <StatusBadge of={opportunityStatus} value={opp.status} />
          {opp.blue_sheet_id && (!opp.health_status || opp.health_status === "gray")
            ? <Badge tone={blueSheetStatus(opp.blue_sheet_status).tone}>Blue Sheet: {blueSheetStatus(opp.blue_sheet_status).label.toLowerCase()}</Badge>
            : <Badge tone={h.tone}>{h.label}</Badge>}
          {opp.opportunity_code && <span className="fam-id text-slate-900">{opp.opportunity_code}</span>}
          {opp.account_id
            ? <Link to={`${BASE}/accounts/${opp.account_id}`} className="text-blue-600 underline underline-offset-2">{opp.account_name}</Link>
            : <span>Sin cuenta</span>}
          {opp.owner_name && <span>Responsable: <span className="text-slate-900">{opp.owner_name}</span></span>}
        </div>
      </PageHeader>

      <StageTrack stages={stages} currentId={opp.stage_id} canMove={isOpen} movingId={movingId} onMove={move} />

      <StatStrip
        className="mb-6"
        items={[
          { label: opp.status === "won" ? "Monto ganado" : "Monto estimado", value: opp.status === "won" && opp.won_amount != null ? money(opp.won_amount) : money(amount) },
          { label: "Probabilidad", value: `${probability}%`, hint: opp.probability_override == null ? "la de la fase actual" : "definida para esta oportunidad" },
          { label: "Ponderado", value: amount != null ? money(amount * probability / 100) : "—", hint: "monto × probabilidad" },
          { label: opp.actual_close_date ? "Cerrada" : "Cierre estimado", value: date(opp.actual_close_date || opp.estimated_close_date), hint: isOpen && closeIn !== null ? (closeIn < 0 ? `venció ${relativeDay(opp.estimated_close_date)}` : relativeDay(opp.estimated_close_date)) : undefined, tone: isOpen && closeIn !== null && closeIn < 0 ? "danger" : undefined },
        ]}
      />

      {opp.status === "lost" && (
        <p className="mb-6 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          Perdida{opp.lost_reason_name ? `: ${opp.lost_reason_name}` : ""}{opp.lost_reason_detail ? ` — ${opp.lost_reason_detail}` : ""}
        </p>
      )}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-6">
          <Panel title="Datos del negocio" icon={FiBriefcase} actions={isOpen && <Btn size="sm" onClick={() => setDialog("complete")}>Editar</Btn>}>
            {missing.length > 0 && isOpen && (
              <p className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-700">Faltan: {missing.map((f) => f.label.toLowerCase()).join(", ")}.</p>
            )}
            <DefList
              columns={2}
              items={[
                { label: "Cuenta", value: opp.account_id ? <Link to={`${BASE}/accounts/${opp.account_id}`} className="text-blue-600 underline underline-offset-2">{opp.account_name}</Link> : null },
                { label: "RUC de la cuenta", value: opp.account_ruc ? <span className="fam-id">{opp.account_ruc}</span> : null },
                { label: "Fuente", value: opp.source ? opportunitySource(opp.source) : null },
                { label: "Fase", value: stage?.name || opp.stage_name },
                { label: "Creada", value: date(opp.created_at) },
                { label: "Última actualización", value: date(opp.updated_at) },
              ]}
            />
            {opp.description && (
              <div className="mt-4 border-t border-slate-200 pt-4">
                <p className="mb-1 text-[13px] text-slate-600">Descripción</p>
                <p className="whitespace-pre-wrap text-sm text-slate-900">{opp.description}</p>
              </div>
            )}
          </Panel>

          <Panel title="Actividades" icon={FiCalendar} tone="bg-amber-50 text-amber-600" flush actions={<Btn variant="primary" size="sm" icon={FiPlus} onClick={() => setDialog("activity")}>Agregar</Btn>}>
            {activities === null ? <div className="p-4"><Skeleton className="h-16 w-full" /></div> : activities.length === 0 ? (
              <p className="mb-0 px-[1.25rem] py-6 text-sm text-slate-600">Aún no hay actividades en esta oportunidad. Registra la primera llamada, visita o reunión.</p>
            ) : (
              <ul className="divide-y divide-slate-200">
                {[...pending, ...done].map((a) => {
                  const d = a.scheduled_at ? daysFromToday(a.scheduled_at) : null;
                  const overdue = a.status === "scheduled" && d !== null && d < 0;
                  return (
                    <li key={a.id}>
                      <Link to={`${BASE}/activities?view=${a.status === "scheduled" ? "pendientes" : a.status === "completed" ? "completadas" : a.status === "cancelled" ? "canceladas" : "seguimiento"}&scope=team&sel=${a.id}`} className="flex items-center gap-3 px-4 py-3 transition-colors duration-100 hover:bg-slate-50 sm:px-5">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-slate-900">{a.subject}</span>
                          <span className="block text-[13px] text-slate-600">{activityType(a.activity_type)}{a.owner_name ? ` · ${a.owner_name}` : ""}</span>
                        </span>
                        <StatusBadge of={activityStatus} value={a.status} />
                        <span className={cx("fam-numeric hidden w-24 shrink-0 text-right text-[13px] sm:block", overdue ? "font-medium text-rose-700" : "text-slate-600")}>
                          {a.scheduled_at ? (a.status === "scheduled" ? relativeDay(a.scheduled_at) : date(a.completed_at || a.scheduled_at)) : "sin fecha"}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        </div>

        <div className="space-y-6">
          <Panel title="Blue Sheet del cliente" icon={FiFileText} tone="bg-indigo-50 text-indigo-600" hint={opp.account_name ? `Compartido por todas las oportunidades de ${opp.account_name}` : undefined} actions={opp.account_id ? <Btn size="sm" to={blueSheetPathFor(opp)}>{opp.blue_sheet_id ? "Abrir" : "Iniciar"}</Btn> : <Btn size="sm" onClick={() => setDialog("account-link")}>Vincular cuenta</Btn>}>
            {!opp.blue_sheet_id ? (
              <p className="text-sm text-slate-600">
                {!opp.account_id ? "El Blue Sheet es uno por cliente: vincula esta oportunidad a una cuenta para iniciarlo." : opp.requires_blue_sheet || opp.stage_requires_bs ? "Esta etapa requiere Blue Sheet y el cliente aún no lo tiene." : "El cliente aún no tiene Blue Sheet. Documenta la estrategia para medir la salud del negocio."}
              </p>
            ) : (
              <DefList
                columns={2}
                items={[
                  { label: "Estado", value: <StatusBadge of={blueSheetStatus} value={opp.blue_sheet_status} /> },
                  { label: "Salud", value: Number(opp.health_score) > 0 ? `${Math.round(Number(opp.health_score))} / 100` : "Sin calcular", numeric: true },
                  { label: "Completitud", value: opp.completeness_score != null ? `${Math.round(Number(opp.completeness_score))}%` : "—", numeric: true },
                  { label: "Scorecard", value: opp.scorecard_score != null ? `${Math.round(Number(opp.scorecard_score))}%` : "—", numeric: true },
                ]}
              />
            )}
          </Panel>

          <Panel title="Recorrido" icon={FiMap} tone="bg-emerald-50 text-emerald-600" hint="Avance del Business Case o de la compra" actions={<Btn size="sm" icon={FiPlus} onClick={() => setDialog("purchase")}>Nuevo requerimiento</Btn>}>
            <JourneyPanel opportunityId={opp.id} reloadKey={purchaseKey} />
          </Panel>

          <Panel title="Acciones abiertas" icon={FiCheckSquare} tone="bg-blue-50 text-blue-600" hint="Del Blue Sheet">
            {actionItems.length === 0 ? <p className="text-sm text-slate-600">Sin acciones abiertas.</p> : (
              <ul className="space-y-2">
                {actionItems.map((a) => {
                  const late = a.due_date && daysFromToday(a.due_date) < 0;
                  return (
                    <li key={a.id} className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="min-w-0 text-slate-900">{a.title}</span>
                      {a.due_date && <span className={cx("fam-numeric shrink-0 text-[13px]", late ? "font-medium text-rose-700" : "text-slate-600")}>{late ? `venció ${relativeDay(a.due_date)}` : relativeDay(a.due_date)}</span>}
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        </div>
      </div>

      {dialog === "won" && <WonModal opp={opp} onClose={close} onDone={(res) => { close(); reload(); showToast(res?.warning ? `Cerrada como ganada. ${res.warning}.` : "Oportunidad ganada", res?.warning ? "warning" : "success"); }} />}
      {dialog === "lost" && <LostModal opp={opp} onClose={close} onDone={() => { close(); reload(); showToast("Oportunidad cerrada como perdida", "success"); }} />}
      {dialog === "suspend" && (
        <ReasonDialog
          title="Suspender oportunidad"
          description={`“${opp.name}” saldrá del embudo activo sin contarse como perdida.`}
          label="Motivo"
          confirmLabel="Suspender"
          onClose={close}
          onConfirm={async (notes) => { await suspendOpportunity(opp.id, { notes }); close(); reload(); showToast("Oportunidad suspendida", "success"); }}
        />
      )}
      {dialog === "work-project" && <WorkProjectModal opp={opp} onClose={close} />}
      {dialog === "complete" && (
        <OpportunityFieldsModal
          title="Datos del negocio"
          initial={opp}
          accounts={accounts}
          submitLabel="Guardar"
          onClose={close}
          onSubmit={async (fields) => { await updateOpportunity(opp.id, fields); close(); reload(); showToast("Datos guardados", "success"); }}
        />
      )}
      {dialog === "account-link" && <AccountLinkModal opportunity={opp} accounts={accounts} onClose={close} onLinked={() => { close(); reload(); showToast("Cuenta vinculada", "success"); }} />}
      {dialog === "contacts" && <ContactsModal title={`Contactos · ${opp.account_name || ""}`} accountId={opp.account_id} onAddContact={() => setDialog("contact-new")} onClose={close} />}
      {dialog === "contact-new" && <ContactFormModal accountId={opp.account_id || undefined} onClose={close} onSaved={() => { close(); showToast("Contacto creado", "success"); }} />}
      {dialog === "purchase" && <PurchasePickerModal opportunity={opp} onClose={close} onCreated={() => { close(); setPurchaseKey((k) => k + 1); showToast("Requerimiento de compra creado", "success"); }} />}
      {dialog === "activity" && (
        <ActivityFormModal
          defaults={{ opportunity_id: opp.id, account_id: opp.account_id, context: opp.name }}
          onClose={close}
          onSaved={() => { close(); loadActivities(); showToast("Actividad registrada", "success"); }}
        />
      )}
    </div>
  );
}
