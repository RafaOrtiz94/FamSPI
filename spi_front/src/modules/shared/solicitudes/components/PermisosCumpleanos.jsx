import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  FiAlertTriangle, FiCalendar, FiCheckCircle, FiClock, FiFileText, FiGift, FiPrinter, FiRefreshCw, FiSearch, FiUpload, FiUsers, FiXCircle,
} from "react-icons/fi";
import { EmptyIllustrated, KpiTile, SectionCard } from "../../../../core/ui/components/PageKit";
import { useConfirmDialog } from "../../../../core/ui/components/ReasonModal";
import { useAuth } from "../../../../core/auth/AuthContext";
import {
  canjearCumpleanos, cancelarCumpleanosUsuario, cancelarMiCumpleanos, getCumpleanosEquipo, getCumpleanosUsuario,
  getMiCumpleanos, regenerarQrCumpleanos, subirEvidenciaCumpleanos,
} from "../../../../core/api/permisosApi";
import CumpleanosTarjetaModal from "./CumpleanosTarjetaModal";
import { CUMPLE_ESTADOS, fmtCumple } from "./cumpleanosLabels";

// Mismos roles que el guard del backend (permisos/cumpleanos.service.js · ADMIN_ROLES).
const ADMIN_ROLES = new Set([
  "talento_humano", "jefe_talento_humano", "jefe_de_talento_humano", "analista_talento_humano",
  "asistente_talento_humano", "auxiliar_talento_humano", "rh", "rrhh",
  "gerencia", "gerencia_general", "admin", "administrador",
]);
const norm = (v) => String(v || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
const errMsg = (e, fb) => e?.response?.data?.message || fb;
const todayEc = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Guayaquil" });

const btnPrimary = "inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700 active:scale-[0.97] disabled:opacity-50 sm:min-h-[36px]";
const btnSecondary = "inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 sm:min-h-[36px]";
const btnDanger = "inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-rose-200 bg-white px-4 text-sm font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50 sm:min-h-[36px]";

const Badge = ({ status }) => {
  const m = CUMPLE_ESTADOS[status] || { label: "Sin estado", cls: "bg-slate-100 text-slate-600 border-slate-200" };
  return <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-medium ${m.cls}`}>{m.label}</span>;
};

const Paso = ({ n, done, title, children }) => (
  <div className={`rounded-2xl border p-4 ${done ? "border-emerald-200 bg-emerald-50/40" : "border-slate-200 bg-white"}`}>
    <div className="mb-3 flex items-center gap-2">
      <span className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold ${done ? "bg-emerald-600 text-white" : "bg-blue-600 text-white"}`}>
        {done ? <FiCheckCircle size={14} aria-hidden="true" /> : n}
      </span>
      <h4 className="text-sm font-semibold text-slate-900">{title}</h4>
    </div>
    {children}
  </div>
);

// ── Vista del colaborador ───────────────────────────────────────────────────
const MiCumpleanos = ({ run, busy, confirm, onTarjeta }) => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [files, setFiles] = useState([]);
  const [fecha, setFecha] = useState("");

  const cargar = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      setData((await getMiCumpleanos()).data);
    } catch (e) {
      setLoadError(errMsg(e, "No pudimos cargar tu día libre por cumpleaños. Intenta con Actualizar."));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  const subir = async () => {
    if (!files.length) return;
    if (await run(() => subirEvidenciaCumpleanos(files), "Coordinación subida. Ya puedes elegir tu día.", cargar)) setFiles([]);
  };

  const canjear = async () => {
    if (!fecha) return;
    const ok = await confirm({
      title: "Registrar mi día libre",
      description: `Tu día libre por cumpleaños quedará el ${fmtCumple(fecha)}. Se registra como permiso aprobado, se agenda en tu calendario y se avisa al equipo.`,
      confirmLabel: "Registrar día",
    });
    if (ok && (await run(() => canjearCumpleanos(fecha), "Listo: tu día libre quedó registrado.", cargar))) setFecha("");
  };

  const cancelar = async () => {
    const ok = await confirm({
      title: "Cancelar mi día libre",
      description: "Se anula el permiso y el evento del calendario. Podrás elegir otro día dentro de la vigencia.",
      confirmLabel: "Cancelar día",
      destructive: true,
    });
    if (ok) await run(cancelarMiCumpleanos, "Día cancelado. Puedes elegir otra fecha.", cargar);
  };

  if (loading) return <div className="h-48 animate-pulse rounded-3xl bg-slate-100" aria-busy="true" />;

  const status = data?.status;
  const minFecha = data?.cycle_start && data.cycle_start > todayEc() ? data.cycle_start : todayEc();
  const evidencias = data?.coordination_evidence_urls || [];

  return (
    <SectionCard
      icon={FiGift}
      tone="bg-blue-50 text-blue-600"
      title="Mi día libre por cumpleaños"
      subtitle="Un día libre al año. Coordínalo con tu jefe, sube la evidencia y elige la fecha."
      index={0}
      actions={
        <div className="flex flex-wrap gap-2">
          {data?.qr_url && <button type="button" className={btnSecondary} onClick={() => onTarjeta(data)}><FiPrinter size={14} aria-hidden="true" />Mi tarjeta</button>}
          <button type="button" className={btnSecondary} onClick={cargar}><FiRefreshCw size={14} aria-hidden="true" />Actualizar</button>
        </div>
      }
    >
      <div className="space-y-4 p-4 sm:p-5">
        {loadError && <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{loadError}</div>}

        {status === "sin_fecha_nacimiento" ? (
          <EmptyIllustrated icon={FiAlertTriangle} tone="amber" title="Falta tu fecha de nacimiento" description="Talento Humano debe registrarla en tu ficha. En cuanto esté, el beneficio se habilita solo." />
        ) : data ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Badge status={status} />
              <span className="rounded-full border border-sky-100 bg-white px-3 py-1 text-xs text-slate-600">Vigencia: {fmtCumple(data.cycle_start)} al {fmtCumple(data.cycle_end)}</span>
            </div>

            {status === "redeemed" ? (
              <div className="flex flex-col gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-semibold text-emerald-800">Tu día libre es el {fmtCumple(data.redeem_date)}</p>
                  <p className="text-xs text-emerald-700">Quedó como permiso aprobado en Mis solicitudes y en tu calendario.</p>
                </div>
                {data.can_cancel && <button type="button" className={btnDanger} disabled={busy} onClick={cancelar}><FiXCircle size={14} aria-hidden="true" />Cancelar día</button>}
              </div>
            ) : status === "expired" ? (
              <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                La vigencia terminó sin usar el día. El próximo beneficio se habilita en tu cumpleaños ({fmtCumple(data.next_birthday)}).
              </div>
            ) : (
              <div className="grid gap-3 lg:grid-cols-2">
                <Paso n={1} done={evidencias.length > 0} title="Sube la coordinación con tu jefe">
                  <p className="mb-3 text-xs text-slate-600">Captura del correo o chat donde tu jefe está de acuerdo con la fecha (imagen o PDF, máx. 8 MB).</p>
                  <input
                    type="file"
                    multiple
                    accept="image/*,.pdf"
                    onChange={(e) => setFiles(Array.from(e.target.files || []))}
                    className="block w-full text-sm text-slate-700 file:mr-3 file:min-h-[40px] file:rounded-xl file:border-0 file:bg-sky-50 file:px-3 file:text-sm file:font-medium file:text-sky-700"
                  />
                  <button type="button" className={`${btnPrimary} mt-3`} disabled={busy || !files.length} onClick={subir}>
                    <FiUpload size={14} aria-hidden="true" />{busy ? "Subiendo…" : "Subir coordinación"}
                  </button>
                  {evidencias.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {evidencias.map((url, i) => (
                        <a key={url} href={url} target="_blank" rel="noreferrer" className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 sm:min-h-[32px]">
                          <FiFileText size={12} aria-hidden="true" />Evidencia {i + 1}
                        </a>
                      ))}
                    </div>
                  )}
                </Paso>
                <Paso n={2} done={false} title="Elige tu día libre">
                  <p className="mb-3 text-xs text-slate-600">Un día laborable dentro de la vigencia, sin otro permiso o vacación ese día.</p>
                  <input
                    type="date"
                    value={fecha}
                    min={minFecha}
                    max={data.cycle_end || undefined}
                    disabled={!data.can_redeem}
                    onChange={(e) => setFecha(e.target.value)}
                    className="min-h-[40px] w-full rounded-xl border border-slate-200 px-3 text-sm disabled:bg-slate-50 disabled:text-slate-400"
                  />
                  <button
                    type="button"
                    className={`${btnPrimary} mt-3 w-full sm:w-auto`}
                    disabled={busy || !fecha || !data.can_redeem}
                    title={!data.can_redeem ? "Primero sube la coordinación con tu jefe" : undefined}
                    onClick={canjear}
                  >
                    <FiCalendar size={14} aria-hidden="true" />Registrar mi día libre
                  </button>
                  {!data.can_redeem && <p className="mt-2 text-xs text-slate-600">Se habilita cuando subas la coordinación.</p>}
                </Paso>
              </div>
            )}
          </>
        ) : null}
      </div>
    </SectionCard>
  );
};

// ── Vista de Talento Humano ─────────────────────────────────────────────────
const FILTROS = {
  por_usar: { label: "Por usar", icon: FiClock, tone: "bg-blue-50 text-blue-600", match: (s) => s === "qr_generated" || s === "evidence_uploaded" },
  redeemed: { label: "Registrados", icon: FiCheckCircle, tone: "bg-emerald-50 text-emerald-600", match: (s) => s === "redeemed" },
  sin_fecha_nacimiento: { label: "Sin fecha de nacimiento", icon: FiAlertTriangle, tone: "bg-amber-50 text-amber-600", match: (s) => s === "sin_fecha_nacimiento" },
  expired: { label: "Vencidos", icon: FiXCircle, tone: "bg-rose-50 text-rose-600", match: (s) => s === "expired" },
};

const EquipoCumpleanos = ({ run, busy, confirm, onTarjeta }) => {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [filtro, setFiltro] = useState("por_usar");
  const [q, setQ] = useState("");

  const cargar = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      setRows((await getCumpleanosEquipo()).data || []);
    } catch (e) {
      setLoadError(errMsg(e, "No pudimos cargar el estado del equipo. Intenta con Actualizar."));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  const counts = useMemo(
    () => Object.fromEntries(Object.entries(FILTROS).map(([k, f]) => [k, rows.filter((r) => f.match(r.status)).length])),
    [rows]
  );
  const visibles = useMemo(() => {
    const term = q.trim().toLowerCase();
    return rows.filter((r) => FILTROS[filtro].match(r.status) && (!term || `${r.user_fullname} ${r.user_email}`.toLowerCase().includes(term)));
  }, [rows, filtro, q]);

  const verTarjeta = async (r) => {
    // El beneficio se crea al consultarlo, así la tarjeta siempre tiene QR.
    await run(async () => onTarjeta((await getCumpleanosUsuario(r.user_id)).data), null);
  };
  const nuevoQr = async (r) => {
    const ok = await confirm({
      title: "Generar un QR nuevo",
      description: `La tarjeta impresa de ${r.user_fullname} dejará de funcionar. Úsalo solo si la perdió o se filtró.`,
      confirmLabel: "Generar QR nuevo",
      destructive: true,
    });
    if (ok) await run(async () => onTarjeta((await regenerarQrCumpleanos(r.user_id)).data), "QR nuevo generado. Imprime la tarjeta otra vez.", cargar);
  };
  const anular = async (r) => {
    const ok = await confirm({
      title: "Anular día libre",
      description: `Se anula el día ${fmtCumple(r.redeem_date)} de ${r.user_fullname} (permiso y calendario). Podrá elegir otra fecha.`,
      confirmLabel: "Anular día",
      destructive: true,
    });
    if (ok) await run(() => cancelarCumpleanosUsuario(r.user_id), "Día anulado.", cargar);
  };

  return (
    <SectionCard
      icon={FiUsers}
      tone="bg-indigo-50 text-indigo-600"
      title="Cumpleaños del equipo"
      subtitle="Estado del día libre de cada colaborador activo en su vigencia actual."
      index={1}
      actions={<button type="button" className={btnSecondary} onClick={cargar}><FiRefreshCw size={14} aria-hidden="true" />Actualizar</button>}
    >
      <div className="space-y-4 p-4 sm:p-5">
        {loadError && <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{loadError}</div>}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Object.entries(FILTROS).map(([k, f], i) => (
            <KpiTile key={k} index={i} icon={f.icon} tone={f.tone} label={f.label} value={loading ? "…" : counts[k]} active={filtro === k} onClick={() => setFiltro(k)} />
          ))}
        </div>
        <label className="relative block">
          <span className="sr-only">Buscar colaborador</span>
          <FiSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={15} aria-hidden="true" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre o correo" className="min-h-[40px] w-full rounded-xl border border-slate-200 pl-9 pr-3 text-sm" />
        </label>

        {loading ? (
          <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="h-16 animate-pulse rounded-2xl bg-slate-100" />)}</div>
        ) : visibles.length === 0 ? (
          <EmptyIllustrated
            icon={FiGift}
            tone="sky"
            title={q ? "Nadie coincide con la búsqueda" : "No hay colaboradores en este grupo"}
            description={q ? "Quita el texto de búsqueda o elige otro grupo arriba." : "Elige otro grupo en los indicadores de arriba."}
          />
        ) : (
          <ul className="space-y-2">
            {visibles.map((r) => (
              <li key={r.user_id} className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900">{r.user_fullname || r.user_email}</p>
                  <p className="text-xs text-slate-600">
                    {r.status === "sin_fecha_nacimiento"
                      ? "Registra la fecha de nacimiento en la ficha del colaborador."
                      : `Cumpleaños ${fmtCumple(r.birth_date).replace(/ de \d{4}$/, "")} · vigencia hasta ${fmtCumple(r.cycle_end)}`}
                    {r.redeem_date ? ` · día libre: ${fmtCumple(r.redeem_date)}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge status={r.status} />
                  {r.status !== "sin_fecha_nacimiento" && (
                    <>
                      <button type="button" className={btnSecondary} disabled={busy} onClick={() => verTarjeta(r)}><FiPrinter size={14} aria-hidden="true" />Tarjeta</button>
                      {r.qr_token && <button type="button" className={btnSecondary} disabled={busy} onClick={() => nuevoQr(r)}><FiRefreshCw size={14} aria-hidden="true" />QR nuevo</button>}
                      {r.can_cancel && <button type="button" className={btnDanger} disabled={busy} onClick={() => anular(r)}><FiXCircle size={14} aria-hidden="true" />Anular día</button>}
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </SectionCard>
  );
};

const PermisosCumpleanos = () => {
  const { user } = useAuth();
  const isAdmin = useMemo(
    () => [user?.role, user?.scope, user?.role_name, ...(user?.roles || [])].map(norm).some((r) => ADMIN_ROLES.has(r)),
    [user]
  );
  const [confirm, confirmDialog] = useConfirmDialog();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");
  const [tarjeta, setTarjeta] = useState(null);

  // Ejecuta una acción con aviso de éxito o error junto a la sección.
  const run = async (fn, ok, reload) => {
    setBusy(true);
    setError("");
    setAviso("");
    try {
      await fn();
      if (ok) setAviso(ok);
      if (reload) await reload();
      return true;
    } catch (e) {
      setError(errMsg(e, "No se pudo completar la acción. Intenta de nuevo."));
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 pb-24 sm:pb-0">
      {error && <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}
      {aviso && <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{aviso}</div>}
      <MiCumpleanos run={run} busy={busy} confirm={confirm} onTarjeta={setTarjeta} />
      {isAdmin && <EquipoCumpleanos run={run} busy={busy} confirm={confirm} onTarjeta={setTarjeta} />}
      {tarjeta?.qr_url && <CumpleanosTarjetaModal benefit={tarjeta} onClose={() => setTarjeta(null)} />}
      {confirmDialog}
    </div>
  );
};

export default PermisosCumpleanos;
