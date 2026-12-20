import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import QRCode from "qrcode";
import {
  FiAlertTriangle, FiArchive, FiBriefcase, FiChevronDown, FiChevronRight, FiClock, FiCpu, FiDownload,
  FiActivity, FiExternalLink, FiFileText, FiFlag, FiGrid, FiMonitor, FiTarget, FiTrendingUp, FiPackage, FiPhone, FiRefreshCw, FiSearch, FiTool, FiUser, FiUsers,
} from "react-icons/fi";
import Modal from "../../core/ui/components/Modal";
import { AnimatedTabs, EmptyIllustrated, HeroButton, KpiTile, PageHero, SectionCard, StatTile, fadeUp } from "../../core/ui/components/PageKit";
import {
  getControlAssignments, getControlBusinessCaseTimes, getControlCrm, getControlConsumableTimes, getControlTiAssets,
} from "../../core/api/dashboardApi";
import { getSectionLabel } from "../../core/utils/businessCaseSections";
import TeamActivityTab from "./components/TeamActivityTab";

/*
 * Control gerencial (skill diseno-ui-spi). Vistas de solo lectura para Gerencia General:
 * activos de TI (dónde está cada equipo, accesorios, número, QR de la ficha), asignaciones por
 * persona (TI + herramientas, ropa, EPP...), tiempos de llenado del Business Case y tiempos de
 * cada paso del control de consumibles.
 */

const TABS = [
  { key: "ti", label: "Activos de TI", icon: FiMonitor },
  { key: "asignaciones", label: "Asignaciones", icon: FiUsers },
  { key: "bc", label: "Tiempos Business Case", icon: FiBriefcase },
  { key: "consumibles", label: "Tiempos consumibles", icon: FiGrid },
  { key: "crm", label: "CRM", icon: FiTarget },
  { key: "equipo", label: "Equipo", icon: FiActivity },
];

const STATUS_LABELS = {
  assigned: "Asignado", unassigned: "Disponible", reserved: "Reservado", damaged: "Dañado",
  maintenance: "En mantenimiento", retired: "Dado de baja", lost: "Perdido",
};
const ROLE_LABEL = (r) => String(r || "").replace(/_/g, " ");
const inputClass = "min-h-10 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-sky-300 focus:outline-none focus:ring-2 focus:ring-sky-100";
const dateLabel = (v) => (v ? new Date(v).toLocaleDateString("es-EC", { day: "2-digit", month: "short", year: "numeric" }) : "—");
const daysLabel = (v) => (v === null || v === undefined ? "—" : `${Number(v).toLocaleString("es-EC", { maximumFractionDigits: 1 })} d`);
const daysSince = (v) => (v ? Math.max(0, Math.floor((Date.now() - new Date(v).getTime()) / 86400000)) : null);

function SearchBox({ value, onChange, placeholder }) {
  return (
    <div className="relative flex-1">
      <FiSearch className="absolute left-3 top-3 text-slate-400" size={15} aria-hidden="true" />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} className={inputClass} />
    </div>
  );
}

function Skeleton({ rows = 4 }) {
  return <div className="space-y-2">{Array.from({ length: rows }).map((_, i) => <div key={i} className="h-14 animate-pulse rounded-2xl bg-slate-100" />)}</div>;
}

// ── QR de la ficha del equipo ────────────────────────────────────────────
function QrModal({ asset, onClose }) {
  const [dataUrl, setDataUrl] = useState("");
  const url = asset ? `${window.location.origin}/activos-ti/${encodeURIComponent(asset.asset_code)}` : "";
  useEffect(() => {
    if (!asset) return;
    QRCode.toDataURL(url, { margin: 1, width: 280, color: { dark: "#0f172a", light: "#ffffff" } }).then(setDataUrl).catch(() => setDataUrl(""));
  }, [asset, url]);
  return (
    <Modal open={Boolean(asset)} onClose={onClose} title="Ficha del equipo" maxWidth="max-w-sm">
      {asset && (
        <div className="flex flex-col items-center gap-3 text-center">
          <p className="text-sm font-semibold text-slate-900">{asset.name} {asset.brand} {asset.model}</p>
          <p className="text-xs text-slate-500">{asset.asset_code}</p>
          {dataUrl ? <img src={dataUrl} alt={`QR de ${asset.asset_code}`} className="h-56 w-56 rounded-2xl border border-slate-100" /> : <div className="h-56 w-56 animate-pulse rounded-2xl bg-slate-100" />}
          <p className="text-[11px] text-slate-500">Escanéalo con el celular para abrir la ficha del equipo.</p>
          <div className="flex gap-2">
            <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Abrir ficha <FiExternalLink size={12} /></a>
            {dataUrl && <a href={dataUrl} download={`QR-${asset.asset_code}.png`} className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700"><FiDownload size={12} /> Descargar QR</a>}
          </div>
        </div>
      )}
    </Modal>
  );
}

// ── Pestaña: Activos de TI ───────────────────────────────────────────────
function TiTab({ data, loading }) {
  const reduce = useReducedMotion();
  const [filter, setFilter] = useState("all");
  const [q, setQ] = useState("");
  const [qrAsset, setQrAsset] = useState(null);
  const t = data?.totals || {};
  const assets = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (data?.assets || [])
      .filter((a) => filter === "all" || (filter === "available" ? a.custody_type === "warehouse" && a.status === "unassigned" : a.custody_type === filter))
      .filter((a) => !term || [a.name, a.brand, a.model, a.serial_number, a.imei, a.asset_code, a.user_name, a.user_email, a.corporate_number, a.department]
        .filter(Boolean).join(" ").toLowerCase().includes(term));
  }, [data, filter, q]);

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiTile index={0} icon={FiCpu} tone="bg-sky-50 text-sky-600" label="Equipos" value={t.total ?? 0} hint="Activos de TI vigentes" active={filter === "all"} onClick={() => setFilter("all")} />
        <KpiTile index={1} icon={FiUser} tone="bg-blue-50 text-blue-600" label="Con colaboradores" value={t.collaborator ?? 0} hint="Entregados" active={filter === "collaborator"} onClick={() => setFilter("collaborator")} />
        <KpiTile index={2} icon={FiArchive} tone="bg-amber-50 text-amber-600" label="En bodega" value={t.warehouse ?? 0} hint={`${t.warehouse_available ?? 0} disponibles para entregar`} active={filter === "warehouse"} onClick={() => setFilter("warehouse")} />
        <KpiTile index={3} icon={FiPhone} tone="bg-emerald-50 text-emerald-600" label="Con número corporativo" value={t.with_number ?? 0} hint="Celulares con línea asignada" active={false} onClick={() => setQ("")} />
      </div>
      <SectionCard index={2} icon={FiMonitor} tone="bg-sky-50 text-sky-600" title="Equipos" subtitle={`${assets.length} equipo${assets.length === 1 ? "" : "s"}`}>
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center">
          <div className="sm:w-[30rem]">
            <AnimatedTabs layoutId="control-ti-filter" active={filter} onChange={setFilter} tabs={[
              { key: "all", label: "Todos" }, { key: "collaborator", label: "Colaboradores" },
              { key: "warehouse", label: "Bodega" }, { key: "available", label: "Disponibles" },
            ]} />
          </div>
          <SearchBox value={q} onChange={setQ} placeholder="Buscar por persona, equipo, serie o número" />
        </div>
        <div className="p-3 sm:p-4">
          {loading && !data ? <Skeleton /> : !assets.length ? (
            <EmptyIllustrated icon={FiMonitor} tone="slate" title="Sin equipos con este filtro" description="Prueba con otro filtro o búsqueda." />
          ) : (
            <ul className="grid gap-3 lg:grid-cols-2">
              {assets.map((a, i) => (
                <motion.li key={a.id} {...fadeUp(reduce, Math.min(i, 8))} className="flex min-w-0 flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4">
                  <div className="flex items-start gap-3">
                    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${a.custody_type === "collaborator" ? "bg-blue-50 text-blue-600" : "bg-amber-50 text-amber-600"}`}>
                      {a.custody_type === "collaborator" ? <FiUser size={17} /> : <FiArchive size={17} />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-900">{[a.name, a.brand, a.model].filter(Boolean).join(" · ")}</p>
                      <p className="truncate text-[11px] text-slate-500">{a.asset_code}{a.serial_number ? ` · Serie ${a.serial_number}` : ""}{a.imei ? ` · IMEI ${a.imei}` : ""}</p>
                    </div>
                    <button type="button" onClick={() => setQrAsset(a)} className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-sky-200 hover:text-blue-700" title="Ver QR de la ficha">
                      <FiGrid size={12} /> QR
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className={`rounded-full px-2 py-0.5 font-semibold ${a.status === "assigned" ? "bg-blue-50 text-blue-700" : a.status === "unassigned" ? "bg-emerald-50 text-emerald-700" : a.status === "damaged" ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-700"}`}>{STATUS_LABELS[a.status] || a.status}</span>
                    {a.custody_type === "collaborator"
                      ? <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-700">{a.user_name || "Colaborador"}{a.department ? ` · ${a.department}` : ""}</span>
                      : a.custody_type === "client"
                        ? <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-700">Cliente: {a.client_name || "—"}</span>
                        : <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-700">Bodega{a.warehouse_code ? ` ${a.warehouse_code}` : ""}</span>}
                    {a.corporate_number && <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700"><FiPhone size={10} /> {a.corporate_number}</span>}
                    {a.assigned_at && a.custody_type === "collaborator" && <span className="text-slate-500">desde {dateLabel(a.assigned_at)}</span>}
                  </div>
                  {Array.isArray(a.accessories) && a.accessories.length > 0 && (
                    <div>
                      <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Accesorios</p>
                      <div className="flex flex-wrap gap-1.5">
                        {a.accessories.map((acc, k) => (
                          <span key={k} className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-700" title={[acc.brand, acc.model, acc.serial].filter(Boolean).join(" · ")}>{acc.name}</span>
                        ))}
                      </div>
                    </div>
                  )}
                </motion.li>
              ))}
            </ul>
          )}
        </div>
      </SectionCard>
      <QrModal asset={qrAsset} onClose={() => setQrAsset(null)} />
    </div>
  );
}

// ── Pestaña: Asignaciones (todo lo que tiene cada persona) ───────────────
function AssignmentsTab({ data, ti, loading }) {
  const [category, setCategory] = useState("all");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(null);

  const people = useMemo(() => {
    const map = new Map();
    (data?.people || []).forEach((p) => map.set(p.user_id || p.user_email, { ...p, items: [...p.items], ti: [] }));
    (ti?.assets || []).filter((a) => a.custody_type === "collaborator").forEach((a) => {
      const key = a.user_id || a.user_email;
      if (!map.has(key)) map.set(key, { user_id: a.user_id, user_name: a.user_name, user_email: a.user_email, department: a.department, items: [], ti: [] });
      map.get(key).ti.push(a);
    });
    const term = q.trim().toLowerCase();
    return [...map.values()]
      .map((p) => ({ ...p, items: category === "all" || category === "ti" ? p.items : p.items.filter((it) => it.category === category) }))
      .filter((p) => (category === "ti" ? p.ti.length : category === "all" ? p.items.length + p.ti.length : p.items.length))
      .filter((p) => !term || [p.user_name, p.user_email, p.department, ...p.items.map((it) => it.name), ...p.ti.map((a) => a.name)].filter(Boolean).join(" ").toLowerCase().includes(term))
      .sort((a, b) => String(a.user_name).localeCompare(String(b.user_name)));
  }, [data, ti, category, q]);

  const categories = [{ key: "all", label: "Todo" }, { key: "ti", label: "Equipos de TI", count: ti?.totals?.collaborator || 0 },
    ...(data?.by_category || []).map((c) => ({ key: c.category, label: c.label, count: c.total }))];
  const t = data?.totals || {};

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatTile index={0} loading={loading && !data} icon={FiUsers} tone="bg-sky-50 text-sky-600" label="Personas con asignaciones" value={people.length} hint="Equipos, herramientas, ropa y más" />
        <StatTile index={1} loading={loading && !data} icon={FiTool} tone="bg-indigo-50 text-indigo-600" label="Ítems entregados" value={(t.items ?? 0) + (ti?.totals?.collaborator ?? 0)} hint={`${t.items ?? 0} de dotación · ${ti?.totals?.collaborator ?? 0} equipos de TI`} />
        <StatTile index={2} loading={loading && !data} icon={FiAlertTriangle} tone="bg-amber-50 text-amber-600" label="Renovaciones vencidas" value={t.renewals_due ?? 0} hint="Ropa o EPP por reponer" />
      </div>
      <SectionCard index={2} icon={FiUsers} tone="bg-sky-50 text-sky-600" title="Por persona" subtitle="Toca una persona para ver todo lo que tiene a su cargo.">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4">
          <div className="flex flex-wrap gap-1.5">
            {categories.map((c) => (
              <button key={c.key} type="button" onClick={() => setCategory(c.key)} aria-pressed={category === c.key}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition ${category === c.key ? "bg-blue-600 text-white" : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}>
                {c.label}{typeof c.count === "number" && <span className={`rounded-full px-1.5 text-[10px] ${category === c.key ? "bg-white/20" : "bg-slate-100"}`}>{c.count}</span>}
              </button>
            ))}
          </div>
          <SearchBox value={q} onChange={setQ} placeholder="Buscar persona, área o ítem" />
        </div>
        <div className="p-2 sm:p-3">
          {loading && !data ? <Skeleton /> : !people.length ? (
            <EmptyIllustrated icon={FiUsers} tone="slate" title="Sin asignaciones con este filtro" />
          ) : (
            <ul className="divide-y divide-slate-100">
              {people.map((p) => {
                const key = p.user_id || p.user_email;
                const isOpen = open === key;
                const showTi = category === "all" || category === "ti";
                const showItems = category !== "ti";
                return (
                  <li key={key}>
                    <button type="button" onClick={() => setOpen(isOpen ? null : key)} aria-expanded={isOpen} className="flex w-full items-center gap-3 px-3 py-3 text-left transition hover:bg-sky-50">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sky-50 text-xs font-semibold text-sky-700">
                        {String(p.user_name || "?").split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase()}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-slate-900">{p.user_name || p.user_email}</span>
                        <span className="block truncate text-[11px] text-slate-500">{p.department || "Sin área"}</span>
                      </span>
                      {showTi && p.ti.length > 0 && <span className="shrink-0 rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">{p.ti.length} TI</span>}
                      {showItems && p.items.length > 0 && <span className="shrink-0 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">{p.items.length} ítems</span>}
                      {isOpen ? <FiChevronDown className="shrink-0 text-slate-400" /> : <FiChevronRight className="shrink-0 text-slate-400" />}
                    </button>
                    {isOpen && (
                      <div className="space-y-2 px-3 pb-4 sm:pl-15">
                        {showTi && p.ti.map((a) => (
                          <div key={`ti-${a.id}`} className="flex flex-wrap items-center gap-2 rounded-2xl border border-blue-100 bg-blue-50/40 px-3 py-2 text-xs">
                            <FiMonitor className="text-blue-600" size={13} />
                            <span className="font-semibold text-slate-800">{[a.name, a.brand, a.model].filter(Boolean).join(" ")}</span>
                            <span className="text-slate-500">{a.asset_code}{a.serial_number ? ` · ${a.serial_number}` : ""}</span>
                            {a.corporate_number && <span className="inline-flex items-center gap-1 text-emerald-700"><FiPhone size={11} /> {a.corporate_number}</span>}
                            {a.accessories?.length > 0 && <span className="text-slate-500">· {a.accessories.map((x) => x.name).join(", ")}</span>}
                          </div>
                        ))}
                        {showItems && p.items.map((it) => (
                          <div key={it.id} className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-100 bg-slate-50/60 px-3 py-2 text-xs">
                            <FiPackage className="text-indigo-600" size={13} />
                            <span className="font-semibold text-slate-800">{it.name}</span>
                            <span className="rounded-full bg-white px-2 py-0.5 text-[10px] text-slate-600">{it.category_label}</span>
                            {it.size && <span className="text-slate-500">Talla {it.size}</span>}
                            {it.serial_number && <span className="text-slate-500">Serie {it.serial_number}</span>}
                            <span className="text-slate-500">Entregado {dateLabel(it.delivery_date)}</span>
                            {it.renewal_date && <span className={new Date(it.renewal_date) <= new Date() ? "font-semibold text-rose-600" : "text-slate-500"}>Renovar {dateLabel(it.renewal_date)}</span>}
                          </div>
                        ))}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </SectionCard>
    </div>
  );
}

// ── Pestaña: Tiempos del Business Case ───────────────────────────────────
function BcTimesTab({ data, loading, months, onMonths }) {
  const navigate = useNavigate();
  const sections = data?.sections || [];
  const max = Math.max(1, ...sections.map((s) => Number(s.avg_days || 0)));
  const f = data?.feasibility || {};
  return (
    <div className="flex flex-col gap-4">
      <PeriodPicker months={months} onMonths={onMonths} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatTile index={0} loading={loading && !data} icon={FiClock} tone="bg-sky-50 text-sky-600" label="Hasta la factibilidad" value={daysLabel(f.avg_days)} hint={`Promedio desde que se crea · mediana ${daysLabel(f.median_days)}`} />
        <StatTile index={1} loading={loading && !data} icon={FiBriefcase} tone="bg-indigo-50 text-indigo-600" label="Casos decididos" value={f.decided ?? 0} hint={`${f.feasible ?? 0} factibles`} />
        <StatTile index={2} loading={loading && !data} icon={FiAlertTriangle} tone="bg-amber-50 text-amber-600" label="Sin decisión" value={data?.open?.length ?? 0} hint="Casos abiertos sin factibilidad" />
      </div>
      <SectionCard index={2} icon={FiClock} tone="bg-sky-50 text-sky-600" title="Cuánto tarda cada sección" subtitle="Días desde que se crea el caso hasta que la sección se completa por primera vez (promedio).">
        <div className="p-4 sm:p-5">
          {loading && !data ? <Skeleton /> : !sections.length ? <EmptyIllustrated icon={FiClock} tone="slate" title="Aún no hay secciones completadas en el período" /> : (
            <ul className="space-y-3">
              {sections.map((s) => (
                <li key={s.section}>
                  <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-800">{getSectionLabel(s.section)}</span>
                    <span className="text-slate-500">{daysLabel(s.avg_days)} promedio · mediana {daysLabel(s.median_days)} · máx. {daysLabel(s.max_days)} · {s.cases} caso{s.cases === 1 ? "" : "s"}{s.usual_role ? ` · la completa ${ROLE_LABEL(s.usual_role)}` : ""}</span>
                  </div>
                  <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
                    <div className={`h-full rounded-full ${Number(s.avg_days) > 7 ? "bg-amber-400" : "bg-sky-400"}`} style={{ width: `${Math.max(2, (Number(s.avg_days || 0) / max) * 100)}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </SectionCard>
      <SectionCard index={3} icon={FiBriefcase} tone="bg-amber-50 text-amber-600" title="Casos abiertos sin factibilidad" subtitle="Los más antiguos primero.">
        <div className="p-2 sm:p-3">
          {!data?.open?.length ? (!loading && <EmptyIllustrated icon={FiBriefcase} tone="emerald" title="No hay casos esperando factibilidad" />) : (
            <ul className="divide-y divide-slate-100">
              {data.open.map((b) => (
                <li key={b.id}>
                  <button type="button" onClick={() => navigate(`/dashboard/business-case/workspace/${b.id}`)} className="grid w-full grid-cols-1 items-center gap-1 px-3 py-2.5 text-left transition hover:bg-sky-50 sm:grid-cols-[minmax(0,1.5fr)_auto_auto_auto] sm:gap-4">
                    <span className="truncate text-sm font-semibold text-slate-800">{b.label}</span>
                    <span className="text-xs text-slate-600">{b.sections_done} secciones listas</span>
                    <span className="text-xs text-slate-500">Última actividad {b.last_activity ? `hace ${daysSince(b.last_activity)} d` : "—"}</span>
                    <span className={`justify-self-start rounded-full px-2 py-0.5 text-[11px] font-semibold ${Number(b.open_days) > 15 ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-600"}`}>Abierto {daysLabel(b.open_days)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </SectionCard>
    </div>
  );
}

// ── Pestaña: Tiempos del control de consumibles ─────────────────────────
function ConsumableTimesTab({ data, loading, months, onMonths }) {
  const reduce = useReducedMotion();
  const navigate = useNavigate();
  const stages = data?.stages || [];
  const slowest = stages.reduce((acc, s) => (Number(s.avg_days || 0) > Number(acc?.avg_days || 0) ? s : acc), null);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <PeriodPicker months={months} onMonths={onMonths} />
        <button type="button" onClick={() => navigate("/dashboard/purchases/workspace/consumibles?tab=times")}
          className="inline-flex min-h-10 items-center gap-2 self-start rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-blue-700 hover:bg-slate-50">
          <FiClock size={14} /> Armar informe a medida
        </button>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatTile index={0} loading={loading && !data} icon={FiClock} tone="bg-sky-50 text-sky-600" label="Pedido → recepción" value={daysLabel(data?.total_avg_days)} hint="Promedio de punta a punta" />
        <StatTile index={1} loading={loading && !data} icon={FiPackage} tone="bg-indigo-50 text-indigo-600" label="Pedidos" value={data?.orders ?? 0} hint={`En los últimos ${months} meses`} />
        <StatTile index={2} loading={loading && !data} icon={FiAlertTriangle} tone="bg-amber-50 text-amber-600" label="Paso más lento" value={slowest && Number(slowest.avg_days) > 0 ? slowest.label : "—"} hint={slowest && Number(slowest.avg_days) > 0 ? `${daysLabel(slowest.avg_days)} promedio · ${slowest.actor}` : "Sin demoras medibles"} />
      </div>
      <SectionCard index={2} icon={FiGrid} tone="bg-sky-50 text-sky-600" title="Cada paso del flujo" subtitle="Tiempo promedio que tarda cada parte y cuántos pedidos esperan en ella hoy.">
        <div className="grid gap-3 p-4 sm:grid-cols-2 sm:p-5 xl:grid-cols-5">
          {loading && !data ? <Skeleton rows={2} /> : stages.map((s, i) => (
            <motion.div key={s.key} {...fadeUp(reduce, i)} className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-50 text-xs font-semibold text-sky-700">{i + 1}</span>
                <p className="text-sm font-semibold text-slate-900">{s.label}</p>
              </div>
              <p className="text-xs text-slate-600">{s.actor}</p>
              <p className="text-2xl font-semibold tabular-nums text-slate-900">{daysLabel(s.avg_days)}</p>
              <p className="text-xs text-slate-600">mediana {daysLabel(s.median_days)} · {s.completed} medidos</p>
              {s.waiting > 0 && <span className="self-start rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">{s.waiting} esperando</span>}
            </motion.div>
          ))}
        </div>
      </SectionCard>
      <SectionCard index={3} icon={FiAlertTriangle} tone="bg-amber-50 text-amber-600" title="Pedidos detenidos" subtitle="Pedidos sin recepción confirmada: en qué paso están y desde cuándo.">
        <div className="p-2 sm:p-3">
          {!data?.stuck?.length ? (!loading && <EmptyIllustrated icon={FiPackage} tone="emerald" title="Ningún pedido detenido" />) : (
            <ul className="divide-y divide-slate-100">
              {data.stuck.map((o) => (
                <li key={o.id}>
                  <button type="button" onClick={() => navigate("/dashboard/purchases/workspace/consumibles")} className="grid w-full grid-cols-1 items-center gap-1 px-3 py-2.5 text-left transition hover:bg-sky-50 sm:grid-cols-[minmax(0,1.5fr)_auto_auto] sm:gap-4">
                    <span className="truncate text-sm font-semibold text-slate-800">{o.label || "Expediente de consumibles"}</span>
                    <span className="text-xs text-slate-600">En: {o.stage_label}</span>
                    <span className={`justify-self-start rounded-full px-2 py-0.5 text-[11px] font-semibold ${daysSince(o.since) > 3 ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-600"}`}>hace {daysSince(o.since)} d</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </SectionCard>
    </div>
  );
}

// ── Pestaña: CRM ───────────────────────────────────────────────────────
const money = (v) => `$${Number(v || 0).toLocaleString("es-EC", { maximumFractionDigits: 0 })}`;
const SOURCE_LABELS = { otro: "Otro", business_case: "Business Case", private_purchase: "Compra privada", public_purchase: "Compra pública", directo: "Directo", referido: "Referido", web: "Web", evento: "Evento" };
const CLASS_LABELS = { oro: "Oro", plata: "Plata", bronce: "Bronce", normal: "Sin clasificar" };

function BarList({ rows, valueKey = "total", labelKey = "label", tone = "bg-sky-400", format = (v) => v }) {
  const max = Math.max(1, ...rows.map((r) => Number(r[valueKey] || 0)));
  return (
    <ul className="space-y-2.5">
      {rows.map((r, i) => (
        <li key={`${r[labelKey]}-${i}`}>
          <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
            <span className="truncate font-semibold text-slate-800">{r[labelKey]}</span>
            <span className="tabular-nums text-slate-600">{format(r[valueKey])}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-100">
            <div className={`h-full rounded-full ${tone}`} style={{ width: `${Math.max(2, (Number(r[valueKey] || 0) / max) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

const Unavailable = ({ what }) => <EmptyIllustrated icon={FiAlertTriangle} tone="amber" title={`${what}: aún no disponible`} description="Esta parte del CRM aún no está activada en este entorno." />;

function CrmTab({ data, loading }) {
  const navigate = useNavigate();
  const ex = data?.executive || {};
  const t = ex.totals || {};
  const leads = data?.leads || {};
  const act = data?.activities || {};
  const acc = data?.accounts || {};
  const plans = data?.plans || {};
  const bs = data?.blue_sheets || {};
  const wait = loading && !data;
  const go = (path) => () => navigate(path);
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 [&>*]:min-w-0">
        <StatTile index={0} loading={wait} icon={FiTrendingUp} tone="bg-emerald-50 text-emerald-600" label="Vendido en el año" value={money(t.sold_amount)} hint={t.target_amount ? `${t.progress_pct ?? 0} % de la meta ${money(t.target_amount)}` : `${t.sold_count ?? 0} ganadas · sin meta cargada`} onClick={go("/dashboard/crm-fam/reports")} />
        <StatTile index={1} loading={wait} icon={FiTarget} tone="bg-sky-50 text-sky-600" label="Pipeline abierto" value={money(t.open_amount)} hint={`${t.open_count ?? 0} oportunidades${t.open_without_date ? ` · ${t.open_without_date} sin fecha de cierre` : ""}`} onClick={go("/dashboard/crm-fam/opportunities")} />
        <StatTile index={2} loading={wait} icon={FiActivity} tone="bg-indigo-50 text-indigo-600" label="Tasa de cierre" value={`${t.win_rate_pct ?? 0} %`} hint={`Ciclo promedio ${daysLabel(t.avg_cycle_days)}`} />
        <StatTile index={3} loading={wait} icon={FiAlertTriangle} tone="bg-rose-50 text-rose-600" label="Perdidas en el año" value={money(t.lost_amount)} hint={`${t.lost_count ?? 0} oportunidades`} />
      </div>

      <div className="grid gap-4 xl:grid-cols-2 [&>*]:min-w-0">
        <SectionCard index={2} icon={FiTarget} tone="bg-sky-50 text-sky-600" title="Embudo de ventas" subtitle="Oportunidades abiertas por fase; «detenidas» llevan más tiempo del normal sin moverse.">
          <div className="p-4 sm:p-5">
            {wait ? <Skeleton /> : ex.error ? <Unavailable what="Embudo" /> : !ex.stages?.length ? <EmptyIllustrated icon={FiTarget} tone="slate" title="No hay oportunidades abiertas" /> : (
              <ul className="space-y-3">
                {ex.stages.map((s) => {
                  const max = Math.max(1, ...ex.stages.map((x) => Number(x.count || 0)));
                  return (
                    <li key={s.id}>
                      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-800">{s.name}</span>
                        <span className="text-slate-500">{s.count} · {money(s.amount)} · {daysLabel(s.avg_days)} en la fase{s.stalled_count ? <span className="ml-1 rounded-full bg-amber-50 px-1.5 py-0.5 font-semibold text-amber-700">{s.stalled_count} detenidas</span> : null}</span>
                      </div>
                      <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
                        <div className="h-full rounded-full bg-sky-400" style={{ width: `${Math.max(2, (Number(s.count || 0) / max) * 100)}%` }} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            {!wait && ex.scenarios && (
              <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                {[["Comprometido", ex.scenarios.committed], ["Probable", ex.scenarios.likely], ["Mejor caso", ex.scenarios.best]].map(([label, v]) => (
                  <div key={label} className="rounded-2xl border border-slate-200 p-2.5">
                    <p className="text-[11px] text-slate-500">{label}</p>
                    <p className="text-sm font-semibold tabular-nums text-slate-900">{money(v)}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </SectionCard>

        <SectionCard index={3} icon={FiUsers} tone="bg-indigo-50 text-indigo-600" title="Vendedores" subtitle="Vendido, pipeline y tasa de cierre de cada vendedor en el año.">
          <div className="p-2 sm:p-3">
            {wait ? <div className="p-3"><Skeleton /></div> : !ex.sellers?.length ? <EmptyIllustrated icon={FiUsers} tone="slate" title="Sin vendedores con oportunidades" /> : (
              <ul className="divide-y divide-slate-100">
                {ex.sellers.map((s) => (
                  <li key={s.user_id} className="grid grid-cols-2 items-center gap-1 px-3 py-2.5 sm:grid-cols-[minmax(0,1.4fr)_auto_auto_auto] sm:gap-4">
                    <span className="col-span-2 truncate text-sm font-semibold text-slate-800 sm:col-span-1">{s.seller_name}</span>
                    <span className="text-xs text-slate-600">Vendido {money(s.sold_amount)}</span>
                    <span className="text-xs text-slate-600">{s.open_count} abiertas · {money(s.open_amount)}</span>
                    <span className="justify-self-start rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">Cierre {s.win_rate_pct ?? 0} %</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </SectionCard>
      </div>

      <div className="grid gap-4 xl:grid-cols-2 [&>*]:min-w-0">
        <SectionCard index={4} icon={FiUser} tone="bg-sky-50 text-sky-600" title="Leads" subtitle={`${leads.total ?? 0} en total · ${leads.new_month ?? 0} nuevos este mes · ${leads.converted_month ?? 0} convertidos este mes · conversión ${leads.conversion_pct ?? 0} %`} actions={<button type="button" onClick={go("/dashboard/crm-fam/leads")} className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700">Ver leads <FiChevronRight /></button>}>
          <div className="grid gap-5 p-4 sm:grid-cols-2 sm:p-5">
            {wait ? <Skeleton /> : leads.error ? <Unavailable what="Leads" /> : (
              <>
                <div><p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">Por estado</p><BarList rows={leads.by_status || []} /></div>
                <div><p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">Por origen</p><BarList rows={(leads.sources || []).map((r) => ({ ...r, label: SOURCE_LABELS[r.source] || r.source }))} tone="bg-indigo-300" /></div>
              </>
            )}
          </div>
          {!wait && leads.stale_count > 0 && (
            <div className="border-t border-slate-100 p-4 sm:p-5">
              <p className="mb-2 text-sm font-semibold text-amber-700">{leads.stale_count} leads nuevos sin atender hace más de 14 días</p>
              <ul className="divide-y divide-slate-100 text-sm">
                {leads.stale.map((l) => (
                  <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span className="truncate font-medium text-slate-800">{l.label || "Lead sin nombre"}</span>
                    <span className="text-xs text-slate-500">{l.owner || "Sin responsable"} · hace {daysSince(l.created_at)} d</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </SectionCard>

        <SectionCard index={5} icon={FiActivity} tone="bg-amber-50 text-amber-600" title="Actividades" subtitle={`${act.planned_month ?? 0} programadas este mes · ${act.done_month ?? 0} hechas este mes`} actions={<button type="button" onClick={go("/dashboard/crm-fam/activities")} className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700">Ver actividades <FiChevronRight /></button>}>
          <div className="p-4 sm:p-5">
            {wait ? <Skeleton /> : act.error ? <Unavailable what="Actividades" /> : (
              <>
                <div className="mb-4 grid grid-cols-2 gap-2">
                  <div className="rounded-2xl border border-rose-100 bg-rose-50 p-3"><p className="text-[11px] text-rose-700">Vencidas sin hacer</p><p className="text-xl font-semibold tabular-nums text-rose-700">{act.overdue ?? 0}</p></div>
                  <div className="rounded-2xl border border-amber-100 bg-amber-50 p-3"><p className="text-[11px] text-amber-700">Visitadas sin seguimiento</p><p className="text-xl font-semibold tabular-nums text-amber-700">{act.pending_followup ?? 0}</p></div>
                </div>
                {!act.by_owner?.length ? <EmptyIllustrated icon={FiActivity} tone="slate" title="Sin actividades registradas" /> : (
                  <ul className="divide-y divide-slate-100">
                    {act.by_owner.map((o) => (
                      <li key={o.owner} className="grid grid-cols-1 gap-1 py-2 sm:grid-cols-[minmax(0,1.4fr)_auto_auto_auto] sm:gap-3">
                        <span className="truncate text-sm font-medium text-slate-800">{o.owner}</span>
                        <span className="text-xs text-slate-600">{o.done} hechas este mes</span>
                        <span className={`text-xs ${o.overdue ? "font-semibold text-rose-600" : "text-slate-500"}`}>{o.overdue} vencidas</span>
                        <span className={`text-xs ${o.pending_followup ? "font-semibold text-amber-700" : "text-slate-500"}`}>{o.pending_followup} sin seguimiento</span>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
        </SectionCard>
      </div>

      <div className="grid gap-4 xl:grid-cols-3 [&>*]:min-w-0">
        <SectionCard index={6} icon={FiBriefcase} tone="bg-indigo-50 text-indigo-600" title="Cuentas y contactos" actions={<button type="button" onClick={go("/dashboard/crm-fam/accounts")} className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700">Ver cuentas <FiChevronRight /></button>}>
          <div className="p-4 sm:p-5">
            {wait ? <Skeleton rows={3} /> : acc.error ? <Unavailable what="Cuentas" /> : (
              <>
                <div className="mb-4 grid grid-cols-2 gap-2">
                  <div className="rounded-2xl border border-slate-200 p-3"><p className="text-[11px] text-slate-500">Cuentas</p><p className="text-xl font-semibold tabular-nums text-slate-900">{acc.accounts ?? 0}</p></div>
                  <div className="rounded-2xl border border-slate-200 p-3"><p className="text-[11px] text-slate-500">Contactos</p><p className="text-xl font-semibold tabular-nums text-slate-900">{acc.contacts ?? 0}</p></div>
                </div>
                <BarList rows={(acc.by_classification || []).map((c) => ({ ...c, label: CLASS_LABELS[c.classification] || c.classification }))} tone="bg-indigo-300" />
                <div className="mt-4 flex flex-wrap gap-2 text-[11px]">
                  {acc.without_contacts > 0 && <span className="rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-amber-700">{acc.without_contacts} sin contactos</span>}
                  {acc.without_open_opportunity > 0 && <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-600">{acc.without_open_opportunity} sin oportunidad abierta</span>}
                </div>
              </>
            )}
          </div>
        </SectionCard>

        <SectionCard index={7} icon={FiFlag} tone="bg-emerald-50 text-emerald-600" title="Planes de cuenta" subtitle={plans.active ? `${plans.active} activos · ${money(plans.sold_total)} de ${money(plans.target_total)}` : undefined}>
          <div className="p-4 sm:p-5">
            {wait ? <Skeleton rows={3} /> : plans.error ? <Unavailable what="Planes de cuenta" /> : !plans.plans?.length ? <EmptyIllustrated icon={FiFlag} tone="slate" title="No hay planes de cuenta activos" description="Los planes se crean desde la ficha de cada cuenta." /> : (
              <ul className="space-y-3">
                {plans.plans.map((p) => (
                  <li key={p.id}>
                    <button type="button" onClick={go(`/dashboard/crm-fam/accounts/${p.account_id || ""}`)} className="w-full text-left">
                      <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
                        <span className="truncate font-semibold text-slate-800">{p.account_name} · {p.name}</span>
                        <span className="text-slate-500">{p.progress_pct ?? 0} %</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${p.progress_pct >= 100 ? "bg-emerald-400" : "bg-sky-400"}`} style={{ width: `${Math.min(100, Math.max(2, p.progress_pct || 0))}%` }} /></div>
                      <p className="mt-1 text-[11px] text-slate-500">{money(p.sold_amount)} de {money(p.target_amount)}{p.seller ? ` · ${p.seller}` : ""}</p>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </SectionCard>

        <SectionCard index={8} icon={FiFileText} tone="bg-sky-50 text-sky-600" title="Blue Sheets" subtitle={bs.total ? `${bs.total} en total` : undefined}>
          <div className="p-4 sm:p-5">
            {wait ? <Skeleton rows={3} /> : bs.error ? <Unavailable what="Blue Sheets" /> : !bs.total ? <EmptyIllustrated icon={FiFileText} tone="slate" title="Aún no hay Blue Sheets" /> : (
              <>
                <BarList rows={bs.by_status || []} />
                {bs.open_critical_flags > 0 && <p className="mt-3 rounded-2xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">{bs.open_critical_flags} alertas críticas abiertas</p>}
                <p className="mb-2 mt-4 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">Por revisar</p>
                {!bs.to_review?.length ? <p className="text-xs text-slate-500">Ninguno espera revisión.</p> : (
                  <ul className="divide-y divide-slate-100">
                    {bs.to_review.map((b) => (
                      <li key={b.id}>
                        <button type="button" onClick={go(`/dashboard/crm-fam/accounts/${b.account_id}/blue-sheet`)} className="flex w-full items-center justify-between gap-2 py-2 text-left text-sm hover:text-blue-700">
                          <span className="truncate font-medium text-slate-800">{b.account_name}</span>
                          <span className="text-xs text-slate-500">hace {daysSince(b.updated_at)} d</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
        </SectionCard>
      </div>
    </div>
  );
}

function PeriodPicker({ months, onMonths }) {
  return (
    <div className="sm:w-96">
      <AnimatedTabs layoutId="control-period" active={months} onChange={onMonths} tabs={[{ key: 3, label: "3 meses" }, { key: 6, label: "6 meses" }, { key: 12, label: "12 meses" }]} />
    </div>
  );
}

export default function GerenciaControlPage() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((t) => t.key === params.get("tab")) ? params.get("tab") : "ti";
  const [months, setMonths] = useState(6);
  const [ti, setTi] = useState(null);
  const [assignments, setAssignments] = useState(null);
  const [bcTimes, setBcTimes] = useState(null);
  const [consTimes, setConsTimes] = useState(null);
  const [crm, setCrm] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [teamReload, setTeamReload] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      if (tab === "ti" || tab === "asignaciones") {
        const [tiData, asg] = await Promise.all([getControlTiAssets(), tab === "asignaciones" ? getControlAssignments() : Promise.resolve(null)]);
        setTi(tiData);
        if (asg) setAssignments(asg);
      }
      if (tab === "bc") setBcTimes(await getControlBusinessCaseTimes({ months }));
      if (tab === "consumibles") setConsTimes(await getControlConsumableTimes({ months }));
      if (tab === "crm") setCrm(await getControlCrm());
      if (tab === "equipo") setTeamReload((n) => n + 1);
    } catch {
      setError("No se pudo cargar la información. Intenta con «Actualizar».");
    } finally {
      setLoading(false);
    }
  }, [tab, months]);

  useEffect(() => { load(); }, [load]);

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-5">
        <PageHero
          eyebrow="Gerencia General"
          title="Control gerencial"
          subtitle="Dónde está cada equipo y qué tiene cada persona a su cargo, cuánto tardan los procesos clave, cómo va el CRM y qué hizo cada colaborador en el mes."
          icon={FiGrid}
          accents={[FiMonitor, FiUsers, FiClock]}
          actions={<HeroButton icon={FiRefreshCw} onClick={load} disabled={loading}>{loading ? "Actualizando…" : "Actualizar"}</HeroButton>}
        />
        <AnimatedTabs layoutId="control-tabs" active={tab} onChange={(key) => setParams({ tab: key })} tabs={TABS} size="lg" />
        {error && <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}
        {tab === "ti" && <TiTab data={ti} loading={loading} />}
        {tab === "asignaciones" && <AssignmentsTab data={assignments} ti={ti} loading={loading} />}
        {tab === "bc" && <BcTimesTab data={bcTimes} loading={loading} months={months} onMonths={setMonths} />}
        {tab === "crm" && <CrmTab data={crm} loading={loading} />}
        {tab === "consumibles" && <ConsumableTimesTab data={consTimes} loading={loading} months={months} onMonths={setMonths} />}
        {tab === "equipo" && <TeamActivityTab reloadKey={teamReload} />}
    </div>
  );
}
