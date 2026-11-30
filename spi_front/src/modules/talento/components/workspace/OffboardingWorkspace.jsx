import React, { useEffect, useMemo, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { FiCheck, FiCheckCircle, FiCircle, FiCpu, FiDollarSign, FiFileText, FiLock, FiLogOut, FiPackage, FiRefreshCw, FiUserX } from "react-icons/fi";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";

import Button from "../../../../core/ui/components/Button";
import {
  cancelOffboardingProcess,
  closeOffboardingProcess,
  getOffboardingWorkspace,
  runOffboardingLiquidation,
} from "../../../../core/api/offboardingApi";
import { listCollabDeliveriesByUser, listCollabSessionsByUser } from "../../../../core/api/collabDeliveriesApi";
import { listTiAssetsAssignedTo } from "../../../../core/api/tiAssetsApi";
import PersonnelChecklist from "./PersonnelChecklist";

// ── Panel activos/entregas pendientes de retiro ───────────────────────────────

function CollabPendingPanel({ collaboratorId }) {
  const [deliveries, setDeliveries] = useState([]);
  const [tiAssets, setTiAssets]     = useState([]);
  const [sessions, setSessions]     = useState([]);
  const [loading, setLoading]       = useState(false);

  useEffect(() => {
    if (!collaboratorId) return;
    setLoading(true);
    // allSettled: si una fuente falla, las demas se siguen mostrando
    Promise.allSettled([
      listCollabDeliveriesByUser(collaboratorId),
      listTiAssetsAssignedTo(collaboratorId),
      listCollabSessionsByUser(collaboratorId),
    ]).then(([del, ti, sess]) => {
      const ok = (r) => (r.status === "fulfilled" && Array.isArray(r.value) ? r.value : []);
      setDeliveries(ok(del).filter((d) => d.status === "entregado"));
      setTiAssets(ok(ti));
      setSessions(ok(sess));
    }).finally(() => setLoading(false));
  }, [collaboratorId]);

  const retiroActas = useMemo(() => {
    const actas = [];
    for (const s of sessions) {
      if (s.tipo === "retiro") {
        actas.push({ ...s, label: `Acta de retiro — ${s.category} (${s.session_date?.slice(0,10)})` });
      }
    }
    return actas;
  }, [sessions]);

  const totalPending = deliveries.length + tiAssets.length;
  const hasPending = totalPending > 0;

  return (
    <div className={`rounded-2xl border p-5 shadow-sm ${hasPending ? "border-amber-200 bg-amber-50" : "border-green-200 bg-green-50"}`}>
      <div className="flex items-center gap-2 mb-3">
        <FiPackage size={15} className={hasPending ? "text-amber-600" : "text-green-600"} />
        <h3 className="text-sm font-semibold text-slate-900">Activos y entregas pendientes dentro de la salida laboral</h3>
        {hasPending ? (
          <span className="ml-auto rounded-full bg-amber-100 border border-amber-200 px-2 py-0.5 text-xs font-semibold text-amber-700">{totalPending} pendiente{totalPending!==1?"s":""}</span>
        ) : (
          <span className="ml-auto flex items-center gap-1 rounded-full bg-green-100 border border-green-200 px-2 py-0.5 text-xs font-semibold text-green-700"><FiCheck size={10}/> Todo retirado</span>
        )}
      </div>
      {loading ? (
        <p className="text-xs text-slate-400 py-2 text-center flex items-center gap-2 justify-center"><FiRefreshCw size={13} className="animate-spin"/> Cargando...</p>
      ) : (
        <div className="space-y-3">
          {/* TI Assets */}
          {tiAssets.length > 0 && (
            <div>
              <p className="text-xs font-medium text-slate-600 mb-1.5 flex items-center gap-1.5"><FiCpu size={11}/> Herramientas de comunicacion asignadas ({tiAssets.length})</p>
              <div className="space-y-1.5">
                {tiAssets.map((a) => (
                  <div key={a.id} className="flex items-center justify-between gap-2 rounded-xl border border-amber-100 bg-white px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-800 truncate">{a.name||a.nombre}</p>
                      <p className="text-[10px] text-slate-500">{[a.brand||a.marca, a.model||a.modelo].filter(Boolean).join(" · ")}{(a.serial_number||a.numero_serie) ? ` · ${a.serial_number||a.numero_serie}` : ""}</p>
                    </div>
                    <span className="text-[10px] font-medium text-amber-700 rounded-full bg-amber-50 border border-amber-100 px-1.5 py-0.5 shrink-0">Pendiente retiro</span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {/* Collab deliveries */}
          {deliveries.length > 0 && (
            <div>
              <p className="text-xs font-medium text-slate-600 mb-1.5 flex items-center gap-1.5"><FiPackage size={11}/> Entregas fisicas registradas ({deliveries.length})</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {deliveries.map((d) => (
                  <div key={d.id} className="flex items-center justify-between gap-2 rounded-xl border border-amber-100 bg-white px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-800 truncate">{d.item_name}</p>
                      <p className="text-[10px] text-slate-500 capitalize">{d.category}{d.serial_number ? ` · ${d.serial_number}` : ""}</p>
                    </div>
                    <span className="text-[10px] font-medium text-amber-700 rounded-full bg-amber-50 border border-amber-100 px-1.5 py-0.5 shrink-0 whitespace-nowrap">Por retirar</span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {/* Actas de retiro generadas */}
          {retiroActas.length > 0 && (
            <div>
              <p className="text-xs font-medium text-slate-600 mb-1.5 flex items-center gap-1.5"><FiFileText size={11}/> Actas de retiro generadas por los modulos origen ({retiroActas.length})</p>
              <div className="space-y-1.5">
                {retiroActas.map((s) => (
                  <div key={s.id} className="flex items-center justify-between gap-2 rounded-xl border border-green-100 bg-white px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-800 truncate">{s.label}</p>
                      <p className="text-[10px] text-slate-500">{s.delivery_count} ítem{s.delivery_count!==1?"s":""}{s.actas_pending>0 ? " · Pendiente firma" : " · Completa"}</p>
                    </div>
                    {s.actas_pending > 0
                      ? <span className="text-[10px] font-medium text-amber-700 rounded-full bg-amber-50 border border-amber-100 px-1.5 py-0.5 shrink-0">Pendiente</span>
                      : <span className="flex items-center gap-0.5 text-[10px] font-medium text-green-700 rounded-full bg-green-50 border border-green-100 px-1.5 py-0.5 shrink-0"><FiCheck size={9}/> Firmada</span>}
                  </div>
                ))}
              </div>
            </div>
          )}
          {!hasPending && !retiroActas.length && (
            <p className="text-xs text-green-700 text-center py-1">No existen activos ni entregas pendientes de retiro para este colaborador.</p>
          )}
        </div>
      )}
    </div>
  );
}

const formatNumber = (value) => Number(value || 0).toFixed(2);
const formatCurrency = (value) =>
  new Intl.NumberFormat("es-EC", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value || 0));

const OffboardingWorkspace = ({
  collaboratorId,
  profileData,
  documents,
  userRole,
  onChecklistFlagToggle,
  onDocumentUpload,
  uploadingDocKey,
}) => {
  const queryClient = useQueryClient();
  const reduce = useReducedMotion();
  const [departureDate, setDepartureDate] = useState("");
  const [salaryBase, setSalaryBase] = useState("");
  const [otherDeductions, setOtherDeductions] = useState("0");

  const workspaceQuery = useQuery({
    queryKey: ["talento", "offboarding", String(collaboratorId || "")],
    enabled: Boolean(collaboratorId),
    queryFn: () => getOffboardingWorkspace(collaboratorId),
  });

  const workspace = workspaceQuery.data || null;
  const stages = workspace?.stages || {};
  const process = workspace?.process || {};
  const liquidation = process?.liquidation_snapshot || null;
  const operationalReady = Boolean(stages?.OPERATIONAL?.complete);
  const financialReady = Boolean(stages?.FINANCIAL?.complete);
  const closed = Boolean(process?.is_closed);
  const offboardingRequested = Boolean(
    profileData?.onboarding?.offboarding_requested === true
  );

  useEffect(() => {
    if (!workspace) return;
    setDepartureDate((current) => current || process?.departure_date || profileData?.laboral?.fecha_salida || "");
    setSalaryBase((current) =>
      current || String(process?.salary_base || profileData?.laboral?.sueldo || "")
    );
    setOtherDeductions((current) => (current === "0" ? String(process?.other_deductions || 0) : current));
  }, [process?.departure_date, process?.other_deductions, process?.salary_base, profileData?.laboral?.fecha_salida, profileData?.laboral?.sueldo, workspace]);

  const runLiquidationMutation = useMutation({
    mutationFn: (payload) => runOffboardingLiquidation(collaboratorId, payload),
    onSuccess: async () => {
      toast.success("Liquidacion generada y acta exportada.");
      await queryClient.invalidateQueries({ queryKey: ["talento", "offboarding", String(collaboratorId || "")] });
    },
    onError: (error) => {
      toast.error(error?.response?.data?.message || "No se pudo generar la liquidacion.");
    },
  });

  const closeMutation = useMutation({
    mutationFn: () => closeOffboardingProcess(collaboratorId),
    onSuccess: async () => {
      toast.success("Desvinculacion cerrada. Usuario desactivado.");
      await queryClient.invalidateQueries({ queryKey: ["talento", "offboarding", String(collaboratorId || "")] });
      await queryClient.invalidateQueries({ queryKey: ["talento", "collaborator-profile", String(collaboratorId || "")] });
      await queryClient.invalidateQueries({ queryKey: ["talento", "collaborators"] });
    },
    onError: (error) => {
      toast.error(error?.response?.data?.message || "No se pudo cerrar la desvinculacion.");
    },
  });

  const cancelMutation = useMutation({
    mutationFn: () => cancelOffboardingProcess(collaboratorId),
    onSuccess: async () => {
      toast.success("Solicitud de desvinculación cancelada.");
      await queryClient.invalidateQueries({ queryKey: ["talento", "offboarding", String(collaboratorId || "")] });
      await queryClient.invalidateQueries({ queryKey: ["talento", "collaborator-profile", String(collaboratorId || "")] });
      await queryClient.invalidateQueries({ queryKey: ["talento", "collaborators"] });
    },
    onError: (error) => {
      toast.error(error?.response?.data?.message || "No se pudo cancelar la desvinculación.");
    },
  });

  const summaryCards = useMemo(() => {
    if (!liquidation) return [];
    return [
      {
        key: "proportional_days",
        label: "Dias proporcionales",
        value: formatNumber(liquidation.proportional_days),
      },
      {
        key: "carry_over_days",
        label: "Arrastre historico",
        value: formatNumber(liquidation.carry_over_days),
      },
      {
        key: "taken_days",
        label: "Dias tomados",
        value: formatNumber(liquidation.taken_days),
      },
      {
        key: "total_to_pay",
        label: "Dias a pagar",
        value: formatNumber(liquidation.total_to_pay),
      },
      {
        key: "liquidation_value",
        label: "Valor bruto",
        value: formatCurrency(liquidation.liquidation_value),
      },
      {
        key: "net_liquidation_value",
        label: "Valor neto",
        value: formatCurrency(liquidation.net_liquidation_value),
      },
    ];
  }, [liquidation]);

  // Mismas casillas que deriva el backend (offboarding.service getOnboardingFlags).
  const onboardingFlags = profileData?.onboarding || {};
  const flag = (key) => onboardingFlags?.[key] === true || onboardingFlags?.[key] === "true";
  const stageSteps = [
    {
      key: "OPERATIONAL",
      title: "Operativa",
      icon: FiPackage,
      done: operationalReady,
      blocked: false,
      hint: "Marca estas casillas en el checklist de salida (abajo) para habilitar la liquidación.",
      items: [
        { label: "Actas de descargo de herramientas de trabajo", ok: flag("acta_descargo_herramientas") || flag("salida_equipos") },
        { label: "Actas de entrega de equipos de comunicación", ok: flag("acta_entrega_equipos_comunicacion") || flag("salida_equipos") },
        { label: "Eliminación de usuario CRM, SPI, ERP y Google", ok: flag("eliminacion_accesos_sistemas") || flag("salida_cuentas"), who: "TI" },
      ],
    },
    {
      key: "FINANCIAL",
      title: "Financiera",
      icon: FiDollarSign,
      done: financialReady,
      blocked: !operationalReady,
      blockedHint: "Se habilita cuando la etapa operativa esté completa.",
      hint: "Ingresa fecha de salida y salario base, y genera el acta de finiquito.",
      items: [
        { label: "Liquidación calculada y acta de finiquito generada", ok: financialReady || Boolean(process?.finiquito_pdf_url) },
      ],
    },
    {
      key: "HR",
      title: "Cierre",
      icon: FiUserX,
      done: closed,
      blocked: !financialReady,
      blockedHint: "Se habilita cuando la liquidación esté generada.",
      hint: "Usa “Cerrar y desactivar usuario”: el colaborador pasa a pasivo y pierde el acceso.",
      items: [{ label: "Usuario desactivado y estado pasivo", ok: closed }],
    },
  ];

  const handleRunLiquidation = async () => {
    await runLiquidationMutation.mutateAsync({
      departure_date: departureDate,
      salary_base: Number(salaryBase || 0),
      other_deductions: Number(otherDeductions || 0),
    });
  };

  if (!collaboratorId) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
        Selecciona un colaborador para gestionar su proceso formal de salida laboral.
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: "easeOut" }}
      className="space-y-6"
    >
      <section className="rounded-3xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-sky-50 text-sky-600"><FiLogOut size={19} /></span>
            <div>
              <h3 className="text-base font-semibold text-slate-900">Salida laboral por etapas</h3>
              <p className="text-xs text-slate-500">
                Cada etapa se habilita al completar la anterior. Al cerrar, el usuario se desactiva y pasa a pasivo.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => queryClient.invalidateQueries({ queryKey: ["talento", "offboarding", String(collaboratorId || "")] })}
              leftIcon={<FiRefreshCw />}
              aria-label="Sincronizar estado de la desvinculación"
            >
              Sincronizar
            </Button>
            {offboardingRequested && !closed ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={async () => {
                  if (!window.confirm("¿Cancelar la solicitud de desvinculación de este colaborador?")) return;
                  await cancelMutation.mutateAsync();
                }}
                disabled={cancelMutation.isPending}
              >
                {cancelMutation.isPending ? "Cancelando..." : "Cancelar desvinculación"}
              </Button>
            ) : null}
          </div>
        </div>

        <ol className="mt-5 grid gap-3 lg:grid-cols-3">
          {stageSteps.map((step, index) => {
            const tone = step.done
              ? "border-emerald-200 bg-emerald-50/60"
              : step.blocked
                ? "border-slate-200 bg-slate-50"
                : "border-sky-200 bg-sky-50/60";
            return (
              <motion.li
                key={step.key}
                initial={reduce ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: reduce ? 0 : index * 0.07 }}
                className={`relative rounded-2xl border p-4 ${tone}`}
              >
                <div className="flex items-center gap-3">
                  <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${step.done ? "bg-emerald-100 text-emerald-700" : step.blocked ? "bg-slate-200 text-slate-500" : "bg-sky-100 text-sky-700"}`}>
                    {step.done ? <FiCheckCircle size={18} /> : step.blocked ? <FiLock size={17} /> : <step.icon size={18} />}
                  </span>
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Etapa {index + 1}</p>
                    <p className="text-sm font-semibold text-slate-900">{step.title}</p>
                  </div>
                  <span className={`ml-auto rounded-full px-2 py-0.5 text-[10px] font-semibold ${step.done ? "bg-emerald-100 text-emerald-700" : step.blocked ? "bg-slate-200 text-slate-500" : "bg-sky-100 text-sky-700"}`}>
                    {step.done ? "Completa" : step.blocked ? "Bloqueada" : "En curso"}
                  </span>
                </div>
                <ul className="mt-3 space-y-1.5">
                  {step.items.map((item) => (
                    <li key={item.label} className="flex items-start gap-2 text-xs">
                      {item.ok ? <FiCheck className="mt-0.5 shrink-0 text-emerald-600" size={13} /> : <FiCircle className="mt-0.5 shrink-0 text-slate-300" size={13} />}
                      <span className={item.ok ? "text-slate-500 line-through decoration-slate-300" : "text-slate-700"}>
                        {item.label}
                        {item.who && !item.ok ? <span className="ml-1 text-slate-400">· {item.who}</span> : null}
                      </span>
                    </li>
                  ))}
                </ul>
                {!step.done && (
                  <p className="mt-3 rounded-xl bg-white/80 px-3 py-2 text-[11px] text-slate-600">
                    {step.blocked ? step.blockedHint : step.hint}
                  </p>
                )}
              </motion.li>
            );
          })}
        </ol>
      </section>

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <p className="mb-3 text-sm font-semibold text-slate-900">Checklist de cierre laboral</p>
        <p className="mb-4 text-xs text-slate-600">
          Este checklist controla las validaciones requeridas para completar la salida del colaborador y se sincroniza con el expediente central.
        </p>
        <PersonnelChecklist
          checklistMode="exit"
          profileData={profileData}
          documents={documents}
          onChecklistFlagToggle={onChecklistFlagToggle}
          onDocumentUpload={onDocumentUpload}
          uploadingDocKey={uploadingDocKey}
          userRole={userRole}
        />
      </div>

      {/* Panel de entregas — activos pendientes de retiro */}
      <CollabPendingPanel collaboratorId={collaboratorId} />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h4 className="text-sm font-semibold text-slate-900">Liquidacion financiera de salida</h4>
          <p className="mt-1 text-xs text-slate-600">
            El calculo utiliza vacaciones proporcionales, arrastre historico y descuentos registrados. El acta de finiquito se genera y se almacena en Drive.
          </p>

          {!operationalReady && (
            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              La etapa operativa aun no esta completa. Debes cerrar la entrega de equipos, accesos y cuentas antes de habilitar la liquidacion.
            </div>
          )}

          <div className="mt-4 grid gap-3 md:grid-cols-3">
            <label className="text-xs font-medium text-slate-700">
              Fecha de salida
              <input
                type="date"
                value={departureDate}
                onChange={(event) => setDepartureDate(event.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-200"
              />
            </label>
            <label className="text-xs font-medium text-slate-700">
              Salario base
              <input
                type="number"
                min="0"
                step="0.01"
                value={salaryBase}
                onChange={(event) => setSalaryBase(event.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-200"
              />
            </label>
            <label className="text-xs font-medium text-slate-700">
              Otros descuentos
              <input
                type="number"
                min="0"
                step="0.01"
                value={otherDeductions}
                onChange={(event) => setOtherDeductions(event.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-200"
              />
            </label>
          </div>

          <div className="mt-4 flex flex-wrap gap-3">
            <Button
              type="button"
              variant="primary"
              onClick={handleRunLiquidation}
              disabled={
                !operationalReady ||
                !departureDate ||
                Number(salaryBase || 0) <= 0 ||
                runLiquidationMutation.isPending
              }
              leftIcon={<FiFileText title="Icono de generacion de acta de finiquito" />}
              aria-label="Generar acta de finiquito"
            >
              {runLiquidationMutation.isPending ? "Generando..." : "Generar Acta de Finiquito"}
            </Button>

            <Button
              type="button"
              variant="secondary"
              onClick={() => closeMutation.mutate()}
              disabled={!financialReady || closed || closeMutation.isPending}
              leftIcon={<FiLock title="Icono de cierre de offboarding" />}
              aria-label="Cerrar proceso de offboarding y desactivar usuario"
            >
              {closeMutation.isPending ? "Cerrando..." : closed ? "Cerrado" : "Cerrar y desactivar usuario"}
            </Button>

            {process?.finiquito_pdf_url ? (
              <Button
                type="button"
                variant="secondary"
                onClick={() => window.open(process.finiquito_pdf_url, "_blank", "noopener,noreferrer")}
                aria-label="Abrir acta de finiquito en PDF"
              >
                Abrir PDF
              </Button>
            ) : null}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h4 className="text-sm font-semibold text-slate-900">Resumen del calculo de liquidacion</h4>
          <p className="mt-1 text-xs text-slate-600">
            Presenta el resultado calculado por backend segun fecha de ingreso, historial laboral y vacaciones registradas.
          </p>

          {workspaceQuery.isLoading ? (
            <div className="mt-4 space-y-2">
              <div className="h-4 w-full animate-pulse rounded bg-stone-200" />
              <div className="h-4 w-4/5 animate-pulse rounded bg-stone-200" />
              <div className="h-4 w-3/5 animate-pulse rounded bg-stone-200" />
            </div>
          ) : summaryCards.length > 0 ? (
            <div className="mt-4 space-y-2">
              {summaryCards.map((item) => (
                <div key={item.key} className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                  <span className="text-slate-600">{item.label}</span>
                  <span className="font-semibold text-slate-900">{item.value}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
              Aun no existe una liquidacion generada para este colaborador dentro del proceso de salida.
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
};

export default OffboardingWorkspace;
