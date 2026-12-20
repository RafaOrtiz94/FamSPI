import React, { useCallback, useEffect, useState } from "react";
import { FiCalendar, FiCheckCircle, FiClock, FiGift, FiXCircle } from "react-icons/fi";
import { SectionCard, EmptyIllustrated, KpiTile } from "../../../../core/ui/components/PageKit";
import ReasonModal from "../../../../core/ui/components/ReasonModal";
import {
  createSolicitud,
  getCompensatoriosHistorial,
  getCompensatoriosPendientes,
  getMisCompensatorios,
  registrarCompensatorio,
  verificarCompensatorio,
} from "../../../../core/api/permisosApi";

const ESTADOS = {
  registrado: { label: "En verificación de Talento Humano", cls: "bg-amber-50 text-amber-700 border-amber-200" },
  disponible: { label: "Disponible para usar", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  reservado: { label: "Pedido de día en trámite", cls: "bg-sky-50 text-sky-700 border-sky-200" },
  usado: { label: "Ya compensado", cls: "bg-slate-100 text-slate-600 border-slate-200" },
  rechazado: { label: "Rechazado por Talento Humano", cls: "bg-rose-50 text-rose-700 border-rose-200" },
};

const fmt = (d) => (d ? String(d).slice(0, 10).split("-").reverse().join("/") : "—");
const errMsg = (e, fb) => e?.response?.data?.message || fb;

const Badge = ({ estado }) => {
  const m = ESTADOS[estado] || ESTADOS.registrado;
  return <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-medium ${m.cls}`}>{m.label}</span>;
};

const btnPrimary =
  "min-h-[40px] rounded-xl bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700 active:scale-[0.97] disabled:opacity-50 sm:min-h-[36px]";
const btnSecondary =
  "min-h-[40px] rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 sm:min-h-[36px]";
const btnDanger =
  "min-h-[40px] rounded-xl border border-rose-200 bg-white px-4 text-sm font-medium text-rose-700 hover:bg-rose-50 sm:min-h-[36px]";

const PermisosCompensatorios = ({ isTalentoHumano = false }) => {
  const [mios, setMios] = useState({ data: [], saldo: 0 });
  const [pendientes, setPendientes] = useState([]);
  const [historial, setHistorial] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ fecha_feriado: "", observacion: "" });
  const [canje, setCanje] = useState({ id: null, fecha: "" });
  const [rechazo, setRechazo] = useState(null);

  const cargar = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setMios(await getMisCompensatorios());
      if (isTalentoHumano) {
        const [p, h] = await Promise.all([getCompensatoriosPendientes(), getCompensatoriosHistorial()]);
        setPendientes(p.data || []);
        setHistorial(h.data || []);
      }
    } catch (e) {
      setError(errMsg(e, "No pudimos cargar tus días compensatorios. Intenta de nuevo en unos segundos."));
    } finally {
      setLoading(false);
    }
  }, [isTalentoHumano]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const run = async (fn, ok) => {
    setBusy(true);
    setError("");
    setAviso("");
    try {
      const res = await fn();
      setAviso(typeof ok === "function" ? ok(res) : ok);
      await cargar();
      return true;
    } catch (e) {
      setError(errMsg(e, "No se pudo completar la acción."));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const registrar = async (ev) => {
    ev.preventDefault();
    if (!form.fecha_feriado) return setError("Elige la fecha del feriado que trabajaste.");
    const okk = await run(() => registrarCompensatorio(form), (res) =>
      res?.data?.verificacion_origen === "asistencia"
        ? "Listo: tu asistencia de ese día muestra la jornada completa, así que el feriado quedó verificado y ya tienes 1 día disponible."
        : "Feriado registrado. Tu asistencia de ese día no alcanza la jornada completa, así que lo revisará Talento Humano."
    );
    if (okk) setForm({ fecha_feriado: "", observacion: "" });
  };

  const tomarDia = async (ev) => {
    ev.preventDefault();
    if (!canje.fecha) return setError("Indica en qué fecha tomarás el día libre.");
    const okk = await run(
      () =>
        createSolicitud({
          tipo_solicitud: "permiso",
          tipo_permiso: "compensatorio",
          compensatorio_id: canje.id,
          fecha_inicio: canje.fecha,
          fecha_fin: canje.fecha,
        }),
      "Solicitud enviada a tu jefe. El día queda reservado."
    );
    if (okk) setCanje({ id: null, fecha: "" });
  };

  const lista = mios.data || [];

  return (
    <div className="space-y-4 pb-20 sm:pb-0">
      {error && <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}
      {aviso && <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{aviso}</div>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <KpiTile icon={FiGift} tone="bg-emerald-50 text-emerald-600" label="Días disponibles" value={loading ? "…" : mios.saldo} hint="Listos para tomar" index={0} />
        <KpiTile icon={FiClock} tone="bg-amber-50 text-amber-600" label="En verificación" value={loading ? "…" : lista.filter((r) => r.estado_efectivo === "registrado").length} hint="Revisa Talento Humano" index={1} />
        <div className="col-span-2 lg:col-span-1 [&>button]:w-full"><KpiTile icon={FiCheckCircle} tone="bg-sky-50 text-sky-600" label="Ya compensados" value={loading ? "…" : lista.filter((r) => r.estado_efectivo === "usado").length} hint="Históricos" index={2} /></div>
      </div>

      <SectionCard icon={FiCalendar} tone="bg-blue-50 text-blue-600" title="Registrar un feriado trabajado" subtitle="Cada feriado trabajado te da 1 día libre. Si tu asistencia de ese día muestra la jornada completa, se verifica sola; si no, la revisa Talento Humano." index={1}>
<div className="p-4 sm:p-5">
        <form onSubmit={registrar} className="grid grid-cols-1 gap-3 sm:grid-cols-[200px_1fr_auto] sm:items-end">
          <label className="text-sm text-slate-700">
            <span className="mb-1 block text-xs font-semibold text-slate-600">Fecha del feriado</span>
            <input type="date" value={form.fecha_feriado} onChange={(e) => setForm({ ...form, fecha_feriado: e.target.value })} className="min-h-[40px] w-full rounded-xl border border-slate-200 px-3 text-sm" />
          </label>
          <label className="text-sm text-slate-700">
            <span className="mb-1 block text-xs font-semibold text-slate-600">Qué trabajaste (opcional)</span>
            <input type="text" maxLength={300} value={form.observacion} onChange={(e) => setForm({ ...form, observacion: e.target.value })} placeholder="Ej. Guardia de soporte en feriado" className="min-h-[40px] w-full rounded-xl border border-slate-200 px-3 text-sm" />
          </label>
          <button type="submit" disabled={busy} className={btnPrimary}>{busy ? "Guardando…" : "Registrar feriado"}</button>
        </form>
      </div>
</SectionCard>

      <SectionCard icon={FiGift} tone="bg-emerald-50 text-emerald-600" title="Mis feriados trabajados" subtitle="Historial con el día en que lo compensaste." index={2}>
<div className="p-4 sm:p-5">
        {loading ? (
          <div className="h-24 animate-pulse rounded-2xl bg-slate-100" />
        ) : lista.length === 0 ? (
          <EmptyIllustrated icon={FiGift} tone="sky" title="Aún no registras feriados trabajados" description="Si trabajaste un feriado, regístralo arriba para ganar un día libre." />
        ) : (
          <ul className="space-y-2">
            {lista.map((r) => (
              <li key={r.id} className="rounded-2xl border border-slate-200 bg-white p-4">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">Feriado del {fmt(r.fecha_feriado)}</p>
                    {r.observacion && <p className="text-xs text-slate-600">{r.observacion}</p>}
                    {r.estado_efectivo === "rechazado" && <p className="text-xs text-rose-700">Motivo: {r.motivo_rechazo}</p>}
                    {r.asistencia_resumen && r.estado !== "rechazado" && (
                      <p className="text-xs text-slate-600">
                        {r.verificacion_origen === "asistencia" ? "Verificado automáticamente con tu asistencia. " : "Pasó a Talento Humano. "}
                        {r.asistencia_resumen}
                      </p>
                    )}
                    {["reservado", "usado"].includes(r.estado_efectivo) && <p className="text-xs text-slate-600">Día libre: {fmt(r.fecha_canje)}</p>}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge estado={r.estado_efectivo} />
                    {r.estado_efectivo === "disponible" && (
                      <button type="button" className={btnPrimary} onClick={() => setCanje({ id: r.id, fecha: "" })}>Tomar mi día</button>
                    )}
                  </div>
                </div>
                {canje.id === r.id && (
                  <form onSubmit={tomarDia} className="mt-3 flex flex-col gap-2 border-t border-slate-100 pt-3 sm:flex-row sm:items-end">
                    <label className="text-sm text-slate-700">
                      <span className="mb-1 block text-xs font-semibold text-slate-600">¿Qué día lo tomarás?</span>
                      <input type="date" value={canje.fecha} onChange={(e) => setCanje({ ...canje, fecha: e.target.value })} className="min-h-[40px] w-full rounded-xl border border-slate-200 px-3 text-sm" />
                    </label>
                    <button type="submit" disabled={busy} className={btnPrimary}>{busy ? "Enviando…" : "Enviar a mi jefe"}</button>
                    <button type="button" className={btnSecondary} onClick={() => setCanje({ id: null, fecha: "" })}>Cancelar</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
</SectionCard>

      {isTalentoHumano && (
        <>
          <SectionCard icon={FiCheckCircle} tone="bg-blue-50 text-blue-600" title="Te toca verificar" subtitle="Feriados trabajados pendientes de verificación." index={3}>
<div className="p-4 sm:p-5">
            {pendientes.length === 0 ? (
              <EmptyIllustrated icon={FiCheckCircle} tone="emerald" title="Nada por verificar" description="Cuando alguien registre un feriado trabajado aparecerá aquí." />
            ) : (
              <ul className="space-y-2">
                {pendientes.map((r) => (
                  <li key={r.id} className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-sm font-semibold text-slate-900">{r.user_fullname || r.user_email}</p>
                      <p className="text-xs text-slate-600">Feriado del {fmt(r.fecha_feriado)}{r.observacion ? ` · ${r.observacion}` : ""}</p>
                      {r.asistencia_resumen && <p className="text-xs text-amber-700">Asistencia: {r.asistencia_resumen}</p>}
                    </div>
                    <div className="flex gap-2">
                      <button type="button" disabled={busy} className={btnPrimary} onClick={() => run(() => verificarCompensatorio(r.id, true), "Feriado verificado.")}>Verificar</button>
                      <button type="button" disabled={busy} className={btnDanger} onClick={() => setRechazo(r)}><FiXCircle className="mr-1 inline" />Rechazar</button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
</SectionCard>

          <SectionCard icon={FiClock} tone="bg-sky-50 text-sky-600" title="Historial del equipo" subtitle="Feriados trabajados y día en que se compensaron." index={4}>
<div className="p-4 sm:p-5">
            <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                  <tr><th className="px-4 py-3">Colaborador</th><th className="px-4 py-3">Feriado</th><th className="px-4 py-3">Estado</th><th className="px-4 py-3">Día libre</th></tr>
                </thead>
                <tbody>
                  {historial.map((r) => (
                    <tr key={r.id} className="border-t border-slate-100 hover:bg-slate-50">
                      <td className="px-4 py-3">{r.user_fullname || r.user_email}</td>
                      <td className="whitespace-nowrap px-4 py-3">{fmt(r.fecha_feriado)}</td>
                      <td className="px-4 py-3"><Badge estado={r.estado_efectivo} /></td>
                      <td className="whitespace-nowrap px-4 py-3">{fmt(r.fecha_canje)}</td>
                    </tr>
                  ))}
                  {historial.length === 0 && <tr><td colSpan={4} className="px-4 py-6 text-center text-slate-600">Sin registros todavía.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
</SectionCard>
        </>
      )}

      <ReasonModal
        open={Boolean(rechazo)}
        title="Rechazar feriado trabajado"
        description={rechazo ? `${rechazo.user_fullname || rechazo.user_email} · feriado del ${fmt(rechazo.fecha_feriado)}` : ""}
        confirmLabel="Rechazar"
        minLength={5}
        destructive
        busy={busy}
        onCancel={() => setRechazo(null)}
        onConfirm={async (motivo) => {
          const id = rechazo.id;
          setRechazo(null);
          await run(() => verificarCompensatorio(id, false, motivo), "Feriado rechazado.");
        }}
      />
    </div>
  );
};

export default PermisosCompensatorios;
