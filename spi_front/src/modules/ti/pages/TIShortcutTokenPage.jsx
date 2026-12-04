import React, { useCallback, useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import { FiAlertTriangle, FiCheckCircle, FiClock, FiCopy, FiKey, FiMic, FiSearch, FiSmartphone, FiXCircle, FiZap } from "react-icons/fi";
import { getUsers } from "../../../core/api/usersApi";
import {
  generateShortcutTokenForUser,
  listShortcutTokensForUser,
  revokeShortcutToken,
} from "../../../core/api/attendanceShortcutApi";
import Modal from "../../../core/ui/components/Modal";
import { EmptyIllustrated, PageHero, SectionCard } from "../../../core/ui/components/PageKit";

const formatDate = (value) => (value ? new Date(value).toLocaleString("es-EC", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");

const fieldClass =
  "w-full min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-100 disabled:opacity-60";

function Label({ children }) {
  return <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">{children}</span>;
}

const TIShortcutTokenPage = () => {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [revokingId, setRevokingId] = useState(null);
  const [tokenToRevoke, setTokenToRevoke] = useState(null);
  const [users, setUsers] = useState([]);
  const [userId, setUserId] = useState("");
  const [search, setSearch] = useState("");
  const [result, setResult] = useState(null); // { token, expires_in, forUser }
  const [tokens, setTokens] = useState([]);
  const [tokensLoading, setTokensLoading] = useState(false);
  const [tokensError, setTokensError] = useState(false);

  useEffect(() => {
    const load = async () => {
      try {
        setUsers((await getUsers()) || []);
      } catch {
        setLoadError(true);
        toast.error("No se pudo cargar la lista de usuarios");
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) => `${u.fullname || ""} ${u.email || ""} ${u.role || ""}`.toLowerCase().includes(q));
  }, [users, search]);

  const reloadTokens = useCallback(async (selected) => {
    if (!Number.isFinite(selected) || selected <= 0) {
      setTokens([]);
      return;
    }
    setTokensLoading(true);
    setTokensError(false);
    try {
      setTokens((await listShortcutTokensForUser(selected)) || []);
    } catch {
      setTokensError(true);
      toast.error("No se pudieron cargar los tokens emitidos");
    } finally {
      setTokensLoading(false);
    }
  }, []);

  useEffect(() => {
    setResult(null);
    reloadTokens(Number(userId));
  }, [userId, reloadTokens]);

  const selectedUser = useMemo(() => users.find((u) => String(u.id) === String(userId)) || null, [users, userId]);

  const onGenerate = async () => {
    const selected = Number(userId);
    if (!Number.isFinite(selected) || selected <= 0) return;
    setGenerating(true);
    setResult(null);
    try {
      const data = await generateShortcutTokenForUser(selected);
      setResult({ token: data.token, expires_in: data.expires_in, forUser: selectedUser });
      toast.success("Token generado");
      reloadTokens(selected);
    } catch (error) {
      toast.error(error?.response?.data?.message || "No se pudo generar el token");
    } finally {
      setGenerating(false);
    }
  };

  const confirmRevoke = async () => {
    if (!tokenToRevoke) return;
    setRevokingId(tokenToRevoke.id);
    try {
      await revokeShortcutToken(tokenToRevoke.id);
      toast.success("Token revocado");
      setTokenToRevoke(null);
      reloadTokens(Number(userId));
    } catch (error) {
      toast.error(error?.response?.data?.message || "No se pudo revocar el token");
    } finally {
      setRevokingId(null);
    }
  };

  const copyToken = async () => {
    if (!result?.token) return;
    try {
      await navigator.clipboard.writeText(result.token);
      toast.success("Token copiado");
    } catch {
      toast.error("No se pudo copiar. Selecciona el texto y cópialo a mano.");
    }
  };

  const activeCount = tokens.filter((t) => !t.revoked_at && new Date(t.expires_at).getTime() >= Date.now()).length;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <PageHero
        eyebrow="Tecnología · Asistencia"
        title="Token del atajo de iPhone"
        subtitle="Genera el token que un colaborador pega en su atajo (“Marcar asistencia” o “Salida operacional”) para marcar por voz con Siri, sin abrir la app. Dura 6 meses y se puede revocar cuando quieras."
        icon={FiSmartphone}
        accents={[FiMic, FiKey, FiZap]}
        chips={userId && !tokensLoading ? [{ icon: FiCheckCircle, label: `${activeCount} token${activeCount === 1 ? "" : "s"} activo${activeCount === 1 ? "" : "s"}` }] : []}
      />

      {loadError ? (
        <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          No se pudo cargar la lista de usuarios. Recarga la página para intentarlo de nuevo.
        </div>
      ) : null}

      <SectionCard index={1} icon={FiKey} tone="bg-blue-50 text-blue-600" title="1. Elige a la persona" subtitle="El token solo sirve para su propio usuario">
        <div className="space-y-4 p-5">
          {loading ? (
            <div className="space-y-2" aria-busy="true">
              <div className="h-10 animate-pulse rounded-xl bg-slate-100" />
              <div className="h-10 animate-pulse rounded-xl bg-slate-100" />
            </div>
          ) : (
            <>
              <label className="flex flex-col gap-1.5">
                <Label>Buscar</Label>
                <div className="relative">
                  <FiSearch size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" aria-hidden="true" />
                  <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Nombre, correo o rol" className={`${fieldClass} pl-9`} />
                </div>
              </label>

              <label className="flex flex-col gap-1.5">
                <Label>Usuario</Label>
                <select value={userId} onChange={(e) => setUserId(e.target.value)} className={fieldClass}>
                  <option value="">Elige un usuario</option>
                  {filteredUsers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.fullname || u.email} ({u.role})
                    </option>
                  ))}
                </select>
                {search && filteredUsers.length === 0 ? <span className="text-xs text-slate-600">Nadie coincide con “{search}”.</span> : null}
              </label>

              <button
                type="button"
                disabled={generating || !userId}
                onClick={onGenerate}
                title={!userId ? "Primero elige un usuario" : undefined}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 active:scale-[0.97] disabled:opacity-50"
              >
                <FiZap size={14} /> {generating ? "Generando…" : "Generar token nuevo"}
              </button>
            </>
          )}
        </div>
      </SectionCard>

      {result && (
        <SectionCard index={2} icon={FiCheckCircle} tone="bg-emerald-50 text-emerald-600" title="2. Copia el token" subtitle={`Válido por ${result.expires_in}`}>
          <div className="space-y-3 p-5">
            <div role="alert" className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
              <FiAlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>
                Este token es de <strong>{result.forUser?.fullname || result.forUser?.email || `usuario #${userId}`}</strong>
                {result.forUser?.email ? ` (${result.forUser.email})` : ""}. Asegúrate de pegarlo en el iPhone de esa persona antes de copiarlo.
              </span>
            </div>
            <p className="text-sm text-slate-700">
              Pégalo en el encabezado <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">Authorization: Bearer &lt;token&gt;</code> del atajo.
            </p>
            <textarea
              readOnly
              value={result.token}
              rows={4}
              aria-label="Token generado"
              className="w-full resize-none rounded-xl border border-emerald-200 bg-white p-3 font-mono text-xs text-slate-800 outline-none"
              onFocus={(e) => e.target.select()}
            />
            <button type="button" onClick={copyToken} className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 active:scale-[0.97]">
              <FiCopy size={14} /> Copiar token
            </button>
          </div>
        </SectionCard>
      )}

      {userId ? (
        <SectionCard index={3} icon={FiClock} tone="bg-sky-50 text-sky-600" title="Tokens emitidos" subtitle={selectedUser ? selectedUser.fullname || selectedUser.email : undefined}>
          {tokensError ? (
            <div role="alert" className="m-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
              No se pudieron cargar los tokens. Vuelve a elegir al usuario para reintentar.
            </div>
          ) : null}
          {tokensLoading ? (
            <div className="space-y-2 p-4" aria-busy="true">
              <div className="h-16 animate-pulse rounded-2xl bg-slate-100" />
              <div className="h-16 animate-pulse rounded-2xl bg-slate-100" />
            </div>
          ) : tokens.length === 0 && !tokensError ? (
            <EmptyIllustrated icon={FiKey} tone="sky" title="Esta persona aún no tiene tokens" description="Genera el primero con el botón de arriba." />
          ) : (
            <ul className="divide-y divide-slate-100">
              {tokens.map((t) => {
                const isRevoked = Boolean(t.revoked_at);
                const isExpired = new Date(t.expires_at).getTime() < Date.now();
                return (
                  <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-800">Emitido el {formatDate(t.issued_at)}</p>
                      <p className="text-xs text-slate-600">Vence el {formatDate(t.expires_at)}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      {isRevoked ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700">
                          <FiXCircle size={12} /> Revocado
                        </span>
                      ) : isExpired ? (
                        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">Vencido</span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                          <FiCheckCircle size={12} /> Activo
                        </span>
                      )}
                      {!isRevoked && !isExpired && (
                        <button
                          type="button"
                          disabled={revokingId === t.id}
                          onClick={() => setTokenToRevoke(t)}
                          className="rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-50 active:scale-[0.97] disabled:opacity-50"
                        >
                          Revocar
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </SectionCard>
      ) : null}

      <Modal open={Boolean(tokenToRevoke)} onClose={() => setTokenToRevoke(null)} title="Revocar token">
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-2xl border border-rose-100 bg-rose-50/60 p-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
              <FiAlertTriangle size={18} aria-hidden="true" />
            </span>
            <p className="text-sm text-slate-700">
              El atajo de iPhone de <strong className="text-slate-900">{selectedUser?.fullname || selectedUser?.email}</strong> dejará de marcar asistencia con este token. No se puede deshacer; tendrás que generar uno nuevo.
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setTokenToRevoke(null)} disabled={Boolean(revokingId)} className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 active:scale-[0.97] disabled:opacity-60">
              Cancelar
            </button>
            <button type="button" onClick={confirmRevoke} disabled={Boolean(revokingId)} className="rounded-xl border border-rose-200 bg-white px-4 py-2 text-sm font-semibold text-rose-700 transition hover:bg-rose-50 active:scale-[0.97] disabled:opacity-60">
              {revokingId ? "Revocando…" : "Revocar token"}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

export default TIShortcutTokenPage;
