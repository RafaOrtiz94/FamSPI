import React, { useCallback, useEffect, useMemo, useState } from "react";
import { FiAlertCircle, FiCheckCircle, FiClock, FiFileText, FiLink, FiRefreshCw, FiSlash, FiXCircle } from "react-icons/fi";
import { Link } from "react-router-dom";
import { ignoreErpDispatch, linkErpDispatch, listErpDispatches, resolveErpAnnulment, unlinkErpDispatch } from "../../../core/api/consumableFilesApi";
import ErpReconciliationView from "./ErpReconciliationView";
import { EmptyIllustrated } from "../../../core/ui/components/PageKit";
import ReasonModal from "../../../core/ui/components/ReasonModal";
import { useAuth } from "../../../core/auth/AuthContext";
import { fmtQty } from "./UnitEquivalence";

const STATUS = {
  pending_review: { label: "Por revisar", chip: "border-amber-200 bg-amber-50 text-amber-800" },
  auto_ready: { label: "Listo para vincular", chip: "border-emerald-200 bg-emerald-50 text-emerald-800" },
  linked: { label: "Vinculado", chip: "border-emerald-200 bg-emerald-50 text-emerald-800" },
  ignored: { label: "No corresponde a SPI", chip: "border-slate-200 bg-slate-50 text-slate-700" },
  registered_manual: { label: "Ya registrado en SPI", chip: "border-sky-200 bg-sky-50 text-sky-800" },
  no_match: { label: "Sin expediente", chip: "border-slate-200 bg-slate-50 text-slate-700" },
  annulled: { label: "Anulado en Silver", chip: "border-rose-200 bg-rose-50 text-rose-700" },
  transformation: { label: "Apertura de kit", chip: "border-indigo-200 bg-indigo-50 text-indigo-700" },
  excluded: { label: "No va a clientes", chip: "border-slate-200 bg-slate-50 text-slate-700" },
};
const FILTERS = [
  { id: "review", label: "Por revisar" },
  { id: "linked", label: "Vinculados" },
  { id: "no_match", label: "Sin expediente" },
  { id: "other", label: "Otros" },
  { id: "reconciliation", label: "Conciliación" },
];
const GROUP = { pending_review: "review", auto_ready: "review", linked: "linked", no_match: "no_match" };
// Un egreso anulado en Silver despues del despacho se revisa aunque siga vinculado.
const groupOf = (item) => (item.annul_alert ? "review" : GROUP[item.match_status] || "other");
const ACT_ROLES = new Set(["backoffice_comercial", "admin", "administrador"]);
const rolesOf = (user) => [user?.role, ...(Array.isArray(user?.roles) ? user.roles : []), ...(Array.isArray(user?.extra_roles) ? user.extra_roles : [])]
  .flatMap((r) => String(r || "").split(/[,\s]+/)).map((r) => r.toLowerCase().trim()).filter(Boolean);
const fmt = fmtQty;
const fmtDate = (v) => (v ? new Date(v).toLocaleString("es-EC", { dateStyle: "short", timeStyle: "short" }) : "—");
const fmtDay = (v) => (v ? new Date(`${String(v).slice(0, 10)}T00:00:00`).toLocaleDateString("es-EC") : "—");

/** Bandeja de egresos de Silver con el resultado del cotejo contra los pedidos (fase 1: solo consulta). */
const ErpDispatchesView = () => {
  const { user } = useAuth();
  const canAct = useMemo(() => rolesOf(user).some((r) => ACT_ROLES.has(r)), [user]);
  const [data, setData] = useState(null);
  const [filter, setFilter] = useState("review");
  const [busyId, setBusyId] = useState(null);
  const [notice, setNotice] = useState(null);
  const [reasonFor, setReasonFor] = useState(null); // { doc, kind: "ignore" | "unlink" }
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await listErpDispatches());
    } catch (e) {
      setError(e?.response?.status === 403 ? "No tienes acceso a los egresos de Silver." : "No se pudieron cargar los egresos de Silver. Intenta con Actualizar.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const run = async (doc, action, okText) => {
    setBusyId(doc.id);
    setNotice(null);
    try {
      await action();
      setNotice({ ok: true, text: okText });
      await load();
    } catch (e) {
      setNotice({ ok: false, text: e?.response?.data?.message || "No se pudo completar la acción. Intenta de nuevo." });
    } finally {
      setBusyId(null);
      setReasonFor(null);
    }
  };
  const link = (doc, c) => (c.split
    ? run(doc, () => linkErpDispatch(doc.id, c.order_ids), `${doc.number} repartido entre los pedidos ${c.order_numbers.map((n) => `#${n}`).join(" y ")}: logística ya puede despacharlos.`)
    : run(doc, () => linkErpDispatch(doc.id, c.order_id), `${doc.number} vinculado al pedido #${c.order_number ?? c.order_id}: logística ya puede despacharlo.`));

  const items = useMemo(() => data?.items || [], [data]);
  const counts = useMemo(() => {
    const c = {};
    for (const i of items) c[groupOf(i)] = (c[groupOf(i)] || 0) + 1;
    return c;
  }, [items]);
  const shown = items.filter((i) => groupOf(i) === filter);
  const sync = data?.sync;
  const stale = sync && Date.now() - new Date(sync.synced_at).getTime() > 30 * 60 * 1000;

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-2xl border border-sky-100 bg-sky-50/60 px-4 py-3 text-sm text-slate-700 sm:flex-row sm:items-center sm:justify-between">
        <p>
          Salidas de almacén de Silver desde el <strong>{fmtDay(data?.cutoff)}</strong>, cotejadas con los pedidos aprobados.
          {" "}<span className="text-slate-600">Los que cuadran sin duda con un pedido se vinculan solos; aquí quedan los que necesitan tu revisión.</span>
        </p>
        <div className="flex items-center gap-3">
          <span className={`text-xs ${stale ? "font-semibold text-amber-700" : "text-slate-600"}`}>
            {sync ? `Última sincronización: ${fmtDate(sync.synced_at)}` : "Aún sin sincronizar"}
          </span>
          <button type="button" onClick={load} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 active:scale-[0.97]">
            <FiRefreshCw size={14} className={loading ? "animate-spin" : ""} /> Actualizar
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2" role="tablist">
        {FILTERS.map((f) => (
          <button key={f.id} type="button" role="tab" aria-selected={filter === f.id} onClick={() => setFilter(f.id)}
            className={`inline-flex min-h-10 items-center gap-2 rounded-xl px-3 text-sm font-semibold ${filter === f.id ? "bg-blue-600 text-white" : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}>
            {f.label}
            {f.id !== "reconciliation" && <span className={`rounded-full px-2 text-xs tabular-nums ${filter === f.id ? "bg-white/20" : "bg-slate-100"}`}>{counts[f.id] || 0}</span>}
          </button>
        ))}
      </div>

      {error && <p className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
      {notice && (
        <p className={`rounded-2xl border px-4 py-3 text-sm ${notice.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-700"}`}>{notice.text}</p>
      )}

      {filter === "reconciliation" ? <ErpReconciliationView /> : loading && !data ? (
        <div className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="h-28 animate-pulse rounded-2xl bg-slate-100" />)}</div>
      ) : !shown.length ? (
        <EmptyIllustrated icon={FiFileText} accents={[FiCheckCircle]} tone="sky" title="No hay egresos en esta bandeja"
          description={filter === "review" ? "Cuando Silver registre una salida que no cuadre sola con un pedido, aparecerá aquí con la razón." : "Cambia de pestaña para ver los demás egresos."} />
      ) : (
        <ul className="flex flex-col gap-3">
          {shown.map((d) => {
            const st = STATUS[d.match_status] || STATUS.excluded;
            return (
              <li key={d.id} className="rounded-2xl border border-slate-200 bg-white p-4">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 text-base font-semibold text-slate-900">
                      {d.number}
                      <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${st.chip}`}>{st.label}</span>
                    </p>
                    <p className="mt-1 text-sm text-slate-600">
                      {fmtDate(d.date)} · {d.transaction_label}
                      {d.invoice_number ? ` · Factura ${d.invoice_number}` : ""}
                    </p>
                    <p className="text-sm text-slate-700">{d.client_name || "Cliente sin expediente"}{d.client_ruc ? <span className="font-mono text-xs text-slate-600"> · RUC {d.client_ruc}</span> : null}</p>
                    {d.observation && <p className="mt-1 text-xs italic text-slate-600">“{d.observation}”</p>}
                  </div>
                  {d.match_file_id && (
                    <Link to={`/dashboard/purchases/workspace/consumibles?tab=files&file=${d.match_file_id}`}
                      className="inline-flex min-h-10 shrink-0 items-center gap-2 self-start rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-blue-700 hover:bg-slate-50">
                      <FiLink size={14} /> {d.match_file_name || "Expediente"}{d.linked_orders?.length > 1
                        ? ` · pedidos ${d.linked_orders.map((o) => `#${o.number ?? o.id}`).join(" y ")}`
                        : d.match_order_number ? ` · pedido #${d.match_order_number}` : ""}
                    </Link>
                  )}
                </div>
                {d.match_reasons?.length > 0 && (
                  <ul className="mt-3 flex flex-wrap gap-2">
                    {d.match_reasons.map((r) => {
                      const warn = /Excedente|no esta en|sin enlace|Varios|no tiene|sin cliente|despues del egreso|se reparte|No se pudo/i.test(r);
                      return (
                        <li key={r} className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs ${warn ? "border-amber-200 bg-amber-50 text-amber-800" : "border-sky-100 bg-white text-slate-700"}`}>
                          {warn ? <FiAlertCircle size={12} aria-hidden="true" /> : <FiCheckCircle size={12} aria-hidden="true" />} {r}
                        </li>
                      );
                    })}
                  </ul>
                )}
                {d.annul_alert && (
                  <div className="mt-3 flex flex-col gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 sm:flex-row sm:items-center sm:justify-between">
                    <span className="flex items-center gap-2"><FiAlertCircle size={14} aria-hidden="true" /> Se anuló en Silver después de que logística lo despachó: acuerden devolución o nuevo egreso.</span>
                    {canAct && (
                      <button type="button" disabled={busyId === d.id} onClick={() => setReasonFor({ doc: d, kind: "resolve" })}
                        className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-xl border border-rose-200 bg-white px-3 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50">
                        <FiCheckCircle size={14} /> Marcar resuelto
                      </button>
                    )}
                  </div>
                )}
                {d.annul_resolution && <p className="mt-2 text-xs text-slate-600">Anulación resuelta: {d.annul_resolution}</p>}
                {d.match_status === "linked" && (
                  <p className="mt-2 text-xs text-slate-600">
                    {d.linked_auto ? "Vinculado automáticamente" : `Vinculado por ${d.linked_by_name || "backoffice"}`}{d.linked_at ? ` el ${fmtDate(d.linked_at)}` : ""}.
                    {!d.can_unlink && " Logística ya lo despachó."}
                  </p>
                )}
                {d.match_status === "ignored" && d.ignored_reason && (
                  <p className="mt-2 text-xs text-slate-600">No corresponde a SPI: {d.ignored_reason}{d.ignored_by_name ? ` (${d.ignored_by_name})` : ""}.</p>
                )}
                {canAct && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {["pending_review", "auto_ready"].includes(d.match_status) && (d.match_candidates || []).filter((c) => c.complete).map((c) => (
                      <button key={c.split ? `split-${c.order_ids.join("-")}` : c.order_id} type="button" disabled={busyId === d.id}
                        onClick={() => (c.split ? setReasonFor({ doc: d, kind: "split", candidate: c }) : link(d, c))}
                        className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-blue-600 px-3 text-sm font-semibold text-white hover:bg-blue-700 active:scale-[0.97] disabled:opacity-50">
                        <FiLink size={14} />
                        {c.split
                          ? `Repartir entre los pedidos ${c.order_numbers.map((n) => `#${n}`).join(" y ")}`
                          : `Vincular al pedido #${c.order_number ?? c.order_id}${c.approved_after ? " (aprobado después)" : ""}`}
                        {c.file_name ? ` · ${c.file_name}` : ""}
                      </button>
                    ))}
                    {["pending_review", "auto_ready", "no_match"].includes(d.match_status) && (
                      <button type="button" disabled={busyId === d.id} onClick={() => setReasonFor({ doc: d, kind: "ignore" })}
                        className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
                        <FiSlash size={14} /> No corresponde a SPI
                      </button>
                    )}
                    {d.can_unlink && (
                      <button type="button" disabled={busyId === d.id} onClick={() => setReasonFor({ doc: d, kind: "unlink" })}
                        className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-rose-200 bg-white px-3 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50">
                        <FiXCircle size={14} /> Desvincular
                      </button>
                    )}
                  </div>
                )}
                {canAct && d.match_status === "pending_review" && !(d.match_candidates || []).some((c) => c.complete) && d.match_file_id && (
                  <p className="mt-2 text-xs text-slate-600">Ningún pedido cuadra completo: corrige el pedido en el expediente (excedente o producto faltante) y el cotejo lo volverá a intentar en la próxima sincronización.</p>
                )}
                {d.lines?.length > 0 && (
                  <div className="mt-3 overflow-x-auto rounded-xl border border-slate-100">
                    <table className="w-full min-w-[520px] text-sm">
                      <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                        <tr><th className="px-3 py-2 text-left">Código</th><th className="px-3 py-2 text-left">Producto</th><th className="px-3 py-2 text-right">Cantidad</th><th className="px-3 py-2 text-left">Lote</th><th className="px-3 py-2 text-left">Vence</th></tr>
                      </thead>
                      <tbody>
                        {d.lines.map((l, idx) => (
                          <tr key={`${l.product_code}-${l.lot}-${idx}`} className="border-t border-slate-100">
                            <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">{l.product_code}</td>
                            <td className="px-3 py-2">{l.name || <span className="text-amber-700">Sin enlace al catálogo</span>}</td>
                            <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{fmt(l.quantity)} {l.unit || ""}{l.base_units != null && l.base_units !== l.quantity ? <span className="block text-xs text-slate-600">= {fmt(l.base_units)} u</span> : null}</td>
                            <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">{l.lot || "—"}</td>
                            <td className="whitespace-nowrap px-3 py-2">{fmtDay(l.expires_at)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <ReasonModal
        open={Boolean(reasonFor)}
        title={{ unlink: `Desvincular ${reasonFor?.doc?.number}`, resolve: `Resolver la anulación de ${reasonFor?.doc?.number}`,
          split: `Repartir ${reasonFor?.doc?.number} entre pedidos` }[reasonFor?.kind]
          || `${reasonFor?.doc?.number || ""}: no corresponde a SPI`}
        description={{
          unlink: "Se borra el egreso registrado en SPI y lo pendiente vuelve al pedido. Este egreso ya no se vinculará solo: tendrás que vincularlo a mano.",
          resolve: "Describe qué se hizo con el material ya despachado (devolución, nuevo egreso en Silver, nota de crédito).",
          split: `Se registra un egreso en SPI por cada pedido (${(reasonFor?.candidate?.order_numbers || []).map((n) => `#${n}`).join(" y ")}) con lo que le toca a cada uno, del pedido más antiguo al más nuevo. Lo que quede pendiente sigue en su pedido.`,
        }[reasonFor?.kind] || "El egreso deja de aparecer por revisar. Úsalo para salidas que no son de un expediente de consumibles (equipos, repuestos, préstamos)."}
        confirmLabel={{ unlink: "Desvincular", resolve: "Marcar resuelto", split: "Repartir" }[reasonFor?.kind] || "Marcar"}
        destructive={reasonFor?.kind === "unlink"}
        minLength={{ resolve: 10, split: 0 }[reasonFor?.kind] ?? 5}
        busy={Boolean(busyId)}
        onCancel={() => setReasonFor(null)}
        onConfirm={(reason) => {
          const { doc, kind } = reasonFor;
          if (kind === "split") return link(doc, reasonFor.candidate);
          if (kind === "resolve") return run(doc, () => resolveErpAnnulment(doc.id, reason), `Anulación de ${doc.number} marcada como resuelta.`);
          return kind === "unlink"
            ? run(doc, () => unlinkErpDispatch(doc.id, reason), `${doc.number} desvinculado: lo pendiente volvió al pedido.`)
            : run(doc, () => ignoreErpDispatch(doc.id, reason), `${doc.number} marcado como que no corresponde a SPI.`);
        }}
      />
      {!loading && items.length > 0 && <p className="flex items-center gap-1 text-xs text-slate-600"><FiClock size={12} aria-hidden="true" /> El cotejo se repite en cada sincronización (cada 5 minutos).</p>}
    </section>
  );
};

export default ErpDispatchesView;
