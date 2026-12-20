import React, { useCallback, useEffect, useState } from "react";
import personFirstName from "../../core/utils/personName";
import { useNavigate } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import {
  FiActivity, FiAlertOctagon, FiAlertTriangle, FiCheckCircle, FiCheckSquare, FiFileText, FiHeart, FiMail, FiMap, FiPackage,
  FiRefreshCw, FiSearch, FiShield, FiTarget, FiThermometer, FiUser, FiUserPlus, FiWind, FiZap,
} from "react-icons/fi";

import { useAuth } from "../../core/auth/AuthContext";
import { getClientRequests } from "../../core/api/requestsApi";
import { AnimatedTabs, EmptyIllustrated, HeroButton, PageHero, SectionCard, StatTile, fadeUp } from "../../core/ui/components/PageKit";
import PermisosStatusWidget from "../shared/solicitudes/components/PermisosStatusWidget";

const CLIENTS = "/dashboard/backoffice/clientes?tab=solicitudes";
const BASE = "/dashboard/calidad";

const GROUPS = {
  ambiente: { label: "Ambiente", tone: "bg-sky-50 text-sky-600" },
  eventos: { label: "Eventos y riesgos", tone: "bg-rose-50 text-rose-600" },
  gestion: { label: "Gestión y documentos", tone: "bg-indigo-50 text-indigo-600" },
};

const MODULES = [
  { group: "ambiente", title: "Temperatura", subtitle: "Control de sistemas", icon: FiThermometer, path: "temperatura" },
  { group: "ambiente", title: "Limpieza", subtitle: "Limpieza de áreas", icon: FiWind, path: "limpieza" },
  { group: "ambiente", title: "Buenas prácticas", subtitle: "Almacenamiento y transporte", icon: FiShield, path: "buenas-practicas" },
  { group: "ambiente", title: "Control de plagas", subtitle: "Plan y registros", icon: FiAlertTriangle, path: "plagas" },
  { group: "ambiente", title: "Refrigerados", subtitle: "Plan de contingencia", icon: FiThermometer, path: "refrigerados" },
  { group: "ambiente", title: "Higiene", subtitle: "Prácticas de higiene", icon: FiUser, path: "higiene" },
  { group: "ambiente", title: "Áreas calificadas", subtitle: "Calificación de áreas", icon: FiMap, path: "areas" },
  { group: "eventos", title: "Recall", subtitle: "Retiro del mercado", icon: FiAlertOctagon, path: "recall" },
  { group: "eventos", title: "Quejas", subtitle: "Quejas y reclamos", icon: FiActivity, path: "quejas" },
  { group: "eventos", title: "CAPA", subtitle: "Acciones correctivas", icon: FiCheckSquare, path: "capa" },
  { group: "eventos", title: "Riesgos", subtitle: "Gestión de riesgos", icon: FiTarget, path: "riesgos" },
  { group: "eventos", title: "Incidentes", subtitle: "Derrames e incidentes", icon: FiAlertOctagon, path: "incidentes" },
  { group: "eventos", title: "Tecnovigilancia", subtitle: "Seguimiento de eventos", icon: FiHeart, path: "tecnovigilancia" },
  { group: "gestion", title: "Documentos", subtitle: "Gestión documental", icon: FiFileText, path: "documentos" },
  { group: "gestion", title: "Comunicaciones", subtitle: "Avisos de calidad", icon: FiMail, path: "comunicaciones" },
  { group: "gestion", title: "Auditorías", subtitle: "Programa y hallazgos", icon: FiSearch, path: "auditorias" },
  { group: "gestion", title: "Muestreo", subtitle: "Muestreo y aprobación", icon: FiPackage, path: "muestreo" },
  { group: "gestion", title: "Documentos de RR. HH.", subtitle: "Solo lectura", icon: FiFileText, path: "documentos-rrhh" },
];

const greeting = () => {
  const h = new Date().getHours();
  if (h < 12) return "Buenos días";
  if (h < 19) return "Buenas tardes";
  return "Buenas noches";
};
const firstName = (user) => personFirstName(user, "equipo");
const dateLabel = (v) => (v ? new Date(v).toLocaleDateString("es-EC", { day: "2-digit", month: "short" }) : "");
const norm = (v) => String(v || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const DashboardCalidad = () => {
  const navigate = useNavigate();
  const reduce = useReducedMotion();
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState([]);
  const [total, setTotal] = useState(0);
  const [group, setGroup] = useState("todos");
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      const data = await getClientRequests({ page: 1, pageSize: 6, status: "pending_approval" });
      const rows = Array.isArray(data?.rows) ? data.rows : [];
      setPending(rows);
      setTotal(Number(data?.count ?? rows.length));
    } catch {
      setFailed(true);
      setPending([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const q = norm(query.trim());
  const modules = MODULES.filter((m) => (group === "todos" || m.group === group) && (!q || norm(`${m.title} ${m.subtitle}`).includes(q)));
  const today = new Date().toLocaleDateString("es-EC", { weekday: "long", day: "numeric", month: "long" });
  const countOf = (g) => MODULES.filter((m) => m.group === g).length;

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-5">
      <PageHero
        eyebrow="Calidad y mejora continua"
        title={`${greeting()}, ${firstName(user)}`}
        subtitle={`Hoy es ${today}. ${loading ? "Revisando lo pendiente…" : total ? "Hay clientes nuevos en revisión." : "No hay clientes nuevos por revisar."}`}
        icon={FiShield}
        accents={[FiCheckSquare, FiThermometer, FiFileText]}
        chips={[!loading && total ? { icon: FiUserPlus, label: `${total} cliente${total === 1 ? "" : "s"} en revisión` } : null]}
        actions={
          <>
            <HeroButton icon={FiRefreshCw} onClick={load} disabled={loading}>{loading ? "Actualizando…" : "Actualizar"}</HeroButton>
            <HeroButton icon={FiUserPlus} primary onClick={() => navigate(CLIENTS)}>Revisar clientes</HeroButton>
          </>
        }
      />

      {failed ? (
        <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          No se pudieron cargar las solicitudes de clientes. Intenta con Actualizar.
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile index={0} loading={loading} icon={FiUserPlus} tone="bg-blue-50 text-blue-600" label="Clientes en revisión" value={total} hint="Checklist de calidad" onClick={() => navigate(CLIENTS)} />
        <StatTile index={1} icon={FiThermometer} tone="bg-sky-50 text-sky-600" label="Ambiente" value={countOf("ambiente")} hint="Módulos" onClick={() => setGroup("ambiente")} />
        <StatTile index={2} icon={FiAlertOctagon} tone="bg-rose-50 text-rose-600" label="Eventos y riesgos" value={countOf("eventos")} hint="Módulos" onClick={() => setGroup("eventos")} />
        <StatTile index={3} icon={FiFileText} tone="bg-indigo-50 text-indigo-600" label="Gestión" value={countOf("gestion")} hint="Módulos" onClick={() => setGroup("gestion")} />
      </div>

      <SectionCard index={2} icon={FiZap} tone="bg-blue-50 text-blue-600" title="Te toca" subtitle="Clientes nuevos que esperan la revisión de calidad">
        {loading ? (
          <div className="space-y-2 p-4" aria-busy="true">
            {[0, 1].map((i) => <div key={i} className="h-14 animate-pulse rounded-2xl bg-slate-100" />)}
          </div>
        ) : !pending.length ? (
          <EmptyIllustrated icon={FiCheckCircle} accents={[FiShield]} tone="emerald" title="Todo al día" description="Cuando llegue un cliente nuevo para revisar, aparecerá aquí." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {pending.map((r, i) => (
              <motion.li key={r.id} {...fadeUp(reduce, i)}>
                <button type="button" onClick={() => navigate(CLIENTS)} className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-slate-50 sm:px-5">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600"><FiUserPlus size={18} aria-hidden="true" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-slate-800">{r.commercial_name || "Cliente sin nombre"}</span>
                    <span className="block text-xs text-slate-600 sm:truncate">{r.ruc_cedula || "Sin RUC"} · pedido el {dateLabel(r.created_at)}</span>
                  </span>
                </button>
              </motion.li>
            ))}
          </ul>
        )}
      </SectionCard>

      <SectionCard index={3} icon={FiCheckSquare} tone="bg-sky-50 text-sky-600" title="Módulos de calidad" subtitle="Busca o filtra y abre tu registro">
        <div className="space-y-3 p-4">
          <AnimatedTabs
            layoutId="calidad-grupos"
            active={group}
            onChange={setGroup}
            tabs={[{ key: "todos", label: "Todos" }, ...Object.entries(GROUPS).map(([key, g]) => ({ key, label: g.label }))]}
          />
          <div className="relative">
            <FiSearch size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" aria-hidden="true" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar módulo" aria-label="Buscar módulo" className="min-h-[40px] w-full rounded-full border border-slate-200 bg-white py-2 pl-8 pr-3 text-sm text-slate-800 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100" />
          </div>
          {modules.length === 0 ? (
            <EmptyIllustrated icon={FiSearch} tone="slate" title="Ningún módulo coincide" description="Prueba con otra palabra o elige Todos." />
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {modules.map((m, i) => (
                <motion.button
                  key={m.path}
                  type="button"
                  {...fadeUp(reduce, Math.min(i, 8))}
                  whileHover={reduce ? undefined : { y: -2 }}
                  onClick={() => navigate(`${BASE}/${m.path}`)}
                  className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 text-left transition-shadow hover:shadow-md hover:shadow-sky-100"
                >
                  <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${GROUPS[m.group].tone}`}><m.icon size={19} aria-hidden="true" /></span>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-slate-800">{m.title}</span>
                    <span className="block text-xs text-slate-600">{m.subtitle}</span>
                  </span>
                </motion.button>
              ))}
            </div>
          )}
        </div>
      </SectionCard>

      <PermisosStatusWidget />
    </div>
  );
};

export default DashboardCalidad;
