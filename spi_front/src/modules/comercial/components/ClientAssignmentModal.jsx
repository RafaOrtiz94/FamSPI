import React, { useEffect, useMemo, useState } from "react";
import { FiAlertCircle, FiCheck, FiClock, FiSearch, FiUserCheck, FiUserMinus, FiUsers } from "react-icons/fi";
import Modal from "../../../core/ui/components/Modal";
import { assignClient } from "../../../core/api/clientsApi";

/*
 * Asignación de un cliente (skill diseno-ui-spi + modulo-clientes). Solo lo abre quien el backend deja
 * asignar (jefe_operaciones, backoffice_comercial). El backend SUMA asesores: "reemplazar" = asignar al
 * nuevo y retirar a los actuales.
 */

const PASSIVE = new Set(["inactivo", "desvinculado", "pasivo", "retirado"]);

const initials = (name = "") =>
  String(name).trim().split(/\s+/).slice(0, 2).map((p) => p[0] || "").join("").toUpperCase() || "?";

const shortDate = (v) => {
  const d = v ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString("es-EC", { day: "2-digit", month: "short", year: "numeric" }) : "";
};

export const advisorStatus = (a = {}) => {
  if (a.is_active_user === false || PASSIVE.has(String(a.employment_status || "").toLowerCase()))
    return { label: "Desvinculado", tone: "bg-rose-50 text-rose-700" };
  if (a.has_active_vacaciones) return { label: "De vacaciones", tone: "bg-amber-50 text-amber-700" };
  if (a.has_active_permiso) return { label: "De permiso", tone: "bg-amber-50 text-amber-700" };
  return null;
};

const typeLabel = (a = {}) => {
  if (a.is_temporary) return { label: a.ends_at ? `Temporal hasta ${shortDate(a.ends_at)}` : "Temporal", tone: "bg-amber-50 text-amber-700" };
  if (a.assignment_type === "owner") return { label: "Lo registró", tone: "bg-sky-50 text-sky-700" };
  return { label: "Asignado", tone: "bg-emerald-50 text-emerald-700" };
};

/** Chips compactos de "a quién está asignado" para las tarjetas. */
export function AssignedAdvisors({ details = [], showAlerts = false }) {
  if (!details.length) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
        <FiAlertCircle size={11} /> Sin asesor asignado
      </span>
    );
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {details.map((a) => {
        const name = a.assigned_to_name || a.assigned_to_email;
        const status = showAlerts ? advisorStatus(a) : null;
        return (
          <span
            key={a.assigned_to_email}
            title={a.assigned_to_email}
            className={`inline-flex max-w-full items-center gap-1.5 rounded-full border py-0.5 pl-0.5 pr-2 text-[11px] font-medium ${status ? "border-rose-200 bg-rose-50 text-rose-700" : "border-slate-200 bg-white text-slate-700"}`}
          >
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sky-100 text-[9px] font-bold text-sky-700">{initials(name)}</span>
            <span className="truncate">{name}</span>
            {a.is_temporary && <FiClock size={11} className="shrink-0 text-amber-600" title={`Temporal hasta ${shortDate(a.ends_at)}`} />}
            {status && <span className="shrink-0 font-semibold">· {status.label}</span>}
          </span>
        );
      })}
    </div>
  );
}

const errorText = (error, fallback) =>
  error?.response?.data?.message || error?.response?.data?.error || error?.message || fallback;

export default function ClientAssignmentModal({ client, advisors = [], advisorLoad = {}, advisorFlags = {}, onClose, onChanged }) {
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState("");
  const [mode, setMode] = useState("replace"); // replace | add
  const [temporary, setTemporary] = useState(false);
  const [endsAt, setEndsAt] = useState("");
  const [reason, setReason] = useState("");
  const [confirmRemove, setConfirmRemove] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setSearch(""); setSelected(""); setMode("replace"); setTemporary(false);
    setEndsAt(""); setReason(""); setConfirmRemove(""); setError("");
  }, [client?.id]);

  const current = useMemo(() => {
    const raw = client?.assignment_details;
    const list = Array.isArray(raw) ? raw : (() => { try { return JSON.parse(raw || "[]"); } catch { return []; } })();
    return list.filter((a) => a?.assigned_to_email);
  }, [client]);
  const currentEmails = useMemo(() => new Set(current.map((a) => String(a.assigned_to_email).toLowerCase())), [current]);

  const options = useMemo(() => {
    const q = search.trim().toLowerCase();
    return advisors
      .filter((u) => u?.email)
      .filter((u) => !q || `${u.fullname || ""} ${u.name || ""} ${u.email}`.toLowerCase().includes(q))
      .sort((a, b) => String(a.fullname || a.name || a.email).localeCompare(String(b.fullname || b.name || b.email)));
  }, [advisors, search]);

  if (!client) return null;

  const clientName = client.commercial_name || client.nombre || `Cliente #${client.id}`;
  const selectedUser = advisors.find((u) => String(u.email).toLowerCase() === selected);
  const selectedName = selectedUser ? selectedUser.fullname || selectedUser.name || selectedUser.email : "";
  // Temporal = cubrir a alguien: se suma, nunca reemplaza al titular.
  const effectiveMode = temporary || !current.length ? "add" : mode;
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);

  const done = (msg) => { onChanged?.(msg); };

  const handleRemove = async (email) => {
    setBusy(true); setError("");
    try {
      await assignClient(client.id, { assignee_email: email, unassign: true, reason: "Retirado por Backoffice comercial" });
      setConfirmRemove("");
      done("Asesor retirado del cliente");
    } catch (e) {
      setError(errorText(e, "No se pudo retirar al asesor."));
    } finally {
      setBusy(false);
    }
  };

  const handleAssign = async () => {
    if (!selected) { setError("Elige el asesor que atenderá al cliente."); return; }
    if (temporary && !endsAt) { setError("Indica hasta qué fecha dura la asignación temporal."); return; }
    setBusy(true); setError("");
    try {
      await assignClient(client.id, {
        assignee_email: selected,
        temporary,
        ends_at: temporary ? endsAt : undefined,
        reason: reason.trim() || undefined,
      });
      if (effectiveMode === "replace") {
        for (const a of current) {
          const email = String(a.assigned_to_email).toLowerCase();
          if (email === selected) continue;
          // eslint-disable-next-line no-await-in-loop
          await assignClient(client.id, { assignee_email: email, unassign: true, reason: reason.trim() || `Reemplazado por ${selectedName}` });
        }
      }
      done(effectiveMode === "replace" ? `Cliente reasignado a ${selectedName}` : temporary ? `${selectedName} cubre al cliente hasta ${shortDate(endsAt)}` : `${selectedName} se sumó al cliente`);
    } catch (e) {
      setError(errorText(e, "No se pudo asignar el cliente."));
    } finally {
      setBusy(false);
    }
  };

  const seg = (active) =>
    `flex-1 rounded-xl border px-3 py-2 text-left text-xs transition-colors ${active ? "border-blue-300 bg-blue-50 text-blue-800" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`;

  return (
    <Modal isOpen onClose={onClose} disableClose={busy} title="Asignación del cliente" maxWidth="max-w-2xl">
      <div className="space-y-5">
        <div className="flex items-center gap-3 rounded-2xl border border-sky-100 bg-gradient-to-br from-sky-50 via-white to-indigo-50 p-4">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-sky-700"><FiUsers size={19} /></span>
          <div className="min-w-0">
            <p className="truncate text-base font-semibold text-slate-900">{clientName}</p>
            <p className="text-xs text-slate-500">{client.ruc_cedula || client.identificador || "Sin RUC"} · {current.length ? `${current.length} asesor${current.length > 1 ? "es" : ""} a cargo` : "sin asesor"}</p>
          </div>
        </div>

        <section>
          <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-sky-700">Quién lo atiende hoy</h4>
          {!current.length ? (
            <p className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
              Nadie tiene este cliente: no aparece en la cartera ni en la ruta de ningún asesor. Asígnalo abajo.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200">
              {current.map((a) => {
                const email = String(a.assigned_to_email).toLowerCase();
                const name = a.assigned_to_name || email;
                const t = typeLabel(a);
                const s = advisorStatus(a);
                return (
                  <li key={email} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sky-100 text-xs font-bold text-sky-700">{initials(name)}</span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-800">{name}</p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1">
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${t.tone}`}>{t.label}</span>
                          {s && <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${s.tone}`}>{s.label}</span>}
                          <span className="truncate text-[11px] text-slate-500">{email}</span>
                        </div>
                      </div>
                    </div>
                    {confirmRemove === email ? (
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="text-xs text-slate-600">¿Retirarlo?</span>
                        <button type="button" disabled={busy} onClick={() => handleRemove(email)} className="rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60">Sí, retirar</button>
                        <button type="button" disabled={busy} onClick={() => setConfirmRemove("")} className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">No</button>
                      </div>
                    ) : (
                      <button type="button" disabled={busy} onClick={() => setConfirmRemove(email)} className="inline-flex shrink-0 items-center gap-1 self-start rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 sm:self-center">
                        <FiUserMinus size={13} /> Retirar
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="space-y-3">
          <h4 className="text-[11px] font-semibold uppercase tracking-[0.18em] text-sky-700">{current.length ? "Cambiar o sumar asesor" : "Asignar asesor"}</h4>
          <div className="relative">
            <FiSearch className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar asesor por nombre o correo..."
              className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-sm text-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-sky-100"
            />
          </div>
          <div className="max-h-56 overflow-y-auto rounded-2xl border border-slate-200">
            {!options.length ? (
              <p className="px-4 py-6 text-center text-sm text-slate-500">{advisors.length ? "Ningún asesor coincide con la búsqueda." : "No hay asesores comerciales disponibles."}</p>
            ) : options.map((u) => {
              const email = String(u.email).toLowerCase();
              const name = u.fullname || u.name || u.email;
              const already = currentEmails.has(email);
              const flag = advisorFlags[email];
              const blocked = already || Boolean(flag);
              const isSel = selected === email;
              const load = advisorLoad[email] || 0;
              return (
                <button
                  key={email}
                  type="button"
                  disabled={blocked}
                  title={flag ? `${flag.label}: no se le pueden asignar clientes ahora` : undefined}
                  onClick={() => setSelected(email)}
                  className={`flex w-full items-center gap-3 border-b border-slate-100 px-4 py-2.5 text-left last:border-b-0 ${isSel ? "bg-blue-50" : blocked ? "cursor-not-allowed bg-slate-50 opacity-60" : "hover:bg-slate-50"}`}
                >
                  <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${isSel ? "bg-blue-600 text-white" : "bg-sky-100 text-sky-700"}`}>
                    {isSel ? <FiCheck size={14} /> : initials(name)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-slate-800">{name}</span>
                    <span className="block truncate text-[11px] text-slate-500">{email}</span>
                  </span>
                  <span className="shrink-0 text-[11px] font-semibold text-slate-500">{already ? "Ya lo atiende" : flag ? <span className={`rounded-full px-2 py-0.5 ${flag.tone}`}>{flag.label}</span> : `${load} cliente${load === 1 ? "" : "s"}`}</span>
                </button>
              );
            })}
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <button type="button" className={seg(!temporary)} onClick={() => setTemporary(false)}>
              <span className="block font-semibold">Permanente</span>
              <span className="block text-[11px] opacity-80">Pasa a ser su cartera.</span>
            </button>
            <button type="button" className={seg(temporary)} onClick={() => setTemporary(true)}>
              <span className="block font-semibold">Temporal</span>
              <span className="block text-[11px] opacity-80">Cubre un permiso o vacaciones; el titular se queda.</span>
            </button>
          </div>
          {temporary && (
            <label className="block text-xs font-semibold text-slate-700">
              Hasta qué fecha
              <input type="date" min={tomorrow} value={endsAt} onChange={(e) => setEndsAt(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-normal text-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-sky-100 sm:w-56" />
            </label>
          )}
          {!temporary && current.length > 0 && (
            <div className="grid gap-2 sm:grid-cols-2">
              <button type="button" className={seg(mode === "replace")} onClick={() => setMode("replace")}>
                <span className="block font-semibold">Reemplazar</span>
                <span className="block text-[11px] opacity-80">El nuevo asesor queda solo con el cliente.</span>
              </button>
              <button type="button" className={seg(mode === "add")} onClick={() => setMode("add")}>
                <span className="block font-semibold">Sumar</span>
                <span className="block text-[11px] opacity-80">Lo atienden ambos.</span>
              </button>
            </div>
          )}
          <label className="block text-xs font-semibold text-slate-700">
            Motivo <span className="font-normal text-slate-500">(opcional, queda en el historial)</span>
            <input type="text" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="Ej.: cambio de zona, vacaciones de Ana" className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-normal text-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-sky-100" />
          </label>
        </section>

        {error && <p className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}

        <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end">
          <button type="button" disabled={busy} onClick={onClose} className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">Cerrar</button>
          <button type="button" disabled={busy || !selected} onClick={handleAssign} className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50">
            <FiUserCheck size={15} />
            {busy ? "Guardando…" : !selected ? "Elige un asesor" : effectiveMode === "replace" ? `Reasignar a ${selectedName}` : temporary ? `Cubrir con ${selectedName}` : `Asignar a ${selectedName}`}
          </button>
        </div>
      </div>
    </Modal>
  );
}
