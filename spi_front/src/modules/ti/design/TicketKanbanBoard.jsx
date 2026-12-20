import React from "react";
import { useDroppable } from "@dnd-kit/core";
import { FiCheckCircle, FiClock, FiInbox, FiLoader, FiPauseCircle, FiRotateCcw, FiSearch } from "react-icons/fi";
import TicketKanbanCard from "./TicketKanbanCard";

// Icono y tono por estado: la columna comunica el estado, la tarjeta no lo repite.
const COLUMN_STYLE = {
  abierto: { icon: FiInbox, chip: "bg-blue-50 text-blue-600", empty: "Nada nuevo por ahora" },
  triage: { icon: FiSearch, chip: "bg-sky-50 text-sky-600", empty: "Nada en revisión" },
  en_progreso: { icon: FiLoader, chip: "bg-amber-50 text-amber-600", empty: "Nadie está trabajando un ticket" },
  en_espera: { icon: FiPauseCircle, chip: "bg-slate-100 text-slate-600", empty: "Ningún ticket en espera" },
  resuelto: { icon: FiCheckCircle, chip: "bg-emerald-50 text-emerald-600", empty: "Aún no hay terminados" },
  cerrado: { icon: FiClock, chip: "bg-slate-100 text-slate-500", empty: "Nada cerrado" },
  reabierto: { icon: FiRotateCcw, chip: "bg-rose-50 text-rose-600", empty: "Ningún ticket reabierto" },
};

// Una columna es una zona de soltar (useDroppable) identificada por el
// value de estado (ej. "en_progreso"). TicketsWorkspace.jsx interpreta el
// `over.id` del evento onDragEnd como el nuevo estado destino.
function KanbanColumn({ column, selectedId, onSelectTicket }) {
  const { setNodeRef, isOver } = useDroppable({ id: column.key });
  const style = COLUMN_STYLE[column.key] || COLUMN_STYLE.abierto;
  const Icon = style.icon;

  return (
    <div className="flex w-[280px] shrink-0 flex-col gap-2">
      <div className="flex items-center gap-2 px-1">
        <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${style.chip}`} aria-hidden="true">
          <Icon size={14} />
        </span>
        <p className="flex-1 text-xs font-semibold uppercase tracking-[0.12em] text-slate-600">{column.label}</p>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">{column.tickets.length}</span>
      </div>

      <div
        ref={setNodeRef}
        className={`flex min-h-[96px] flex-col gap-2 rounded-2xl border p-2 transition-colors ${
          isOver ? "border-blue-300 bg-blue-50/70" : "border-slate-100 bg-slate-50/70"
        }`}
      >
        {column.tickets.length === 0 ? (
          <p className="px-2 py-5 text-center text-xs text-slate-500">{isOver ? "Suelta aquí" : style.empty}</p>
        ) : (
          column.tickets.map((ticket) => (
            <TicketKanbanCard
              key={ticket.id}
              ticket={ticket}
              selected={ticket.id === selectedId}
              onClick={() => onSelectTicket(ticket.id)}
            />
          ))
        )}
      </div>
    </div>
  );
}

// Tablero de columnas por estado, arrastrable con mouse y con el dedo
// (@dnd-kit/core: PointerSensor para mouse, TouchSensor para tactil -- ver
// el DndContext que lo envuelve en TicketsWorkspace.jsx).
const TicketKanbanBoard = ({ columns, selectedId, onSelectTicket }) => (
  <div className="flex gap-3 overflow-x-auto pb-2">
    {columns.map((column) => (
      <KanbanColumn key={column.key} column={column} selectedId={selectedId} onSelectTicket={onSelectTicket} />
    ))}
  </div>
);

export default TicketKanbanBoard;
