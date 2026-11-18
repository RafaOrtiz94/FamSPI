// Campañas de email: lista por vistas (borradores, enviadas, plantillas) con búsqueda, editor con
// plantillas, variables, audiencia por filtros o búsqueda y vista previa por destinatario, envío con
// prueba obligatoria y lotes, y la lista de bajas. Usa el kit del módulo (ui/kit.jsx).
import { useMemo, useState } from "react";
import { FiCopy, FiEdit2, FiEye, FiMoreHorizontal, FiPlus, FiSend, FiSlash, FiTrash2 } from "react-icons/fi";
import {
  createEmailCampaign, deleteEmailCampaign, duplicateEmailCampaign, fetchCampaignAudience, fetchCampaignSuppressions,
  fetchEmailCampaignById, fetchEmailCampaigns, retryEmailCampaignFailed, sendEmailCampaignBatch, sendEmailCampaignTest,
  updateEmailCampaign,
} from "../../../core/api/crmFamApi";
import { useAuth } from "../../../core/auth/AuthContext";
import Modal from "../../../core/ui/components/Modal";
import { useUI } from "../../../core/ui/UIContext";
import { ConfirmDialog } from "../ui/dialogs";
import {
  Badge, Btn, cx, DataTable, EmptyState, ErrorNote, Field, Menu, PageHeader, SearchInput, SelectInput, SkeletonRows,
  StatStrip, Tabs, TextArea, TextInput,
} from "../ui/kit";
import { date, errorMessage } from "../ui/format";
import { listOf, useAdvisors, useLoad } from "../ui/useLoad";
import { useUrlSearch, useUrlState } from "../ui/useUrlState";

const ROLES = ["jefe_comercial", "gerencia", "gerencia_general", "gerente_general", "director", "gerente", "jefe_ti", "jefe_de_ti", "admin", "administrador"];
const MAX_RECIPIENTS = 500;
const EMPTY = { campaign_name: "", subject: "", preheader: "", body_content: "", is_template: false, recipients: [] };
const VARIABLES = [{ token: "{{nombre_cliente}}", label: "Nombre" }, { token: "{{laboratorio}}", label: "Laboratorio" }];

const STATUS = {
  draft: { label: "Borrador", tone: "neutral" },
  sending: { label: "Enviando", tone: "warning" },
  sent: { label: "Enviada", tone: "success" },
};
const DELIVERY = {
  pending: { label: "Pendiente", tone: "neutral" },
  sent: { label: "Enviado", tone: "success" },
  failed: { label: "Fallido", tone: "danger" },
  skipped: { label: "Omitido (baja)", tone: "warning" },
};
const CLASSIFICATIONS = [["oro", "Oro"], ["plata", "Plata"], ["bronce", "Bronce"], ["normal", "Normal"]];
const ACCOUNT_TYPES = [["empresa", "Empresa"], ["persona_natural", "Persona natural"], ["gobierno", "Gobierno"], ["ong", "ONG"]];

const pct = (part, total) => (total ? `${Math.round((part / total) * 100)}%` : "—");
const keyOf = (r) => `${r.source_type}:${r.source_id}`;
const fill = (text, r) => String(text || "")
  .replaceAll("{{nombre_cliente}}", r?.recipient_name || "Cliente")
  .replaceAll("{{laboratorio}}", r?.laboratory_name || "Laboratorio");

const toForm = (c) => (c ? {
  campaign_name: c.campaign_name || "",
  subject: c.subject || "",
  preheader: c.preheader || "",
  body_content: c.body_content || "",
  is_template: Boolean(c.is_template),
  recipients: (c.recipients || []).map((r) => ({
    source_type: r.contact_id ? "contact" : "account",
    source_id: r.contact_id || r.account_id,
    laboratory_name: r.laboratory_name,
    recipient_name: r.recipient_name,
    recipient_email: r.recipient_email,
    delivery_status: r.delivery_status,
    error_message: r.error_message,
    open_count: r.open_count,
    click_count: r.click_count,
  })),
} : EMPTY);

// ─── Audiencia: filtros + búsqueda, con candidatos que se agregan uno a uno o todos ───────────────
function AudiencePicker({ taken, room, onAdd }) {
  const advisors = useAdvisors(true);
  const [filters, setFilters] = useState({ q: "", city: "", classification: "", account_type: "", owner_user_id: "" });
  const [state, setState] = useState({ loading: false, rows: null, error: "" });
  const set = (name) => (e) => setFilters((f) => ({ ...f, [name]: e.target.value }));

  const search = async (e) => {
    e?.preventDefault();
    setState({ loading: true, rows: null, error: "" });
    try {
      const params = Object.fromEntries(Object.entries(filters).filter(([, v]) => v));
      setState({ loading: false, rows: listOf(await fetchCampaignAudience(params)), error: "" });
    } catch (err) { setState({ loading: false, rows: null, error: errorMessage(err, "No se pudo buscar la audiencia.") }); }
  };
  const fresh = (state.rows || []).filter((r) => !taken.has(String(r.recipient_email).toLowerCase()));

  return (
    <div className="rounded-xl border border-fam-border bg-fam-subtle p-4">
      {/* No es <form>: va dentro del formulario del editor y los formularios no se pueden anidar. */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" onKeyDown={(e) => { if (e.key === "Enter" && e.target.tagName === "INPUT") search(e); }}>
        <Field label="Buscar">{(p) => <TextInput {...p} value={filters.q} onChange={set("q")} placeholder="Cliente, contacto o correo" />}</Field>
        <Field label="Ciudad">{(p) => <TextInput {...p} value={filters.city} onChange={set("city")} />}</Field>
        <Field label="Vendedor">
          {(p) => <SelectInput {...p} value={filters.owner_user_id} onChange={set("owner_user_id")}><option value="">Todos</option>{advisors.map((a) => <option key={a.id} value={a.id}>{a.fullname}</option>)}</SelectInput>}
        </Field>
        <Field label="Clasificación">
          {(p) => <SelectInput {...p} value={filters.classification} onChange={set("classification")}><option value="">Cualquiera</option>{CLASSIFICATIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</SelectInput>}
        </Field>
        <Field label="Tipo de cliente">
          {(p) => <SelectInput {...p} value={filters.account_type} onChange={set("account_type")}><option value="">Cualquiera</option>{ACCOUNT_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</SelectInput>}
        </Field>
        <div className="flex items-end"><Btn variant="primary" loading={state.loading} className="w-full" onClick={search}>{state.loading ? "Buscando…" : "Buscar"}</Btn></div>
      </div>
      <ErrorNote message={state.error} className="mt-3" />
      {state.rows && (
        <div className="mt-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-fam-text">
              {fresh.length ? `${fresh.length} con correo, sin baja y aún no agregados` : "No hay coincidencias nuevas."}
              {state.rows.length >= 500 && <span className="text-fam-muted"> · se muestran los primeros 500, afina los filtros</span>}
            </p>
            <div className="flex gap-2">
              {fresh.length > 0 && <Btn size="sm" variant="primary" icon={FiPlus} disabled={room <= 0} onClick={() => { onAdd(fresh.slice(0, room)); setState((s) => ({ ...s, rows: null })); }}>Agregar {Math.min(fresh.length, room)}</Btn>}
              <Btn size="sm" onClick={() => setState((s) => ({ ...s, rows: null }))}>Cerrar</Btn>
            </div>
          </div>
          {fresh.length > 0 && (
            <ul className="max-h-56 divide-y divide-fam-border overflow-auto rounded-lg border border-fam-border bg-fam-surface">
              {fresh.map((r) => (
                <li key={keyOf(r)} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span className="min-w-0 text-sm">
                    <span className="block truncate font-medium text-fam-text">{r.recipient_name}</span>
                    <span className="block truncate text-xs text-fam-muted">{r.recipient_email} · {r.laboratory_name}{r.city ? ` · ${r.city}` : ""}</span>
                  </span>
                  <Btn size="sm" disabled={room <= 0} onClick={() => onAdd([r])}>Agregar</Btn>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {room <= 0 && <p className="mt-3 text-xs text-fam-warning">Llegaste al máximo de {MAX_RECIPIENTS} destinatarios por campaña.</p>}
    </div>
  );
}

// ─── Editor (borrador) / detalle (enviada) ───────────────────────────────────
function Editor({ campaign, templates, onClose, onSaved, onRetry }) {
  const readOnly = Boolean(campaign?.id) && campaign.status !== "draft";
  const initial = useMemo(() => toForm(campaign), [campaign]);
  const [form, setForm] = useState(initial);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [previewKey, setPreviewKey] = useState("");
  const [listQuery, setListQuery] = useState("");
  const [listStatus, setListStatus] = useState("");
  const [askClose, setAskClose] = useState(false);

  const dirty = !readOnly && JSON.stringify(form) !== JSON.stringify(initial);
  const taken = useMemo(() => new Set(form.recipients.map((r) => String(r.recipient_email).toLowerCase())), [form.recipients]);
  const set = (name) => (e) => setForm((f) => ({ ...f, [name]: e.target.value }));
  const previewRecipient = form.recipients.find((r) => keyOf(r) === previewKey) || form.recipients[0];

  const insertVariable = (token) => {
    const el = document.getElementById("campaign-body");
    const start = el?.selectionStart ?? form.body_content.length;
    const end = el?.selectionEnd ?? start;
    const next = form.body_content.slice(0, start) + token + form.body_content.slice(end);
    setForm((f) => ({ ...f, body_content: next }));
    requestAnimationFrame(() => { if (el) { el.focus(); el.setSelectionRange(start + token.length, start + token.length); } });
  };

  const applyTemplate = async (id) => {
    if (!id) return;
    try {
      const t = await fetchEmailCampaignById(id);
      setForm((f) => ({ ...f, subject: t.subject || "", preheader: t.preheader || "", body_content: t.body_content || "", campaign_name: f.campaign_name || `${t.campaign_name} — ${date(new Date())}` }));
    } catch (err) { setError(errorMessage(err, "No se pudo cargar la plantilla.")); }
  };

  const save = async (e) => {
    e.preventDefault();
    if (!form.campaign_name.trim() || !form.subject.trim() || !form.body_content.trim()) { setError("Completa nombre, asunto y contenido."); return; }
    if (!form.recipients.length) { setError("Agrega al menos un destinatario."); return; }
    if (form.recipients.some((r) => !String(r.laboratory_name || "").trim())) { setError("Cada destinatario necesita el laboratorio que representa."); return; }
    setSaving(true); setError("");
    try {
      const payload = { ...form, recipients: form.recipients.map(({ source_type, source_id, laboratory_name }) => ({ source_type, source_id, laboratory_name: laboratory_name.trim() })) };
      const saved = await (campaign?.id ? updateEmailCampaign(campaign.id, payload) : createEmailCampaign(payload));
      onSaved(saved);
    } catch (err) { setError(errorMessage(err, "No se pudo guardar el borrador.")); }
    finally { setSaving(false); }
  };

  const close = () => (dirty ? setAskClose(true) : onClose());
  const shown = form.recipients.filter((r) => {
    if (listStatus === "opened" ? !(r.open_count > 0) : listStatus && r.delivery_status !== listStatus) return false;
    if (!listQuery) return true;
    const q = listQuery.toLowerCase();
    return [r.recipient_name, r.recipient_email, r.laboratory_name].some((v) => String(v || "").toLowerCase().includes(q));
  });
  const total = campaign?.recipient_count || 0;

  return (
    <Modal open title={!campaign?.id ? "Nueva campaña" : readOnly ? campaign.campaign_name : "Editar borrador"} onClose={close} maxWidth="max-w-6xl" disableClose={saving}>
      <form onSubmit={save} noValidate>
        {campaign?.id && (
          <div className="mb-4 flex flex-wrap items-center gap-2 text-[13px] text-fam-muted">
            <Badge tone={(STATUS[campaign.status] || STATUS.draft).tone}>{(STATUS[campaign.status] || STATUS.draft).label}</Badge>
            {campaign.is_template && <Badge tone="info">Plantilla</Badge>}
            {campaign.sent_at && <span>Enviada el {date(campaign.sent_at)}</span>}
            {campaign.created_by_name && <span>Creada por {campaign.created_by_name}</span>}
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0 space-y-5">
            <ErrorNote message={error} />

            {readOnly && (
              <StatStrip
                items={[
                  { label: "Enviados", value: campaign.sent_count, hint: `de ${total}` },
                  { label: "Fallidos", value: campaign.failed_count, hint: campaign.skipped_count ? `${campaign.skipped_count} omitidos por baja` : undefined },
                  { label: "Aperturas", value: campaign.opened_count, hint: pct(campaign.opened_count, campaign.sent_count) },
                  { label: "Clics", value: campaign.clicked_count, hint: pct(campaign.clicked_count, campaign.sent_count) },
                ]}
              />
            )}

            {!campaign?.id && templates.length > 0 && (
              <Field label="Empezar desde una plantilla" optional hint="Copia asunto y contenido; la audiencia la eliges tú.">
                {(p) => <SelectInput {...p} defaultValue="" onChange={(e) => applyTemplate(e.target.value)}><option value="">En blanco</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.campaign_name}</option>)}</SelectInput>}
              </Field>
            )}

            <section className="grid gap-4">
              <Field label="Nombre interno" hint={readOnly ? undefined : "Solo lo ve el equipo."}>{(p) => <TextInput {...p} disabled={readOnly} value={form.campaign_name} onChange={set("campaign_name")} maxLength={160} placeholder="Descuentos noviembre — clientes oro" />}</Field>
              <Field label="Asunto" hint={readOnly ? undefined : `${form.subject.length}/200 · lo más importante en las primeras 50 letras`}>{(p) => <TextInput {...p} disabled={readOnly} value={form.subject} onChange={set("subject")} maxLength={200} placeholder="Novedades para {{laboratorio}}" />}</Field>
              <Field label="Preencabezado" optional hint={readOnly ? undefined : "Texto corto que el correo muestra junto al asunto."}>{(p) => <TextInput {...p} disabled={readOnly} value={form.preheader} onChange={set("preheader")} maxLength={240} />}</Field>
              <div>
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[13px] font-medium text-fam-text">Contenido</span>
                  {!readOnly && (
                    <span className="flex flex-wrap items-center gap-1.5 text-xs text-fam-muted">
                      Insertar:
                      {VARIABLES.map((v) => <Btn key={v.token} size="sm" variant="ghost" onClick={() => insertVariable(v.token)}>{v.label}</Btn>)}
                    </span>
                  )}
                </div>
                <TextArea id="campaign-body" aria-label="Contenido" disabled={readOnly} value={form.body_content} onChange={set("body_content")} maxLength={20000} rows={10} placeholder="Hola {{nombre_cliente}}, tenemos novedades para {{laboratorio}}." />
                {!readOnly && <p className="mt-1 text-xs text-fam-muted">Los enlaces (https://…) se convierten en enlaces medidos. Cada correo lleva su enlace de baja.</p>}
              </div>
              {!readOnly && (
                <label className="flex items-center gap-2 text-sm text-fam-text">
                  <input type="checkbox" checked={form.is_template} onChange={(e) => setForm((f) => ({ ...f, is_template: e.target.checked }))} />
                  Guardar también como plantilla reutilizable
                </label>
              )}
            </section>

            <section className="border-t border-fam-border pt-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-fam-text">Audiencia <span className="fam-numeric font-normal text-fam-muted">{form.recipients.length}</span></h3>
                {!readOnly && form.recipients.length > 0 && <Btn size="sm" variant="ghost" onClick={() => setForm((f) => ({ ...f, recipients: [] }))}>Quitar todos</Btn>}
              </div>

              {!readOnly && (
                <AudiencePicker
                  taken={taken}
                  room={MAX_RECIPIENTS - form.recipients.length}
                  onAdd={(rows) => setForm((f) => ({ ...f, recipients: [...f.recipients, ...rows.filter((r) => !taken.has(String(r.recipient_email).toLowerCase()))] }))}
                />
              )}

              {form.recipients.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <SearchInput value={listQuery} onChange={setListQuery} placeholder="Filtrar destinatarios" label="Filtrar destinatarios" className="min-w-[200px] flex-1" />
                  {readOnly && (
                    <SelectInput aria-label="Estado de entrega" value={listStatus} onChange={(e) => setListStatus(e.target.value)}>
                      <option value="">Todos los estados</option>
                      {Object.entries(DELIVERY).map(([v, d]) => <option key={v} value={v}>{d.label}</option>)}
                      <option value="opened">Abrieron</option>
                    </SelectInput>
                  )}
                </div>
              )}

              <ul className="mt-3 max-h-72 divide-y divide-fam-border overflow-auto rounded-lg border border-fam-border">
                {shown.length ? shown.map((r) => (
                  <li key={keyOf(r)} className="flex flex-wrap items-center gap-3 px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-fam-text">{r.recipient_name} <span className="font-normal text-fam-muted">· {r.recipient_email}</span></p>
                      {readOnly ? (
                        <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-fam-muted">
                          {r.laboratory_name}
                          {r.delivery_status && <Badge tone={(DELIVERY[r.delivery_status] || {}).tone}>{(DELIVERY[r.delivery_status] || {}).label || r.delivery_status}</Badge>}
                          {r.open_count > 0 && <span>abrió {r.open_count}×</span>}
                          {r.click_count > 0 && <span>· {r.click_count} clic(s)</span>}
                          {r.error_message && <span className="text-fam-danger">· {r.error_message}</span>}
                        </p>
                      ) : (
                        <TextInput
                          aria-label={`Laboratorio de ${r.recipient_name}`}
                          value={r.laboratory_name || ""}
                          maxLength={200}
                          placeholder="Laboratorio que representa"
                          className="mt-1 !min-h-0 py-1 text-xs"
                          onChange={(e) => setForm((f) => ({ ...f, recipients: f.recipients.map((x) => (keyOf(x) === keyOf(r) ? { ...x, laboratory_name: e.target.value } : x)) }))}
                        />
                      )}
                    </div>
                    <Btn size="sm" variant="ghost" onClick={() => setPreviewKey(keyOf(r))} aria-label={`Vista previa para ${r.recipient_name}`}>Ver</Btn>
                    {!readOnly && <Btn size="sm" variant="ghost" className="text-fam-danger" onClick={() => setForm((f) => ({ ...f, recipients: f.recipients.filter((x) => keyOf(x) !== keyOf(r)) }))}>Quitar</Btn>}
                  </li>
                )) : <li className="p-5 text-center text-sm text-fam-muted">{form.recipients.length ? "Ningún destinatario coincide con el filtro." : "Aún no hay destinatarios. Búscalos arriba."}</li>}
              </ul>

              {readOnly && campaign.failed_count > 0 && (
                <Btn className="mt-3" icon={FiSend} onClick={() => onRetry(campaign)}>Reintentar {campaign.failed_count} fallido(s)</Btn>
              )}
            </section>
          </div>

          <aside className="h-fit rounded-xl border border-fam-border bg-fam-subtle p-4 lg:sticky lg:top-0">
            <p className="text-[13px] font-semibold text-fam-text">Vista previa</p>
            <p className="mt-0.5 truncate text-xs text-fam-muted">{previewRecipient ? `Como la verá ${previewRecipient.recipient_name}` : "Con datos de ejemplo"}</p>
            <div className="mt-3 rounded-lg border border-fam-border bg-fam-surface p-4">
              <p className="text-xs text-fam-muted">Asunto</p>
              <p className="mt-1 break-words font-semibold text-fam-text">{fill(form.subject, previewRecipient) || "Asunto de la campaña"}</p>
              {form.preheader && <p className="mt-2 text-sm text-fam-muted">{fill(form.preheader, previewRecipient)}</p>}
              <div className="my-4 border-t border-fam-border" />
              <p className="whitespace-pre-wrap break-words text-sm leading-6 text-fam-text">{fill(form.body_content, previewRecipient) || "El contenido personalizado aparecerá aquí."}</p>
              <div className="mt-4 border-t border-fam-border pt-3 text-xs text-fam-muted">Famproject Cia. Ltda. · Darme de baja</div>
            </div>
            <p className="mt-3 text-xs leading-5 text-fam-muted">Antes del envío real se exige una prueba a tu correo.</p>
          </aside>
        </div>

        {!readOnly && (
          <footer className="sticky -bottom-5 z-10 -mx-4 mt-6 sm:-mx-6 flex flex-wrap items-center justify-end gap-2 border-t border-fam-border bg-fam-surface px-6 py-4">
            {dirty && <span className="mr-auto text-xs text-fam-muted">Cambios sin guardar</span>}
            <Btn onClick={close} disabled={saving}>Cancelar</Btn>
            <Btn type="submit" variant="primary" loading={saving}>{saving ? "Guardando…" : "Guardar borrador"}</Btn>
          </footer>
        )}
      </form>
      {askClose && (
        <ConfirmDialog
          title="Descartar cambios"
          description="Tienes cambios sin guardar en esta campaña. Si cierras se perderán."
          confirmLabel="Descartar"
          danger
          onClose={() => setAskClose(false)}
          onConfirm={async () => { setAskClose(false); onClose(); }}
        />
      )}
    </Modal>
  );
}

// ─── Envío: prueba → confirmación → lotes con progreso ───────────────────────
function SendModal({ campaign, onClose, onDone }) {
  const total = campaign.recipient_count;
  const resuming = campaign.status === "sending";
  const [tested, setTested] = useState(Boolean(campaign.test_sent_at));
  const [testMsg, setTestMsg] = useState("");
  const [busy, setBusy] = useState("");
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState("");
  const [confirmed, setConfirmed] = useState(false);

  const sendTest = async () => {
    setBusy("test"); setError("");
    try {
      const r = await sendEmailCampaignTest(campaign.id);
      setTested(true);
      setTestMsg(`Prueba enviada a ${r.sent_to}. Revisa cómo se ve y que el enlace de baja funcione.`);
    } catch (err) { setError(errorMessage(err, "No se pudo enviar la prueba.")); }
    finally { setBusy(""); }
  };

  const runSend = async () => {
    setBusy("send"); setError("");
    try {
      let body = resuming ? {} : { confirm: true, expected_recipients: total };
      for (;;) {
        // Cada llamada envía un lote corto; se repite hasta no quedar pendientes.
        const res = await sendEmailCampaignBatch(campaign.id, body);
        body = {};
        setProgress(res);
        if (res.status === "sent" || res.pending === 0) break;
      }
    } catch (err) { setError(errorMessage(err, "El envío se interrumpió. Puedes continuarlo más tarde desde la lista.")); }
    finally { setBusy(""); }
  };

  const finished = progress?.status === "sent" || progress?.pending === 0;
  const done = progress ? progress.sent + progress.failed + progress.skipped : 0;

  return (
    <Modal open title={resuming ? "Continuar envío" : "Enviar campaña"} onClose={finished ? onDone : onClose} maxWidth="max-w-lg" disableClose={Boolean(busy)}>
      <p className="text-sm text-fam-muted">{campaign.campaign_name} · <span className="fam-numeric">{total}</span> destinatario(s)</p>
      <ErrorNote message={error} className="mt-4" />

      {!resuming && !finished && (
        <ol className="mt-5 space-y-4 text-sm text-fam-text">
          <li>
            <p className="font-medium">1. Envíate una prueba</p>
            <Btn size="sm" className="mt-2" loading={busy === "test"} disabled={Boolean(busy)} onClick={sendTest}>{tested ? "Enviar otra prueba" : "Enviar prueba"}</Btn>
            {testMsg && <p className="mt-2 text-xs text-fam-success">{testMsg}</p>}
            {!testMsg && tested && <p className="mt-2 text-xs text-fam-success">Ya se envió una prueba de esta versión.</p>}
          </li>
          <li className={tested ? "" : "opacity-50"}>
            <p className="font-medium">2. Confirma el envío real</p>
            <label className="mt-2 flex items-start gap-2 text-xs text-fam-muted">
              <input type="checkbox" disabled={!tested || Boolean(busy)} checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5" />
              Confirmo el envío a {total} destinatario(s), clientes con relación comercial con Famproject. No se puede deshacer.
            </label>
          </li>
        </ol>
      )}

      {progress && (
        <div className="mt-5">
          <div className="h-2 overflow-hidden rounded-full bg-fam-subtle" role="progressbar" aria-valuenow={done} aria-valuemin={0} aria-valuemax={total} aria-label="Progreso del envío">
            <div className="h-full bg-fam-action transition-[width] duration-200" style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
          </div>
          <p className="fam-numeric mt-2 text-sm text-fam-text">
            {finished ? "Envío terminado. " : "Enviando… "}Enviados {progress.sent} · fallidos {progress.failed} · omitidos {progress.skipped} · pendientes {progress.pending}
          </p>
        </div>
      )}

      <div className="mt-6 flex justify-end gap-2">
        <Btn onClick={finished ? onDone : onClose} disabled={Boolean(busy)}>{finished ? "Listo" : "Cerrar"}</Btn>
        {!finished && (
          <Btn variant="primary" icon={FiSend} loading={busy === "send"} disabled={Boolean(busy) || (!resuming && (!tested || !confirmed))} onClick={runSend}>
            {busy === "send" ? "Enviando…" : resuming ? "Continuar" : `Enviar a ${total}`}
          </Btn>
        )}
      </div>
    </Modal>
  );
}

// ─── Bajas ───────────────────────────────────────────────────────────────────
function SuppressionsModal({ onClose }) {
  const { loading, data, error, reload } = useLoad(() => fetchCampaignSuppressions({ limit: 500 }), [], { fallback: "No se pudieron cargar las bajas." });
  const [q, setQ] = useState("");
  const rows = listOf(data).filter((r) => !q || r.email_lower.includes(q.toLowerCase()));
  return (
    <Modal open title="Bajas de campañas" onClose={onClose} maxWidth="max-w-2xl">
      <p className="mb-4 text-sm text-fam-muted">Estos correos pidieron no recibir más campañas. Se excluyen solos de la audiencia y del envío.</p>
      <SearchInput value={q} onChange={setQ} placeholder="Buscar correo" label="Buscar correo" className="mb-3" />
      <ErrorNote message={error} onRetry={reload} className="mb-3" />
      {loading && !data ? <SkeletonRows rows={4} /> : rows.length === 0 ? (
        <EmptyState title={q ? "Sin coincidencias" : "Nadie se ha dado de baja"} />
      ) : (
        <DataTable
          rowKey="email_lower"
          rows={rows}
          columns={[
            { key: "email_lower", header: "Correo" },
            { key: "created_at", header: "Fecha", render: (r) => date(r.created_at) },
            { key: "reason", header: "Origen", hideBelow: "sm", render: (r) => r.reason || "—" },
          ]}
        />
      )}
    </Modal>
  );
}

// ─── Página ──────────────────────────────────────────────────────────────────
const VIEWS = [
  { value: "", label: "Todas", countKey: "total" },
  { value: "drafts", label: "Borradores", countKey: "drafts" },
  { value: "sent", label: "Enviadas", countKey: "sent" },
  { value: "templates", label: "Plantillas", countKey: "templates" },
];

export default function CrmCampaignsPage() {
  const { user } = useAuth();
  const { showToast } = useUI();
  const permitted = String(user?.role || "").split(",").map((role) => role.trim().toLowerCase()).some((role) => ROLES.includes(role));
  const [url, setUrl] = useUrlState({ vista: "", q: "" });
  const [search, setSearch] = useUrlSearch(url.q, (q) => setUrl({ q }));
  const list = useLoad(
    () => (permitted ? fetchEmailCampaigns({ limit: 100, view: url.vista || undefined, q: url.q || undefined }) : Promise.resolve(null)),
    [permitted, url.vista, url.q],
    { fallback: "No se pudieron cargar las campañas." },
  );
  const templates = useLoad(() => (permitted ? fetchEmailCampaigns({ limit: 100, view: "templates" }) : Promise.resolve(null)), [permitted]);
  const [editor, setEditor] = useState(null);
  const [sending, setSending] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [showSuppressions, setShowSuppressions] = useState(false);

  const campaigns = listOf(list.data);
  const counts = list.data?.counts || {};
  const reloadAll = () => { list.reload(); templates.reload(); };

  const open = async (campaign) => {
    if (!campaign) { setEditor({}); return; }
    try { setEditor(await fetchEmailCampaignById(campaign.id)); }
    catch (err) { showToast(errorMessage(err, "No se pudo abrir la campaña."), "error"); }
  };
  const duplicate = async (campaign) => {
    try {
      const copy = await duplicateEmailCampaign(campaign.id);
      showToast(campaign.is_template ? "Campaña creada desde la plantilla" : "Campaña duplicada", "success");
      reloadAll();
      if (copy?.id) open(copy);
    } catch (err) { showToast(errorMessage(err, "No se pudo duplicar la campaña."), "error"); }
  };
  const retry = async (campaign) => {
    try {
      await retryEmailCampaignFailed(campaign.id);
      setEditor(null);
      setSending({ ...campaign, status: "sending" });
    } catch (err) { showToast(errorMessage(err, "No se pudo reintentar."), "error"); }
  };

  if (!permitted) {
    return <EmptyState title="Sin acceso a campañas" hint="Las campañas de email las gestionan jefatura comercial y gerencia." />;
  }

  const columns = [
    {
      key: "campaign_name",
      header: "Campaña",
      render: (c) => (
        <div className="min-w-0 py-1">
          <button type="button" onClick={() => open(c)} className="text-left font-medium text-fam-action underline-offset-2 hover:underline">{c.campaign_name}</button>
          {c.is_template && <Badge tone="info" className="ml-2">Plantilla</Badge>}
          <p className="mt-0.5 max-w-md truncate text-xs text-fam-muted">{c.subject}</p>
        </div>
      ),
    },
    { key: "status", header: "Estado", render: (c) => <Badge tone={(STATUS[c.status] || STATUS.draft).tone}>{(STATUS[c.status] || STATUS.draft).label}</Badge> },
    { key: "recipient_count", header: "Audiencia", align: "right", hideBelow: "sm", render: (c) => c.recipient_count },
    {
      key: "results",
      header: "Resultados",
      hideBelow: "md",
      render: (c) => (c.status === "draft" ? <span className="text-fam-muted">—</span> : (
        <span className="text-xs">
          <span className="text-fam-success">{c.sent_count} enviados</span>
          {c.failed_count > 0 && <span className="text-fam-danger"> · {c.failed_count} fallidos</span>}
          <span className="block text-fam-muted">Aperturas {pct(c.opened_count, c.sent_count)} · clics {pct(c.clicked_count, c.sent_count)}</span>
        </span>
      )),
    },
    { key: "updated_at", header: "Actualizada", hideBelow: "lg", render: (c) => <span className="text-xs text-fam-muted">{date(c.sent_at || c.updated_at)}{c.created_by_name ? ` · ${c.created_by_name}` : ""}</span> },
    {
      key: "actions",
      header: <span className="sr-only">Acciones</span>,
      align: "right",
      render: (c) => (
        <div className="flex items-center justify-end gap-1.5">
          {c.status !== "sent" && !c.is_template && (
            <Btn size="sm" variant={c.status === "sending" ? "primary" : "secondary"} icon={FiSend} onClick={() => setSending(c)}>{c.status === "sending" ? "Continuar" : "Enviar"}</Btn>
          )}
          <Menu
            label={`Más acciones de ${c.campaign_name}`}
            icon={FiMoreHorizontal}
            iconOnly
            size="sm"
            items={[
              { label: c.status === "draft" ? "Editar" : "Ver detalle", icon: c.status === "draft" ? FiEdit2 : FiEye, onSelect: () => open(c) },
              { label: c.is_template ? "Usar plantilla" : "Duplicar", icon: FiCopy, onSelect: () => duplicate(c) },
              { label: "Eliminar", icon: FiTrash2, danger: true, onSelect: () => setRemoving(c) },
            ]}
          />
        </div>
      ),
    },
  ];

  return (
    <div className="flex min-w-0 flex-col">
      <PageHeader
        title="Campañas"
        count={list.loading && !list.data ? undefined : list.data?.total}
        context="Correos a clientes y contactos registrados, con prueba previa, baja y métricas."
        actions={(
          <>
            <Btn icon={FiSlash} onClick={() => setShowSuppressions(true)}>Bajas</Btn>
            <Btn variant="primary" icon={FiPlus} onClick={() => open(null)}>Nueva campaña</Btn>
          </>
        )}
      >
        <div className="flex flex-wrap items-end justify-between gap-3">
          <Tabs label="Vistas de campañas" tabs={VIEWS.map((v) => ({ value: v.value, label: v.label, count: counts[v.countKey] }))} value={url.vista} onChange={(v) => setUrl({ vista: v }, { replace: false })} />
          <SearchInput value={search} onChange={setSearch} placeholder="Buscar por nombre o asunto" label="Buscar campañas" className="w-full sm:w-72" />
        </div>
      </PageHeader>

      <ErrorNote message={list.error} onRetry={list.reload} className="mb-4" />

      <section className="min-w-0 max-w-full overflow-hidden rounded-xl border border-fam-border bg-fam-surface">
        {list.loading && !list.data ? <SkeletonRows rows={4} /> : campaigns.length === 0 ? (
          url.q || url.vista ? (
            <EmptyState title="Ninguna campaña coincide" hint="Prueba con otra vista o búsqueda." action={<Btn onClick={() => setUrl({ q: "", vista: "" })}>Ver todas</Btn>} />
          ) : (
            <EmptyState
              title="Aún no hay campañas"
              hint="Crea la primera, elige la audiencia entre tus clientes y contactos y envíate una prueba antes del envío real."
              action={<Btn variant="primary" icon={FiPlus} onClick={() => open(null)}>Nueva campaña</Btn>}
            />
          )
        ) : (
          <div className={cx(list.loading && "opacity-60 transition-opacity")}>
            <DataTable rows={campaigns} columns={columns} caption="Campañas de email" />
          </div>
        )}
      </section>

      {editor && (
        <Editor
          campaign={editor.id ? editor : null}
          templates={listOf(templates.data)}
          onClose={() => setEditor(null)}
          onSaved={(saved) => {
            setEditor(null);
            reloadAll();
            showToast(saved?.status && saved.status !== "draft" ? "Campaña guardada" : "Borrador guardado. Cuando esté listo, usa Enviar.", "success");
          }}
          onRetry={retry}
        />
      )}
      {removing && (
        <ConfirmDialog
          title="Eliminar campaña"
          description={`“${removing.campaign_name}” dejará de aparecer en la lista.${removing.status === "sent" ? " Los correos ya enviados no se pueden retirar." : ""}`}
          confirmLabel="Eliminar"
          danger
          onClose={() => setRemoving(null)}
          onConfirm={async () => { await deleteEmailCampaign(removing.id); setRemoving(null); reloadAll(); showToast("Campaña eliminada", "success"); }}
        />
      )}
      {sending && <SendModal campaign={sending} onClose={() => { setSending(null); reloadAll(); }} onDone={() => { setSending(null); reloadAll(); }} />}
      {showSuppressions && <SuppressionsModal onClose={() => setShowSuppressions(false)} />}
    </div>
  );
}
