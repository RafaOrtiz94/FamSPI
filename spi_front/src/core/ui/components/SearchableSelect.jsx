import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { FiCheck, FiChevronDown, FiSearch, FiX } from "react-icons/fi";

/*
 * Buscador con seleccion (combobox), pensado primero para el celular:
 * - Se escribe y la lista se filtra al instante, sin importar tildes ni mayusculas.
 * - La lista se despliega debajo del campo (no flotante) para que el teclado no la tape.
 * - Filas de 48 px, subtitulo opcional por opcion (option.description) y boton para limpiar.
 *
 * Modo seleccion (por defecto): `value` es option.value y `onChange(value)` recibe la elegida.
 * Modo texto libre: si llega `onInputChange`, el campo acepta cualquier texto (`inputValue`)
 * y la lista solo sugiere; al tocar una sugerencia se llama `onSelect(option)`.
 */

export const normalizeSearchText = (value) =>
  String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();

const BASE_INPUT_CLASS =
  "min-h-[48px] w-full min-w-0 rounded-2xl border border-slate-300 bg-white py-2 pl-10 pr-10 text-base text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-sky-200 disabled:bg-slate-50 disabled:text-slate-500 sm:text-sm";

const SearchableSelect = ({
  options = [],
  value = "",
  onChange,
  placeholder = "Buscar...",
  className = "",
  label,
  hint,
  ariaLabel,
  emptyText = "Sin coincidencias. Revisa lo que escribiste.",
  disabled = false,
  loading = false,
  maxVisible = 8,
  inputValue,
  onInputChange,
  onSelect,
  onQueryChange,
  inputClassName = "",
}) => {
  const listId = useId();
  const inputRef = useRef(null);
  const choosingRef = useRef(false);
  const blurTimerRef = useRef(null);
  useEffect(() => () => clearTimeout(blurTimerRef.current), []);
  const freeText = typeof onInputChange === "function";
  const [query, setQuery] = useState(null); // null = no se esta escribiendo
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);

  const safeOptions = useMemo(() => (Array.isArray(options) ? options : []), [options]);
  const selectedOption = useMemo(
    () => (freeText ? null : safeOptions.find((option) => String(option.value) === String(value)) || null),
    [freeText, safeOptions, value],
  );

  const term = normalizeSearchText(freeText ? inputValue : query);
  const matches = useMemo(() => {
    if (!term) return safeOptions;
    const starts = [];
    const contains = [];
    safeOptions.forEach((option) => {
      const text = normalizeSearchText(`${option.label} ${option.description || ""} ${option.keywords || ""}`);
      const labelText = normalizeSearchText(option.label);
      if (labelText.startsWith(term)) starts.push(option);
      else if (text.includes(term)) contains.push(option);
    });
    return [...starts, ...contains];
  }, [safeOptions, term]);
  const visible = matches.slice(0, maxVisible);
  const hiddenCount = Math.max(0, matches.length - visible.length);
  const showList = open && !disabled && (freeText ? visible.length > 0 && Boolean(term) : true);

  const displayValue = freeText ? (inputValue ?? "") : (query ?? (selectedOption ? selectedOption.label : ""));

  const close = () => {
    setOpen(false);
    setQuery(null);
    setHighlight(0);
  };

  const choose = (option) => {
    if (!option) return;
    clearTimeout(blurTimerRef.current);
    if (freeText) {
      onSelect?.(option);
    } else {
      onChange?.(option.value);
    }
    close();
    choosingRef.current = true;
    inputRef.current?.blur(); // cierra el teclado del telefono
    choosingRef.current = false;
  };

  // En el celular la lista suele quedar detrás del teclado: la persona escribe
  // la opción completa y toca fuera. Si lo escrito coincide exacto con una
  // opción, o solo queda una posible, se elige en vez de borrar lo escrito.
  // En iPhone (Safari) el campo pierde el foco ANTES de que llegue el clic de la
  // opción tocada: si la lista se cerrara en el acto, el toque caería en el vacío
  // y no se podría elegir nada. Se espera un instante para que el clic llegue.
  const handleBlur = () => {
    if (choosingRef.current) {
      close();
      return;
    }
    clearTimeout(blurTimerRef.current);
    blurTimerRef.current = setTimeout(() => {
      if (!freeText && term) {
        const exact = safeOptions.find((option) => normalizeSearchText(option.label) === term);
        const pick = exact || (matches.length === 1 ? matches[0] : null);
        if (pick) onChange?.(pick.value);
      }
      close();
    }, 200);
  };

  const clear = () => {
    if (freeText) {
      onInputChange("");
    } else {
      onChange?.("");
    }
    setQuery("");
    setOpen(true);
    inputRef.current?.focus();
  };

  const handleKeyDown = (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setHighlight((index) => Math.min(index + 1, Math.max(visible.length - 1, 0)));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlight((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter") {
      if (showList && visible[highlight]) {
        event.preventDefault();
        choose(visible[highlight]);
      }
    } else if (event.key === "Escape") {
      close();
    }
  };

  const hasValue = freeText ? Boolean(String(inputValue || "").trim()) : Boolean(selectedOption);

  return (
    <div className={`flex min-w-0 flex-col gap-1.5 ${className}`}>
      {label ? <span className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-600">{label}</span> : null}
      <div className="relative">
        <FiSearch size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-label={ariaLabel || label || placeholder}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint={freeText ? "done" : "search"}
          value={displayValue}
          disabled={disabled}
          placeholder={loading ? "Cargando…" : placeholder}
          onFocus={(event) => {
            clearTimeout(blurTimerRef.current);
            if (!freeText) {
              setQuery("");
            } else {
              event.target.select();
            }
            setOpen(true);
            setHighlight(0);
            // Deja el campo arriba para que la lista quede sobre el teclado.
            const input = event.target;
            setTimeout(() => input.scrollIntoView?.({ block: "start", behavior: "smooth" }), 300);
          }}
          onBlur={handleBlur}
          onChange={(event) => {
            if (freeText) onInputChange(event.target.value);
            else {
              setQuery(event.target.value);
              onQueryChange?.(event.target.value);
            }
            setOpen(true);
            setHighlight(0);
          }}
          onKeyDown={handleKeyDown}
          className={`scroll-mt-24 ${BASE_INPUT_CLASS} ${selectedOption && query === null ? "font-semibold" : ""} ${inputClassName}`}
        />
        {hasValue && !disabled ? (
          <button
            type="button"
            onPointerDown={(event) => event.preventDefault()}
            onMouseDown={(event) => event.preventDefault()}
            onClick={clear}
            className="absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="Borrar"
          >
            <FiX size={16} aria-hidden="true" />
          </button>
        ) : (
          <FiChevronDown size={16} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
        )}
      </div>

      {showList ? (
        <ul
          id={listId}
          role="listbox"
          className="max-h-72 overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white p-1 shadow-sm"
        >
          {visible.length > 0 ? (
            visible.map((option, index) => {
              const active = !freeText && String(option.value) === String(value);
              const highlighted = index === highlight;
              return (
                <li key={option.value} role="option" aria-selected={active}>
                  <button
                    type="button"
                    onPointerDown={(event) => event.preventDefault()}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => choose(option)}
                    onMouseEnter={() => setHighlight(index)}
                    className={`flex min-h-[48px] w-full min-w-0 items-center justify-between gap-2 rounded-xl px-3 py-2 text-left transition ${
                      active ? "bg-blue-50 text-blue-900" : highlighted ? "bg-sky-50 text-slate-900" : "text-slate-700"
                    }`}
                    style={{ touchAction: "manipulation" }}
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{option.label}</span>
                      {option.description ? <span className="block truncate text-xs text-slate-600">{option.description}</span> : null}
                    </span>
                    {active ? <FiCheck size={16} className="shrink-0 text-blue-600" aria-hidden="true" /> : null}
                  </button>
                </li>
              );
            })
          ) : (
            <li className="px-3 py-3 text-sm text-slate-600">{loading ? "Cargando…" : emptyText}</li>
          )}
          {hiddenCount > 0 ? (
            <li className="px-3 py-2 text-xs text-slate-600">Hay {hiddenCount} más. Sigue escribiendo para acotar.</li>
          ) : null}
        </ul>
      ) : null}

      {hint ? <span className="text-xs text-slate-600">{hint}</span> : null}
    </div>
  );
};

export default SearchableSelect;
