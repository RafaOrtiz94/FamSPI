import React, { useEffect, useMemo, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { FiCheck, FiCheckCircle, FiCircle, FiCpu, FiFileText, FiLock, FiLogOut, FiPackage, FiRefreshCw, FiUserX } from "react-icons/fi";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";

import Button from "../../../../core/ui/components/Button";
import {
  cancelOffboardingProcess,
  closeOffboardingProcess,
  getOffboardingWorkspace,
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
  const workspaceQuery = useQuery({
    queryKey: ["talento", "offboarding", String(collaboratorId || "")],
    enabled: Boolean(collaboratorId),
    queryFn: () => getOffboardingWorkspace(collaboratorId),
  });

  const workspace = workspaceQuery.data || null;
  const stages = workspace?.stages || {};
  const process = workspace?.process || {};
  const operationalReady = Boolean(stages?.OPERATIONAL?.complete);
  const closed = Boolean(process?.is_closed);
  const offboardingRequested = Boolean(
    profileData?.onboarding?.offboarding_requested === true
  );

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
      hint: "Marca esta casilla en el checklist de salida (abajo) para habilitar el cierre.",
      items: [
        { label: "Actas de descargo de herramientas de trabajo", ok: flag("acta_descargo_herramientas") || flag("salida_equipos") },
      ],
    },
    {
      key: "HR",
      title: "Cierre",
      icon: FiUserX,
      done: closed,
      blocked: !operationalReady,
      blockedHint: "Se habilita cuando la etapa operativa esté completa.",
      hint: "Usa “Cerrar y desactivar usuario”: el colaborador pasa a pasivo y pierde el acceso.",
      items: [{ label: "Usuario desactivado y estado pasivo", ok: closed }],
    },
  ];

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

        <ol className="mt-5 grid gap-3 lg:grid-cols-2">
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

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <h4 className="text-sm font-semibold text-slate-900">Cierre de la salida</h4>
          <p className="mt-1 text-xs text-slate-600">
            {operationalReady
              ? "El colaborador pasa a pasivo y pierde el acceso a SPI."
              : "Se habilita cuando la etapa operativa esté completa."}
          </p>
        </div>
        <Button
          type="button"
          variant="secondary"
          onClick={() => closeMutation.mutate()}
          disabled={!operationalReady || closed || closeMutation.isPending}
          leftIcon={<FiLock title="Icono de cierre de offboarding" />}
          aria-label="Cerrar proceso de offboarding y desactivar usuario"
        >
          {closeMutation.isPending ? "Cerrando..." : closed ? "Cerrado" : "Cerrar y desactivar usuario"}
        </Button>
      </div>
    </motion.div>
  );
};

export default OffboardingWorkspace;
