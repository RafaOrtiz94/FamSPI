import React from "react";
import { useDraggable } from "@dnd-kit/core";
import { FiAlertTriangle, FiMessageSquare, FiUser } from "react-icons/fi";
import TicketBadge from "./TicketBadge";
import { toStatusLabel } from "../../../core/utils/workflowUi";

const PRIORITY_TONE = {
  critica: "danger",
  alta: "warning",
  media: "info",
  baja: "neutral",
};

// Tarjeta de ticket para el tablero kanban. El estado ya lo comunica la
// columna que la contiene -- la tarjeta enfatiza lo que decide la siguiente
// accion: prioridad, plazo vencido y a quien pertenece.
//
// Arrastrable con @dnd-kit/core (useDraggable): el id del draggable es el id
// del ticket, TicketsWorkspace.jsx lo mapea a un cambio de estado en
// onDragEnd. El "clic para abrir el inspector" sigue funcionando porque el
// PointerSensor exige moverse >8px (o el TouchSensor, mantener >150ms) antes
// de activar el arrastre -- un tap/clic sin movimiento sigue disparando
// onClick normalmente. No usar framer-motion aqui: choca con el transform
// de dnd-kit.
const TicketKanbanCard = ({ ticket, selected = false, onClick }) => {
  const priorityTone = PRIORITY_TONE[String(ticket.priority || "").toLowerCase()] || "neutral";
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: ticket.id });
  const late = ticket.sla_response_overdue || ticket.sla_resolution_overdue;

  return (
    <button
      type="button"
      ref={setNodeRef}
      onClick={onClick}
      aria-pressed={selected}
      aria-roledescription="Ticket arrastrable"
      className={`relative flex w-full touch-none flex-col gap-2 rounded-2xl border bg-white px-3 py-3 text-left transition hover:shadow-md hover:shadow-sky-100 ${
        selected ? "border-blue-400 ring-2 ring-blue-100" : "border-slate-200"
      } ${isDragging ? "z-10 cursor-grabbing opacity-60 shadow-lg" : "cursor-grab"}`}
      style={{ transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined }}
      {...listeners}
      {...attributes}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-xs font-semibold text-slate-600">{ticket.code}</span>
        <TicketBadge tone={priorityTone}>{toStatusLabel(ticket.priority)}</TicketBadge>
      </div>

      <p className="line-clamp-2 text-sm font-semibold leading-snug text-slate-900">{ticket.title}</p>

      <p className="truncate text-xs text-slate-600">{ticket.requester_name || ticket.requester_email}</p>

      {late ? (
        <div className="flex flex-wrap gap-1">
          {ticket.sla_response_overdue ? (
            <TicketBadge tone="warning"><FiAlertTriangle size={10} /> Sin responder a tiempo</TicketBadge>
          ) : null}
          {ticket.sla_resolution_overdue ? (
            <TicketBadge tone="danger"><FiAlertTriangle size={10} /> Resolución vencida</TicketBadge>
          ) : null}
        </div>
      ) : null}

      <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2">
        <span className={`inline-flex min-w-0 items-center gap-1.5 truncate text-xs ${ticket.assigned_ti_name ? "text-slate-700" : "font-semibold text-amber-700"}`}>
          <FiUser size={12} className="shrink-0" aria-hidden="true" />
          <span className="truncate">{ticket.assigned_ti_name || "Sin asignar"}</span>
        </span>
        {ticket.comments_count ? (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600">
            <FiMessageSquare size={12} aria-hidden="true" /> {ticket.comments_count}
          </span>
        ) : null}
      </div>
    </button>
  );
};

export default TicketKanbanCard;
