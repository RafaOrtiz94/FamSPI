import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  FiAlertCircle, FiArrowLeft, FiCheck, FiCheckCircle, FiClock, FiEdit3, FiExternalLink, FiFileText, FiList,
  FiBell, FiBookOpen, FiMessageSquare, FiPenTool, FiPlus, FiRefreshCw, FiSend, FiTrash2, FiUsers, FiXCircle, FiZap,
} from "react-icons/fi";
import { EmptyIllustrated, SectionCard } from "../../core/ui/components/PageKit";
import ReasonModal from "../../core/ui/components/ReasonModal";
import { useAuth } from "../../core/auth/useAuth";
import {
  acknowledgeSgdVersion, openSgdSignedPdf, remindSgdAcknowledgements,
  approveSgdVersion, cancelSgdVersion, getSgdDocument, resolveSgdObservation, reviewSgdVersion, sgdErrorMessage, submitSgdVersion,
} from "../../core/api/sgdApi";
import SgdDocumentModal from "./SgdDocumentModal";
import { ChangeRequestsCard, CopiesCard, ExternalCard, LinksCard, RecordInfoCard, ReviewCard } from "./SgdControlPanels";
import { ACTION_TEXT, OPEN, SLA_TEXT, dueInfo, formatDate, responsibleName, statusOf } from "./sgdKit";

const STEPS = [
  { key: "borrador", label: "Elaboración" },
  { key: "revision", label: "Revisión" },
  { key: "correccion", label: "Corrección" },
  { key: "aprobacion", label: "Aprobación" },
  { key: "firmas", label: "Firmas" },
  { key: "vigente", label: "Vigente" },
];
const STEP_INDEX = Object.fromEntries(STEPS.map((s, i) => [s.key, i]));

const EVENT_LABEL = {
  created: "Inició la elaboración", submitted_review: "Envió a revisión", reviewed_ok: "Revisó sin observaciones",
  reviewed_with_observations: "Devolvió con observaciones (revisión)", submitted_approval: "Corrigió y envió a aprobación",
  approval_with_observations: "Devolvió con observaciones (aprobación)", approved: "Aprobó", sent_to_signatures: "Pasó a firmas en FamSign",
  signature_rejected: "Rechazó la firma", signed: "Firmas completas: documento vigente", imported: "Cargada desde el archivo existente", periodic_review: "Revisión periódica sin cambios", external_edition: "Nueva edición del emisor", cancelled: "Anuló la versión",
};
const STAGE_LABEL = { revision: "Revisión", aprobacion: "Aprobación", firmas: "Firma" };

const btnPrimary = "inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 active:scale-[0.97] disabled:opacity-60";
const btnSecondary = "inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60";

function StageBar({ status, round }) {
  const current = STEP_INDEX[status] ?? -1;
  const listRef = useRef(null);
  useEffect(() => {
    // En el celular la barra se desplaza: deja visible la fase en curso.
    const list = listRef.current;
    const here = list?.querySelector('[aria-current="step"]');
    if (list && here) list.scrollLeft = here.offsetLeft - list.offsetLeft - 8;
  }, [status]);
  return (
    <ol ref={listRef} className="flex gap-2 overflow-x-auto pb-1" aria-label="Fases del documento">
      {STEPS.map((s, i) => {
        const done = current > i || status === "vigente";
        const here = s.key === status;
        const skipped = s.key === "correccion" && !round && current > i;
        const cls = here ? "border-blue-300 bg-blue-50 text-blue-700" : done && !skipped ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-slate-200 bg-white text-slate-500";
        return (
          <li key={s.key} aria-current={here ? "step" : undefined} className={`flex min-h-[40px] flex-none items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold ${cls}`}>
            {done && !skipped ? <FiCheck size={13} aria-hidden="true" /> : <span className="tabular-nums">{i + 1}</span>}
            {s.label}{skipped ? " (no hizo falta)" : ""}
          </li>
        );
      })}
    </ol>
  );
}

function ObservationsEditor({ value, onChange }) {
  const set = (i, text) => onChange(value.map((v, j) => (j === i ? text : v)));
  return (
    <div className="space-y-2">
      {value.map((text, i) => (
        <div key={i} className="flex items-start gap-2">
          <textarea value={text} onChange={(e) => set(i, e.target.value)} rows={2} maxLength={2000} aria-label={`Observación ${i + 1}`}
            placeholder={`Observación ${i + 1}: qué hay que cambiar y dónde`}
            className="min-h-[40px] flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100" />
          <button type="button" onClick={() => onChange(value.filter((_, j) => j !== i))} className="rounded-xl p-2.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700" aria-label={`Quitar observación ${i + 1}`}>
            <FiTrash2 size={15} />
          </button>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...value, ""])} className={btnSecondary}><FiPlus size={15} aria-hidden="true" /> Agregar observación</button>
    </div>
  );
}

export default function SgdDocumentPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const me = Number(user?.id);
  const [doc, setDoc] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [observations, setObservations] = useState([]);
  const [notes, setNotes] = useState({});
  const [cancelOpen, setCancelOpen] = useState(false);
  const [versionOpen, setVersionOpen] = useState(false);
  const [fromRequest, setFromRequest] = useState(null);

  const load = useCallback(() => {
    setLoading(true);
    getSgdDocument(id)
      .then((d) => { setDoc(d); setError(""); })
      .catch((err) => setError(sgdErrorMessage(err, "No se pudo abrir el documento.")))
      .finally(() => setLoading(false));
  }, [id]);
  useEffect(() => { load(); setObservations([]); setNotice(""); }, [load]);

  const v = doc?.versions?.[0];
  const vigente = doc?.versions?.find((x) => x.status === "vigente");
  const role = useMemo(() => (!v ? {} : { author: v.author_id === me, reviewer: v.reviewer_id === me, approver: v.approver_id === me }), [v, me]);
  const pendingObs = (v?.observations || []).filter((o) => !o.resolved_at);

  const run = async (fn, okText) => {
    setBusy(true);
    setActionError("");
    try {
      const d = await fn();
      setDoc(d);
      setObservations([]);
      setNotice(okText);
      setTimeout(() => setNotice(""), 5000);
      return true;
    } catch (err) {
      setActionError(sgdErrorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const openPdf = async (versionId) => {
    setActionError("");
    try {
      await openSgdSignedPdf(versionId);
    } catch (err) {
      setActionError(sgdErrorMessage(err, "No se pudo abrir el PDF firmado."));
    }
  };

  if (loading && !doc) return <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">{[0, 1, 2].map((i) => <div key={i} className="h-28 animate-pulse rounded-3xl bg-slate-100" />)}</div>;
  if (error) {
    return (
      <div className="mx-auto w-full max-w-3xl">
        <EmptyIllustrated icon={FiAlertCircle} tone="rose" title="No se pudo abrir el documento" description={error}
          action={<Link to="/dashboard/sgd" className={btnSecondary}><FiArrowLeft size={15} /> Volver al SGD</Link>} />
      </div>
    );
  }
  if (!v) return null;

  const st = statusOf(v.status);
  const due = OPEN.has(v.status) && v.status !== "firmas" ? dueInfo(v.stage_due_at) : null;
  const filledObs = observations.map((o) => o.trim()).filter(Boolean);
  const canCancel = (role.author || doc.can_cancel) && ["borrador", "revision", "correccion", "aprobacion"].includes(v.status);
  const isParticipant = role.author || role.reviewer || role.approver;
  const obsByRound = (v.observations || []).reduce((acc, o) => ({ ...acc, [o.round]: [...(acc[o.round] || []), o] }), {});

  const decide = (stage) => {
    const call = stage === "revision" ? reviewSgdVersion : approveSgdVersion;
    if (filledObs.length) return run(() => call(v.id, { observations: filledObs }), `Devuelto a quien elaboró con ${filledObs.length} observación(es).`);
    return run(() => call(v.id, { observations: [] }), stage === "revision" ? "Revisado: pasa a aprobación." : "Aprobado: pasa a firmas en FamSign.");
  };

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 pb-24">
      <Link to="/dashboard/sgd" className="inline-flex min-h-[40px] w-fit items-center gap-2 text-sm font-medium text-blue-700 hover:underline"><FiArrowLeft size={15} aria-hidden="true" /> Documentos del SGD</Link>

      <div className="rounded-3xl border border-sky-100 bg-gradient-to-br from-sky-50 via-white to-indigo-50 p-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-[0.14em] text-sky-700">{doc.code} · Versión {v.version_number}</span>
          <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${st.chip}`}>{st.label}</span>
          {v.my_turn && <span className="inline-flex items-center gap-1 rounded-full bg-blue-600 px-2.5 py-0.5 text-xs font-semibold text-white"><FiZap size={12} aria-hidden="true" /> Te toca</span>}
        </div>
        <h1 className="mt-2 text-xl font-semibold text-slate-900 sm:text-2xl">{doc.title}</h1>
        {v.change_summary && <p className="mt-1 text-sm text-slate-600">{v.change_summary}</p>}
        <p className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-sky-100 bg-white px-2.5 py-1 text-xs text-slate-700"><FiUsers size={12} aria-hidden="true" /> Difusión: {doc.audience_label}</p>
        <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
          {[["Elabora", v.author_name], ["Revisa", v.reviewer_name], ["Aprueba", v.approver_name]].map(([k, val]) => (
            <div key={k} className="flex flex-col rounded-2xl border border-slate-200 bg-white px-3 py-2"><dt className="text-xs text-slate-600">{k}</dt><dd className="font-medium text-slate-800">{val || "—"}</dd></div>
          ))}
        </dl>
        <div className="mt-4"><StageBar status={v.status === "anulado" ? null : v.status} round={v.round} /></div>
      </div>

      {notice && <div role="status" className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</div>}

      {doc.my_ack?.pending && (
        <SectionCard index={1} icon={FiZap} tone="bg-blue-50 text-blue-600" title="Te toca: lee el documento y confirma" subtitle="Este documento aplica a tu área. Confirma cuando lo hayas leído y entendido.">
          <div className="flex flex-col gap-2 p-4 sm:flex-row sm:p-5">
            <button type="button" className={btnSecondary} onClick={() => openPdf(doc.current_version_id)}><FiBookOpen size={15} aria-hidden="true" /> Leer el documento (PDF)</button>
            <button type="button" className={btnPrimary} disabled={busy} onClick={() => run(() => acknowledgeSgdVersion(doc.current_version_id), "Gracias: quedó registrado que lo leíste y entendiste.")}><FiCheckCircle size={15} aria-hidden="true" /> Leí y entendí</button>
          </div>
        </SectionCard>
      )}
      {doc.my_ack && !doc.my_ack.pending && (
        <p className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700"><FiCheckCircle size={15} aria-hidden="true" /> Confirmaste la lectura de la versión vigente el {formatDate(doc.my_ack.acknowledged_at)}</p>
      )}

      <SectionCard index={1} icon={v.my_turn ? FiZap : FiClock} tone={v.my_turn ? "bg-blue-50 text-blue-600" : "bg-sky-50 text-sky-600"}
        title={v.my_turn ? `Te toca: ${ACTION_TEXT[v.status]}` : v.status === "firmas" ? "En firmas" : v.status === "vigente" ? "Documento vigente" : OPEN.has(v.status) ? `Esperando a ${responsibleName(v) || "—"}` : st.label}
        subtitle={due ? `${due.text} · plazo ${SLA_TEXT[v.status]}` : v.status === "vigente" ? `Vigente desde ${formatDate(v.effective_at)}` : undefined}>
        <div className="space-y-4 p-4 sm:p-5">
          {due?.overdue && <p className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">El plazo de esta fase venció. Calidad y el jefe del responsable ya fueron avisados.</p>}

          {v.google_doc_url && OPEN.has(v.status) && v.status !== "firmas" && (isParticipant || doc.can_cancel) && (
            <a href={v.google_doc_url} target="_blank" rel="noreferrer" className={btnSecondary}>
              <FiExternalLink size={15} aria-hidden="true" /> {role.author ? "Abrir en Google Docs para editar" : "Ver en Google Docs"}
            </a>
          )}

          {role.author && v.status === "borrador" && (
            <div className="space-y-2">
              <p className="text-sm text-slate-600">Cuando el documento esté listo, envíalo. {v.reviewer_name} tendrá 48 horas laborables para revisarlo.</p>
              <button type="button" className={btnPrimary} disabled={busy} onClick={() => run(() => submitSgdVersion(v.id), "Enviado a revisión.")}><FiSend size={15} aria-hidden="true" /> Enviar a revisión</button>
            </div>
          )}

          {((role.reviewer && v.status === "revision") || (role.approver && v.status === "aprobacion")) && (
            <div className="space-y-3">
              <p className="text-sm text-slate-600">
                Deja una observación por cada cambio. Si no hay observaciones, {v.status === "revision" ? "el documento pasa a aprobación" : "el documento pasa a firmas"}.
              </p>
              <ObservationsEditor value={observations} onChange={setObservations} />
              <div className="flex flex-col gap-2 sm:flex-row">
                {filledObs.length > 0 ? (
                  <button type="button" className={btnPrimary} disabled={busy} onClick={() => decide(v.status)}><FiMessageSquare size={15} aria-hidden="true" /> Devolver con {filledObs.length} observación{filledObs.length === 1 ? "" : "es"}</button>
                ) : (
                  <button type="button" className={btnPrimary} disabled={busy} onClick={() => decide(v.status)}>
                    {v.status === "revision" ? <><FiCheckCircle size={15} aria-hidden="true" /> Sin observaciones: pasar a aprobación</> : <><FiPenTool size={15} aria-hidden="true" /> Aprobar y enviar a firmas</>}
                  </button>
                )}
              </div>
            </div>
          )}

          {v.status === "correccion" && (
            <div className="space-y-3">
              <p className="text-sm text-slate-600" aria-live="polite">
                {pendingObs.length ? `Faltan ${pendingObs.length} de ${(v.observations || []).filter((o) => o.round === v.round).length} observaciones por atender.` : "Todas las observaciones están atendidas."}
                {" "}Al enviar, pasa a aprobación con {v.approver_name}.
              </p>
              {(obsByRound[v.round] || []).map((o) => (
                <div key={o.id} className={`rounded-2xl border p-3 ${o.resolved_at ? "border-emerald-200 bg-emerald-50/50" : "border-amber-200 bg-amber-50/50"}`}>
                  <p className="text-xs text-slate-600">{STAGE_LABEL[o.stage]} · {o.author_name || "—"}</p>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800">{o.body}</p>
                  {role.author && (
                    o.resolved_at ? (
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-emerald-700">
                        <FiCheckCircle size={13} aria-hidden="true" /> Atendida{o.resolution_note ? `: ${o.resolution_note}` : ""}
                        <button type="button" className="min-h-[40px] rounded-xl px-2 text-slate-600 underline" disabled={busy} onClick={() => run(() => resolveSgdObservation(o.id, { resolved: false }), "Observación reabierta.")}>Deshacer</button>
                      </div>
                    ) : (
                      <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                        <input value={notes[o.id] || ""} onChange={(e) => setNotes((n) => ({ ...n, [o.id]: e.target.value }))} placeholder="Qué cambiaste (opcional)" maxLength={2000}
                          className="min-h-[40px] flex-1 rounded-xl border border-slate-200 bg-white px-3 text-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100" />
                        <button type="button" className={btnSecondary} disabled={busy} onClick={() => run(() => resolveSgdObservation(o.id, { note: notes[o.id] }), "Observación atendida.")}><FiCheck size={15} aria-hidden="true" /> Marcar atendida</button>
                      </div>
                    )
                  )}
                </div>
              ))}
              {role.author && (
                <button type="button" className={btnPrimary} disabled={busy || pendingObs.length > 0} title={pendingObs.length ? "Atiende todas las observaciones primero" : undefined}
                  onClick={() => run(() => submitSgdVersion(v.id), "Enviado a aprobación.")}><FiSend size={15} aria-hidden="true" /> Enviar a aprobación</button>
              )}
            </div>
          )}

          {v.status === "firmas" && (
            <div className="space-y-2">
              <p className="text-sm text-slate-600">Aprobado {formatDate(v.approved_at)}. Firman quien elaboró, quien revisó y quien aprobó; al completarse queda vigente. Si alguien rechaza la firma, vuelve a corrección.</p>
              {isParticipant && v.signature_workflow_id && (
                <Link to={`/dashboard/signatures/workflows/${v.signature_workflow_id}`} className={btnPrimary}><FiPenTool size={15} aria-hidden="true" /> Abrir en FamSign</Link>
              )}
            </div>
          )}

          {v.status === "vigente" && (
            <div className="flex flex-col gap-2 sm:flex-row">
              <button type="button" className={btnSecondary} onClick={() => openPdf(v.id)}><FiFileText size={15} aria-hidden="true" /> Ver documento firmado</button>
              {doc.can_manage && doc.doc_type !== "externo" && <button type="button" className={btnPrimary} onClick={() => { setFromRequest(null); setVersionOpen(true); }}><FiEdit3 size={15} aria-hidden="true" /> Crear nueva versión</button>}
            </div>
          )}

          {v.status === "anulado" && vigente && doc.can_manage && (
            <button type="button" className={btnPrimary} onClick={() => setVersionOpen(true)}><FiEdit3 size={15} aria-hidden="true" /> Crear nueva versión</button>
          )}

          {actionError && <div role="alert" className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"><FiAlertCircle size={16} className="mt-0.5 flex-none" aria-hidden="true" /> {actionError}</div>}

          {canCancel && (
            <button type="button" onClick={() => setCancelOpen(true)} className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-rose-200 px-4 text-sm font-medium text-rose-700 hover:bg-rose-50">
              <FiXCircle size={15} aria-hidden="true" /> Anular esta versión
            </button>
          )}
        </div>
      </SectionCard>

      {Object.keys(obsByRound).length > 0 && (
        <SectionCard index={2} icon={FiMessageSquare} tone="bg-amber-50 text-amber-600" title="Observaciones" subtitle="Todas las rondas de esta versión">
          <div className="space-y-4 p-4 sm:p-5">
            {Object.entries(obsByRound).sort(([a], [b]) => b - a).map(([round, list]) => (
              <div key={round}>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">Ronda {round} · {STAGE_LABEL[list[0].stage]}</p>
                <ul className="mt-2 space-y-2">
                  {list.map((o) => (
                    <li key={o.id} className="rounded-2xl border border-slate-200 p-3 text-sm">
                      <p className="whitespace-pre-wrap text-slate-800">{o.body}</p>
                      <p className="mt-1 text-xs text-slate-600">{o.author_name || "—"} · {formatDate(o.created_at)}{o.resolved_at ? ` · Atendida ${formatDate(o.resolved_at)}${o.resolution_note ? `: ${o.resolution_note}` : ""}` : " · Pendiente"}</p>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      <SectionCard index={3} icon={FiList} tone="bg-indigo-50 text-indigo-600" title="Trazabilidad" subtitle="Cada fase con quién, cargo y hora del sistema. Este registro va al final del documento firmado.">
        <ol className="space-y-3 p-4 sm:p-5">
          {(v.events || []).slice().reverse().map((e) => (
            <li key={e.id} className="flex gap-3">
              <span className="mt-1.5 h-2 w-2 flex-none rounded-full bg-blue-500" aria-hidden="true" />
              <div className="text-sm">
                <p className="font-medium text-slate-800">{EVENT_LABEL[e.event_type] || "Movimiento del documento"}</p>
                <p className="text-xs text-slate-600">{e.actor_name || "Sistema"}{e.actor_cargo ? ` · ${e.actor_cargo}` : ""} · {formatDate(e.created_at)}{e.comment ? ` · ${e.comment}` : ""}</p>
              </div>
            </li>
          ))}
        </ol>
      </SectionCard>

      {doc.ack_summary && doc.ack_summary.total > 0 && (
        <SectionCard index={4} icon={FiUsers} tone="bg-emerald-50 text-emerald-600" title="Difusión y lectura"
          subtitle={`${doc.ack_summary.done} de ${doc.ack_summary.total} confirmaron «Leí y entendí» · ${doc.audience_label}`}
          actions={doc.ack_summary.pending.length > 0 && (vigente?.author_id === me || doc.can_cancel) ? (
            <button type="button" className={btnSecondary} disabled={busy} onClick={() => run(() => remindSgdAcknowledgements(doc.current_version_id), "Recordatorio enviado a quienes faltan.")}><FiBell size={15} aria-hidden="true" /> Recordar a pendientes</button>
          ) : null}>
          <div className="space-y-3 p-4 sm:p-5">
            <div className="h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuemin={0} aria-valuemax={doc.ack_summary.total} aria-valuenow={doc.ack_summary.done} aria-label="Lecturas confirmadas">
              <div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.round((doc.ack_summary.done / doc.ack_summary.total) * 100)}%` }} />
            </div>
            {doc.ack_summary.pending.length > 0 ? (
              <details className="rounded-2xl border border-slate-200 p-3 text-sm">
                <summary className="min-h-[24px] cursor-pointer font-medium text-slate-700">Faltan {doc.ack_summary.pending.length}</summary>
                <ul className="mt-2 grid gap-1 text-slate-700 sm:grid-cols-2">
                  {doc.ack_summary.pending.map((p) => <li key={p.user_id}>{p.fullname}</li>)}
                </ul>
                {doc.ack_summary.last_reminded_at && <p className="mt-2 text-xs text-slate-600">Último recordatorio: {formatDate(doc.ack_summary.last_reminded_at)}</p>}
              </details>
            ) : <p className="text-sm text-emerald-700">Todos confirmaron la lectura.</p>}
          </div>
        </SectionCard>
      )}

      <ReviewCard doc={doc} run={run} busy={busy} index={5} hasOpenVersion={OPEN.has(v.status)} />
      <ExternalCard doc={doc} run={run} busy={busy} index={5} />
      <ChangeRequestsCard doc={doc} run={run} busy={busy} index={6} hasOpenVersion={OPEN.has(v.status)}
        onAccept={(r) => { setFromRequest(r); setVersionOpen(true); }} />
      <RecordInfoCard doc={doc} run={run} busy={busy} index={6} />
      <LinksCard doc={doc} run={run} busy={busy} index={7} />
      <CopiesCard doc={doc} run={run} busy={busy} index={7} />

      <SectionCard index={8} icon={FiRefreshCw} tone="bg-sky-50 text-sky-600" title="Control de cambios" subtitle="F.CA-17 · historial de versiones del documento">
        <ul className="divide-y divide-slate-100 px-4 py-2 sm:px-5">
          {doc.versions.map((x) => (
            <li key={x.id} className="flex flex-col gap-2 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="font-medium text-slate-800">Versión {x.version_number} <span className={`ml-2 rounded-full border px-2.5 py-0.5 text-xs ${statusOf(x.status).chip}`}>{statusOf(x.status).label}</span>{x.imported && <span className="ml-2 inline-block whitespace-nowrap rounded-full border border-indigo-100 bg-indigo-50 px-2.5 py-0.5 text-xs text-indigo-700">Histórico</span>}</p>
                <p className="mt-1 text-xs text-slate-600">{x.change_summary || "—"}</p>
                <p className="text-xs text-slate-600">Elaboró {x.author_name || "—"} · Revisó {x.reviewer_name || "—"} · Aprobó {x.approver_name || "—"}{x.effective_at ? ` · vigente desde ${formatDate(x.effective_at)}` : ""}</p>
              </div>
              {(x.status === "vigente" || (x.status === "obsoleto" && doc.can_manage)) && (
                <button type="button" className={btnSecondary} onClick={() => openPdf(x.id)}><FiFileText size={15} aria-hidden="true" /> PDF</button>
              )}
            </li>
          ))}
        </ul>
      </SectionCard>

      <ReasonModal open={cancelOpen} title="Anular esta versión" description="La versión deja de avanzar y se avisa a quien revisa y aprueba. La versión vigente, si existe, sigue en uso."
        confirmLabel="Anular versión" minLength={5} destructive busy={busy} onCancel={() => setCancelOpen(false)}
        onConfirm={(reason) => { setCancelOpen(false); run(() => cancelSgdVersion(v.id, { reason }), "Versión anulada."); }} />
      <SgdDocumentModal open={versionOpen} mode="version" document={doc} changeRequest={fromRequest} onClose={() => setVersionOpen(false)} onSaved={(d) => { setVersionOpen(false); setDoc(d); setNotice("Nueva versión creada: edítala en Google Docs y envíala a revisión."); }} />
    </div>
  );
}
