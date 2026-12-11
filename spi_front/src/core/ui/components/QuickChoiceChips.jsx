import React from "react";

/*
 * Respuestas rapidas tocables (40 px) para no tipear en el celular.
 * `options`: strings u objetos { value, label }. `value` resalta la elegida.
 */
export default function QuickChoiceChips({ options = [], value = "", onPick, ariaLabel = "Respuestas rápidas" }) {
  const items = options.map((option) => (typeof option === "string" ? { value: option, label: option } : option));
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={ariaLabel}>
      {items.map((item) => {
        const active = String(value || "").trim().toLowerCase() === String(item.value).toLowerCase();
        return (
          <button
            key={item.value}
            type="button"
            aria-pressed={active}
            onClick={() => onPick?.(item.value)}
            className={`min-h-[40px] rounded-full border px-3.5 text-sm font-medium transition active:scale-[0.97] ${
              active ? "border-blue-500 bg-blue-50 text-blue-800" : "border-slate-200 bg-white text-slate-700 hover:border-sky-300 hover:bg-sky-50"
            }`}
            style={{ touchAction: "manipulation" }}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
