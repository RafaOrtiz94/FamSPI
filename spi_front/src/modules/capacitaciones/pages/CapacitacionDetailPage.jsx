import React, { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  FiAlertCircle,
  FiArrowLeft,
  FiBarChart2,
  FiBookOpen,
  FiCalendar,
  FiCheck,
  FiCheckCircle,
  FiChevronLeft,
  FiChevronRight,
  FiClock,
  FiCopy,
  FiDownload,
  FiEdit2,
  FiEdit3,
  FiExternalLink,
  FiFileText,
  FiList,
  FiMapPin,
  FiRefreshCw,
  FiSave,
  FiSearch,
  FiSend,
  FiTarget,
  FiUpload,
  FiUser,
  FiUsers,
  FiVideo,
  FiXCircle,
} from "react-icons/fi";
import { useTraining, useTrainingActions } from "../hooks/useTrainings";
import {
  TRAINING_MODALITY,
  TRAINING_STATUS,
  TRAINING_TYPE,
  TrainingSignatureProgress,
} from "../components/TrainingStatusBadge";
import TrainingCreateModal from "../components/TrainingCreateModal";
import { useAuth } from "../../../core/auth/AuthContext";
import ReasonModal, { useConfirmDialog } from "../../../core/ui/components/ReasonModal";
import {
  AnimatedTabs,
  EmptyIllustrated,
  HeroButton,
  PageHero,
  SectionCard,
} from "../../../core/ui/components/PageKit";

// ─── Etapas ──────────────────────────────────────────────────────────────────

const PIPELINE = [
  { id: 1, label: "Agenda",       icon: FiCalendar },
  { id: 2, label: "Asistencia",   icon: FiUsers },
  { id: 3, label: "Contenido",    icon: FiEdit2 },
  { id: 4, label: "Estadísticas", icon: FiBarChart2 },
  { id: 5, label: "Actas",        icon: FiFileText },
  { id: 6, label: "Firmas",       icon: FiCheckCircle },
];

const ATT_STATUS = {
  attended: { label: "Asistió",       cls: "border-emerald-200 bg-emerald-50 text-emerald-700" },
  absent:   { label: "No asistió",    cls: "border-rose-200 bg-rose-50 text-rose-700" },
  assigned: { label: "Sin confirmar", cls: "border-slate-200 bg-slate-50 text-slate-600" },
};

// Estados de signature-workflows que siguen en curso.
const ACTIVE_WORKFLOW_STATUSES = ["prepared", "sent", "in_progress", "partially_signed"];
const EXT_ROLES = new Set(["ing_servicio_ext", "esp_app_ext"]);

// ─── Utilidades ──────────────────────────────────────────────────────────────

function formatDate(d) {
  if (!d) return "Sin fecha";
  return new Date(d).toLocaleDateString("es-EC", { weekday: "long", day: "2-digit", month: "long", year: "numeric", timeZone: "UTC" });
}

function formatDuration(hours) {
  if (!hours) return null;
  const totalMin = Math.round(Number(hours) * 60);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

// "Empieza en 2 d 3 h" (se actualiza cada 30 s).
function useStartsIn(date, time) {
  const [label, setLabel] = useState(null);
  useEffect(() => {
    if (!date) { setLabel(null); return undefined; }
    const target = new Date(`${String(date).split("T")[0]}T${time || "00:00"}`);
    const tick = () => {
      const diff = target - new Date();
      if (diff <= 0) { setLabel("Ya comenzó"); return; }
      const d = Math.floor(diff / 86400000);
      const h = Math.floor((diff % 86400000) / 3600000);
      const m = Math.floor((diff % 3600000) / 60000);
      setLabel(`Empieza en ${d ? `${d} d ` : ""}${d || h ? `${h} h ` : ""}${d ? "" : `${m} min`}`.trim());
    };
    tick();
    const id = setInterval(tick, 30000);
    return () => clearInterval(id);
  }, [date, time]);
  return label;
}

const textareaCls =
  "w-full resize-none rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none transition " +
  "placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 read-only:bg-slate-50";

function Btn({ onClick, disabled, loading, icon: Icon, children, variant = "primary" }) {
  const variants = {
    primary:   "bg-blue-600 text-white hover:bg-blue-700",
    secondary: "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
    danger:    "border border-rose-200 bg-white text-rose-700 hover:bg-rose-50",
  };
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || loading}
      className={`inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-[36px] ${variants[variant]}`}
    >
      {loading ? <FiRefreshCw size={14} className="animate-spin" /> : Icon && <Icon size={14} />}
      {children}
    </button>
  );
}

function InfoItem({ icon: Icon, label, children }) {
  if (!children) return null;
  return (
    <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
      <dt className="flex w-32 flex-none items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
        <Icon size={12} aria-hidden="true" /> {label}
      </dt>
      <dd className="text-sm text-slate-800">{children}</dd>
    </div>
  );
}

function Notice({ tone = "emerald", icon: Icon = FiCheckCircle, children }) {
  const tones = {
    emerald: "border-emerald-200 bg-emerald-50 text-emerald-700",
    amber:   "border-amber-200 bg-amber-50 text-amber-800",
    rose:    "border-rose-200 bg-rose-50 text-rose-700",
    sky:     "border-sky-100 bg-sky-50 text-sky-800",
  };
  return (
    <div role={tone === "rose" ? "alert" : undefined} className={`flex items-start gap-2 rounded-2xl border px-4 py-3 text-sm ${tones[tone]}`}>
      <Icon size={16} className="mt-0.5 flex-none" /> <div className="min-w-0">{children}</div>
    </div>
  );
}

function PersonRow({ name, cargo, right }) {
  return (
    <div className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex h-9 w-9 flex-none items-center justify-center rounded-full bg-sky-50 text-xs font-bold text-sky-700">
          {(name || "?")[0]}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium text-slate-800">{name}</span>
          {cargo && <span className="block truncate text-xs text-slate-600">{cargo}</span>}
        </span>
      </div>
      {right}
    </div>
  );
}

// Agrupa por área del organigrama (orden del organigrama; externos y sin área al final).
function groupByArea(list) {
  const groups = new Map();
  list.forEach((a) => {
    const name = a.is_external ? "Externos" : a.org_area || "Fuera del organigrama";
    const sort = a.is_external ? 10001 : a.org_area ? Number(a.org_area_sort ?? 0) : 10000;
    if (!groups.has(name)) groups.set(name, { name, sort, people: [] });
    groups.get(name).people.push(a);
  });
  return [...groups.values()].sort((x, y) => x.sort - y.sort || x.name.localeCompare(y.name));
}

// SectionCard no rellena el cuerpo: se envuelve aquí.
function Card({ children, className = "", ...props }) {
  return (
    <SectionCard {...props} className={`min-w-0 ${className}`}>
      <div className="p-4 sm:p-5">{children}</div>
    </SectionCard>
  );
}

function Locked({ prev }) {
  return (
    <EmptyIllustrated
      icon={FiClock}
      tone="slate"
      title="Esta etapa aún no está disponible"
      description={`Completa la etapa de ${prev} para continuar.`}
    />
  );
}

// ─── Página ──────────────────────────────────────────────────────────────────

export default function CapacitacionDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const isExtUser = EXT_ROLES.has(String(user?.role || user?.scope || "").toLowerCase());
  const [confirm, confirmDialog] = useConfirmDialog();

  const trainingId = id ? parseInt(id, 10) : null;
  const { training, loading, error, reload } = useTraining(trainingId);
  const actions = useTrainingActions(null);

  const [activeStage, setActiveStage] = useState(null);
  const initDone = useRef(false);
  const [showEdit, setShowEdit] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [notice, setNotice] = useState(null);
  const [actionError, setActionError] = useState(null);

  const [attendance, setAttendance] = useState({});
  const [savingAtt, setSavingAtt] = useState(false);
  const [attQuery, setAttQuery] = useState("");
  const [showCancel, setShowCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [showRepeat, setShowRepeat] = useState(false);
  const [savingRepeat, setSavingRepeat] = useState(false);
  const hasAttEdits = Object.keys(attendance).length > 0;

  // Al repetir se navega a otra capacitación en la misma pantalla: se reinicia.
  useEffect(() => {
    initDone.current = false;
    setActiveStage(null);
    setAttendance({});
  }, [trainingId]);

  // Aviso del navegador si se cierra o recarga con asistencia sin guardar.
  useEffect(() => {
    if (!hasAttEdits) return undefined;
    const onUnload = (e) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [hasAttEdits]);

  const [closure, setClosure] = useState({
    material: "", objectives: "", observations: "", conclusions: "",
    observaciones_inasistentes: "", conclusiones_inasistentes: "",
  });
  const [savingClosure, setSavingC] = useState(false);

  const fileRef = useRef(null);
  const manualSignedFileRef = useRef(null);
  const absentManualSignedFileRef = useRef(null);
  const [busyMap, setBusyMap] = useState({});
  const [heavyOp, setHeavyOp] = useState(null);

  useEffect(() => {
    if (!training) return;
    setClosure({
      material: training.material || "",
      objectives: training.objectives || "",
      observations: training.observations || "",
      conclusions: training.conclusions || "",
      observaciones_inasistentes: training.observaciones_inasistentes || "",
      conclusiones_inasistentes: training.conclusiones_inasistentes || "",
    });
  }, [training]);

  // ── Estado derivado ──────────────────────────────────────────────────────
  // is_owner lo calcula el backend (incluye admin).
  const isOwner = !!training?.is_owner;
  const canManage = isOwner && !isExtUser;
  const canOpenActaDocuments = Number(training?.created_by) === Number(user?.id) && !isExtUser;
  const canEdit = canManage && ["draft", "scheduled"].includes(training?.status);

  const attendees = training?.attendees || [];
  const getAttendeeName = (a) => String(a?.user_fullname_current || a?.name_snapshot || "").toUpperCase() || "Sin nombre";
  const isCancelled = training?.status === "cancelled";
  const absentees = attendees.filter((a) => a.attendance_status === "absent");
  const totalConvocados = attendees.length;
  const totalAsistentes = attendees.filter((a) => a.attendance_status === "attended").length;
  const totalAusentes = absentees.length;
  const pctAsistencia = totalConvocados > 0 ? Math.round((totalAsistentes / totalConvocados) * 100) : 0;
  const pctInasistencia = totalConvocados > 0 ? Math.round((totalAusentes / totalConvocados) * 100) : 0;

  const hasAttendanceMarked = attendees.some((a) => a.attendance_status !== "assigned");
  const hasClosure = ["observations", "conclusions", "observaciones_inasistentes", "conclusiones_inasistentes"]
    .some((k) => String(training?.[k] || "").trim());
  const canSaveClosure = ["observations", "conclusions", "observaciones_inasistentes", "conclusiones_inasistentes"]
    .some((k) => String(closure[k] || "").trim());
  const mainActaExists = !!training?.acta_drive_url;
  const absentActaExists = !!training?.absent_acta_drive_url;
  const mainSigned = training?.signature_workflow_status === "completed";
  const absentSigned = training?.absent_workflow_status === "completed";
  const mainManualSignedUrl = training?.manual_signed_drive_url || "";
  const absentManualSignedUrl = training?.absent_manual_signed_drive_url || "";
  const mainSignatureComplete = mainSigned || !!mainManualSignedUrl;
  const absentSignatureComplete = absentSigned || !!absentManualSignedUrl;
  const currentUserAttendee = attendees.find((a) => Number(a.user_id) === Number(user?.id));
  const mainWorkflowActive = ACTIVE_WORKFLOW_STATUSES.includes(training?.signature_workflow_status);
  const absentWorkflowActive = ACTIVE_WORKFLOW_STATUSES.includes(training?.absent_workflow_status);
  const attendeeHasSignatureInboxAction =
    (mainWorkflowActive && currentUserAttendee?.signature_status !== "signed") ||
    (absentWorkflowActive && currentUserAttendee?.attendance_status === "absent" && currentUserAttendee?.absent_signature_status !== "signed");
  // Firmantes del acta principal: como getMainActaSigners del backend.
  const attendedList = attendees.filter((a) => a.attendance_status === "attended");
  const mainSigners = attendedList.length ? attendedList : attendees.filter((a) => !["absent", "cancelled"].includes(a.attendance_status));
  const mainSignedCount = mainSigners.filter((a) => a.signature_status === "signed").length;
  const absentSignedCount = absentees.filter((a) => a.absent_signature_status === "signed").length;
  const isExternaInstructor = training?.type === "externa_instructor";
  const externalSignedActaUrl = training?.external_signed_drive_url || training?.external_signed_acta_url || "";

  const stageDone = {
    1: true,
    2: hasAttendanceMarked,
    3: hasClosure,
    4: hasClosure,
    5: mainActaExists && (totalAusentes === 0 || absentActaExists),
    6: mainSignatureComplete && (totalAusentes === 0 || absentSignatureComplete),
  };
  const stageAccessible = { 1: true, 2: true, 3: stageDone[2], 4: stageDone[3], 5: stageDone[4], 6: stageDone[5] };
  const computedStage = [1, 2, 3, 4, 5, 6].find((s) => stageAccessible[s] && !stageDone[s]) ?? 6;
  const startsIn = useStartsIn(training?.scheduled_date, training?.scheduled_time_start);

  useEffect(() => {
    if (!training || initDone.current) return;
    initDone.current = true;
    // Antes de realizarse, lo útil es la agenda (tema, objetivo, alcance).
    setActiveStage(training.status === "scheduled" && !hasAttendanceMarked ? 1 : computedStage);
  }, [training]); // eslint-disable-line react-hooks/exhaustive-deps

  const canGo = (s) => stageAccessible[s] || stageDone[s];
  const goNext = () => { const n = activeStage + 1; if (n <= 6 && canGo(n)) setActiveStage(n); };
  const goPrev = () => { if (activeStage > 1) setActiveStage((s) => s - 1); };

  // ── Acciones ─────────────────────────────────────────────────────────────
  const errMsg = (err, fallback) => err?.response?.data?.message || fallback;

  const act = async (key, fn, overlay = null, okMsg = null) => {
    setBusyMap((b) => ({ ...b, [key]: true }));
    setActionError(null);
    if (overlay) setHeavyOp(overlay);
    try {
      await fn();
      await reload();
      if (okMsg) setNotice(okMsg);
    } catch (err) {
      setActionError(errMsg(err, "No se pudo completar la acción. Intenta de nuevo."));
    } finally {
      setBusyMap((b) => ({ ...b, [key]: false }));
      setHeavyOp(null);
    }
  };

  const saveEdit = async (payload, selectedIds) => {
    setSavingEdit(true);
    try {
      const current = attendees.filter((a) => a.user_id && !a.is_external);
      const removed = current.filter((a) => !selectedIds.includes(a.user_id));
      const added = selectedIds.filter((uid) => !current.some((a) => a.user_id === uid));
      // Orden: quitar → actualizar (aviso a los que quedan) → agregar (invitación a los nuevos).
      for (const a of removed) await actions.removeAttendee(trainingId, a.id);
      await actions.update(trainingId, payload);
      if (added.length) await actions.addAttendees(trainingId, added);
      setShowEdit(false);
      await reload();
      setNotice("Cambios guardados. Si cambió la fecha, el lugar o la agenda, los participantes recibieron el aviso.");
    } finally {
      setSavingEdit(false);
    }
  };

  const saveAttendance = async () => {
    setSavingAtt(true);
    setActionError(null);
    try {
      const records = Object.entries(attendance).map(([attId, status]) => ({ attendeeId: Number(attId), status }));
      if (records.length > 0) await actions.markAttendance(trainingId, records);
      setAttendance({});
      await reload();
      setNotice("Asistencia guardada.");
      goNext();
    } catch (err) {
      setActionError(errMsg(err, "No se pudo guardar la asistencia. Intenta de nuevo."));
    } finally {
      setSavingAtt(false);
    }
  };

  const saveClosure = async () => {
    setSavingC(true);
    setActionError(null);
    try {
      await actions.update(trainingId, Object.fromEntries(Object.entries(closure).map(([k, v]) => [k, v || null])));
      await reload();
      setNotice("Contenido guardado.");
      goNext();
    } catch (err) {
      setActionError(errMsg(err, "No se pudo guardar el contenido. Intenta de nuevo."));
    } finally {
      setSavingC(false);
    }
  };

  const handleCancel = async (reason) => {
    setCancelling(true);
    try {
      await actions.cancel(trainingId, reason);
      navigate("/dashboard/capacitaciones");
    } catch (err) {
      setShowCancel(false);
      setActionError(errMsg(err, "No se pudo cancelar la capacitación."));
    } finally {
      setCancelling(false);
    }
  };

  const saveRepeat = async (payload) => {
    setSavingRepeat(true);
    try {
      const created = await actions.create(payload);
      setShowRepeat(false);
      if (created?.id) navigate(`/dashboard/capacitaciones/${created.id}`);
      else navigate("/dashboard/capacitaciones");
    } finally {
      setSavingRepeat(false);
    }
  };

  const goBack = async () => {
    if (hasAttEdits && !(await confirm({
      title: "Salir sin guardar la asistencia",
      description: "Marcaste asistencia que aún no guardas. Si sales, se perderá.",
      confirmLabel: "Salir sin guardar",
      destructive: true,
    }))) return;
    navigate("/dashboard/capacitaciones");
  };

  const onFile = (key, ref, fn, okMsg) => async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await act(key, () => fn(trainingId, file), null, okMsg);
    if (ref.current) ref.current.value = "";
  };

  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(t);
  }, [notice]);

  // ── Carga / error ────────────────────────────────────────────────────────
  if (loading && !training) {
    return (
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
        <div className="h-40 animate-pulse rounded-3xl bg-slate-100" />
        <div className="h-12 animate-pulse rounded-2xl bg-slate-100" />
        <div className="h-72 animate-pulse rounded-3xl bg-slate-100" />
      </div>
    );
  }

  if (error || !training) {
    return (
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-4">
        <EmptyIllustrated
          icon={FiBookOpen}
          tone="rose"
          title="No pudimos abrir esta capacitación"
          description="Puede que ya no exista o que no tengas acceso. Vuelve a la lista e intenta de nuevo."
          action={<Btn icon={FiArrowLeft} variant="secondary" onClick={() => navigate("/dashboard/capacitaciones")}>Volver a capacitaciones</Btn>}
        />
      </div>
    );
  }

  const allAttMarked = attendees.length > 0 && attendees.every((a) => {
    const st = attendance[a.id] ?? a.attendance_status ?? "assigned";
    return st === "attended" || st === "absent";
  });
  const allAttended = attendees.length > 0 && attendees.every((a) => (attendance[a.id] ?? a.attendance_status) === "attended");
  const attCount = attendees.reduce((acc, a) => {
    const st = attendance[a.id] ?? a.attendance_status ?? "assigned";
    acc[st === "attended" || st === "absent" ? st : "assigned"] += 1;
    return acc;
  }, { attended: 0, absent: 0, assigned: 0 });
  const attQ = attQuery.trim().toLowerCase();
  const attVisible = attQ
    ? attendees.filter((a) => [getAttendeeName(a), a.cargo_snapshot, a.org_area].some((v) => String(v || "").toLowerCase().includes(attQ)))
    : attendees;
  const agenda = (training.topics || []).filter(Boolean);
  const time = [training.scheduled_time_start, training.scheduled_time_end].filter(Boolean).map((t) => String(t).slice(0, 5)).join(" a ");
  const statusLabel = TRAINING_STATUS[training.status]?.label || "Sin estado";

  // ── Etapas ───────────────────────────────────────────────────────────────
  const renderStage = () => {
    if (activeStage === 1) return (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        <div className="min-w-0 space-y-4 lg:col-span-3">
          <Card index={2} icon={FiTarget} tone="bg-blue-50 text-blue-600" title="Lo que reciben los participantes"
            subtitle="Sale en la invitación de Calendar, el correo y el aviso del celular"
            actions={canEdit && <Btn icon={FiEdit3} variant="secondary" onClick={() => setShowEdit(true)}>Editar</Btn>}>
            <dl className="space-y-4">
              <InfoItem icon={FiBookOpen} label="Tema">{training.title}</InfoItem>
              <InfoItem icon={FiTarget} label="Objetivo">
                {training.objectives || <span className="text-slate-600">Por definir</span>}
              </InfoItem>
              <InfoItem icon={FiMapPin} label="Alcance">
                {training.description || <span className="text-slate-600">Por definir</span>}
              </InfoItem>
              <InfoItem icon={FiList} label="Agenda">
                {agenda.length ? (
                  <ol className="list-decimal space-y-1 pl-5">{agenda.map((t, i) => <li key={i}>{t}</li>)}</ol>
                ) : <span className="text-slate-600">Por definir</span>}
              </InfoItem>
            </dl>
            {canEdit && (!training.objectives || !training.description || !agenda.length) && (
              <div className="mt-4">
                <Notice tone="amber" icon={FiAlertCircle}>
                  Faltan datos de la invitación. Complétalos con Editar: los participantes recibirán el aviso con la información nueva.
                </Notice>
              </div>
            )}
          </Card>

          <Card index={3} icon={FiUsers} tone="bg-indigo-50 text-indigo-600" title={`Participantes convocados (${totalConvocados})`}>
            {attendees.length === 0 ? (
              <p className="text-sm text-slate-600">No hay participantes. {canEdit ? "Agrégalos con Editar." : ""}</p>
            ) : (
              <div className="space-y-3">
                {groupByArea(attendees).map((g) => (
                  <details key={g.name} open className="group overflow-hidden rounded-2xl border border-slate-200">
                    <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-2 bg-slate-50 px-4 py-2">
                      <span className="flex min-w-0 items-center gap-2 text-sm font-semibold text-slate-800">
                        <FiChevronRight size={14} className="flex-none transition group-open:rotate-90" aria-hidden="true" />
                        <span className="truncate">{g.name}</span>
                      </span>
                      <span className="flex-none rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-slate-600">
                        {g.people.length} {g.people.length === 1 ? "persona" : "personas"}
                      </span>
                    </summary>
                    <div className="divide-y divide-slate-100 border-t border-slate-200">
                      {g.people.map((a) => (
                        <PersonRow key={a.id} name={getAttendeeName(a)} cargo={a.cargo_snapshot || (a.is_external ? "Externo" : null)} />
                      ))}
                    </div>
                  </details>
                ))}
              </div>
            )}
          </Card>
        </div>

        <Card index={4} icon={FiCalendar} tone="bg-sky-50 text-sky-600" title="Cuándo y dónde" className="lg:col-span-2 lg:self-start">
          <dl className="space-y-3">
            <InfoItem icon={FiCalendar} label="Fecha">{formatDate(training.scheduled_date)}</InfoItem>
            <InfoItem icon={FiClock} label="Horario">{time || null}</InfoItem>
            <InfoItem icon={FiClock} label="Duración">{formatDuration(training.duration_hours)}</InfoItem>
            <InfoItem icon={FiMapPin} label="Lugar">{[TRAINING_MODALITY[training.modality], training.location].filter(Boolean).join(" · ")}</InfoItem>
            <InfoItem icon={FiUser} label="Instructor">{training.trainer_name || training.trainer_user_name}</InfoItem>
            <InfoItem icon={FiFileText} label="Material">{training.material}</InfoItem>
            <InfoItem icon={FiFileText} label="Código">{`${training.code}${training.area ? ` · ${training.area}` : ""}`}</InfoItem>
          </dl>
          {!isCancelled && (training.calendar_event_link || training.meet_link) && (
            <div className="mt-4 grid gap-2">
              {training.meet_link && (
                <a href={training.meet_link} target="_blank" rel="noopener noreferrer"
                  className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 active:scale-[0.97]">
                  <FiVideo size={14} /> Unirse por Google Meet
                </a>
              )}
              {training.calendar_event_link && (
                <a href={training.calendar_event_link} target="_blank" rel="noopener noreferrer"
                  className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 active:scale-[0.97]">
                  <FiCalendar size={14} /> Ver en Google Calendar
                </a>
              )}
            </div>
          )}
        </Card>
      </div>
    );

    if (activeStage === 2) return (
      <Card index={2} icon={FiUsers} tone="bg-blue-50 text-blue-600" title="Asistencia"
        subtitle={canManage ? "Marca quién asistió y quién no; al guardar pasas al contenido." : "Registro de asistencia de la capacitación."}
        actions={canManage && !isCancelled && (
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
            {/* Marca a todos como "Asistió"; luego se corrige a quien faltó y se guarda. */}
            <Btn icon={FiCheckCircle} variant="secondary" disabled={savingAtt || attendees.length === 0 || allAttended}
              onClick={() => setAttendance(Object.fromEntries(attendees.map((a) => [a.id, "attended"])))}>
              Asistieron todos
            </Btn>
            <Btn icon={FiSave} loading={savingAtt} disabled={!allAttMarked || (!hasAttEdits && hasAttendanceMarked)} onClick={saveAttendance}>
              {savingAtt ? "Guardando…" : "Guardar asistencia"}
            </Btn>
          </div>
        )}>
        {attendees.length > 0 && (
          <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap gap-2" aria-live="polite">
              <span className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${ATT_STATUS.attended.cls}`}>{attCount.attended} asistieron</span>
              <span className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${ATT_STATUS.absent.cls}`}>{attCount.absent} no asistieron</span>
              {attCount.assigned > 0 && (
                <span className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${ATT_STATUS.assigned.cls}`}>{attCount.assigned} sin marcar</span>
              )}
              {hasAttEdits && (
                <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">Cambios sin guardar</span>
              )}
            </div>
            {attendees.length > 8 && (
              <label className="relative block sm:w-64">
                <FiSearch size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" aria-hidden="true" />
                <input type="search" value={attQuery} onChange={(e) => setAttQuery(e.target.value)} placeholder="Buscar persona, cargo o área"
                  aria-label="Buscar participante"
                  className="min-h-[40px] w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-800 outline-none transition placeholder:text-slate-500 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20" />
              </label>
            )}
          </div>
        )}
        {attendees.length === 0 ? (
          <p className="text-sm text-slate-600">No hay participantes registrados.</p>
        ) : attVisible.length === 0 ? (
          <p className="text-sm text-slate-600">Nadie coincide con «{attQuery}».</p>
        ) : (
          <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200">
            {attVisible.map((a) => {
              const current = attendance[a.id] ?? a.attendance_status ?? "assigned";
              return (
                <PersonRow key={a.id} name={getAttendeeName(a)} cargo={a.cargo_snapshot}
                  right={canManage && !isCancelled ? (
                    <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 sm:w-64" role="group" aria-label={`Asistencia de ${getAttendeeName(a)}`}>
                      {["attended", "absent"].map((v) => (
                        <button key={v} type="button" aria-pressed={current === v}
                          onClick={() => setAttendance((p) => ({ ...p, [a.id]: v }))}
                          className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold transition ${current === v ? `border ${ATT_STATUS[v].cls}` : "text-slate-600 hover:bg-white"}`}>
                          {ATT_STATUS[v].label}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <span className={`self-start rounded-full border px-2.5 py-0.5 text-xs font-semibold sm:self-auto ${ATT_STATUS[current].cls}`}>{ATT_STATUS[current].label}</span>
                  )} />
              );
            })}
          </div>
        )}
        {canManage && !allAttMarked && attendees.length > 0 && (
          <p className="mt-3 text-xs text-slate-600">Marca a todos los participantes para poder guardar.</p>
        )}
      </Card>
    );

    if (activeStage === 3) {
      if (!stageAccessible[3]) return <Locked prev="Asistencia" />;
      const field = (key, label, placeholder, rows = 2) => (
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-slate-700">{label}</span>
          <textarea rows={rows} className={textareaCls} placeholder={placeholder} readOnly={!canManage}
            value={closure[key]} onChange={(e) => setClosure((c) => ({ ...c, [key]: e.target.value }))} />
        </label>
      );
      return (
        <Card index={2} icon={FiEdit2} tone="bg-blue-50 text-blue-600" title="Contenido de la capacitación"
          subtitle="Esta información aparece en las actas oficiales."
          actions={canManage && !isCancelled && (
            <Btn icon={FiSave} loading={savingClosure} disabled={!canSaveClosure} onClick={saveClosure}>
              {savingClosure ? "Guardando…" : "Guardar y continuar"}
            </Btn>
          )}>
          <div className="space-y-4">
            {field("objectives", "Objetivo", "¿Qué aprendieron o lograron los participantes?", 3)}
            {field("material", "Material utilizado", "Diapositivas, manuales, videos, equipos…", 1)}
            {field("observations", "Observaciones", "Cómo se desarrolló la actividad…")}
            {field("conclusions", "Conclusiones", "¿Qué conclusiones se obtuvieron?")}
            {totalAusentes > 0 && (
              <div className="space-y-4 rounded-2xl border border-amber-200 bg-amber-50/50 p-4">
                <p className="text-sm font-semibold text-amber-800">
                  Para el acta de inasistentes ({totalAusentes} {totalAusentes === 1 ? "persona" : "personas"})
                </p>
                {field("observaciones_inasistentes", "Observaciones para inasistentes", "Cómo se justifica la inasistencia o qué acciones tomar…")}
                {field("conclusiones_inasistentes", "Conclusiones para inasistentes", "Conclusiones para quienes no asistieron…")}
              </div>
            )}
            {!canSaveClosure && canManage && (
              <p className="text-xs text-slate-600">Escribe al menos observaciones o conclusiones para continuar.</p>
            )}
          </div>
        </Card>
      );
    }

    if (activeStage === 4) {
      if (!stageAccessible[4]) return <Locked prev="Contenido" />;
      const stats = [
        { label: "Convocados", val: totalConvocados, cls: "text-slate-900" },
        { label: "Asistieron", val: totalAsistentes, cls: "text-emerald-600" },
        { label: "No asistieron", val: totalAusentes, cls: "text-rose-600" },
        { label: "Asistencia", val: `${pctAsistencia} %`, cls: "text-blue-600" },
        { label: "Inasistencia", val: `${pctInasistencia} %`, cls: "text-amber-600" },
      ];
      return (
        <Card index={2} icon={FiBarChart2} tone="bg-sky-50 text-sky-600" title="Estadísticas" subtitle="Calculadas con la asistencia registrada.">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {stats.map((s) => (
              <div key={s.label} className="rounded-2xl border border-slate-200 bg-white p-4 text-center">
                <p className={`text-2xl font-semibold ${s.cls}`}>{s.val}</p>
                <p className="mt-1 text-xs text-slate-600">{s.label}</p>
              </div>
            ))}
          </div>
          <div className="mt-4">
            <div className="mb-1 flex justify-between text-xs text-slate-600"><span>Tasa de asistencia</span><span className="font-semibold">{pctAsistencia} %</span></div>
            <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full bg-emerald-500 transition-all duration-500" style={{ width: `${pctAsistencia}%` }} />
            </div>
          </div>
          <div className="mt-4 divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200">
            {attendees.map((a) => {
              const cfg = ATT_STATUS[a.attendance_status || "assigned"];
              return <PersonRow key={a.id} name={getAttendeeName(a)} cargo={a.cargo_snapshot}
                right={<span className={`self-start rounded-full border px-2.5 py-0.5 text-xs font-semibold sm:self-auto ${cfg.cls}`}>{cfg.label}</span>} />;
            })}
          </div>
        </Card>
      );
    }

    if (activeStage === 5) {
      if (!stageAccessible[5]) return <Locked prev="Contenido" />;
      return (
        <div className="space-y-4">
          <Card index={2} icon={FiFileText} tone="bg-blue-50 text-blue-600" title="Acta de asistentes"
            subtitle={isExternaInstructor ? "Descárgala, haz que el instructor la firme en papel y súbela." : "Datos del evento y lista de asistentes."}>
            <div className="flex flex-wrap gap-2">
              {canManage && (
                <Btn icon={mainActaExists ? FiRefreshCw : FiDownload} loading={busyMap.genMain} variant={mainActaExists ? "secondary" : "primary"}
                  onClick={() => act("genMain", () => actions.generateActa(trainingId),
                    { title: "Generando acta", subtitle: "Preparando el documento en Google Docs. Puede tardar unos segundos." }, "Acta generada.")}>
                  {mainActaExists ? "Regenerar acta" : "Generar acta de asistentes"}
                </Btn>
              )}
              {mainActaExists && canOpenActaDocuments && (
                <Btn icon={FiExternalLink} variant="secondary" onClick={() => window.open(training.acta_drive_url, "_blank")}>Ver acta</Btn>
              )}
            </div>
            {mainActaExists && <div className="mt-3"><Notice>Acta generada y guardada en Google Drive.</Notice></div>}
            {mainActaExists && !canOpenActaDocuments && (
              <p className="mt-2 text-xs text-slate-600">Solo quien generó el acta puede verla o descargarla.</p>
            )}

            {isExternaInstructor && mainActaExists && canManage && (
              <div className="mt-4 border-t border-slate-100 pt-4">
                <p className="mb-2 text-sm font-medium text-slate-700">Firma del instructor externo (en papel)</p>
                <input ref={fileRef} type="file" accept="application/pdf" className="hidden"
                  onChange={onFile("uploadExternal", fileRef, actions.uploadExternalActa, "Acta firmada por el instructor cargada.")} />
                {externalSignedActaUrl && <div className="mb-3"><Notice>Acta firmada cargada; ya puedes enviarla a firmas.</Notice></div>}
                <div className="flex flex-wrap gap-2">
                  <Btn icon={FiUpload} loading={busyMap.uploadExternal} variant={externalSignedActaUrl ? "secondary" : "primary"} onClick={() => fileRef.current?.click()}>
                    {externalSignedActaUrl ? "Reemplazar firmada" : "Subir acta firmada"}
                  </Btn>
                  {externalSignedActaUrl && canOpenActaDocuments && (
                    <Btn icon={FiExternalLink} variant="secondary" onClick={() => window.open(externalSignedActaUrl, "_blank")}>Ver firmada</Btn>
                  )}
                </div>
              </div>
            )}
          </Card>

          {totalAusentes > 0 && (
            <Card index={3} icon={FiFileText} tone="bg-amber-50 text-amber-600"
              title={`Acta de inasistentes (${totalAusentes})`}
              subtitle="Quienes no asistieron la firman para certificar que recibieron el material.">
              <div className="flex flex-wrap gap-2">
                {canManage && (
                  <Btn icon={absentActaExists ? FiRefreshCw : FiDownload} loading={busyMap.genAbsent} variant={absentActaExists ? "secondary" : "primary"}
                    onClick={() => act("genAbsent", () => actions.generateAbsentActa(trainingId),
                      { title: "Generando acta de inasistentes", subtitle: "Preparando el documento en Google Docs. Puede tardar unos segundos." }, "Acta de inasistentes generada.")}>
                    {absentActaExists ? "Regenerar acta" : "Generar acta de inasistentes"}
                  </Btn>
                )}
                {absentActaExists && canOpenActaDocuments && (
                  <Btn icon={FiExternalLink} variant="secondary" onClick={() => window.open(training.absent_acta_drive_url, "_blank")}>Ver acta</Btn>
                )}
              </div>
              {absentActaExists && <div className="mt-3"><Notice>Acta de inasistentes generada.</Notice></div>}
            </Card>
          )}
        </div>
      );
    }

    if (activeStage === 6) {
      if (!stageAccessible[6]) return <Locked prev="Actas" />;
      if (!canManage) return (
        <Card index={2} icon={FiCheckCircle} tone={stageDone[6] ? "bg-emerald-50 text-emerald-600" : "bg-blue-50 text-blue-600"}
          title={stageDone[6] ? "Firmas completas" : "Firmas en curso"}
          actions={attendeeHasSignatureInboxAction && <Btn icon={FiExternalLink} onClick={() => navigate("/dashboard/signatures/inbox")}>Ir a firmar</Btn>}>
          <p className="text-sm text-slate-700">
            {attendeeHasSignatureInboxAction
              ? "Tienes una solicitud de firma activa. Entra a tu bandeja para firmar el documento."
              : stageDone[6]
                ? "Los registros oficiales de esta capacitación ya están completos."
                : "Cuando sea tu turno, la solicitud aparecerá en tu bandeja de firmas."}
          </p>
        </Card>
      );

      const signBlock = ({ key, tone, title, inFirma, firmada, complete, actaExists, total, signed, label, onSend, onRemind, manualUrl, manualRef, onManual, uploadKey, blocked }) => (
        <Card index={key === "main" ? 2 : 3} icon={FiSend} tone={tone} title={title}
          subtitle={firmada ? "Todas las firmas están completas." : inFirma ? "Enviada; esperando las firmas." : blocked || "Se envía un enlace de firma digital a cada persona."}>
          <div className="space-y-4">
            {complete ? (
              <Notice>Registro completo.</Notice>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Btn icon={FiSend} loading={busyMap[`famsign_${key}`]} variant={inFirma ? "secondary" : "primary"}
                  disabled={!actaExists || !!blocked}
                  onClick={() => act(`famsign_${key}`, inFirma ? onRemind : onSend,
                    inFirma
                      ? { title: "Enviando recordatorio", subtitle: "Reenviando el enlace a quienes aún no firman." }
                      : { title: "Enviando solicitudes de firma", subtitle: "Creando el flujo en FamSign y enviando los enlaces." },
                    inFirma ? "Recordatorio enviado a quienes aún no firman." : "Solicitudes de firma enviadas.")}>
                  {inFirma ? "Recordar a quienes no firman" : "Enviar a firmas"}
                </Btn>
              </div>
            )}
            {total > 0 && <TrainingSignatureProgress total={total} signed={signed} label={label} />}
            <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4">
              <p className="text-sm font-medium text-slate-700">¿Firmaron fuera de FamSign?</p>
              <p className="mt-0.5 text-xs text-slate-600">Sube aquí el PDF final firmado.</p>
              <input ref={manualRef} type="file" accept="application/pdf" className="hidden" onChange={onManual} />
              <div className="mt-3 flex flex-wrap gap-2">
                <Btn icon={FiUpload} variant="secondary" loading={busyMap[uploadKey]} disabled={!actaExists} onClick={() => manualRef.current?.click()}>
                  {manualUrl ? "Reemplazar firmado" : "Subir firmado"}
                </Btn>
                {manualUrl && canOpenActaDocuments && (
                  <Btn icon={FiExternalLink} variant="secondary" onClick={() => window.open(manualUrl, "_blank")}>Ver firmado</Btn>
                )}
              </div>
            </div>
          </div>
        </Card>
      );

      return (
        <div className="space-y-4">
          {signBlock({
            key: "main", tone: "bg-blue-50 text-blue-600", title: "Firmas del acta de asistentes",
            inFirma: mainWorkflowActive, firmada: mainSigned, complete: mainSignatureComplete, actaExists: mainActaExists,
            total: mainWorkflowActive || mainSigned ? mainSigners.length : 0, signed: mainSignedCount, label: "asistentes han firmado",
            onSend: () => actions.sendActaToFamSign(trainingId), onRemind: () => actions.remindMain(trainingId),
            manualUrl: mainManualSignedUrl, manualRef: manualSignedFileRef, uploadKey: "uploadManualMain",
            onManual: onFile("uploadManualMain", manualSignedFileRef, actions.uploadManualSignedActa, "Acta firmada cargada."),
            blocked: isExternaInstructor && !externalSignedActaUrl ? "Primero sube el acta firmada por el instructor (etapa Actas)." : null,
          })}
          {totalAusentes > 0 && signBlock({
            key: "absent", tone: "bg-amber-50 text-amber-600", title: "Firmas del acta de inasistentes",
            inFirma: absentWorkflowActive, firmada: absentSigned, complete: absentSignatureComplete, actaExists: absentActaExists,
            total: absentWorkflowActive || absentSigned ? absentees.length : 0, signed: absentSignedCount, label: "inasistentes han firmado",
            onSend: () => actions.sendAbsentToFamSign(trainingId), onRemind: () => actions.remindAbsent(trainingId),
            manualUrl: absentManualSignedUrl, manualRef: absentManualSignedFileRef, uploadKey: "uploadManualAbsent",
            onManual: onFile("uploadManualAbsent", absentManualSignedFileRef, actions.uploadManualSignedAbsentActa, "Acta de inasistentes firmada cargada."),
          })}
          {stageDone[6] && (
            <EmptyIllustrated icon={FiCheckCircle} accents={[FiFileText, FiUsers]} tone="emerald"
              title="Capacitación cerrada" description="Los registros oficiales quedaron completos." />
          )}
        </div>
      );
    }
    return null;
  };

  // ─────────────────────────────────────────────────────────────────────────
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 pb-24">
      {heavyOp && (
        <div className="fixed inset-0 z-[1200] flex items-center justify-center bg-slate-900/40 p-4" role="status" aria-live="polite">
          <div className="flex max-w-sm flex-col items-center gap-3 rounded-3xl border border-slate-200 bg-white px-8 py-7 text-center shadow-xl">
            <FiRefreshCw size={26} className="animate-spin text-blue-600" />
            <p className="text-base font-semibold text-slate-900">{heavyOp.title}</p>
            <p className="text-sm text-slate-600">{heavyOp.subtitle}</p>
          </div>
        </div>
      )}

      <PageHero
        eyebrow={`Capacitación · ${training.code}`}
        title={training.title}
        subtitle={[formatDate(training.scheduled_date), time, TRAINING_MODALITY[training.modality], training.location].filter(Boolean).join(" · ")}
        icon={FiBookOpen}
        accents={[FiCalendar, FiUsers, FiCheckCircle]}
        chips={[
          { icon: isCancelled ? FiXCircle : FiCheckCircle, label: statusLabel },
          { icon: FiUser, label: TRAINING_TYPE[training.type] || "Sin tipo" },
          !isCancelled && training.status === "scheduled" && startsIn ? { icon: FiClock, label: startsIn } : null,
        ]}
        actions={(
          <>
            <HeroButton icon={FiArrowLeft} onClick={goBack}>Volver</HeroButton>
            {canEdit && <HeroButton icon={FiEdit3} primary onClick={() => setShowEdit(true)}>Editar y avisar</HeroButton>}
            {!isExtUser && <HeroButton icon={FiCopy} onClick={() => setShowRepeat(true)}>Repetir</HeroButton>}
            {!isCancelled && canManage && training.status !== "completed" && (
              <HeroButton icon={FiXCircle} onClick={() => setShowCancel(true)} disabled={actions.busy}>Cancelar</HeroButton>
            )}
          </>
        )}
      />

      {notice && <Notice>{notice}</Notice>}
      {actionError && <Notice tone="rose" icon={FiAlertCircle}>{actionError}</Notice>}

      {isCancelled ? (
        <EmptyIllustrated icon={FiXCircle} tone="slate" title="Capacitación cancelada"
          description="Esta capacitación fue cancelada; ya no admite cambios." />
      ) : activeStage !== null && (
        <>
          <AnimatedTabs
            layoutId="training-stage-tabs"
            active={activeStage}
            onChange={(k) => canGo(k) && setActiveStage(k)}
            tabs={PIPELINE.map((s) => ({
              key: s.id,
              label: s.label,
              icon: stageDone[s.id] && s.id !== activeStage ? FiCheck : s.icon,
              disabled: !canGo(s.id),
              title: !canGo(s.id) ? `Completa ${PIPELINE[s.id - 2]?.label || "la etapa anterior"} primero` : undefined,
            }))}
          />

          {renderStage()}

          <div className="flex items-center justify-between gap-2">
            <Btn icon={FiChevronLeft} variant="secondary" disabled={activeStage === 1} onClick={goPrev}>Anterior</Btn>
            <span className="text-xs text-slate-600">Etapa {activeStage} de {PIPELINE.length}</span>
            <button type="button" onClick={goNext} disabled={activeStage === 6 || !canGo(activeStage + 1)}
              className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 active:scale-[0.97] disabled:opacity-50 sm:min-h-[36px]">
              Siguiente <FiChevronRight size={14} />
            </button>
          </div>
        </>
      )}

      <TrainingCreateModal
        open={showEdit}
        mode="edit"
        training={training}
        busy={savingEdit}
        onClose={() => setShowEdit(false)}
        onSubmit={saveEdit}
      />
      <TrainingCreateModal
        open={showRepeat}
        mode="repeat"
        training={training}
        busy={savingRepeat}
        onClose={() => setShowRepeat(false)}
        onSubmit={saveRepeat}
      />
      <ReasonModal
        open={showCancel}
        title="Cancelar capacitación"
        description="Se quitará el evento del calendario de los participantes y les llegará el motivo por correo y aviso. No se puede deshacer."
        confirmLabel="Cancelar y avisar"
        minLength={5}
        destructive
        busy={cancelling}
        onCancel={() => setShowCancel(false)}
        onConfirm={handleCancel}
      />
      {confirmDialog}
    </div>
  );
}
