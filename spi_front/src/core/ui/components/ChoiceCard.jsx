import React from "react";
import { FiCheckCircle } from "react-icons/fi";

/*
 * Tarjeta de opcion tocable (56 px) con icono, titulo, ayuda y marca de elegida.
 * Para elegir entre pocas opciones en el celular en vez de un <select>.
 */
export default function ChoiceCard({ active, onClick, title, helper, icon: Icon, badge, muted = false }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex min-h-[56px] w-full items-start gap-3 rounded-2xl border px-3.5 py-3 text-left transition active:scale-[0.98] ${
        active
          ? "border-blue-500 bg-blue-50 ring-2 ring-blue-100"
          : muted
            ? "border-slate-200 bg-slate-50 hover:border-sky-300"
            : "border-slate-200 bg-white hover:border-sky-300 hover:bg-sky-50/40"
      }`}
      style={{ touchAction: "manipulation" }}
    >
      {Icon ? (
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${active ? "bg-blue-600 text-white" : "bg-sky-50 text-sky-600"}`}>
          <Icon size={17} aria-hidden="true" />
        </span>
      ) : null}
      <span className="min-w-0 flex-1">
        <span className="flex items-start justify-between gap-2">
          <span className="text-sm font-semibold text-slate-900">{title}</span>
          {badge}
        </span>
        {helper ? <span className="mt-0.5 block text-xs text-slate-600">{helper}</span> : null}
      </span>
      {active ? <FiCheckCircle size={18} className="mt-1 shrink-0 text-blue-600" aria-hidden="true" /> : null}
    </button>
  );
}
