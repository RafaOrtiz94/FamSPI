// Kit de interfaz del CRM sobre la paleta clara fija de diseno-ui-spi (sin variables de tema).
// Reglas que encarna: radios por función (6px etiqueta, 8px control, 12px panel), paneles planos
// sin sombra, una acción primaria por zona, foco visible y estados que no dependen solo del color.
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import {
  FiAlertCircle, FiArrowDown, FiArrowUp, FiBarChart2, FiBriefcase, FiCalendar, FiChevronDown, FiFileText, FiFlag, FiInbox, FiMail,
  FiSearch, FiSettings, FiSun, FiTarget, FiTrendingUp, FiUserPlus, FiUsers, FiX,
} from "react-icons/fi";
import IconIllustration from "../../../core/ui/components/IconIllustration";
import { fadeUp } from "../../../core/ui/components/PageKit";
import Modal from "../../../core/ui/components/Modal";

export const cx = (...parts) => parts.filter(Boolean).join(" ");

// ─── Botón ───────────────────────────────────────────────────────────────────
const BTN_VARIANT = {
  primary: "bg-blue-600 text-white hover:bg-blue-700",
  secondary: "border border-slate-300 bg-white text-slate-900 hover:bg-slate-50",
  ghost: "text-slate-600 hover:bg-slate-50 hover:text-slate-900",
  danger: "border border-rose-200 bg-white text-rose-700 hover:bg-rose-50",
  link: "text-blue-600 underline underline-offset-2 hover:text-blue-700",
};
const BTN_SIZE = {
  md: "min-h-[40px] px-3.5 text-sm sm:min-h-[36px]",
  sm: "min-h-[40px] px-3 text-[13px] sm:min-h-[32px] sm:px-2.5",
};

export function Btn({ variant = "secondary", size = "md", icon: Icon, to, loading = false, disabled, className, children, ...rest }) {
  const cls = cx(
    "inline-flex shrink-0 items-center justify-center gap-2 rounded-xl font-medium transition duration-100 active:scale-[0.97]",
    "disabled:cursor-not-allowed disabled:opacity-60",
    variant === "link" ? "text-sm" : BTN_SIZE[size] || BTN_SIZE.md,
    BTN_VARIANT[variant] || BTN_VARIANT.secondary,
    className,
  );
  const content = (
    <>
      {Icon && <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />}
      {children}
    </>
  );
  if (to) return <Link to={to} className={cls} {...rest}>{content}</Link>;
  return (
    <button type="button" className={cls} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {content}
    </button>
  );
}

// Botón solo-icono con nombre accesible obligatorio.
export function IconBtn({ icon: Icon, label, className, ...rest }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cx("inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-600 transition-colors duration-100 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50", className)}
      {...rest}
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
    </button>
  );
}

// ─── Badge de estado ─────────────────────────────────────────────────────────
const BADGE_TONE = {
  neutral: "bg-slate-50 text-slate-600",
  info: "bg-sky-50 text-sky-700",
  success: "bg-emerald-50 text-emerald-700",
  warning: "bg-amber-50 text-amber-700",
  danger: "bg-rose-50 text-rose-700",
};

export function Badge({ tone = "neutral", children, className }) {
  return (
    <span className={cx("inline-flex max-w-full items-center truncate rounded-full px-2.5 py-0.5 text-xs font-medium", BADGE_TONE[tone] || BADGE_TONE.neutral, className)}>
      {children}
    </span>
  );
}

// Badge a partir de un resolvedor de status.js: <StatusBadge of={leadStatus} value={lead.status} />
export function StatusBadge({ of: resolve, value }) {
  const s = resolve(value);
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

// ─── Estructura de página ────────────────────────────────────────────────────
// Cabecera clara del sistema (diseno-ui-spi): ilustración según la sección del CRM, contexto como
// miga, título con contador y acciones; las vistas (children) van debajo, fuera de la tarjeta.
const SECTION_ICON = {
  "": FiSun, leads: FiUserPlus, opportunities: FiTrendingUp, plans: FiFlag, accounts: FiBriefcase, contacts: FiUsers,
  activities: FiCalendar, campaigns: FiMail, reports: FiBarChart2, settings: FiSettings,
};

export function PageHeader({ title, count, context, actions, children, icon }) {
  const reduce = useReducedMotion();
  const { pathname } = useLocation();
  const segment = pathname.split("/")[3] || "";
  const Icon = icon || (pathname.includes("blue-sheet") ? FiFileText : SECTION_ICON[segment] || FiTarget);
  return (
    <header className="mb-[1.25rem]">
      <motion.div
        {...fadeUp(reduce)}
        className="relative overflow-hidden rounded-2xl border border-sky-100 bg-gradient-to-br from-sky-50 via-white to-indigo-50 px-4 py-4 sm:rounded-3xl sm:px-7 sm:py-5"
      >
        <div className="pointer-events-none absolute -right-16 -top-16 h-52 w-52 rounded-full bg-sky-200/50 blur-3xl" aria-hidden="true" />
        <div className="pointer-events-none absolute -bottom-20 left-1/3 h-44 w-44 rounded-full bg-indigo-100/60 blur-3xl" aria-hidden="true" />
        <div className="relative flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
          <IconIllustration icon={Icon} accents={[FiTarget, FiUsers]} tone="sky" size="md" className="hidden sm:block" />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold uppercase tracking-[0.14em] text-sky-700">
              {context ? <span className="normal-case tracking-normal">{context}</span> : "CRM comercial"}
            </div>
            <h1 className="mt-1 break-words text-xl font-semibold leading-tight text-slate-900 sm:text-2xl">
              {title}
              {count !== undefined && count !== null && (
                <span className="fam-numeric ml-2 inline-flex rounded-full border border-sky-100 bg-white px-2.5 py-0.5 align-middle text-sm font-medium text-slate-600">{count}</span>
              )}
            </h1>
          </div>
          {actions && (
            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:justify-end [&>*]:w-full sm:[&>*]:w-auto [&>*:last-child:nth-child(odd)]:col-span-2 sm:[&>*:last-child:nth-child(odd)]:col-span-1">
              {actions}
            </div>
          )}
        </div>
      </motion.div>
      {children && <div className="mt-[1rem]">{children}</div>}
    </header>
  );
}

// icon + tone (clases, p. ej. "bg-blue-50 text-blue-600") dibujan el chip del encabezado, como SectionCard.
export function Panel({ title, hint, actions, children, flush = false, className, as: Tag = "section", icon: Icon, tone = "bg-sky-50 text-sky-600" }) {
  return (
    <Tag className={cx("overflow-hidden rounded-3xl border border-slate-200 bg-white", className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-4 sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            {Icon && <span className={cx("inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", tone)}><Icon className="h-[18px] w-[18px]" aria-hidden="true" /></span>}
            <div className="min-w-0">
              {title && <h2 className="mb-0 text-base font-semibold text-slate-900">{title}</h2>}
              {hint && <p className="mb-0 text-[13px] text-slate-600">{hint}</p>}
            </div>
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={flush ? "" : "p-4 sm:p-5"}>{children}</div>
    </Tag>
  );
}

// Indicadores como tiles claros; cada uno puede llevar al detalle. plain = sin tarjeta (dentro de un panel).
export function StatStrip({ items, className, plain = false }) {
  return (
    <div className={cx(!plain && "mb-1", className)}>
      <dl className="mb-0 grid grid-cols-2 gap-3 sm:flex sm:flex-wrap">
        {items.map((it) => {
          const body = (
            <>
              <dt className="text-[13px] font-normal text-slate-600">{it.label}</dt>
              <dd className={cx("fam-numeric mb-0 mt-1 text-xl font-semibold sm:text-2xl", it.tone === "danger" ? "text-rose-700" : "text-slate-900")}>{it.value}</dd>
              {it.hint && <dd className="mb-0 mt-0.5 text-xs text-slate-600">{it.hint}</dd>}
            </>
          );
          const tile = cx("min-w-0 rounded-2xl border bg-white p-3 sm:min-w-[150px] sm:flex-1 sm:p-4", it.tone === "danger" ? "border-rose-200" : "border-slate-200");
          return it.to
            ? <Link key={it.label} to={it.to} className={cx(tile, "block transition hover:-translate-y-0.5 hover:shadow-md hover:shadow-sky-100")}>{body}</Link>
            : <div key={it.label} className={tile}>{body}</div>;
        })}
      </dl>
    </div>
  );
}

// ─── Vistas / pestañas ───────────────────────────────────────────────────────
export function Tabs({ tabs, value, onChange, label = "Vistas" }) {
  return (
    <div role="tablist" aria-label={label} className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {tabs.map((t) => {
        const active = t.value === value;
        return (
          <button
            key={t.value}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(t.value)}
            className={cx(
              "inline-flex min-h-[40px] shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-3.5 text-sm transition-colors duration-100 sm:min-h-[36px]",
              active ? "bg-blue-600 font-semibold text-white" : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900",
            )}
          >
            {t.label}
            {t.count !== undefined && t.count !== null && (
              <span className={cx("fam-numeric rounded-full px-1.5 text-xs", active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600")}>{t.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

// ─── Campos ──────────────────────────────────────────────────────────────────
const CONTROL = "w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-600 disabled:bg-slate-50 disabled:text-slate-600 min-h-[var(--control-height)]";

export function Field({ label, hint, error, optional, children }) {
  const id = useId();
  const describedBy = [hint && `${id}-hint`, error && `${id}-err`].filter(Boolean).join(" ") || undefined;
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1 block text-[13px] font-medium text-slate-900">
        {label}{optional && <span className="ml-1 font-normal text-slate-600">(opcional)</span>}
      </label>
      {children({ id, "aria-describedby": describedBy, "aria-invalid": error ? true : undefined })}
      {hint && !error && <p id={`${id}-hint`} className="mt-1 text-xs text-slate-600">{hint}</p>}
      {error && <p id={`${id}-err`} className="mt-1 text-xs text-rose-700">{error}</p>}
    </div>
  );
}

export const TextInput = ({ className, ...props }) => <input className={cx(CONTROL, className)} {...props} />;
export const TextArea = ({ className, rows = 3, ...props }) => <textarea rows={rows} className={cx(CONTROL, "py-2 leading-relaxed", className)} {...props} />;
export function SelectInput({ className, children, ...props }) {
  return (
    <div className="relative">
      <select className={cx(CONTROL, "appearance-none pr-8", className)} {...props}>{children}</select>
      <FiChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-600" aria-hidden="true" />
    </div>
  );
}

// El icono va fuera del <input> (el contenedor es el control): una regla global fija con !important
// el padding de los inputs, así que no se puede reservar espacio dentro del campo.
export function SearchInput({ value, onChange, placeholder = "Buscar…", label = "Buscar", className }) {
  return (
    <div className={cx("flex min-h-[var(--control-height)] items-center rounded-xl border border-slate-300 bg-white pl-3 focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--focus)]", className)}>
      <FiSearch className="h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />
      <input
        type="search"
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-full min-w-0 flex-1 border-0 bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-600 focus:border-0 focus:outline-none focus:ring-0"
      />
    </div>
  );
}

// Filtro activo, removible (se distingue de un badge informativo por su botón).
export function FilterChip({ label, onRemove }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white py-0.5 pl-2.5 pr-1 text-[13px] text-slate-900">
      {label}
      <button type="button" onClick={onRemove} aria-label={`Quitar filtro ${label}`} className="inline-flex h-5 w-5 items-center justify-center rounded-full text-slate-600 hover:bg-slate-50 hover:text-slate-900">
        <FiX className="h-3 w-3" aria-hidden="true" />
      </button>
    </span>
  );
}

// ─── Estados: carga, vacío, error ────────────────────────────────────────────
export function Skeleton({ className }) {
  return <div className={cx("animate-pulse rounded-xl bg-slate-100", className)} aria-hidden="true" />;
}

export function SkeletonRows({ rows = 6 }) {
  return (
    <div className="divide-y divide-slate-200" role="status" aria-label="Cargando">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 px-4 py-3.5 sm:px-5">
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="hidden h-4 w-1/5 sm:block" />
          <Skeleton className="ml-auto h-4 w-16" />
        </div>
      ))}
    </div>
  );
}

// Distingue "aún no hay registros" de "los filtros no coinciden": cada uno con su acción.
export function EmptyState({ title, hint, action }) {
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center">
      <IconIllustration icon={FiInbox} tone="slate" size="sm" className="mb-3" />
      <p className="text-base font-semibold text-slate-900">{title}</p>
      {hint && <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">{hint}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

// Mensajes técnicos del servidor (SQL, red, stack) no se muestran crudos al usuario.
const TECHNICAL_ERROR = /relation |does not exist|column |syntax error|violates|ECONN|Network Error|status code \d{3}|undefined|TypeError/i;

export function ErrorNote({ message: raw, onRetry, className }) {
  if (!raw) return null;
  const message = TECHNICAL_ERROR.test(String(raw)) ? "No se pudo cargar esta información. Intenta con Reintentar; si sigue, avisa a TI." : raw;
  return (
    <div role="alert" className={cx("flex flex-wrap items-center gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700", className)}>
      <FiAlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">{message}</span>
      {onRetry && <Btn size="sm" onClick={onRetry}>Reintentar</Btn>}
    </div>
  );
}

// ─── Tabla ───────────────────────────────────────────────────────────────────
// columns: [{ key, header, align: "right", sortable, render(row), className, hideBelow: "sm"|"md"|"lg" }]
// La celda principal debe traer su propio botón/enlace; el click en la fila es solo un atajo.
const HIDE = { sm: "hidden sm:table-cell", md: "hidden md:table-cell", lg: "hidden lg:table-cell", xl: "hidden xl:table-cell" };

export function DataTable({ columns, rows, rowKey = "id", sort, onSort, selectedId, onRowClick, selection, caption }) {
  const allSelected = selection && rows.length > 0 && rows.every((r) => selection.ids.has(r[rowKey]));
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50 text-left">
            {selection && (
              <th scope="col" className="w-10 px-4 py-2.5">
                <input type="checkbox" aria-label="Seleccionar todo" checked={allSelected} onChange={() => selection.onToggleAll(rows, !allSelected)} />
              </th>
            )}
            {columns.map((c) => {
              const active = sort?.key === c.key;
              return (
                <th
                  key={c.key}
                  scope="col"
                  aria-sort={c.sortable ? (active ? (sort.dir === "asc" ? "ascending" : "descending") : "none") : undefined}
                  className={cx("whitespace-nowrap px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-slate-600", c.align === "right" && "text-right", c.hideBelow && HIDE[c.hideBelow])}
                >
                  {c.sortable ? (
                    <button type="button" onClick={() => onSort(c.key)} className={cx("inline-flex items-center gap-1 rounded hover:text-slate-900", active && "text-slate-900")}>
                      {c.header}
                      {active && (sort.dir === "asc" ? <FiArrowUp className="h-3 w-3" aria-hidden="true" /> : <FiArrowDown className="h-3 w-3" aria-hidden="true" />)}
                    </button>
                  ) : c.header}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const id = row[rowKey];
            const selected = selectedId === id || selection?.ids.has(id);
            return (
              <tr
                key={id}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                aria-selected={selectedId === id || undefined}
                className={cx(
                  "border-b border-slate-100 last:border-0",
                  onRowClick && "cursor-pointer",
                  selected ? "bg-sky-50" : "hover:bg-slate-50",
                )}
                style={{ height: "var(--row-height)" }}
              >
                {selection && (
                  <td className="px-4" onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" aria-label="Seleccionar fila" checked={selection.ids.has(id)} onChange={() => selection.onToggle(id)} />
                  </td>
                )}
                {columns.map((c) => (
                  <td key={c.key} className={cx("px-4 py-2 text-slate-900", c.align === "right" && "fam-numeric text-right", c.hideBelow && HIDE[c.hideBelow], c.className)}>
                    {c.render ? c.render(row) : (row[c.key] ?? "—")}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// Orden en cliente sobre las filas cargadas. accessor opcional por columna.
export function sortRows(rows, sort, accessors = {}) {
  if (!sort?.key) return rows;
  const get = accessors[sort.key] || ((r) => r[sort.key]);
  const dir = sort.dir === "desc" ? -1 : 1;
  return [...rows].sort((a, b) => {
    const x = get(a), y = get(b);
    if (x === null || x === undefined || x === "") return 1;
    if (y === null || y === undefined || y === "") return -1;
    if (typeof x === "number" && typeof y === "number") return (x - y) * dir;
    return String(x).localeCompare(String(y), "es", { numeric: true, sensitivity: "base" }) * dir;
  });
}

// ─── Inspector contextual ────────────────────────────────────────────────────
export function useMediaQuery(query) {
  const [matches, setMatches] = useState(() => (typeof window !== "undefined" ? window.matchMedia(query).matches : false));
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setMatches(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [query]);
  return matches;
}

// Panel de detalle junto a la lista (≥1280px); en pantallas menores se abre como diálogo del sistema.
// No es navegación: conserva filtros, selección y posición de la lista (DESIGN.md §9).
export function Inspector({ open, title, onClose, children, footer }) {
  const wide = useMediaQuery("(min-width: 1280px)");
  if (!open) return null;
  if (!wide) {
    return (
      <Modal open title={title} onClose={onClose} closeOnBackdrop maxWidth="max-w-xl">
        {children}
        {footer && <div className="mt-[1.25rem] flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-4">{footer}</div>}
      </Modal>
    );
  }
  return (
    <aside aria-label={title} className="sticky top-4 flex max-h-[calc(100dvh-2rem)] flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white">
      <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-[1.25rem] py-3">
        <h2 className="min-w-0 text-base font-semibold text-slate-900">{title}</h2>
        <IconBtn icon={FiX} label="Cerrar detalle" onClick={onClose} className="-mr-2 -mt-1" />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-[1.25rem] py-4">{children}</div>
      {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 px-[1.25rem] py-3">{footer}</div>}
    </aside>
  );
}

// Par etiqueta/valor para paneles de detalle.
export function DefList({ items, columns = 1 }) {
  return (
    <dl className={cx("mb-0 grid gap-x-6 gap-y-3", columns === 2 && "sm:grid-cols-2")}>
      {items.filter(Boolean).map((it) => (
        <div key={it.label} className="min-w-0">
          <dt className="text-[13px] font-normal text-slate-600">{it.label}</dt>
          <dd className={cx("mb-0 break-words text-sm text-slate-900", it.numeric && "fam-numeric")}>{it.value ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

// ─── Menú desplegable (disclosure accesible) ─────────────────────────────────
// iconOnly: el disparador es solo el icono (con el texto como nombre accesible y tooltip), para
// pies de tarjeta donde el ancho es justo.
export function Menu({ label, icon: Icon, items, align = "right", variant = "secondary", size = "md", iconOnly = false, className }) {
  const [open, setOpen] = useState(false);
  const [side, setSide] = useState(align);
  const ref = useRef(null);
  const listRef = useRef(null);
  // Al abrir se mide la lista: si se sale de la ventana por un lado, se ancla al otro.
  useLayoutEffect(() => {
    if (!open) { setSide(align); return; }
    const rect = listRef.current?.getBoundingClientRect();
    if (!rect) return;
    if (rect.left < 8) setSide("left");
    else if (rect.right > window.innerWidth - 8) setSide("right");
  }, [open, align]);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === "Escape") { setOpen(false); ref.current?.querySelector("button")?.focus(); } };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  return (
    <div ref={ref} className="relative shrink-0">
      {iconOnly && Icon ? (
        <IconBtn icon={Icon} label={label} aria-expanded={open} aria-haspopup="true" className={className} onClick={() => setOpen((v) => !v)} />
      ) : (
        <Btn variant={variant} size={size} icon={Icon} aria-expanded={open} aria-haspopup="true" onClick={() => setOpen((v) => !v)}>
          {label}
          <FiChevronDown className={cx("h-4 w-4 transition-transform duration-100", open && "rotate-180")} aria-hidden="true" />
        </Btn>
      )}
      {open && (
        <ul ref={listRef} className={cx("absolute z-20 mb-0 mt-1 min-w-[200px] max-w-[calc(100vw-16px)] list-none rounded-2xl border border-slate-200 bg-white p-1 shadow-lg shadow-slate-200/70", side === "right" ? "right-0" : "left-0")}>
          {items.filter(Boolean).map((it) => (
            <li key={it.label}>
              <button
                type="button"
                disabled={it.disabled}
                onClick={() => { setOpen(false); it.onSelect(); }}
                className={cx("flex min-h-[40px] w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm hover:bg-slate-50 disabled:opacity-50", it.danger ? "text-rose-700" : "text-slate-900")}
              >
                {it.icon && <it.icon className="h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />}
                {it.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
