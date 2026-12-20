import React, { useMemo, useState } from "react";
import { PageHero } from "../../../core/ui/components/PageKit";
import { FiAlertTriangle, FiCheckCircle, FiClock, FiRefreshCw, FiThermometer, FiWind } from "react-icons/fi";
import { useAuth } from "../../../core/auth/useAuth";
import CA0102Stepper from "../components/CA0102Stepper";
import {
  useGetActiveLogs,
  useGetAreas,
  useRegisterCleaning,
  useTransitionLog,
} from "../hooks/useCa0102Queries";

const statusMeta = {
  pending: { label: "Pendiente", tone: "bg-amber-50 text-amber-700 border-amber-200" },
  in_progress: { label: "En proceso", tone: "bg-sky-50 text-sky-700 border-sky-200" },
  completed: { label: "Completado", tone: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  verified: { label: "Verificado", tone: "bg-violet-50 text-violet-700 border-violet-200" },
};

const CA0102Workspace = () => {
  const { user } = useAuth();
  const [riskLevel, setRiskLevel] = useState("");
  const [expandedLogId, setExpandedLogId] = useState(null);
  const [form, setForm] = useState({
    areaId: "",
    cleaningType: "routine",
    notes: "",
  });

  const { data: areas = [], isLoading: loadingAreas, refetch: refetchAreas } = useGetAreas({ riskLevel });
  const { data: logs = [], isLoading: loadingLogs, refetch: refetchLogs } = useGetActiveLogs();
  const registerCleaning = useRegisterCleaning();
  const transitionLog = useTransitionLog();

  const metrics = useMemo(() => {
    const total = logs.length;
    const completed = logs.filter((log) => log.status === "completed" || log.status === "verified").length;
    const alerts = logs.filter((log) => log.status === "pending").length;
    return { total, completed, alerts };
  }, [logs]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    await registerCleaning.mutateAsync({
      areaId: form.areaId,
      cleaningType: form.cleaningType,
      notes: form.notes,
    });
    setForm((current) => ({ ...current, notes: "" }));
    await refetchLogs();
  };

  const handleTransition = async (logId, toStatus) => {
    await transitionLog.mutateAsync({
      logId,
      toStatus,
      qaNotes: "Actualizado desde CA-01-02 Command Center.",
    });
    await refetchLogs();
  };

  return (
    <div>
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-5">
        <PageHero eyebrow="CA-01-02 · Limpieza" title="Limpieza de áreas" subtitle="Registra cada limpieza, clasifica el riesgo del área y avanza su estado con trazabilidad." icon={FiWind} accents={[FiCheckCircle, FiClock]} />

        <section className="grid grid-cols-3 gap-2 sm:gap-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-center gap-3 text-slate-700">
              <FiThermometer className="text-cyan-700" />
              <span className="text-sm font-semibold uppercase tracking-wide">Áreas</span>
            </div>
            <p className="mt-4 text-3xl font-semibold text-slate-900">{areas.length}</p>
            <p className="mt-1 text-xs text-slate-600">Filtradas por nivel de riesgo seleccionado.</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-center gap-3 text-slate-700">
              <FiClock className="text-amber-700" />
              <span className="text-sm font-semibold uppercase tracking-wide">Registros</span>
            </div>
            <p className="mt-4 text-3xl font-semibold text-slate-900">{metrics.total}</p>
            <p className="mt-1 text-xs text-slate-600">Registros de limpieza y verificación disponibles.</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-center gap-3 text-slate-700">
              <FiAlertTriangle className="text-rose-700" />
              <span className="text-sm font-semibold uppercase tracking-wide">Pendientes</span>
            </div>
            <p className="mt-4 text-3xl font-semibold text-slate-900">{metrics.alerts}</p>
            <p className="mt-1 text-xs text-slate-600">Eventos que requieren validacion o cierre.</p>
          </div>
        </section>

        <section className="mt-8 grid gap-6 lg:grid-cols-[1.15fr_0.85fr]">
          <div className="rounded-3xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Registro de limpieza</h2>
                <p className="text-sm text-slate-600">Crea eventos sobre areas y ciclos de saneamiento.</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  refetchAreas();
                  refetchLogs();
                }}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-800 transition hover:bg-slate-50"
              >
                <FiRefreshCw />
                Actualizar
              </button>
            </div>

            <form className="grid gap-4 p-6" onSubmit={handleSubmit}>
              <div className="grid gap-4 md:grid-cols-2">
                <label className="grid gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Nivel de riesgo
                  </span>
                  <select
                    value={riskLevel}
                    onChange={(event) => setRiskLevel(event.target.value)}
                    className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-cyan-400"
                  >
                    <option value="">Todos</option>
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="sterile">Sterile</option>
                  </select>
                </label>

                <label className="grid gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Area
                  </span>
                  <select
                    value={form.areaId}
                    onChange={(event) => setForm((current) => ({ ...current, areaId: event.target.value }))}
                    disabled={loadingAreas}
                    className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-cyan-400 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <option value="">Seleccionar area</option>
                    {areas.map((area) => (
                      <option key={area.id} value={area.id}>
                        {area.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="grid gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Tipo de limpieza
                </span>
                <select
                  value={form.cleaningType}
                  onChange={(event) => setForm((current) => ({ ...current, cleaningType: event.target.value }))}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-cyan-400"
                >
                  <option value="routine">Routine</option>
                  <option value="deep">Deep</option>
                  <option value="spill_recovery">Spill recovery</option>
                </select>
              </label>

              <label className="grid gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Observaciones
                </span>
                <textarea
                  rows={4}
                  value={form.notes}
                  onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))}
                  placeholder="Detalle operativo, hallazgos y acciones de verificación."
                  className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-cyan-400"
                />
              </label>

              <button
                type="submit"
                disabled={registerCleaning.isPending || !form.areaId}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-cyan-500 px-4 py-3 text-sm font-bold text-slate-950 transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-600"
              >
                <FiCheckCircle />
                {registerCleaning.isPending ? "Registrando..." : "Registrar limpieza"}
              </button>
            </form>
          </div>

          <div className="space-y-6">
            <div className="rounded-3xl border border-slate-200 bg-white">
              <div className="border-b border-slate-200 px-6 py-4">
                <h2 className="text-lg font-bold text-slate-900">Resumen de calidad</h2>
                <p className="text-sm text-slate-600">Estado actual de los registros de limpieza.</p>
              </div>
              <div className="space-y-3 p-6">
                {loadingLogs ? (
                  <p className="text-sm text-slate-600">Cargando bitacora de saneamiento...</p>
                ) : (
                  logs.slice(0, 4).map((log) => (
                    <article key={log.id} className="rounded-2xl border border-slate-200 bg-white p-4">
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <p className="font-semibold text-slate-900">{log.area_name || log.area?.name || "Area sin nombre"}</p>
                          <p className="text-xs uppercase tracking-[0.2em] text-slate-600">{log.cleaning_type || "routine"}</p>
                        </div>
                        <span className={`rounded-full border px-3 py-1 text-xs font-semibold uppercase tracking-wide ${statusMeta[log.status]?.tone || statusMeta.pending.tone}`}>
                          {statusMeta[log.status]?.label || log.status || "Pendiente"}
                        </span>
                      </div>
                      <p className="mt-3 text-sm text-slate-700">{log.qa_notes || log.notes || "Sin observaciones registradas."}</p>
                      <div className="mt-4 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => handleTransition(log.id, "completed")}
                          className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-50"
                        >
                          Marcar completado
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTransition(log.id, "verified")}
                          className="rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-xs font-semibold text-violet-700 transition hover:bg-violet-50"
                        >
                          Verificar QA
                        </button>
                        <button
                          type="button"
                          onClick={() => setExpandedLogId(expandedLogId === log.id ? null : log.id)}
                          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-50"
                        >
                          {expandedLogId === log.id ? "Ocultar stepper" : "Abrir stepper"}
                        </button>
                      </div>
                      {expandedLogId === log.id ? (
                        <CA0102Stepper
                          log={log}
                          currentUser={user}
                          onTransitionSuccess={() => refetchLogs()}
                        />
                      ) : null}
                    </article>
                  ))
                )}
                {!loadingLogs && logs.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-200 p-6 text-center text-sm text-slate-600">
                    No hay registros activos para mostrar.
                  </div>
                ) : null}
              </div>
            </div>

            <div className="rounded-3xl border border-slate-200 bg-white p-6">
              <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-600">Cobertura operativa</h3>
              <p className="mt-3 text-2xl font-semibold text-slate-900">{metrics.completed}</p>
              <p className="mt-1 text-sm text-slate-700">
                Registros ya cerrados o verificados frente al total de la bitacora.
              </p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};

export default CA0102Workspace;
