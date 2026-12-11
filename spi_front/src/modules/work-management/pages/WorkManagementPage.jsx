import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  FiAlertCircle,
  FiCalendar,
  FiExternalLink,
  FiFolder,
  FiArrowRight,
  FiBriefcase,
  FiCheckSquare,
  FiCheckCircle,
  FiClock,
  FiFileText,
  FiFilter,
  FiGrid,
  FiLink2,
  FiList,
  FiMessageSquare,
  FiPaperclip,
  FiPlus,
  FiRefreshCw,
  FiSearch,
  FiSettings,
  FiTrash2,
  FiTarget,
  FiUsers,
  FiUserPlus,
  FiX,
} from "react-icons/fi";

import {
  createBoard,
  createChecklistItem,
  createItemComment,
  createItem,
  createProject,
  createWorkspace,
  updateWorkspace,
  fetchWorkspaceMembers,
  addWorkspaceMember,
  removeWorkspaceMember,
  fetchAssigneeOptions,
  fetchMyWork,
  fetchPortfolioSummary,
  fetchProject,
  fetchProjectBoards,
  fetchProjectItems,
  fetchWorkspaceProjects,
  fetchWorkspaces,
  fetchWorkManagementCollaborators,
  deleteChecklistItem,
  deleteWorkspace,
  deleteProject,
  deleteItem,
  updateItem,
  updateItemAssignees,
  updateChecklistItem,
  addItemSupporter,
  removeItemSupporter,
  uploadItemAttachment,
} from "../../../core/api/workManagementApi";
import { useAuth } from "../../../core/auth/AuthContext";
import Modal from "../../../core/ui/components/Modal";
import { AnimatedTabs, EmptyIllustrated, HeroButton, PageHero, StatTile } from "../../../core/ui/components/PageKit";
import { useConfirmDialog } from "../../../core/ui/components/ReasonModal";
import { useUI } from "../../../core/ui/UIContext";
import { WORKSPACE_PAGE_CLASS } from "../../../core/ui/workspaceLayout";

// Mismo set que MANAGER_ROLES en backend/src/modules/work-management/workManagement.service.js --
// gatea solo la UI (el backend revalida en cada endpoint, esto es solo para no mostrar
// controles que igual el servidor rechazaria).
const WORK_MANAGEMENT_MANAGER_ROLES = new Set([
  "jefe_ti", "jefe_de_ti", "admin", "administrador",
  "gerencia", "gerencia_general", "gerente_general",
  "director", "gerente", "jefe_comercial",
]);

const EMPTY_WORKSPACE_FORM = {
  name: "",
  description: "",
  visibility: "private",
  member_user_ids: [],
};

const EMPTY_PROJECT_FORM = {
  name: "",
  description: "",
  project_type: "general",
  priority: "medium",
  status: "draft",
};

const EMPTY_BOARD_FORM = {
  name: "",
  board_type: "kanban",
};

const EMPTY_ITEM_FORM = {
  title: "",
  description: "",
  item_type: "task",
  priority: "medium",
  status: "todo",
  group_id: "",
  assign_to_me: true,
};

const VIEW_OPTIONS = [
  { id: "board", label: "Tablero", icon: FiGrid },
  { id: "my_work", label: "Mi trabajo", icon: FiCheckCircle },
  { id: "overview", label: "Resumen", icon: FiTarget },
];

const ITEM_STATUS_OPTIONS = [
  { value: "todo", label: "Por hacer" },
  { value: "in_progress", label: "En curso" },
  { value: "done", label: "Hecho" },
  { value: "blocked", label: "Bloqueado" },
  { value: "cancelled", label: "Cancelado" },
];

const ITEM_PRIORITY_OPTIONS = [
  { value: "low", label: "Baja" },
  { value: "medium", label: "Media" },
  { value: "high", label: "Alta" },
  { value: "critical", label: "Crítica" },
];

const ITEM_TYPE_OPTIONS = [
  { value: "task", label: "Tarea" },
  { value: "subtask", label: "Subtarea" },
  { value: "meeting", label: "Reunión" },
  { value: "visit", label: "Visita" },
  { value: "approval", label: "Aprobación" },
  { value: "followup", label: "Seguimiento" },
];

const optionLabel = (options, value, fallback = "Sin dato") => options.find((o) => o.value === value)?.label || fallback;
const PROJECT_STATUS_LABELS = { draft: "Borrador", active: "Activo", on_hold: "En pausa", completed: "Completado", cancelled: "Cancelado" };
const PROJECT_TYPE_LABELS = { general: "General", crm: "Comercial (CRM)", purchase: "Compra", service: "Servicio", operations: "Operaciones" };
const ACCESS_ROLE_LABELS = { owner: "Dueño", admin: "Admin", member: "Miembro", viewer: "Lector" };
const STATUS_DOT = { todo: "bg-amber-400", in_progress: "bg-sky-500", done: "bg-emerald-500", blocked: "bg-rose-500", cancelled: "bg-slate-300" };
const PRIMARY_BTN = "inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white transition hover:bg-blue-700 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-[36px]";
const SECONDARY_BTN = "inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-[36px]";

const boardSelectClass =
  "min-h-9 w-full rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20 disabled:cursor-wait disabled:opacity-60";

const formatDate = (value) => {
  if (!value) return "Sin fecha";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Sin fecha";
  return new Intl.DateTimeFormat("es-EC", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
};

const formatDateTime = (value) => {
  if (!value) return "Sin fecha";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Sin fecha";
  return new Intl.DateTimeFormat("es-EC", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
};

const formatDateInput = (value) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const normalize = (value) => String(value || "").trim().toLowerCase();

const formatLabel = (value, fallback = "Sin dato") => {
  const text = String(value || "").trim();
  if (!text) return fallback;
  return text.replace(/_/g, " ");
};

const getInitials = (value) => {
  const text = String(value || "").trim();
  if (!text) return "U";
  return text
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join("")
    .toUpperCase();
};

const classifyDateBucket = (value) => {
  if (!value) return "Sin fecha";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Sin fecha";

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(date);
  target.setHours(0, 0, 0, 0);
  const diffDays = Math.floor((target.getTime() - today.getTime()) / 86400000);

  if (diffDays < 0) return "Vencido";
  if (diffDays === 0) return "Hoy";
  if (diffDays <= 7) return "Esta semana";
  return "Luego";
};

const statusTone = (status) => {
  const normalized = normalize(status);
  if (normalized.includes("done") || normalized.includes("complete")) {
    return "border-emerald-200 bg-emerald-100 text-emerald-800";
  }
  if (normalized.includes("blocked") || normalized.includes("cancel")) {
    return "border-rose-200 bg-rose-100 text-rose-800";
  }
  if (normalized.includes("progress") || normalized.includes("active")) {
    return "border-sky-200 bg-sky-100 text-sky-800";
  }
  return "border-amber-200 bg-amber-100 text-amber-800";
};

const priorityTone = (priority) => {
  const normalized = normalize(priority);
  if (normalized === "critical" || normalized === "high") {
    return "border-orange-200 bg-orange-100 text-orange-800";
  }
  if (normalized === "medium") {
    return "border-violet-200 bg-violet-100 text-violet-800";
  }
  return "border-teal-200 bg-teal-100 text-teal-800";
};

const SectionBadge = ({ children, tone = "neutral" }) => {
  const className =
    tone === "success"
      ? "border-emerald-200 bg-emerald-100 text-emerald-800"
      : tone === "danger"
      ? "border-rose-200 bg-rose-100 text-rose-800"
      : tone === "info"
      ? "border-cyan-200 bg-cyan-100 text-cyan-800"
      : tone === "warm"
      ? "border-orange-200 bg-orange-100 text-orange-800"
      : "border-slate-200 bg-white text-slate-700";

  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold leading-none ${className}`}
    >
      {children}
    </span>
  );
};

const EmptyBlock = ({ title, detail, action }) => (
  <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-8 text-center shadow-sm">
    <FiList className="mx-auto h-7 w-7 text-slate-300" aria-hidden="true" />
    <h3 className="mt-3 text-sm font-semibold text-slate-900">{title}</h3>
    <p className="mt-1 text-xs leading-relaxed text-slate-500">{detail}</p>
    {action ? <div className="mt-4">{action}</div> : null}
  </div>
);

const LoadingSkeleton = ({ rows = 3, height = "h-16" }) => (
  <div className="space-y-3">
    {Array.from({ length: rows }).map((_, index) => (
      <div key={index} className={`${height} animate-pulse rounded-2xl bg-slate-100`} />
    ))}
  </div>
);

const MondayPill = ({ label, tone }) => (
  <span
    className={`inline-flex min-h-8 items-center rounded-full border px-2.5 py-1 text-xs font-semibold ${tone}`}
  >
    {label}
  </span>
);

const WorkspaceCard = ({ workspace, active, onClick, canManage, onManage }) => (
  <button
    type="button"
    onClick={onClick}
    className={`group relative w-full cursor-pointer overflow-hidden rounded-2xl border px-3 py-3 text-left transition-all duration-200 active:scale-[0.99] ${
      active
        ? "border-blue-200 bg-blue-50 text-slate-900"
        : "border-slate-200 bg-white text-slate-700 hover:border-sky-200 hover:bg-sky-50/60"
    }`}
  >
    <span className={`absolute inset-y-0 left-0 w-1 ${active ? "bg-blue-600" : "bg-transparent group-hover:bg-sky-300"}`} />
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold">{workspace.name}</p>
        <p className="mt-1 text-xs text-slate-600">
          {workspace.project_count || 0} proyectos
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <SectionBadge tone={active ? "neutral" : "info"}>
          {ACCESS_ROLE_LABELS[workspace.access_role] || "Miembro"}
        </SectionBadge>
        {canManage && (
          <span
            role="button"
            tabIndex={0}
            title="Administrar espacio"
            onClick={(event) => {
              event.stopPropagation();
              onManage(workspace);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.stopPropagation();
                event.preventDefault();
                onManage(workspace);
              }
            }}
            className={`inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors ${
              "text-slate-500 hover:bg-slate-100 hover:text-slate-700"
            }`}
          >
            <FiSettings className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        )}
      </div>
    </div>
  </button>
);

const ProjectRow = ({ project, active, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className={`group relative w-full cursor-pointer overflow-hidden rounded-2xl border px-3 py-3 text-left transition-all duration-200 active:scale-[0.99] ${
      active
        ? "border-blue-200 bg-blue-50"
        : "border-transparent bg-transparent hover:border-slate-200 hover:bg-white"
    }`}
  >
    <span className={`absolute inset-y-0 left-0 w-1 ${active ? "bg-blue-600" : "bg-transparent group-hover:bg-sky-300"}`} />
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 text-sm font-semibold text-slate-900">{project.name}</p>
        <p className="mt-1 text-xs text-slate-600">
          {project.item_count || 0} tareas
        </p>
      </div>
      <span
        className={`inline-flex rounded-full border px-2 py-1 text-xs font-semibold ${statusTone(project.status)}`}
      >
        {PROJECT_STATUS_LABELS[project.status] || formatLabel(project.status)}
      </span>
    </div>
  </button>
);

const SupportCell = ({ item, collaboratorOptions, saving, onAddClick, onChipClick, onRemove }) => {
  const supporters = Array.isArray(item.supporters) ? item.supporters : [];
  const supporterIds = supporters
    .map((supporter) => Number(supporter.user_id))
    .filter((userId) => Number.isFinite(userId));
  const availableOptions = collaboratorOptions.filter(
    (option) => !supporterIds.includes(Number(option.id))
  );

  return (
    <div className="rounded-2xl border border-cyan-100 bg-gradient-to-br from-cyan-50/80 to-white p-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.08em] text-cyan-800">
          <FiUserPlus className="h-3.5 w-3.5" aria-hidden="true" />
          Apoyo
        </span>
        <span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-cyan-700 shadow-sm">
          {supporters.length}
        </span>
      </div>
      <div className="flex min-h-9 flex-wrap gap-1.5">
        {supporters.length ? (
          supporters.map((supporter) => (
            <span
              key={supporter.user_id}
              onClick={() => onChipClick(item, supporter)}
              role="button"
              tabIndex={0}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onChipClick(item, supporter);
                }
              }}
              className="inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-full border border-white bg-white px-2 py-1 text-xs font-bold text-cyan-900 shadow-sm transition-colors hover:border-cyan-200"
              title={`Ver contexto del apoyo · ${supporter.email || supporter.fullname}`}
            >
              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-cyan-400 to-blue-600 text-xs font-semibold text-white shadow-sm">
                {getInitials(supporter.fullname)}
              </span>
              <span className="max-w-[110px] truncate">{supporter.fullname}</span>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onRemove(item.id, Number(supporter.user_id));
                }}
                disabled={saving}
                className="inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-cyan-700 transition-colors hover:bg-cyan-100 disabled:cursor-wait disabled:opacity-50"
                aria-label={`Quitar apoyo ${supporter.fullname}`}
              >
                <FiX className="h-3 w-3" aria-hidden="true" />
              </button>
            </span>
          ))
        ) : (
          <span className="inline-flex items-center rounded-full border border-dashed border-cyan-200 bg-white/70 px-2.5 py-1 text-xs font-semibold text-cyan-700">
            Sin apoyo
          </span>
        )}
      </div>
      <select
        value=""
        onChange={(event) => {
          const userId = Number(event.target.value);
          const option = collaboratorOptions.find((candidate) => Number(candidate.id) === userId);
          if (Number.isFinite(userId) && option) onAddClick(item, option);
          event.target.value = "";
        }}
        disabled={saving || !availableOptions.length}
        className={`${boardSelectClass} mt-2 border-cyan-100 bg-white/90 text-cyan-900`}
      >
        <option value="">
          {availableOptions.length ? "Agregar persona de apoyo" : "Sin mas usuarios"}
        </option>
        {availableOptions.map((option) => (
          <option key={option.id} value={option.id}>
            {option.fullname}
          </option>
        ))}
      </select>
    </div>
  );
};

const ChecklistCell = ({ item, savingFieldKey, onAdd, onToggle, onRename, onDelete }) => {
  const [draftTitle, setDraftTitle] = useState("");
  const checklist = item.checklist || {};
  const checklistItems = Array.isArray(checklist.items) ? checklist.items : [];
  const totalItems = Number(checklist.total_items ?? checklistItems.length ?? 0);
  const doneItems = Number(
    checklist.done_items ?? checklistItems.filter((checkItem) => checkItem.is_done).length ?? 0
  );
  const progress = totalItems ? Math.round((doneItems / totalItems) * 100) : 0;
  const isAdding = savingFieldKey === `${item.id}:checklist:add`;

  const submitDraft = () => {
    const title = draftTitle.trim();
    if (!title || isAdding) return;
    onAdd(item.id, title, () => setDraftTitle(""));
  };

  return (
    <div className="rounded-2xl border border-violet-100 bg-gradient-to-br from-violet-50/90 to-white p-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.08em] text-violet-800">
          <FiCheckSquare className="h-3.5 w-3.5" aria-hidden="true" />
          Checklist
        </span>
        <span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-violet-700 shadow-sm">
          {doneItems}/{totalItems}
        </span>
      </div>

      <div className="mb-2 h-1.5 overflow-hidden rounded-full bg-violet-100">
        <div
          className="h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-500 transition-all duration-300"
          style={{ width: `${progress}%` }}
        />
      </div>

      <div className="max-h-36 space-y-1.5 overflow-y-auto pr-1">
        {checklistItems.length ? (
          checklistItems.map((checkItem) => {
            const savingKey = `${checkItem.id}:checklist`;
            return (
              <div
                key={checkItem.id}
                className="flex items-center gap-2 rounded-xl border border-white bg-white px-2 py-1.5 shadow-sm"
              >
                <input
                  type="checkbox"
                  checked={Boolean(checkItem.is_done)}
                  disabled={savingFieldKey === savingKey}
                  onChange={(event) => onToggle(checkItem.id, event.target.checked, item.id)}
                  className="h-4 w-4 shrink-0 cursor-pointer rounded border-violet-200 text-violet-600 focus:ring-violet-400 disabled:cursor-wait"
                  aria-label={`Marcar ${checkItem.title}`}
                />
                <input
                  key={`${checkItem.id}:${checkItem.title || ""}`}
                  defaultValue={checkItem.title || ""}
                  disabled={savingFieldKey === savingKey}
                  onBlur={(event) => {
                    const nextTitle = event.target.value.trim();
                    if (nextTitle && nextTitle !== (checkItem.title || "")) {
                      onRename(checkItem.id, nextTitle, item.id);
                    }
                  }}
                  className={`min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-1 py-0.5 text-xs font-semibold text-slate-800 transition-colors focus:border-violet-200 focus:bg-violet-50 focus:outline-none focus:ring-2 focus:ring-violet-200 ${
                    checkItem.is_done ? "text-slate-400 line-through" : ""
                  }`}
                />
                <button
                  type="button"
                  onClick={() => onDelete(checkItem.id, item.id)}
                  disabled={savingFieldKey === savingKey}
                  className="inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:cursor-wait disabled:opacity-50"
                  aria-label={`Eliminar ${checkItem.title}`}
                >
                  <FiX className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            );
          })
        ) : (
          <div className="rounded-xl border border-dashed border-violet-200 bg-white/70 px-2.5 py-2 text-xs font-semibold text-violet-700">
            Agrega pasos para cumplir esta tarea.
          </div>
        )}
      </div>

      <div className="mt-2 flex gap-1.5">
        <input
          value={draftTitle}
          onChange={(event) => setDraftTitle(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              submitDraft();
            }
          }}
          disabled={isAdding}
          placeholder="Nuevo paso..."
          className="min-h-9 min-w-0 flex-1 rounded-xl border border-violet-100 bg-white/90 px-2.5 text-xs font-semibold text-slate-800 focus:border-violet-300 focus:outline-none focus:ring-2 focus:ring-violet-200 disabled:cursor-wait disabled:opacity-60"
        />
        <button
          type="button"
          onClick={submitDraft}
          disabled={isAdding || !draftTitle.trim()}
          className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-violet-600 text-white shadow-sm transition-colors hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-50"
          aria-label="Agregar paso de checklist"
        >
          <FiPlus className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};

const UpdatesCell = ({ item, saving, onAdd }) => {
  const [draftBody, setDraftBody] = useState("");
  const comments = Array.isArray(item.comments) ? item.comments : [];
  const visibleComments = comments.slice(0, 3);
  const totalComments = Number(item.comment_count ?? comments.length ?? 0);

  const submitDraft = () => {
    const body = draftBody.trim();
    if (!body || saving) return;
    onAdd(item.id, body, () => setDraftBody(""));
  };

  return (
    <div className="rounded-2xl border border-sky-100 bg-gradient-to-br from-sky-50/90 to-white p-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.08em] text-sky-800">
          <FiMessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
          Actualizaciones
        </span>
        <span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-sky-700 shadow-sm">
          {totalComments}
        </span>
      </div>

      <div className="max-h-32 space-y-1.5 overflow-y-auto pr-1">
        {visibleComments.length ? (
          visibleComments.map((comment) => (
            <div
              key={comment.id}
              className="rounded-xl border border-white bg-white px-2.5 py-2 shadow-sm"
            >
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="truncate text-xs font-semibold uppercase tracking-[0.06em] text-sky-700">
                  {comment.created_by_name || "Colaborador"}
                </span>
                <span className="shrink-0 text-xs font-semibold text-slate-400">
                  {formatDateTime(comment.created_at)}
                </span>
              </div>
              <p className="line-clamp-2 whitespace-pre-line text-xs leading-relaxed text-slate-700">
                {comment.body}
              </p>
            </div>
          ))
        ) : (
          <div className="rounded-xl border border-dashed border-sky-200 bg-white/70 px-2.5 py-2 text-xs font-semibold text-sky-700">
            Sin notas todavia. Agrega contexto, acuerdos o avances.
          </div>
        )}
      </div>

      <div className="mt-2 flex gap-1.5">
        <textarea
          value={draftBody}
          onChange={(event) => setDraftBody(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
              event.preventDefault();
              submitDraft();
            }
          }}
          disabled={saving}
          rows={2}
          maxLength={2000}
          placeholder="Escribe una nota..."
          className="min-h-[54px] min-w-0 flex-1 resize-none rounded-xl border border-sky-100 bg-white/90 px-2.5 py-2 text-xs font-semibold text-slate-800 focus:border-sky-300 focus:outline-none focus:ring-2 focus:ring-sky-200 disabled:cursor-wait disabled:opacity-60"
        />
        <button
          type="button"
          onClick={submitDraft}
          disabled={saving || !draftBody.trim()}
          className="inline-flex h-[54px] w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-sky-600 text-white shadow-sm transition-colors hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-50"
          aria-label="Agregar actualizacion"
          title="Agregar actualizacion"
        >
          <FiPlus className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};

const DocumentsCell = ({ item, saving, onUpload }) => {
  const attachments = Array.isArray(item.attachments) ? item.attachments : [];
  const visibleAttachments = attachments.slice(0, 6);
  const hiddenCount = Math.max(attachments.length - visibleAttachments.length, 0);

  return (
    <div className="rounded-2xl border border-amber-100 bg-gradient-to-br from-amber-50/90 to-white p-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.08em] text-amber-800">
          <FiPaperclip className="h-3.5 w-3.5" aria-hidden="true" />
          Evidencias
        </span>
        <span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-amber-700 shadow-sm">
          {attachments.length}
        </span>
      </div>
      <div className="flex min-h-9 flex-wrap items-center gap-1.5">
        {visibleAttachments.length ? (
          visibleAttachments.map((attachment, index) =>
            attachment.file_url ? (
              <a
                key={attachment.id || `${attachment.file_name}-${index}`}
                href={attachment.file_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white bg-white text-amber-700 shadow-sm transition-all duration-150 hover:-translate-y-0.5 hover:border-amber-200 hover:bg-amber-100"
                title={attachment.file_name || "Documento"}
              >
                <FiFileText className="h-4 w-4" aria-hidden="true" />
              </a>
            ) : (
              <span
                key={attachment.id || `${attachment.file_name}-${index}`}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-400"
                title={attachment.file_name || "Documento sin enlace"}
              >
                <FiFileText className="h-4 w-4" aria-hidden="true" />
              </span>
            )
          )
        ) : (
          <span className="inline-flex items-center rounded-full border border-dashed border-amber-200 bg-white/70 px-2.5 py-1 text-xs font-semibold text-amber-700">
            Sin documentos
          </span>
        )}
        {hiddenCount ? (
          <span className="inline-flex h-9 min-w-9 items-center justify-center rounded-xl border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-600">
            +{hiddenCount}
          </span>
        ) : null}
      </div>
      <label
        className={`inline-flex min-h-9 w-full items-center justify-center gap-2 rounded-xl border px-3 text-xs font-semibold transition-all duration-150 ${
          saving
            ? "cursor-wait border-slate-200 bg-slate-50 text-slate-400"
            : "cursor-pointer border-amber-200 bg-white text-amber-800 hover:-translate-y-0.5 hover:border-amber-300 hover:bg-amber-100"
        }`}
      >
        <FiPlus className="h-4 w-4" aria-hidden="true" />
        {saving ? "Subiendo..." : "Agregar documento"}
        <input
          type="file"
          className="hidden"
          disabled={saving}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) onUpload(item.id, file);
            event.target.value = "";
          }}
        />
      </label>
    </div>
  );
};

// Una tarea en el tablero: lo que se mira de un vistazo. La edición fina (checklist, notas,
// apoyo, documentos) vive en el detalle.
const TaskCard = ({ item, saving, onOpen, onStatusChange }) => {
  const checklist = item.checklist || {};
  const checklistItems = Array.isArray(checklist.items) ? checklist.items : [];
  const total = Number(checklist.total_items ?? checklistItems.length ?? 0);
  const doneChecks = Number(checklist.done_items ?? checklistItems.filter((c) => c.is_done).length ?? 0);
  const assignee = item.assignees?.[0];
  const closed = item.status === "done" || item.status === "cancelled";
  const overdue = !closed && classifyDateBucket(item.planned_end_at) === "Vencido";
  const supporters = Array.isArray(item.supporters) ? item.supporters.length : 0;
  const comments = Number(item.comment_count ?? (item.comments || []).length ?? 0);
  const attachments = Number(item.attachment_count ?? (item.attachments || []).length ?? 0);
  return (
    <li className="flex flex-col gap-3 px-4 py-3 transition-colors hover:bg-slate-50 sm:flex-row sm:items-center sm:gap-4">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${STATUS_DOT[item.status] || "bg-slate-300"}`} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => onOpen(item)}
            className={`flex min-h-[40px] max-w-full items-center text-left text-sm font-semibold transition-colors hover:text-blue-700 sm:min-h-0 ${item.status === "done" ? "text-slate-500 line-through" : "text-slate-900"}`}
          >
            {item.title}
          </button>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
            <span>{optionLabel(ITEM_TYPE_OPTIONS, item.item_type, "Tarea")}</span>
            <span className={`inline-flex items-center gap-1 ${overdue ? "font-semibold text-rose-600" : ""}`}>
              <FiCalendar size={12} aria-hidden="true" />
              {overdue ? "Vencida · " : ""}{formatDate(item.planned_end_at)}
            </span>
            {total ? <span className="inline-flex items-center gap-1" title="Checklist"><FiCheckSquare size={12} aria-hidden="true" />{doneChecks}/{total}</span> : null}
            {comments ? <span className="inline-flex items-center gap-1" title="Notas"><FiMessageSquare size={12} aria-hidden="true" />{comments}</span> : null}
            {supporters ? <span className="inline-flex items-center gap-1" title="Apoyo"><FiUsers size={12} aria-hidden="true" />{supporters}</span> : null}
            {attachments ? <span className="inline-flex items-center gap-1" title="Documentos"><FiPaperclip size={12} aria-hidden="true" />{attachments}</span> : null}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 pl-5 sm:shrink-0 sm:pl-0">
        <span className="inline-flex items-center gap-1.5 text-xs text-slate-700" title="Responsable">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-sky-50 text-xs font-semibold text-sky-700">{getInitials(assignee?.fullname)}</span>
          <span className="max-w-[140px] truncate">{assignee?.fullname || "Sin responsable"}</span>
        </span>
        <span className={`rounded-full border px-2.5 py-1 text-xs font-medium ${priorityTone(item.priority)}`}>
          {optionLabel(ITEM_PRIORITY_OPTIONS, item.priority, "Media")}
        </span>
        <select
          aria-label={`Estado de ${item.title}`}
          value={item.status || "todo"}
          disabled={saving}
          onChange={(event) => onStatusChange(item.id, "status", event.target.value)}
          className={`min-h-[40px] rounded-xl border px-2.5 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:opacity-60 sm:min-h-[32px] ${statusTone(item.status)}`}
        >
          {ITEM_STATUS_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
      </div>
    </li>
  );
};

const OverviewMetric = ({ label, value, detail }) => (
  <div className="rounded-2xl border border-slate-200 bg-white px-4 py-4">
    <p className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-600">
      {label}
    </p>
    <p className="mt-2 text-[1.6rem] font-semibold tracking-[-0.03em] text-slate-900">
      {value}
    </p>
    {detail ? <p className="mt-1 text-xs text-slate-500">{detail}</p> : null}
  </div>
);

const WorkManagementPage = () => {
  const { projectId: routeProjectId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { showToast } = useUI();
  const [confirm, confirmDialog] = useConfirmDialog();

  const userId = Number(user?.id || 0);
  const isWorkManagementManager = WORK_MANAGEMENT_MANAGER_ROLES.has(String(user?.role || "").trim().toLowerCase());

  const [manageWorkspaceOpen, setManageWorkspaceOpen] = useState(false);
  const [manageWorkspaceTarget, setManageWorkspaceTarget] = useState(null);
  const [manageWorkspaceName, setManageWorkspaceName] = useState("");
  const [manageWorkspaceMembers, setManageWorkspaceMembers] = useState([]);
  const [manageWorkspaceLoading, setManageWorkspaceLoading] = useState(false);
  const [manageWorkspaceSaving, setManageWorkspaceSaving] = useState(false);
  const [manageWorkspaceAddMemberId, setManageWorkspaceAddMemberId] = useState("");

  const [workspaces, setWorkspaces] = useState([]);
  const [projects, setProjects] = useState([]);
  const [boards, setBoards] = useState([]);
  const [items, setItems] = useState([]);
  const [projectDetail, setProjectDetail] = useState(null);
  const [assigneeOptions, setAssigneeOptions] = useState([]);
  const [collaboratorOptions, setCollaboratorOptions] = useState([]);
  const [myWork, setMyWork] = useState({ summary: {}, items: [] });
  const [portfolio, setPortfolio] = useState({
    summary: {},
    attention_items: [],
  });

  const [workspaceId, setWorkspaceId] = useState("");
  const [selectedProjectId, setSelectedProjectId] = useState(routeProjectId || "");
  const projectDataRequestRef = useRef(0);
  const suppressRouteProjectSyncRef = useRef(false);
  const [activeView, setActiveView] = useState("board");
  const [searchTerm, setSearchTerm] = useState("");
  const [workspaceMemberSearch, setWorkspaceMemberSearch] = useState("");
  const [hideDone, setHideDone] = useState(false);
  const [structureOpen, setStructureOpen] = useState(false);

  const [loadingWorkspaces, setLoadingWorkspaces] = useState(false);
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [loadingProjectData, setLoadingProjectData] = useState(false);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  const [workspaceModalOpen, setWorkspaceModalOpen] = useState(false);
  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [boardModalOpen, setBoardModalOpen] = useState(false);
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [itemDetailOpen, setItemDetailOpen] = useState(false);

  const [workspaceForm, setWorkspaceForm] = useState(EMPTY_WORKSPACE_FORM);
  const [projectForm, setProjectForm] = useState(EMPTY_PROJECT_FORM);
  const [boardForm, setBoardForm] = useState(EMPTY_BOARD_FORM);
  const [itemForm, setItemForm] = useState(EMPTY_ITEM_FORM);

  const [submitting, setSubmitting] = useState("");
  const [savingFieldKey, setSavingFieldKey] = useState("");
  const [itemDetailDraft, setItemDetailDraft] = useState(null);

  const [addSupportTarget, setAddSupportTarget] = useState(null);
  const [addSupportContext, setAddSupportContext] = useState("");
  const [addSupportSubmitting, setAddSupportSubmitting] = useState(false);
  const [supportContextModal, setSupportContextModal] = useState(null);

  const selectedWorkspace = useMemo(
    () => workspaces.find((workspace) => workspace.id === workspaceId) || null,
    [workspaces, workspaceId]
  );

  const selectedProject = useMemo(
    () => projects.find((project) => project.id === selectedProjectId) || projectDetail || null,
    [projectDetail, projects, selectedProjectId]
  );

  const selectedWorkspaceMembers = useMemo(() => {
    const selected = new Set(workspaceForm.member_user_ids || []);
    return collaboratorOptions.filter((collaborator) => selected.has(Number(collaborator.id)));
  }, [collaboratorOptions, workspaceForm.member_user_ids]);

  const filteredCollaboratorOptions = useMemo(() => {
    const query = normalize(workspaceMemberSearch);
    const selected = new Set(workspaceForm.member_user_ids || []);
    return collaboratorOptions
      .filter((collaborator) => Number(collaborator.id) !== userId)
      .filter((collaborator) => {
        if (selected.has(Number(collaborator.id))) return false;
        if (!query) return true;
        return [
          collaborator.fullname,
          collaborator.email,
          collaborator.role,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(query);
      })
      .slice(0, 8);
  }, [collaboratorOptions, userId, workspaceForm.member_user_ids, workspaceMemberSearch]);

  const groupedBoards = useMemo(
    () =>
      (boards || []).map((board) => ({
        ...board,
        groups: Array.isArray(board.groups) ? board.groups : [],
      })),
    [boards]
  );

  const availableGroups = useMemo(() => {
    const groups = [];
    for (const board of groupedBoards) {
      for (const group of board.groups || []) {
        groups.push({
          id: group.id,
          label: groupedBoards.length > 1 ? `${board.name} / ${group.name}` : group.name,
        });
      }
    }
    return groups;
  }, [groupedBoards]);

  const projectStats = useMemo(() => {
    const totalItems = items.length;
    const completed = items.filter((item) => item.status === "done").length;
    const blocked = items.filter((item) => item.status === "blocked").length;
    const inProgress = items.filter((item) => item.status === "in_progress").length;
    return { totalItems, completed, blocked, inProgress };
  }, [items]);

  const overviewStats = useMemo(() => {
    const summary = portfolio?.summary || {};
    const mine = myWork?.summary || {};
    return {
      portfolioProjects: Number(summary.project_count || 0),
      portfolioItems: Number(summary.item_count || 0),
      mineOpen: Number(mine.total_items || 0) - Number(mine.done_items || 0),
      overdue: Math.max(
        Number(summary.overdue_items || 0),
        Number(mine.overdue_items || 0)
      ),
    };
  }, [myWork, portfolio]);

  const filteredItems = useMemo(() => {
    const query = normalize(searchTerm);
    return items.filter((item) => {
      if (hideDone && normalize(item.status) === "done") return false;
      if (!query) return true;
      const haystack = [
        item.title,
        item.description,
        item.group_name,
        item.board_name,
        item.item_type,
        item.status,
        item.priority,
        ...(item.assignees || []).map((assignee) => assignee.fullname),
        ...(item.comments || []).map((comment) => comment.body),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [hideDone, items, searchTerm]);

  // Tablero agrupado por sección (board/grupo); las tareas sin sección van al final.
  const boardSections = useMemo(() => {
    const sections = [];
    const known = new Set();
    for (const board of groupedBoards) {
      for (const group of board.groups || []) {
        known.add(group.id);
        sections.push({
          id: group.id,
          name: groupedBoards.length > 1 ? `${board.name} · ${group.name}` : group.name,
          color: group.color,
          items: filteredItems.filter((item) => item.group_id === group.id),
        });
      }
    }
    const orphans = filteredItems.filter((item) => !known.has(item.group_id));
    if (orphans.length) sections.push({ id: "none", name: "Sin sección", items: orphans });
    return sections;
  }, [filteredItems, groupedBoards]);

  const detailItem = useMemo(
    () => (itemDetailDraft?.id ? items.find((item) => item.id === itemDetailDraft.id) || null : null),
    [itemDetailDraft, items]
  );

  const myWorkSections = useMemo(() => {
    const base = ["Vencido", "Hoy", "Esta semana", "Luego", "Sin fecha"];
    const grouped = new Map(base.map((label) => [label, []]));

    for (const item of myWork?.items || []) {
      if (hideDone && normalize(item.status) === "done") continue;
      const query = normalize(searchTerm);
      if (query) {
        const haystack = [
          item.title,
          item.description,
          item.project_name,
          item.workspace_name,
          item.group_name,
          item.status,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(query)) continue;
      }
      const bucket = classifyDateBucket(item.planned_end_at);
      grouped.get(bucket).push(item);
    }

    return base.map((label) => ({
      label,
      items: grouped.get(label) || [],
    }));
  }, [hideDone, myWork, searchTerm]);

  const loadWorkspaces = useCallback(async () => {
    setLoadingWorkspaces(true);
    setErrorMessage("");
    try {
      const response = await fetchWorkspaces();
      setWorkspaces(response);

      if (!response.length) {
        setWorkspaceId("");
        setProjects([]);
        setSelectedProjectId("");
        setProjectDetail(null);
        setBoards([]);
        setItems([]);
        return;
      }

      if (routeProjectId) return;

      setWorkspaceId((current) =>
        current && response.some((workspace) => workspace.id === current)
          ? current
          : response[0].id
      );
    } catch (error) {
      setErrorMessage(
        error?.response?.data?.message || "No se pudieron cargar los workspaces."
      );
    } finally {
      setLoadingWorkspaces(false);
    }
  }, [routeProjectId]);

  const loadOverview = useCallback(async () => {
    setLoadingOverview(true);
    try {
      const [myWorkData, portfolioData] = await Promise.all([
        fetchMyWork(),
        fetchPortfolioSummary(),
      ]);
      setMyWork(myWorkData || { summary: {}, items: [] });
      setPortfolio(portfolioData || { summary: {}, attention_items: [] });
    } catch (error) {
      setErrorMessage(
        error?.response?.data?.message || "No se pudo cargar el resumen operativo."
      );
    } finally {
      setLoadingOverview(false);
    }
  }, []);

  const loadCollaborators = useCallback(async () => {
    try {
      const response = await fetchWorkManagementCollaborators({ active: true, limit: 200 });
      setCollaboratorOptions(Array.isArray(response) ? response : []);
    } catch (error) {
      setCollaboratorOptions([]);
    }
  }, []);

  const loadProjects = useCallback(
    async (nextWorkspaceId) => {
      if (!nextWorkspaceId) {
        setProjects([]);
        return;
      }
      setLoadingProjects(true);
      setErrorMessage("");
      try {
        const response = await fetchWorkspaceProjects(nextWorkspaceId);
        setProjects(response);

        if (routeProjectId && response.some((project) => project.id === routeProjectId)) {
          setSelectedProjectId(routeProjectId);
          return;
        }

        setSelectedProjectId((current) =>
          current && response.some((project) => project.id === current)
            ? current
            : response[0]?.id || ""
        );
      } catch (error) {
        setErrorMessage(
          error?.response?.data?.message || "No se pudieron cargar los proyectos."
        );
      } finally {
        setLoadingProjects(false);
      }
    },
    [routeProjectId]
  );

  const loadProjectData = useCallback(async (nextProjectId) => {
    const requestId = ++projectDataRequestRef.current;
    if (!nextProjectId) {
      setProjectDetail(null);
      setBoards([]);
      setItems([]);
      setAssigneeOptions([]);
      return;
    }
    setLoadingProjectData(true);
    setErrorMessage("");
    try {
      const [detail, boardRows, itemRows, assigneeRows] = await Promise.all([
        fetchProject(nextProjectId),
        fetchProjectBoards(nextProjectId),
        fetchProjectItems(nextProjectId),
        fetchAssigneeOptions(nextProjectId),
      ]);
      if (requestId !== projectDataRequestRef.current) return;
      setProjectDetail(detail);
      setBoards(boardRows);
      setItems(itemRows);
      setAssigneeOptions(Array.isArray(assigneeRows) ? assigneeRows : []);
      if (detail?.workspace_id) {
        setWorkspaceId((current) =>
          current === detail.workspace_id ? current : detail.workspace_id
        );
      }
    } catch (error) {
      if (requestId !== projectDataRequestRef.current) return;
      setErrorMessage(
        error?.response?.data?.message || "No se pudo cargar el detalle del proyecto."
      );
    } finally {
      if (requestId === projectDataRequestRef.current) {
        setLoadingProjectData(false);
      }
    }
  }, []);

  useEffect(() => {
    loadWorkspaces();
  }, [loadWorkspaces]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    loadCollaborators();
  }, [loadCollaborators]);

  useEffect(() => {
    if (!routeProjectId || !workspaces.length) return;
    if (suppressRouteProjectSyncRef.current) {
      suppressRouteProjectSyncRef.current = false;
      return;
    }
    if (selectedProjectId === routeProjectId && projectDetail?.id === routeProjectId) return;

    (async () => {
      const requestId = ++projectDataRequestRef.current;
      setLoadingProjectData(true);
      try {
        const detail = await fetchProject(routeProjectId);
        if (requestId !== projectDataRequestRef.current) return;
        setProjectDetail(detail);
        setWorkspaceId(detail.workspace_id || "");
        setSelectedProjectId(detail.id);
      } catch (error) {
        if (requestId !== projectDataRequestRef.current) return;
        setErrorMessage(
          error?.response?.data?.message || "No se pudo resolver el proyecto solicitado."
        );
      } finally {
        if (requestId === projectDataRequestRef.current) {
          setLoadingProjectData(false);
        }
      }
    })();
  }, [projectDetail?.id, routeProjectId, selectedProjectId, workspaces.length]);

  useEffect(() => {
    if (!workspaceId) return;
    loadProjects(workspaceId);
  }, [loadProjects, workspaceId]);

  useEffect(() => {
    if (!selectedProjectId) return;
    loadProjectData(selectedProjectId);
    navigate(`/dashboard/work-management/projects/${selectedProjectId}`, { replace: true });
  }, [loadProjectData, navigate, selectedProjectId]);

  // Bug real (reportado por Karen Barberan): al cambiar de proyecto,
  // itemForm.group_id se quedaba con el grupo del proyecto ANTERIOR porque
  // este efecto solo llenaba group_id si estaba vacio -- una vez seteado,
  // nunca se volvia a validar contra los grupos del proyecto actualmente
  // visible. Resultado: se creaban items reales en el proyecto equivocado
  // sin que el usuario lo notara (el selector mostraba el proyecto correcto,
  // pero el item se guardaba bajo el group_id viejo de otro proyecto).
  useEffect(() => {
    if (!availableGroups.length) {
      setItemForm((current) => (current.group_id ? { ...current, group_id: "" } : current));
      return;
    }
    setItemForm((current) => {
      const stillValid = availableGroups.some((group) => group.id === current.group_id);
      return stillValid ? current : { ...current, group_id: availableGroups[0].id };
    });
  }, [availableGroups]);

  const resetWorkspaceForm = () => setWorkspaceForm(EMPTY_WORKSPACE_FORM);
  const resetProjectForm = () => setProjectForm(EMPTY_PROJECT_FORM);
  const resetBoardForm = () => setBoardForm(EMPTY_BOARD_FORM);
  const resetItemForm = () =>
    setItemForm({
      ...EMPTY_ITEM_FORM,
      group_id: availableGroups[0]?.id || "",
    });

  const handleRefresh = async () => {
    await loadOverview();
    await loadCollaborators();
    await loadWorkspaces();
    if (workspaceId) await loadProjects(workspaceId);
    if (selectedProjectId) await loadProjectData(selectedProjectId);
  };

  const handleWorkspaceSelect = useCallback(
    (nextWorkspaceId) => {
      if (!nextWorkspaceId) return;
      if (nextWorkspaceId === workspaceId) {
        setStructureOpen(false);
        return;
      }

      suppressRouteProjectSyncRef.current = true;
      projectDataRequestRef.current += 1;
      navigate("/dashboard/work-management", { replace: true });
      setWorkspaceId(nextWorkspaceId);
      setProjects([]);
      setSelectedProjectId("");
      setProjectDetail(null);
      setBoards([]);
      setItems([]);
      setAssigneeOptions([]);
      setLoadingProjectData(false);
      setStructureOpen(false);
    },
    [navigate, workspaceId]
  );

  const toggleWorkspaceMember = (memberId) => {
    const parsed = Number(memberId);
    if (!Number.isInteger(parsed) || parsed <= 0 || parsed === userId) return;
    setWorkspaceForm((current) => {
      const selected = new Set(current.member_user_ids || []);
      if (selected.has(parsed)) {
        selected.delete(parsed);
      } else {
        selected.add(parsed);
      }
      return { ...current, member_user_ids: Array.from(selected) };
    });
  };

  const clearWorkspaceMembers = () => {
    setWorkspaceForm((current) => ({ ...current, member_user_ids: [] }));
  };

  const canManageWorkspace = (workspace) =>
    isWorkManagementManager || ["owner", "admin"].includes(workspace?.access_role);

  const openManageWorkspace = async (workspace) => {
    setManageWorkspaceTarget(workspace);
    setManageWorkspaceName(workspace.name);
    setManageWorkspaceAddMemberId("");
    setManageWorkspaceOpen(true);
    setManageWorkspaceLoading(true);
    try {
      const members = await fetchWorkspaceMembers(workspace.id);
      setManageWorkspaceMembers(members);
    } catch (error) {
      showToast(error?.response?.data?.message || "No se pudieron cargar los integrantes.", "error");
    } finally {
      setManageWorkspaceLoading(false);
    }
  };

  const handleSaveWorkspaceName = async () => {
    if (!manageWorkspaceTarget) return;
    const nextName = manageWorkspaceName.trim();
    if (!nextName) {
      showToast("El nombre del espacio es obligatorio.", "error");
      return;
    }
    setManageWorkspaceSaving(true);
    try {
      const updated = await updateWorkspace(manageWorkspaceTarget.id, { name: nextName });
      setWorkspaces((current) => current.map((w) => (w.id === updated.id ? { ...w, ...updated } : w)));
      setManageWorkspaceTarget((current) => (current ? { ...current, name: updated.name } : current));
      showToast("Espacio renombrado.", "success");
    } catch (error) {
      showToast(error?.response?.data?.message || "No se pudo renombrar el espacio.", "error");
    } finally {
      setManageWorkspaceSaving(false);
    }
  };

  const handleAddManageMember = async () => {
    if (!manageWorkspaceTarget || !manageWorkspaceAddMemberId) return;
    setManageWorkspaceSaving(true);
    try {
      const members = await addWorkspaceMember(manageWorkspaceTarget.id, manageWorkspaceAddMemberId);
      setManageWorkspaceMembers(members);
      setManageWorkspaceAddMemberId("");
    } catch (error) {
      showToast(error?.response?.data?.message || "No se pudo agregar al integrante.", "error");
    } finally {
      setManageWorkspaceSaving(false);
    }
  };

  const handleRemoveManageMember = async (memberUserId) => {
    if (!manageWorkspaceTarget) return;
    setManageWorkspaceSaving(true);
    try {
      const members = await removeWorkspaceMember(manageWorkspaceTarget.id, memberUserId);
      setManageWorkspaceMembers(members);
    } catch (error) {
      showToast(error?.response?.data?.message || "No se pudo quitar al integrante.", "error");
    } finally {
      setManageWorkspaceSaving(false);
    }
  };

  const handleDeleteWorkspace = async () => {
    if (!manageWorkspaceTarget) return;
    if (
      !(await confirm({
        title: `Eliminar el espacio "${manageWorkspaceTarget.name}"`,
        description: "Se eliminan también todos sus proyectos, secciones y tareas. No se puede deshacer.",
        confirmLabel: "Eliminar espacio",
        destructive: true,
      }))
    ) {
      return;
    }
    setManageWorkspaceSaving(true);
    try {
      await deleteWorkspace(manageWorkspaceTarget.id);
      setWorkspaces((current) => current.filter((w) => w.id !== manageWorkspaceTarget.id));
      if (workspaceId === manageWorkspaceTarget.id) {
        setWorkspaceId("");
        setProjects([]);
        setSelectedProjectId("");
        setProjectDetail(null);
        setBoards([]);
        setItems([]);
      }
      setManageWorkspaceOpen(false);
      setManageWorkspaceTarget(null);
      showToast("Espacio eliminado.", "success");
    } catch (error) {
      showToast(error?.response?.data?.message || "No se pudo eliminar el espacio.", "error");
    } finally {
      setManageWorkspaceSaving(false);
    }
  };

  const handleDeleteProject = async () => {
    if (!selectedProjectId || !selectedProject) return;
    if (
      !(await confirm({
        title: `Eliminar el proyecto "${selectedProject.name}"`,
        description: "Se eliminan también todas sus secciones y tareas. No se puede deshacer.",
        confirmLabel: "Eliminar proyecto",
        destructive: true,
      }))
    ) {
      return;
    }
    try {
      await deleteProject(selectedProjectId);
      setProjects((current) => current.filter((project) => project.id !== selectedProjectId));
      setSelectedProjectId("");
      setProjectDetail(null);
      setBoards([]);
      setItems([]);
      navigate("/dashboard/work-management", { replace: true });
      showToast("Proyecto eliminado.", "success");
    } catch (error) {
      showToast(error?.response?.data?.message || "No se pudo eliminar el proyecto.", "error");
    }
  };

  const handleDeleteItem = async (itemId) => {
    const item = items.find((current) => current.id === itemId);
    if (!(await confirm({ title: `Eliminar "${item?.title || "esta tarea"}"`, description: "No se puede deshacer.", confirmLabel: "Eliminar tarea", destructive: true }))) {
      return;
    }
    try {
      await deleteItem(itemId);
      await loadProjectData(selectedProjectId);
      await loadOverview();
      setItemDetailOpen(false);
      showToast("Tarea eliminada.", "success");
    } catch (error) {
      showToast(error?.response?.data?.message || "No se pudo eliminar la tarea.", "error");
    }
  };

  const handleCreateWorkspace = async () => {
    if (!workspaceForm.name.trim()) {
      showToast("Debes ingresar el nombre del espacio.", "error");
      return;
    }
    setSubmitting("workspace");
    try {
      const created = await createWorkspace(workspaceForm);
      await loadWorkspaces();
      setWorkspaceId(created.id);
      setWorkspaceModalOpen(false);
      resetWorkspaceForm();
      setWorkspaceMemberSearch("");
      showToast("Espacio creado.", "success");
    } catch (error) {
      showToast(
        error?.response?.data?.message || "No se pudo crear el espacio.",
        "error"
      );
    } finally {
      setSubmitting("");
    }
  };

  const handleCreateProject = async () => {
    if (!workspaceId) {
      showToast("Primero selecciona un espacio.", "error");
      return;
    }
    if (!projectForm.name.trim()) {
      showToast("Debes ingresar el nombre del proyecto.", "error");
      return;
    }
    setSubmitting("project");
    try {
      const created = await createProject(workspaceId, projectForm);
      await loadProjects(workspaceId);
      setSelectedProjectId(created.id);
      setProjectModalOpen(false);
      resetProjectForm();
      showToast("Proyecto creado correctamente.", "success");
    } catch (error) {
      showToast(
        error?.response?.data?.message || "No se pudo crear el proyecto.",
        "error"
      );
    } finally {
      setSubmitting("");
    }
  };

  const handleCreateBoard = async () => {
    if (!selectedProjectId) {
      showToast("Selecciona un proyecto para crear la seccion operativa.", "error");
      return;
    }
    if (!boardForm.name.trim()) {
      showToast("Debes ingresar el nombre de la seccion operativa.", "error");
      return;
    }
    setSubmitting("board");
    try {
      await createBoard(selectedProjectId, boardForm);
      await loadProjectData(selectedProjectId);
      setBoardModalOpen(false);
      resetBoardForm();
      showToast("Seccion operativa creada correctamente.", "success");
    } catch (error) {
      showToast(
        error?.response?.data?.message || "No se pudo crear la seccion operativa.",
        "error"
      );
    } finally {
      setSubmitting("");
    }
  };

  const handleCreateItem = async () => {
    if (!itemForm.group_id) {
      showToast("Selecciona una sección para crear la tarea.", "error");
      return;
    }
    if (!itemForm.title.trim()) {
      showToast("Debes ingresar el titulo dla tarea.", "error");
      return;
    }
    setSubmitting("item");
    try {
      await createItem(itemForm.group_id, {
        title: itemForm.title,
        description: itemForm.description,
        item_type: itemForm.item_type,
        priority: itemForm.priority,
        status: itemForm.status,
        assignee_user_ids: itemForm.assign_to_me && userId ? [userId] : [],
        // El backend valida que este grupo realmente pertenezca a este
        // proyecto antes de crear -- si un bug de estado futuro deja un
        // group_id de otro proyecto, el guardado se rechaza en vez de
        // guardarse en silencio bajo el proyecto equivocado.
        expected_project_id: selectedProjectId,
      });
      await loadProjectData(selectedProjectId);
      await loadOverview();
      setItemModalOpen(false);
      resetItemForm();
      showToast("Tarea creada.", "success");
    } catch (error) {
      showToast(
        error?.response?.data?.message || "No se pudo crear la tarea.",
        "error"
      );
    } finally {
      setSubmitting("");
    }
  };

  const handleInlineFieldChange = async (itemId, field, value) => {
    const currentItem = items.find((item) => item.id === itemId);
    const currentValue = currentItem?.[field] ?? null;
    if (currentValue === value) {
      return;
    }

    const nextValue = field === "planned_end_at" && value ? `${value}T00:00:00` : value;
    const previousItems = items;

    setSavingFieldKey(`${itemId}:${field}`);
    setItems((current) =>
      current.map((item) => (item.id === itemId ? { ...item, [field]: nextValue } : item))
    );

    try {
      await updateItem(itemId, { [field]: nextValue });
      showToast("Tarea actualizada.", "success");
      await Promise.all([loadProjectData(selectedProjectId), loadOverview()]);
    } catch (error) {
      setItems(previousItems);
      showToast(
        error?.response?.data?.message || "No se pudo actualizar la tarea.",
        "error"
      );
    } finally {
      setSavingFieldKey("");
    }
  };

  const openAddSupportModal = (item, option) => {
    setAddSupportTarget({ item, option });
    setAddSupportContext("");
  };

  const closeAddSupportModal = () => {
    if (addSupportSubmitting) return;
    setAddSupportTarget(null);
    setAddSupportContext("");
  };

  const handleConfirmAddSupport = async () => {
    if (!addSupportTarget) return;
    const context = addSupportContext.trim();
    if (!context) return;
    const { item, option } = addSupportTarget;
    const itemId = item.id;

    setAddSupportSubmitting(true);
    setSavingFieldKey(`${itemId}:supporters`);
    try {
      await addItemSupporter(itemId, {
        supporter_user_id: Number(option.id),
        context,
      });
      showToast("Apoyo agregado.", "success");
      setAddSupportTarget(null);
      setAddSupportContext("");
      await Promise.all([loadProjectData(selectedProjectId), loadOverview()]);
    } catch (error) {
      showToast(
        error?.response?.data?.message || "No se pudo agregar el apoyo.",
        "error"
      );
    } finally {
      setAddSupportSubmitting(false);
      setSavingFieldKey("");
    }
  };

  const handleRemoveSupporter = async (itemId, supporterUserId) => {
    const previousItems = items;
    setSavingFieldKey(`${itemId}:supporters`);
    setItems((current) =>
      current.map((item) =>
        item.id === itemId
          ? {
              ...item,
              supporters: (item.supporters || []).filter(
                (supporter) => Number(supporter.user_id) !== Number(supporterUserId)
              ),
            }
          : item
      )
    );

    try {
      await removeItemSupporter(itemId, supporterUserId);
      showToast("Apoyo removido.", "success");
      await Promise.all([loadProjectData(selectedProjectId), loadOverview()]);
    } catch (error) {
      setItems(previousItems);
      showToast(
        error?.response?.data?.message || "No se pudo quitar el apoyo.",
        "error"
      );
    } finally {
      setSavingFieldKey("");
    }
  };

  const openSupportContextModal = (item, supporter) => {
    setSupportContextModal({ item, supporter });
  };

  const closeSupportContextModal = () => setSupportContextModal(null);

  const applyChecklistToItem = (itemId, checklist) => {
    setItems((current) =>
      current.map((item) => {
        if (item.id !== itemId) return item;
        const itemsList = Array.isArray(checklist?.items) ? checklist.items : [];
        const totalItems = Number(checklist?.total_items ?? itemsList.length ?? 0);
        const doneItems = Number(
          checklist?.done_items ?? itemsList.filter((checkItem) => checkItem.is_done).length ?? 0
        );
        return {
          ...item,
          checklist: {
            ...(checklist || {}),
            items: itemsList,
            total_items: totalItems,
            done_items: doneItems,
          },
          completion_pct: totalItems ? Math.round((doneItems / totalItems) * 100) : 0,
        };
      })
    );
  };

  const applyCommentToItem = (itemId, comment) => {
    setItems((current) =>
      current.map((item) => {
        if (item.id !== itemId) return item;
        const comments = Array.isArray(item.comments) ? item.comments : [];
        return {
          ...item,
          comments: [comment, ...comments].slice(0, 5),
          comment_count: Number(item.comment_count || comments.length || 0) + 1,
        };
      })
    );
  };

  const handleChecklistAdd = async (itemId, title, onSuccess) => {
    const cleanTitle = String(title || "").trim();
    if (!cleanTitle) return;

    setSavingFieldKey(`${itemId}:checklist:add`);
    try {
      const checklist = await createChecklistItem(itemId, { title: cleanTitle });
      applyChecklistToItem(itemId, checklist);
      if (typeof onSuccess === "function") onSuccess();
      showToast("Paso agregado al checklist.", "success");
      await Promise.all([loadProjectData(selectedProjectId), loadOverview()]);
    } catch (error) {
      showToast(
        error?.response?.data?.message || "No se pudo agregar el paso al checklist.",
        "error"
      );
    } finally {
      setSavingFieldKey("");
    }
  };

  const handleChecklistToggle = async (checklistItemId, isDone, itemId) => {
    setSavingFieldKey(`${checklistItemId}:checklist`);
    try {
      const checklist = await updateChecklistItem(checklistItemId, { is_done: isDone });
      applyChecklistToItem(itemId, checklist);
      await Promise.all([loadProjectData(selectedProjectId), loadOverview()]);
    } catch (error) {
      showToast(
        error?.response?.data?.message || "No se pudo actualizar el checklist.",
        "error"
      );
    } finally {
      setSavingFieldKey("");
    }
  };

  const handleChecklistRename = async (checklistItemId, title, itemId) => {
    const cleanTitle = String(title || "").trim();
    if (!cleanTitle) return;

    setSavingFieldKey(`${checklistItemId}:checklist`);
    try {
      const checklist = await updateChecklistItem(checklistItemId, { title: cleanTitle });
      applyChecklistToItem(itemId, checklist);
      showToast("Checklist actualizado.", "success");
      await loadProjectData(selectedProjectId);
    } catch (error) {
      showToast(
        error?.response?.data?.message || "No se pudo actualizar el texto del checklist.",
        "error"
      );
    } finally {
      setSavingFieldKey("");
    }
  };

  const handleChecklistDelete = async (checklistItemId, itemId) => {
    setSavingFieldKey(`${checklistItemId}:checklist`);
    try {
      const checklist = await deleteChecklistItem(checklistItemId);
      applyChecklistToItem(itemId, checklist);
      showToast("Paso eliminado del checklist.", "success");
      await Promise.all([loadProjectData(selectedProjectId), loadOverview()]);
    } catch (error) {
      showToast(
        error?.response?.data?.message || "No se pudo eliminar el paso del checklist.",
        "error"
      );
    } finally {
      setSavingFieldKey("");
    }
  };

  const handleCommentAdd = async (itemId, body, onSuccess) => {
    const cleanBody = String(body || "").trim();
    if (!cleanBody) return;

    setSavingFieldKey(`${itemId}:comment`);
    try {
      const comment = await createItemComment(itemId, { body: cleanBody });
      applyCommentToItem(itemId, comment);
      if (typeof onSuccess === "function") onSuccess();
      showToast("Nota agregada a la tarea.", "success");
      await loadProjectData(selectedProjectId);
    } catch (error) {
      showToast(
        error?.response?.data?.message || "No se pudo agregar la actualizacion.",
        "error"
      );
    } finally {
      setSavingFieldKey("");
    }
  };

  const handleItemAttachmentUpload = async (itemId, file) => {
    if (!file) return;

    setSavingFieldKey(`${itemId}:attachment`);
    try {
      await uploadItemAttachment(itemId, file);
      showToast("Documento subido a la tarea.", "success");
      await loadProjectData(selectedProjectId);
    } catch (error) {
      showToast(
        error?.response?.data?.message || "No se pudo subir el documento.",
        "error"
      );
    } finally {
      setSavingFieldKey("");
    }
  };

  const openItemDetail = (item) => {
    setItemDetailDraft({
      id: item.id,
      title: item.title || "",
      description: item.description || "",
      status: item.status || "todo",
      priority: item.priority || "medium",
      item_type: item.item_type || "task",
      planned_end_at: formatDateInput(item.planned_end_at),
      group_id: item.group_id || "",
      assignee_user_id: item.assignees?.[0]?.user_id ? String(item.assignees[0].user_id) : "",
    });
    setItemDetailOpen(true);
  };

  const closeItemDetail = () => {
    if (savingFieldKey === "item-detail") return;
    setItemDetailOpen(false);
    setItemDetailDraft(null);
  };

  const handleSaveItemDetail = async () => {
    if (!itemDetailDraft?.id) return;
    if (!String(itemDetailDraft.title || "").trim()) {
      showToast("Debes ingresar el titulo dla tarea.", "error");
      return;
    }

    setSavingFieldKey("item-detail");
    try {
      await updateItem(itemDetailDraft.id, {
        title: itemDetailDraft.title,
        description: itemDetailDraft.description || null,
        status: itemDetailDraft.status,
        priority: itemDetailDraft.priority,
        item_type: itemDetailDraft.item_type,
        planned_end_at: itemDetailDraft.planned_end_at
          ? `${itemDetailDraft.planned_end_at}T00:00:00`
          : null,
        group_id: itemDetailDraft.group_id || undefined,
      });

      await updateItemAssignees(itemDetailDraft.id, {
        assignee_user_ids: itemDetailDraft.assignee_user_id
          ? [Number(itemDetailDraft.assignee_user_id)]
          : [],
      });

      await Promise.all([loadProjectData(selectedProjectId), loadOverview()]);
      setItemDetailOpen(false);
      setItemDetailDraft(null);
      showToast("Tarea actualizada.", "success");
    } catch (error) {
      showToast(
        error?.response?.data?.message || "No se pudo actualizar el detalle dla tarea.",
        "error"
      );
    } finally {
      setSavingFieldKey("");
    }
  };

  return (
    <main className={`${WORKSPACE_PAGE_CLASS} mx-auto w-full max-w-7xl gap-4 pb-24`}>
      <PageHero
        eyebrow="Herramientas · Work Management"
        title="Proyectos y tareas del equipo"
        subtitle="Organiza el trabajo por espacio y proyecto. Las tareas de proyectos ligados a una cuenta u oportunidad también aparecen como actividades en el CRM."
        icon={FiGrid}
        accents={[FiCheckSquare, FiUsers, FiCalendar]}
        chips={[
          overviewStats.overdue ? { label: `${overviewStats.overdue} vencidas`, icon: FiAlertCircle } : null,
          selectedWorkspace ? { label: selectedWorkspace.name, icon: FiFolder } : null,
        ]}
        actions={
          <>
            <button type="button" onClick={() => setStructureOpen((current) => !current)} className={`${SECONDARY_BTN} xl:hidden`}>
              <FiList size={14} aria-hidden="true" /> Proyectos
            </button>
            <HeroButton
              icon={FiRefreshCw}
              onClick={handleRefresh}
              disabled={loadingWorkspaces || loadingProjects || loadingProjectData || loadingOverview}
            >
              Actualizar
            </HeroButton>
            <HeroButton icon={FiPlus} primary onClick={() => setProjectModalOpen(true)} disabled={!workspaceId}>
              Nuevo proyecto
            </HeroButton>
          </>
        }
      />

      {errorMessage ? (
        <div className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          <FiAlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile icon={FiFolder} label="Proyectos" value={overviewStats.portfolioProjects} hint="a los que tienes acceso" index={0} loading={loadingOverview} />
        <StatTile icon={FiCheckSquare} tone="bg-indigo-50 text-indigo-600" label="Tareas" value={overviewStats.portfolioItems} hint="en todos tus proyectos" index={1} loading={loadingOverview} />
        <StatTile icon={FiClock} tone="bg-blue-50 text-blue-600" label="Mis pendientes" value={overviewStats.mineOpen} hint="Ver Mi trabajo" onClick={() => setActiveView("my_work")} index={2} loading={loadingOverview} />
        <StatTile icon={FiAlertCircle} tone={overviewStats.overdue ? "bg-rose-50 text-rose-600" : "bg-emerald-50 text-emerald-600"} label="Vencidas" value={overviewStats.overdue} hint={overviewStats.overdue ? "Requieren atención" : "Todo al día"} onClick={() => setActiveView("overview")} index={3} loading={loadingOverview} />
      </div>

      <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white">
        <div className="grid gap-0 xl:grid-cols-[280px_minmax(0,1fr)]">
          <aside
            className={`border-b border-slate-100 bg-slate-50/60 xl:block xl:border-b-0 xl:border-r ${
              structureOpen ? "block" : "hidden"
            }`}
          >
            <div className="border-b border-slate-100 px-4 py-4">
              <p className="text-base font-semibold text-slate-900">Espacios y proyectos</p>
              <p className="mt-0.5 text-xs text-slate-600">Elige un espacio y luego el proyecto a trabajar.</p>
              <div className="mt-3 grid grid-cols-2 gap-2 xl:grid-cols-1">
                <button type="button" onClick={() => setWorkspaceModalOpen(true)} className={SECONDARY_BTN}>
                  <FiPlus className="h-4 w-4" aria-hidden="true" />
                  Nuevo espacio
                </button>
                <button type="button" onClick={() => setProjectModalOpen(true)} disabled={!workspaceId} className={PRIMARY_BTN}>
                  <FiPlus className="h-4 w-4" aria-hidden="true" />
                  Nuevo proyecto
                </button>
              </div>
            </div>

            <div className="space-y-4 px-4 py-4">
              <div>
                <div className="mb-2">
                  <p className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-600">
                    Espacios
                  </p>
                </div>

                <div className="space-y-2">
                  {loadingWorkspaces ? (
                    <LoadingSkeleton rows={3} height="h-20" />
                  ) : workspaces.length ? (
                    workspaces.map((workspace) => (
                      <WorkspaceCard
                        key={workspace.id}
                        workspace={workspace}
                        active={workspace.id === workspaceId}
                        onClick={() => handleWorkspaceSelect(workspace.id)}
                        canManage={canManageWorkspace(workspace)}
                        onManage={openManageWorkspace}
                      />
                    ))
                  ) : (
                    <EmptyBlock
                      title="Aún no tienes espacios"
                      detail="Crea el primer espacio (por ejemplo, tu equipo) para organizar proyectos y tareas."
                    />
                  )}
                </div>
              </div>

              <div>
                <div className="mb-2">
                  <p className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-600">
                    Proyectos del espacio
                  </p>
                </div>

                <div className="space-y-1">
                  {loadingProjects ? (
                    <LoadingSkeleton rows={4} height="h-16" />
                  ) : projects.length ? (
                    projects.map((project) => (
                      <ProjectRow
                        key={project.id}
                        project={project}
                        active={project.id === selectedProjectId}
                        onClick={() => {
                          setSelectedProjectId(project.id);
                          setStructureOpen(false);
                        }}
                      />
                    ))
                  ) : (
                    <EmptyBlock
                      title="Sin proyectos"
                      detail="Este espacio todavía no tiene proyectos. Crea uno con «Nuevo proyecto»."
                    />
                  )}
                </div>
              </div>
            </div>
          </aside>

          <section className="min-w-0">
            <div className="border-b border-slate-100 px-4 py-4">
              <div className="flex flex-col gap-4">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0">
                    <h2 className="text-lg font-semibold text-slate-900">
                      {selectedProject?.name || "Elige un proyecto"}
                    </h2>
                    <p className="mt-1 max-w-3xl text-sm text-slate-600">
                      {selectedProject
                        ? selectedProject.description || "Sin descripción."
                        : "Selecciona un proyecto en el panel para ver y mover sus tareas."}
                    </p>
                    {selectedProject ? (
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                        <span className={`rounded-full border px-2.5 py-1 font-medium ${statusTone(selectedProject.status)}`}>
                          {PROJECT_STATUS_LABELS[selectedProject.status] || formatLabel(selectedProject.status)}
                        </span>
                        <span className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-slate-700">
                          {PROJECT_TYPE_LABELS[selectedProject.project_type] || formatLabel(selectedProject.project_type)}
                        </span>
                        {projectDetail?.owner_name ? (
                          <span className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-slate-700">Responsable: {projectDetail.owner_name}</span>
                        ) : null}
                        {projectDetail?.due_date ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-slate-700">
                            <FiCalendar size={12} aria-hidden="true" /> Vence {formatDate(projectDetail.due_date)}
                          </span>
                        ) : null}
                        {projectDetail?.crm_account_id ? (
                          <button type="button" onClick={() => navigate(`/dashboard/crm-fam/accounts/${projectDetail.crm_account_id}`)} className="inline-flex min-h-[40px] items-center gap-1 rounded-full sm:min-h-[32px] border border-sky-200 bg-sky-50 px-2.5 py-1 font-medium text-sky-700 hover:bg-sky-100">
                            <FiBriefcase size={12} aria-hidden="true" /> {projectDetail.crm_account_name || "Cuenta CRM"} <FiExternalLink size={12} aria-hidden="true" />
                          </button>
                        ) : null}
                        {projectDetail?.crm_opportunity_id ? (
                          <button type="button" onClick={() => navigate(`/dashboard/crm-fam/opportunities/${projectDetail.crm_opportunity_id}`)} className="inline-flex min-h-[40px] items-center gap-1 rounded-full sm:min-h-[32px] border border-indigo-200 bg-indigo-50 px-2.5 py-1 font-medium text-indigo-700 hover:bg-indigo-100">
                            <FiTarget size={12} aria-hidden="true" /> Ver oportunidad <FiExternalLink size={12} aria-hidden="true" />
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>

                  {selectedProject && canManageWorkspace(selectedWorkspace) ? (
                    <button
                      type="button"
                      onClick={handleDeleteProject}
                      title="Eliminar proyecto"
                      className="inline-flex min-h-[40px] shrink-0 cursor-pointer items-center gap-1.5 self-start rounded-xl border border-rose-200 bg-white px-3 text-sm font-semibold text-rose-700 transition-colors hover:bg-rose-50 sm:min-h-[36px]"
                    >
                      <FiTrash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Eliminar proyecto
                    </button>
                  ) : null}
                </div>

                <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
                  <div className="sm:min-w-[360px]">
                    <AnimatedTabs
                      layoutId="wm-tabs"
                      tabs={VIEW_OPTIONS.map((view) => ({ key: view.id, label: view.label, icon: view.icon }))}
                      active={activeView}
                      onChange={setActiveView}
                    />
                  </div>

                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                    <label className="relative block sm:min-w-[250px]">
                      <FiSearch
                        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                        aria-hidden="true"
                      />
                      <input
                        value={searchTerm}
                        onChange={(event) => setSearchTerm(event.target.value)}
                        placeholder="Buscar tarea, responsable o estado"
                        aria-label="Buscar tareas"
                        className="min-h-[40px] w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3 text-sm text-slate-900 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100"
                      />
                    </label>
                    <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700">
                      <FiFilter className="h-4 w-4 text-slate-400" aria-hidden="true" />
                      <input
                        type="checkbox"
                        checked={hideDone}
                        onChange={(event) => setHideDone(event.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 text-[#2563EB] focus:ring-[#0EA5E9]"
                      />
                      Ocultar hechas
                    </label>
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-4 p-4">
              {activeView === "board" ? (
                <section className="space-y-4">
                  {loadingProjectData ? (
                    <LoadingSkeleton rows={5} height="h-20" />
                  ) : !selectedProjectId ? (
                    <EmptyIllustrated
                      icon={FiFolder}
                      accents={[FiCheckSquare, FiUsers]}
                      tone="sky"
                      title="Elige un proyecto"
                      description="Selecciona un espacio y un proyecto en el panel para ver sus tareas por sección."
                      action={
                        <button type="button" onClick={() => setStructureOpen(true)} className={`${SECONDARY_BTN} xl:hidden`}>
                          <FiList className="h-4 w-4" aria-hidden="true" /> Ver proyectos
                        </button>
                      }
                    />
                  ) : !availableGroups.length ? (
                    <EmptyIllustrated
                      icon={FiGrid}
                      accents={[FiPlus]}
                      tone="amber"
                      title="El proyecto aún no tiene secciones"
                      description="Crea una sección (por ejemplo «Preparación» o «Con el cliente») para empezar a cargar tareas."
                      action={
                        <button type="button" onClick={() => setBoardModalOpen(true)} className={PRIMARY_BTN}>
                          <FiPlus className="h-4 w-4" aria-hidden="true" /> Crear sección
                        </button>
                      }
                    />
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <p className="text-sm text-slate-600">
                          <span className="font-semibold text-slate-900">{projectStats.totalItems}</span> tareas ·{" "}
                          {projectStats.inProgress} en curso · {projectStats.blocked} bloqueadas · {projectStats.completed} hechas
                        </p>
                        <button type="button" onClick={() => setItemModalOpen(true)} className={PRIMARY_BTN}>
                          <FiPlus className="h-4 w-4" aria-hidden="true" /> Nueva tarea
                        </button>
                      </div>
                      {boardSections.map((section) => (
                        <section key={section.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                          <header className="flex items-center gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-2.5">
                            <span className="h-2.5 w-2.5 rounded-full" style={{ background: section.color || "#0ea5e9" }} aria-hidden="true" />
                            <h3 className="text-sm font-semibold text-slate-900">{section.name}</h3>
                            <span className="rounded-full bg-white px-2 py-0.5 text-xs text-slate-600 ring-1 ring-slate-200">{section.items.length}</span>
                          </header>
                          {section.items.length ? (
                            <ul className="divide-y divide-slate-100">
                              {section.items.map((item) => (
                                <TaskCard
                                  key={item.id}
                                  item={item}
                                  saving={savingFieldKey === `${item.id}:status`}
                                  onOpen={openItemDetail}
                                  onStatusChange={handleInlineFieldChange}
                                />
                              ))}
                            </ul>
                          ) : (
                            <p className="px-4 py-4 text-sm text-slate-600">
                              {searchTerm || hideDone ? "Ninguna tarea coincide con los filtros." : "Sin tareas en esta sección."}
                            </p>
                          )}
                        </section>
                      ))}
                    </>
                  )}
                </section>
              ) : null}

              {activeView === "my_work" ? (
                <section className="space-y-4">
                  <div className="grid gap-3 lg:grid-cols-4">
                    <OverviewMetric
                      label="Asignadas"
                      value={Number(myWork?.summary?.total_items || 0)}
                      detail="Tareas asignadas a ti"
                    />
                    <OverviewMetric
                      label="En curso"
                      value={Number(myWork?.summary?.in_progress_items || 0)}
                      detail="Carga activa"
                    />
                    <OverviewMetric
                      label="Bloqueadas"
                      value={Number(myWork?.summary?.blocked_items || 0)}
                      detail="Requieren destrabe"
                    />
                    <OverviewMetric
                      label="Vencidas"
                      value={Number(myWork?.summary?.overdue_items || 0)}
                      detail="Seguimiento inmediato"
                    />
                  </div>

                  {loadingOverview ? (
                    <LoadingSkeleton rows={5} height="h-20" />
                  ) : (
                    myWorkSections.map((section) => (
                      <section
                        key={section.label}
                        className="rounded-2xl border border-slate-200 bg-white shadow-[0_2px_10px_rgba(0,0,0,0.06)]"
                      >
                        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-4">
                          <div className="flex items-center gap-2">
                            <h3 className="text-sm font-semibold text-slate-900">{section.label}</h3>
                            <SectionBadge>{section.items.length}</SectionBadge>
                          </div>
                          <FiClock className="h-4 w-4 text-slate-400" aria-hidden="true" />
                        </div>

                        <div className="p-4">
                          {section.items.length ? (
                            <div className="space-y-3">
                              {section.items.map((item) => (
                                <article
                                  key={item.id}
                                  className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-4"
                                >
                                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                                    <div className="min-w-0">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <p className="truncate text-sm font-semibold text-slate-900">
                                          {item.title}
                                        </p>
                                        <MondayPill
                                          label={optionLabel(ITEM_STATUS_OPTIONS, item.status)}
                                          tone={statusTone(item.status)}
                                        />
                                      </div>
                                      <p className="mt-1 text-xs text-slate-500">
                                        {item.workspace_name} / {item.project_name}
                                      </p>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2">
                                      <MondayPill
                                        label={optionLabel(ITEM_PRIORITY_OPTIONS, item.priority)}
                                        tone={priorityTone(item.priority)}
                                      />
                                      <SectionBadge>{formatDate(item.planned_end_at)}</SectionBadge>
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setActiveView("board");
                                      setSelectedProjectId(item.project_id);
                                    }}
                                    className="mt-3 inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-[#2563EB] transition-colors hover:text-[#1D4ED8]"
                                  >
                                    Abrir en el tablero
                                    <FiArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                </article>
                              ))}
                            </div>
                          ) : (
                            <EmptyBlock
                              title={`Sin items en ${section.label.toLowerCase()}`}
                              detail="Cuando existan tareas asignadas en este tramo aparecerán aquí."
                            />
                          )}
                        </div>
                      </section>
                    ))
                  )}
                </section>
              ) : null}

              {activeView === "overview" ? (
                <section className="grid gap-4 xl:grid-cols-[minmax(0,1.1fr)_minmax(320px,0.9fr)]">
                  <div className="space-y-4">
                    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                      <OverviewMetric
                        label="Proyectos"
                        value={Number(portfolio?.summary?.project_count || 0)}
                        detail="Portafolio accesible"
                      />
                      <OverviewMetric
                        label="Espacios"
                        value={Number(portfolio?.summary?.workspace_count || 0)}
                        detail="Estructura activa"
                      />
                      <OverviewMetric
                        label="Tareas"
                        value={Number(portfolio?.summary?.item_count || 0)}
                        detail="Carga total"
                      />
                      <OverviewMetric
                        label="En curso"
                        value={Number(portfolio?.summary?.in_progress_items || 0)}
                        detail="Ejecución actual"
                      />
                    </div>

                    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_2px_10px_rgba(0,0,0,0.06)]">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <h3 className="text-sm font-semibold text-slate-900">Estado de proyectos</h3>
                          <p className="mt-1 text-xs text-slate-500">
                            Lectura rápida del portafolio sin salir del módulo.
                          </p>
                        </div>
                        <FiTarget className="h-4 w-4 text-slate-400" aria-hidden="true" />
                      </div>

                      <div className="mt-4 space-y-3">
                        {(portfolio?.summary?.projects_by_status || []).length ? (
                          portfolio.summary.projects_by_status.map((row) => (
                            <div
                              key={`project-status-${row.status}`}
                              className="flex items-center justify-between rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3"
                            >
                              <span className="text-sm font-medium text-slate-700">
                                {PROJECT_STATUS_LABELS[row.status] || formatLabel(row.status)}
                              </span>
                              <SectionBadge>{row.count}</SectionBadge>
                            </div>
                          ))
                        ) : (
                          <EmptyBlock
                            title="Sin lectura de estados"
                            detail="Cuando el módulo tenga más proyectos, este resumen se poblará."
                          />
                        )}
                      </div>
                    </section>
                  </div>

                  <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_2px_10px_rgba(0,0,0,0.06)]">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">Atención prioritaria</h3>
                        <p className="mt-1 text-xs text-slate-500">
                          Items urgentes o vencidos dentro del alcance actual.
                        </p>
                      </div>
                      <FiAlertCircle className="h-4 w-4 text-slate-400" aria-hidden="true" />
                    </div>

                    <div className="mt-4 space-y-3">
                      {loadingOverview ? (
                        <LoadingSkeleton rows={5} height="h-20" />
                      ) : portfolio?.attention_items?.length ? (
                        portfolio.attention_items.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setActiveView("board");
                              setSelectedProjectId(item.project_id);
                            }}
                            className="w-full cursor-pointer rounded-2xl border border-slate-200 bg-slate-50 px-4 py-4 text-left transition-colors hover:border-slate-300 hover:bg-white active:scale-[0.99]"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="truncate text-sm font-semibold text-slate-900">
                                  {item.title}
                                </p>
                                <p className="mt-1 text-xs text-slate-500">
                                  {item.workspace_name} / {item.project_name}
                                </p>
                              </div>
                              <div className="flex flex-col items-end gap-2">
                                <MondayPill
                                  label={optionLabel(ITEM_PRIORITY_OPTIONS, item.priority)}
                                  tone={priorityTone(item.priority)}
                                />
                                <span className="text-xs text-slate-500">
                                  {formatDate(item.planned_end_at)}
                                </span>
                              </div>
                            </div>
                          </button>
                        ))
                      ) : (
                        <EmptyBlock
                          title="Sin alertas"
                          detail="No hay tareas urgentes ni vencidos dentro del portafolio visible."
                        />
                      )}
                    </div>

                    {selectedProject ? (
                      <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                        <div className="flex items-center gap-2">
                          <FiLink2 className="h-4 w-4 text-slate-400" aria-hidden="true" />
                          <p className="text-sm font-semibold text-slate-900">
                            Contexto del proyecto actual
                          </p>
                        </div>
                        <div className="mt-3 space-y-2 text-sm text-slate-600">
                          <p>
                            <span className="font-medium text-slate-800">Espacio:</span>{" "}
                            {projectDetail?.workspace_name || selectedWorkspace?.name || "Sin dato"}
                          </p>
                          <p>
                            <span className="font-medium text-slate-800">Responsable:</span>{" "}
                            {projectDetail?.owner_name || "Sin responsable"}
                          </p>
                          <p>
                            <span className="font-medium text-slate-800">Estado:</span>{" "}
                            {PROJECT_STATUS_LABELS[projectDetail?.status] || formatLabel(projectDetail?.status)}
                          </p>
                        </div>
                      </div>
                    ) : null}
                  </section>
                </section>
              ) : null}
            </div>
          </section>
        </div>
      </section>

      <Modal
        open={itemDetailOpen}
        onClose={closeItemDetail}
        title="Detalle de la tarea"
        maxWidth="max-w-3xl"
      >
        <div className="space-y-4">
          <div className="grid gap-4">
            <label className="space-y-2">
              <span className="text-xs font-medium text-slate-700">Titulo</span>
              <input
                value={itemDetailDraft?.title || ""}
                onChange={(event) =>
                  setItemDetailDraft((current) =>
                    current ? { ...current, title: event.target.value } : current
                  )
                }
                className="min-h-11 w-full rounded-2xl border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
              />
            </label>

            <label className="space-y-2">
              <span className="text-xs font-medium text-slate-700">Descripcion</span>
              <textarea
                value={itemDetailDraft?.description || ""}
                onChange={(event) =>
                  setItemDetailDraft((current) =>
                    current ? { ...current, description: event.target.value } : current
                  )
                }
                rows={4}
                className="w-full rounded-2xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
              />
            </label>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-2">
                <span className="text-xs font-medium text-slate-700">Estado</span>
                <select
                  value={itemDetailDraft?.status || "todo"}
                  onChange={(event) =>
                    setItemDetailDraft((current) =>
                      current ? { ...current, status: event.target.value } : current
                    )
                  }
                  className="min-h-11 w-full rounded-2xl border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
                >
                  {ITEM_STATUS_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-2">
                <span className="text-xs font-medium text-slate-700">Prioridad</span>
                <select
                  value={itemDetailDraft?.priority || "medium"}
                  onChange={(event) =>
                    setItemDetailDraft((current) =>
                      current ? { ...current, priority: event.target.value } : current
                    )
                  }
                  className="min-h-11 w-full rounded-2xl border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
                >
                  {ITEM_PRIORITY_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-2">
                <span className="text-xs font-medium text-slate-700">Responsable</span>
                <select
                  value={itemDetailDraft?.assignee_user_id || ""}
                  onChange={(event) =>
                    setItemDetailDraft((current) =>
                      current ? { ...current, assignee_user_id: event.target.value } : current
                    )
                  }
                  className="min-h-11 w-full rounded-2xl border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
                >
                  <option value="">Sin asignar</option>
                  {assigneeOptions.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.fullname}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-2">
                <span className="text-xs font-medium text-slate-700">Sección</span>
                <select
                  value={itemDetailDraft?.group_id || ""}
                  onChange={(event) =>
                    setItemDetailDraft((current) =>
                      current ? { ...current, group_id: event.target.value } : current
                    )
                  }
                  className="min-h-11 w-full rounded-2xl border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
                >
                  {availableGroups.map((group) => (
                    <option key={group.id} value={group.id}>
                      {group.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-2">
                <span className="text-xs font-medium text-slate-700">Fecha compromiso</span>
                <input
                  type="date"
                  value={itemDetailDraft?.planned_end_at || ""}
                  onChange={(event) =>
                    setItemDetailDraft((current) =>
                      current ? { ...current, planned_end_at: event.target.value } : current
                    )
                  }
                  className="min-h-11 w-full rounded-2xl border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
                />
              </label>
              <label className="space-y-2">
                <span className="text-xs font-medium text-slate-700">Tipo</span>
                <select
                  value={itemDetailDraft?.item_type || "task"}
                  onChange={(event) =>
                    setItemDetailDraft((current) =>
                      current ? { ...current, item_type: event.target.value } : current
                    )
                  }
                  className="min-h-11 w-full rounded-2xl border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
                >
                  {ITEM_TYPE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>
          {detailItem ? (
            <div className="grid gap-3 border-t border-slate-100 pt-4 md:grid-cols-2">
              <div className="rounded-2xl border border-slate-200 p-3">
                <ChecklistCell
                  item={detailItem}
                  savingFieldKey={savingFieldKey}
                  onAdd={handleChecklistAdd}
                  onToggle={handleChecklistToggle}
                  onRename={handleChecklistRename}
                  onDelete={handleChecklistDelete}
                />
              </div>
              <div className="rounded-2xl border border-slate-200 p-3">
                <UpdatesCell item={detailItem} saving={savingFieldKey === `${detailItem.id}:comment`} onAdd={handleCommentAdd} />
              </div>
              <div className="rounded-2xl border border-slate-200 p-3">
                <SupportCell
                  item={detailItem}
                  collaboratorOptions={collaboratorOptions}
                  saving={savingFieldKey === `${detailItem.id}:supporters`}
                  onAddClick={openAddSupportModal}
                  onChipClick={openSupportContextModal}
                  onRemove={handleRemoveSupporter}
                />
              </div>
              <div className="rounded-2xl border border-slate-200 p-3">
                <DocumentsCell item={detailItem} saving={savingFieldKey === `${detailItem.id}:attachment`} onUpload={handleItemAttachmentUpload} />
              </div>
            </div>
          ) : null}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
            {itemDetailDraft?.id ? (
              <button
                type="button"
                onClick={() => handleDeleteItem(itemDetailDraft.id)}
                className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-2xl border border-rose-200 bg-white px-4 text-sm font-semibold text-rose-600 transition-colors hover:bg-rose-50"
              >
                <FiTrash2 className="h-4 w-4" aria-hidden="true" />
                Eliminar
              </button>
            ) : (
              <span />
            )}
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <button
                type="button"
                onClick={closeItemDetail}
                className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-2xl border border-slate-300 px-4 text-sm font-medium text-slate-700 transition-all duration-150 hover:bg-slate-50 active:scale-[0.97]"
              >
                Cerrar
              </button>
              <button
                type="button"
                onClick={handleSaveItemDetail}
                disabled={savingFieldKey === "item-detail"}
                className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-2xl bg-[#2563EB] px-4 text-sm font-semibold text-white transition-all duration-150 hover:bg-[#1D4ED8] active:scale-[0.97] disabled:cursor-wait disabled:opacity-60"
              >
                {savingFieldKey === "item-detail" ? "Guardando..." : "Guardar cambios"}
              </button>
            </div>
          </div>
        </div>
      </Modal>

      <Modal
        open={workspaceModalOpen}
        onClose={() => {
          if (submitting) return;
          setWorkspaceModalOpen(false);
          resetWorkspaceForm();
          setWorkspaceMemberSearch("");
        }}
        title="Nuevo espacio"
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          <div className="grid gap-4">
            <label className="space-y-2">
              <span className="text-xs font-medium text-slate-700">Nombre</span>
              <input
                value={workspaceForm.name}
                onChange={(event) =>
                  setWorkspaceForm((current) => ({ ...current, name: event.target.value }))
                }
                className="min-h-11 w-full rounded-2xl border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
              />
            </label>
            <label className="space-y-2">
              <span className="text-xs font-medium text-slate-700">Descripcion</span>
              <textarea
                value={workspaceForm.description}
                onChange={(event) =>
                  setWorkspaceForm((current) => ({
                    ...current,
                    description: event.target.value,
                  }))
                }
                rows={4}
                className="w-full rounded-2xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
              />
            </label>
            <label className="space-y-2">
              <span className="text-xs font-medium text-slate-700">Privacidad</span>
              <select
                value={workspaceForm.visibility}
                onChange={(event) =>
                  setWorkspaceForm((current) => ({
                    ...current,
                    visibility: event.target.value,
                  }))
                }
                className="min-h-11 w-full rounded-2xl border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
              >
                <option value="private">Privado</option>
                <option value="team">Por equipo</option>
                <option value="company">Institucional</option>
              </select>
            </label>
            <section className="rounded-3xl border border-cyan-100 bg-cyan-50/60 p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p className="text-sm font-semibold text-slate-900">Invitar colaboradores</p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    Las personas seleccionadas podrán ver este espacio y participar desde su vista Mi trabajo.
                  </p>
                </div>
                {selectedWorkspaceMembers.length ? (
                  <button
                    type="button"
                    onClick={clearWorkspaceMembers}
                    className="inline-flex min-h-9 cursor-pointer items-center justify-center rounded-xl border border-white bg-white px-3 text-xs font-bold text-slate-600 shadow-sm transition-colors hover:bg-slate-50"
                  >
                    Limpiar
                  </button>
                ) : null}
              </div>

              <label className="mt-4 block space-y-2">
                <span className="text-xs font-medium text-slate-700">Buscar por nombre, correo o rol</span>
                <input
                  value={workspaceMemberSearch}
                  onChange={(event) => setWorkspaceMemberSearch(event.target.value)}
                  placeholder="Ej. Rafael, tecnico, comercial..."
                  className="min-h-11 w-full rounded-2xl border border-white bg-white px-3 text-sm text-slate-900 shadow-sm focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
                />
              </label>

              {selectedWorkspaceMembers.length ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  {selectedWorkspaceMembers.map((member) => (
                    <button
                      key={member.id}
                      type="button"
                      onClick={() => toggleWorkspaceMember(member.id)}
                      className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-blue-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 shadow-sm transition-colors hover:bg-violet-50"
                      title="Quitar del espacio"
                    >
                      <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-blue-600 text-xs font-semibold text-white">
                        {(member.fullname || member.email || "?").charAt(0).toUpperCase()}
                      </span>
                      {member.fullname || member.email}
                      <span className="text-slate-400">x</span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="mt-3 rounded-2xl border border-dashed border-cyan-200 bg-white/70 px-3 py-2 text-xs text-slate-500">
                  Si no seleccionas a nadie, solo tú verás este espacio.
                </p>
              )}

              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {filteredCollaboratorOptions.length ? (
                  filteredCollaboratorOptions.map((member) => (
                    <button
                      key={member.id}
                      type="button"
                      onClick={() => toggleWorkspaceMember(member.id)}
                      className="flex cursor-pointer items-center gap-3 rounded-2xl border border-white bg-white px-3 py-3 text-left shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-[#00C875]/40 hover:shadow-md"
                    >
                      <span className="inline-flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-2xl bg-[#00C875]/12 text-sm font-semibold text-[#007F50]">
                        {(member.fullname || member.email || "?").charAt(0).toUpperCase()}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-bold text-slate-900">{member.fullname || member.email}</span>
                        <span className="block truncate text-xs text-slate-500">{member.email || member.role || "Colaborador"}</span>
                      </span>
                    </button>
                  ))
                ) : (
                  <div className="rounded-2xl border border-dashed border-slate-200 bg-white/70 px-3 py-4 text-center text-xs text-slate-500 sm:col-span-2">
                    No hay colaboradores disponibles con ese criterio.
                  </div>
                )}
              </div>
            </section>
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => {
                setWorkspaceModalOpen(false);
                resetWorkspaceForm();
                setWorkspaceMemberSearch("");
              }}
              className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-2xl border border-slate-300 px-4 text-sm font-medium text-slate-700 transition-all duration-150 hover:bg-slate-50 active:scale-[0.97]"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleCreateWorkspace}
              disabled={submitting === "workspace"}
              className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-2xl bg-[#2563EB] px-4 text-sm font-semibold text-white transition-all duration-150 hover:bg-[#1D4ED8] active:scale-[0.97] disabled:cursor-wait disabled:opacity-60"
            >
              {submitting === "workspace" ? "Guardando..." : "Crear espacio"}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={manageWorkspaceOpen}
        onClose={() => {
          if (manageWorkspaceSaving) return;
          setManageWorkspaceOpen(false);
          setManageWorkspaceTarget(null);
          setManageWorkspaceMembers([]);
        }}
        title="Administrar espacio"
        maxWidth="max-w-2xl"
      >
        <div className="space-y-5">
          <label className="space-y-2">
            <span className="text-xs font-medium text-slate-700">Nombre</span>
            <div className="flex gap-2">
              <input
                value={manageWorkspaceName}
                onChange={(event) => setManageWorkspaceName(event.target.value)}
                className="min-h-11 w-full rounded-2xl border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
              />
              <button
                type="button"
                onClick={handleSaveWorkspaceName}
                disabled={manageWorkspaceSaving || !manageWorkspaceName.trim() || manageWorkspaceName.trim() === manageWorkspaceTarget?.name}
                className="inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-2xl bg-[#2563EB] px-4 text-sm font-semibold text-white transition-all duration-150 hover:bg-[#1D4ED8] active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50"
              >
                Guardar
              </button>
            </div>
          </label>

          <section className="rounded-3xl border border-cyan-100 bg-cyan-50/60 p-4">
            <p className="text-sm font-semibold text-slate-900">Integrantes</p>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              Agrega o quita a quién puede ver y participar en este espacio.
            </p>

            {manageWorkspaceLoading ? (
              <p className="mt-3 text-xs text-slate-500">Cargando integrantes...</p>
            ) : (
              <div className="mt-3 space-y-2">
                {manageWorkspaceMembers.map((member) => (
                  <div
                    key={member.user_id}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-white bg-white px-3 py-2 shadow-sm"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-semibold text-white">
                        {(member.fullname || member.email || "?").charAt(0).toUpperCase()}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-bold text-slate-900">{member.fullname || member.email}</span>
                        <span className="block truncate text-xs text-slate-500">{member.member_role}</span>
                      </span>
                    </div>
                    {member.member_role !== "owner" && (
                      <button
                        type="button"
                        onClick={() => handleRemoveManageMember(member.user_id)}
                        disabled={manageWorkspaceSaving}
                        title="Quitar del espacio"
                        className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <FiTrash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div className="mt-4 flex gap-2">
              <select
                value={manageWorkspaceAddMemberId}
                onChange={(event) => setManageWorkspaceAddMemberId(event.target.value)}
                className="min-h-11 w-full rounded-2xl border border-white bg-white px-3 text-sm text-slate-900 shadow-sm focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
              >
                <option value="">Selecciona un colaborador...</option>
                {collaboratorOptions
                  .filter((option) => !manageWorkspaceMembers.some((member) => member.user_id === option.id))
                  .map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.fullname || option.email} — {option.role || "colaborador"}
                    </option>
                  ))}
              </select>
              <button
                type="button"
                onClick={handleAddManageMember}
                disabled={manageWorkspaceSaving || !manageWorkspaceAddMemberId}
                className="inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center rounded-2xl bg-[#00C875] px-4 text-sm font-semibold text-white transition-all duration-150 hover:bg-[#00A863] active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50"
              >
                Agregar
              </button>
            </div>
          </section>

          <section className="rounded-3xl border border-rose-200 bg-rose-50/60 p-4">
            <p className="text-sm font-semibold text-rose-900">Zona de peligro</p>
            <p className="mt-1 text-xs leading-relaxed text-rose-700">
              Eliminar este espacio también elimina todos sus proyectos, secciones y tareas. No se puede deshacer.
            </p>
            <button
              type="button"
              onClick={handleDeleteWorkspace}
              disabled={manageWorkspaceSaving}
              className="mt-3 inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-2xl border border-rose-300 bg-white px-4 text-sm font-semibold text-rose-700 transition-colors hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <FiTrash2 className="h-4 w-4" aria-hidden="true" />
              Eliminar espacio
            </button>
          </section>
        </div>
      </Modal>

      <Modal
        open={projectModalOpen}
        onClose={() => {
          if (submitting) return;
          setProjectModalOpen(false);
          resetProjectForm();
        }}
        title="Nuevo proyecto"
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          <div className="grid gap-4">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600">
              Workspace actual:{" "}
              <strong className="text-slate-900">
                {selectedWorkspace?.name || "Sin espacio seleccionado"}
              </strong>
            </div>
            <label className="space-y-2">
              <span className="text-xs font-medium text-slate-700">Nombre</span>
              <input
                value={projectForm.name}
                onChange={(event) =>
                  setProjectForm((current) => ({ ...current, name: event.target.value }))
                }
                className="min-h-11 w-full rounded-2xl border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
              />
            </label>
            <label className="space-y-2">
              <span className="text-xs font-medium text-slate-700">Descripcion</span>
              <textarea
                value={projectForm.description}
                onChange={(event) =>
                  setProjectForm((current) => ({
                    ...current,
                    description: event.target.value,
                  }))
                }
                rows={4}
                className="w-full rounded-2xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
              />
            </label>
            <div className="grid gap-4 sm:grid-cols-3">
              <label className="space-y-2">
                <span className="text-xs font-medium text-slate-700">Tipo</span>
                <select
                  value={projectForm.project_type}
                  onChange={(event) =>
                    setProjectForm((current) => ({
                      ...current,
                      project_type: event.target.value,
                    }))
                  }
                  className="min-h-11 w-full rounded-2xl border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
                >
                  <option value="general">General</option>
                  <option value="crm">CRM</option>
                  <option value="purchase">Compras</option>
                  <option value="service">Servicio</option>
                  <option value="operations">Operaciones</option>
                  <option value="hr">Talento humano</option>
                </select>
              </label>
              <label className="space-y-2">
                <span className="text-xs font-medium text-slate-700">Estado</span>
                <select
                  value={projectForm.status}
                  onChange={(event) =>
                    setProjectForm((current) => ({
                      ...current,
                      status: event.target.value,
                    }))
                  }
                  className="min-h-11 w-full rounded-2xl border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
                >
                  <option value="draft">Draft</option>
                  <option value="active">Activo</option>
                  <option value="on_hold">Pausado</option>
                  <option value="completed">Finalizado</option>
                  <option value="cancelled">Cancelado</option>
                </select>
              </label>
              <label className="space-y-2">
                <span className="text-xs font-medium text-slate-700">Prioridad</span>
                <select
                  value={projectForm.priority}
                  onChange={(event) =>
                    setProjectForm((current) => ({
                      ...current,
                      priority: event.target.value,
                    }))
                  }
                  className="min-h-11 w-full rounded-2xl border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
                >
                  <option value="low">Baja</option>
                  <option value="medium">Media</option>
                  <option value="high">Alta</option>
                  <option value="critical">Critica</option>
                </select>
              </label>
            </div>
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => {
                setProjectModalOpen(false);
                resetProjectForm();
              }}
              className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-2xl border border-slate-300 px-4 text-sm font-medium text-slate-700 transition-all duration-150 hover:bg-slate-50 active:scale-[0.97]"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleCreateProject}
              disabled={submitting === "project"}
              className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-2xl bg-[#2563EB] px-4 text-sm font-semibold text-white transition-all duration-150 hover:bg-[#1D4ED8] active:scale-[0.97] disabled:cursor-wait disabled:opacity-60"
            >
              {submitting === "project" ? "Guardando..." : "Crear proyecto"}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={boardModalOpen}
        onClose={() => {
          if (submitting) return;
          setBoardModalOpen(false);
          resetBoardForm();
        }}
        title="Nueva seccion operativa"
        maxWidth="max-w-xl"
      >
        <div className="space-y-4">
          <label className="space-y-2">
            <span className="text-xs font-medium text-slate-700">Nombre de la seccion</span>
            <input
              value={boardForm.name}
              onChange={(event) =>
                setBoardForm((current) => ({ ...current, name: event.target.value }))
              }
              className="min-h-11 w-full rounded-2xl border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
            />
          </label>
          <label className="space-y-2">
            <span className="text-xs font-medium text-slate-700">Vista inicial</span>
            <select
              value={boardForm.board_type}
              onChange={(event) =>
                setBoardForm((current) => ({
                  ...current,
                  board_type: event.target.value,
                }))
              }
              className="min-h-11 w-full rounded-2xl border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
            >
              <option value="kanban">Kanban</option>
              <option value="list">Lista</option>
              <option value="calendar">Calendario</option>
              <option value="timeline">Timeline</option>
            </select>
          </label>
          <p className="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-600">
            La seccion se crea con una estructura base y se muestra dentro de la tabla operativa.
          </p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => {
                setBoardModalOpen(false);
                resetBoardForm();
              }}
              className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-2xl border border-slate-300 px-4 text-sm font-medium text-slate-700 transition-all duration-150 hover:bg-slate-50 active:scale-[0.97]"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleCreateBoard}
              disabled={submitting === "board"}
              className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-2xl bg-[#2563EB] px-4 text-sm font-semibold text-white transition-all duration-150 hover:bg-[#1D4ED8] active:scale-[0.97] disabled:cursor-wait disabled:opacity-60"
            >
              {submitting === "board" ? "Guardando..." : "Crear seccion"}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={itemModalOpen}
        onClose={() => {
          if (submitting) return;
          setItemModalOpen(false);
          resetItemForm();
        }}
        title="Nueva tarea"
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4">
          <div className="grid gap-4">
            <label className="space-y-2">
              <span className="text-xs font-medium text-slate-700">Titulo</span>
              <input
                value={itemForm.title}
                onChange={(event) =>
                  setItemForm((current) => ({ ...current, title: event.target.value }))
                }
                className="min-h-11 w-full rounded-2xl border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
              />
            </label>
            <label className="space-y-2">
              <span className="text-xs font-medium text-slate-700">Descripcion</span>
              <textarea
                value={itemForm.description}
                onChange={(event) =>
                  setItemForm((current) => ({
                    ...current,
                    description: event.target.value,
                  }))
                }
                rows={4}
                className="w-full rounded-2xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
              />
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-2">
                <span className="text-xs font-medium text-slate-700">Columna</span>
                <select
                  value={itemForm.group_id}
                  onChange={(event) =>
                    setItemForm((current) => ({ ...current, group_id: event.target.value }))
                  }
                  className="min-h-11 w-full rounded-2xl border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
                >
                  {availableGroups.map((group) => (
                    <option key={group.id} value={group.id}>
                      {group.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-2">
                <span className="text-xs font-medium text-slate-700">Tipo</span>
                <select
                  value={itemForm.item_type}
                  onChange={(event) =>
                    setItemForm((current) => ({
                      ...current,
                      item_type: event.target.value,
                    }))
                  }
                  className="min-h-11 w-full rounded-2xl border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
                >
                  <option value="task">Tarea</option>
                  <option value="subtask">Subtarea</option>
                  <option value="meeting">Reunion</option>
                  <option value="visit">Visita</option>
                  <option value="approval">Aprobacion</option>
                  <option value="followup">Seguimiento</option>
                </select>
              </label>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-2">
                <span className="text-xs font-medium text-slate-700">Estado</span>
                <select
                  value={itemForm.status}
                  onChange={(event) =>
                    setItemForm((current) => ({ ...current, status: event.target.value }))
                  }
                  className="min-h-11 w-full rounded-2xl border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
                >
                  <option value="todo">Todo</option>
                  <option value="in_progress">En curso</option>
                  <option value="done">Hecho</option>
                  <option value="blocked">Bloqueado</option>
                  <option value="cancelled">Cancelado</option>
                </select>
              </label>
              <label className="space-y-2">
                <span className="text-xs font-medium text-slate-700">Prioridad</span>
                <select
                  value={itemForm.priority}
                  onChange={(event) =>
                    setItemForm((current) => ({
                      ...current,
                      priority: event.target.value,
                    }))
                  }
                  className="min-h-11 w-full rounded-2xl border border-slate-300 px-3 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
                >
                  <option value="low">Baja</option>
                  <option value="medium">Media</option>
                  <option value="high">Alta</option>
                  <option value="critical">Critica</option>
                </select>
              </label>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-3 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={itemForm.assign_to_me}
                onChange={(event) =>
                  setItemForm((current) => ({
                    ...current,
                    assign_to_me: event.target.checked,
                  }))
                }
                className="h-4 w-4 rounded border-slate-300 text-[#2563EB] focus:ring-[#0EA5E9]"
              />
              Asignarme esta tarea
            </label>
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => {
                setItemModalOpen(false);
                resetItemForm();
              }}
              className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-2xl border border-slate-300 px-4 text-sm font-medium text-slate-700 transition-all duration-150 hover:bg-slate-50 active:scale-[0.97]"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleCreateItem}
              disabled={submitting === "item"}
              className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-2xl bg-[#2563EB] px-4 text-sm font-semibold text-white transition-all duration-150 hover:bg-[#1D4ED8] active:scale-[0.97] disabled:cursor-wait disabled:opacity-60"
            >
              {submitting === "item" ? "Guardando..." : "Crear item"}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(addSupportTarget)}
        onClose={closeAddSupportModal}
        title="Agregar persona de apoyo"
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <div>
            <p className="text-xs font-medium text-slate-500">Persona</p>
            <p className="text-sm font-bold text-slate-900">{addSupportTarget?.option?.fullname}</p>
            {addSupportTarget?.option?.email ? (
              <p className="text-xs text-slate-500">{addSupportTarget.option.email}</p>
            ) : null}
          </div>
          <label className="space-y-2">
            <span className="text-xs font-medium text-slate-700">
              Contexto del apoyo solicitado <span className="text-rose-600">*</span>
            </span>
            <textarea
              value={addSupportContext}
              onChange={(event) => setAddSupportContext(event.target.value)}
              rows={4}
              placeholder="Describe que necesitas de esta persona (ej. revisar un documento, apoyar en una visita, validar un calculo...)"
              className="w-full rounded-2xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#0EA5E9]/20"
            />
            <span className="block text-xs text-slate-500">
              Obligatorio: la persona vera este contexto en la notificacion que recibe.
            </span>
          </label>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={closeAddSupportModal}
              disabled={addSupportSubmitting}
              className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-2xl border border-slate-300 px-4 text-sm font-medium text-slate-700 transition-all duration-150 hover:bg-slate-50 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleConfirmAddSupport}
              disabled={addSupportSubmitting || !addSupportContext.trim()}
              className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-2xl bg-[#2563EB] px-4 text-sm font-semibold text-white transition-all duration-150 hover:bg-[#1D4ED8] active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {addSupportSubmitting ? "Agregando..." : "Agregar"}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(supportContextModal)}
        onClose={closeSupportContextModal}
        title="Detalle del apoyo"
        maxWidth="max-w-md"
      >
        {supportContextModal ? (
          <div className="space-y-4">
            <div>
              <p className="text-xs font-medium text-slate-500">Persona</p>
              <p className="text-sm font-bold text-slate-900">{supportContextModal.supporter.fullname}</p>
              {supportContextModal.supporter.email ? (
                <p className="text-xs text-slate-500">{supportContextModal.supporter.email}</p>
              ) : null}
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500">Tarea</p>
              <p className="text-sm text-slate-900">{supportContextModal.item?.title}</p>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-xs font-medium text-slate-500">Solicitado por</p>
                <p className="text-sm text-slate-900">
                  {supportContextModal.supporter.assigned_by_name || "Sin datos"}
                </p>
              </div>
              <div>
                <p className="text-xs font-medium text-slate-500">Fecha</p>
                <p className="text-sm text-slate-900">
                  {supportContextModal.supporter.created_at
                    ? formatDateTime(supportContextModal.supporter.created_at)
                    : "Sin datos"}
                </p>
              </div>
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500">Contexto solicitado</p>
              <p className="mt-1 whitespace-pre-wrap rounded-2xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-800">
                {supportContextModal.supporter.context || "Sin contexto registrado."}
              </p>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={closeSupportContextModal}
                className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-2xl border border-slate-300 px-4 text-sm font-medium text-slate-700 transition-all duration-150 hover:bg-slate-50 active:scale-[0.97]"
              >
                Cerrar
              </button>
            </div>
          </div>
        ) : null}
      </Modal>
      {confirmDialog}
    </main>
  );
};

export default WorkManagementPage;
