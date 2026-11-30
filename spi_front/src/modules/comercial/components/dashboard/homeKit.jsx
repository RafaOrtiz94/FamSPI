import React from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { motion, useReducedMotion } from "framer-motion";
import {
  FiArrowRight,
  FiCalendar,
  FiCheck,
  FiCheckCircle,
  FiClock,
  FiEdit3,
  FiMapPin,
  FiSend,
  FiSun,
} from "react-icons/fi";
import { getCommercialHome } from "../../../../core/api/dashboardApi";
import { EmptyIllustrated, fadeUp } from "../../../../core/ui/components/PageKit";
import ScheduleStatusBadge from "../schedules/ScheduleStatusBadge";
import { CoverageBar, CoverageRing } from "../schedules/scheduleCoverage";

/*
 * Piezas comunes de los inicios comerciales (asesor, ACP, jefe). Paleta clara
 * sky/blanco/indigo, ilustraciones con iconos y animaciones suaves.
 */

export const MONTHS = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];
export const monthName = (m) => MONTHS[(Number(m) || 1) - 1] || "";

export const firstName = (user) => {
  const raw = String(user?.fullname || user?.name || "").trim();
  if (!raw) return "";
  // Los nombres del registro vienen como "APELLIDO APELLIDO NOMBRE NOMBRE" en mayusculas:
  // ahi el nombre es la tercera palabra. En nombres escritos normal, la primera.
  const parts = raw.split(/\s+/);
  const pick = raw === raw.toUpperCase() && parts.length >= 3 ? parts[2] : parts[0];
  return pick.charAt(0).toUpperCase() + pick.slice(1).toLowerCase();
};

export const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? "Buenos días" : h < 19 ? "Buenas tardes" : "Buenas noches";
};

export const todayLabel = () =>
  new Date().toLocaleDateString("es-EC", { weekday: "long", day: "numeric", month: "long" });
const capitalizeFirst = (text) => text.charAt(0).toUpperCase() + text.slice(1);

export function useCommercialHome() {
  return useQuery({
    queryKey: ["commercial-home"],
    queryFn: getCommercialHome,
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });
}

// StatTile y QuickLinks viven en core/ui/components/PageKit (los usa también el inicio de gerencia).
export { StatTile, QuickLinks } from "../../../../core/ui/components/PageKit";

// Que hacer con el cronograma del mes segun su estado.
const monthAction = (current, monthLabel) => {
  if (!current) return { icon: FiEdit3, text: `Crea tu cronograma de ${monthLabel}`, cta: "Crear cronograma" };
  if (current.status === "draft") return { icon: FiSend, text: "Tu cronograma está en borrador: envíalo a aprobación", cta: "Completar y enviar" };
  if (current.status === "rejected") return { icon: FiEdit3, text: current.rejection_reason ? `Rechazado: ${current.rejection_reason}` : "Tu cronograma fue rechazado: corrígelo", cta: "Corregir" };
  if (current.status === "pending_approval") return { icon: FiClock, text: "En revisión del jefe comercial", cta: "Ver cronograma" };
  return null;
};

export function MonthCard({ home, loading, index = 0 }) {
  const navigate = useNavigate();
  const reduce = useReducedMotion();
  const current = home?.schedule?.current;
  const next = home?.schedule?.next;
  const today = home?.today;
  const label = monthName(today?.month);
  const action = monthAction(current, label);
  const ratio = current?.targets_count ? current.targets_visited / current.targets_count : null;
  const nextMonth = today ? monthName((today.month % 12) + 1) : "";
  const nudgeNext = today?.day >= 20 && (!next || next.status === "draft" || next.status === "rejected");

  return (
    <motion.section {...fadeUp(reduce, index)} className="flex flex-col rounded-3xl border border-slate-200 bg-white p-5">
      <header className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600"><FiCalendar size={17} /></span>
          <div>
            <h2 className="text-base font-semibold text-slate-900">Mi mes</h2>
            <p className="text-[11px] capitalize text-slate-500">{label} {today?.year}</p>
          </div>
        </div>
        {current && <ScheduleStatusBadge status={current.status} size="xs" />}
      </header>

      {loading ? (
        <div className="h-24 animate-pulse rounded-2xl bg-slate-100" />
      ) : (
        <>
          <div className="flex items-center gap-4">
            <CoverageRing ratio={current?.status === "approved" ? ratio : null} size={84} stroke={9} />
            <div className="min-w-0 text-sm text-slate-600">
              {current?.status === "approved" ? (
                <>
                  <p className="text-lg font-semibold text-slate-800">{current.targets_visited} de {current.targets_count} clientes</p>
                  <p className="text-xs text-slate-500">visitados este mes · {current.visits_count} visitas en el plan</p>
                </>
              ) : (
                <p className="text-sm text-slate-600">{action?.text}</p>
              )}
            </div>
          </div>
          {current?.status === "approved" && <CoverageBar ratio={ratio} className="mt-4" />}
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => navigate("/dashboard/comercial/planificacion")}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-blue-700 active:scale-[0.97]"
            >
              {action ? <action.icon size={13} /> : <FiMapPin size={13} />} {action?.cta || "Ver mi ruta del mes"}
            </button>
          </div>
          {nudgeNext && (
            <p className="mt-3 flex items-center gap-1.5 rounded-xl bg-amber-50 px-3 py-2 text-[11px] text-amber-700">
              <FiClock size={12} className="shrink-0" />
              {next ? `Tu cronograma de ${nextMonth} aún no está enviado.` : `Aún no creas el cronograma de ${nextMonth}.`}
            </p>
          )}
        </>
      )}
    </motion.section>
  );
}

const AGENDA_STATUS = {
  visited: { label: "Visitado", cls: "bg-emerald-50 text-emerald-700", icon: FiCheck },
  in_visit: { label: "En visita", cls: "bg-blue-50 text-blue-700", icon: FiClock },
  skipped: { label: "Omitido", cls: "bg-rose-50 text-rose-600", icon: null },
};

export function AgendaCard({ home, loading, index = 0 }) {
  const navigate = useNavigate();
  const reduce = useReducedMotion();
  const agenda = home?.agenda || [];
  const done = agenda.filter((v) => v.status_today === "visited" || v.visited_on).length;
  const fmt = (d) => new Date(String(d).slice(0, 10) + "T12:00:00").toLocaleDateString("es-EC", { day: "numeric", month: "short" });

  return (
    <motion.section {...fadeUp(reduce, index)} className="flex flex-col rounded-3xl border border-slate-200 bg-white p-5">
      <header className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-600"><FiSun size={17} /></span>
          <div>
            <h2 className="text-base font-semibold text-slate-900">Agenda de hoy</h2>
            <p className="text-[11px] text-slate-500">{capitalizeFirst(todayLabel())}</p>
          </div>
        </div>
        {agenda.length > 0 && (
          <span className="rounded-full bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-700">{done}/{agenda.length} listas</span>
        )}
      </header>
      {loading ? (
        <div className="space-y-2">{[1, 2, 3].map((i) => <div key={i} className="h-12 animate-pulse rounded-2xl bg-slate-100" />)}</div>
      ) : !agenda.length ? (
        <EmptyIllustrated
          icon={FiSun}
          accents={[FiMapPin, FiCalendar]}
          tone="amber"
          title="Hoy no tienes visitas planificadas"
          description="Revisa tu cronograma o aprovecha para dar seguimiento a tus clientes."
        />
      ) : (
        <ul className="flex max-h-80 flex-col gap-2 overflow-y-auto pr-1">
          {agenda.map((v, i) => {
            const st = AGENDA_STATUS[v.status_today];
            return (
              <motion.li
                key={v.id}
                {...fadeUp(reduce, Math.min(i, 8))}
                className={`flex items-center gap-3 rounded-2xl border p-3 ${v.status_today === "visited" ? "border-emerald-100 bg-emerald-50/40" : "border-slate-100 bg-white"}`}
              >
                <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${v.status_today === "visited" ? "bg-emerald-100 text-emerald-600" : "bg-sky-50 text-sky-600"}`}>
                  {v.status_today === "visited" ? <FiCheck size={15} /> : <FiMapPin size={15} />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-800">{v.name}</p>
                  <p className="truncate text-[11px] text-slate-500">{v.city || "Sin ciudad"}{!v.client_request_id ? " · prospecto" : ""}</p>
                </div>
                {st ? (
                  <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${st.cls}`}>
                    {st.icon && <st.icon size={10} />} {st.label}
                  </span>
                ) : v.visited_on ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700" title="Ya cuenta para tu cumplimiento">
                    <FiCheckCircle size={10} /> Visitado el {fmt(v.visited_on)}
                  </span>
                ) : (
                  <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">Pendiente</span>
                )}
              </motion.li>
            );
          })}
        </ul>
      )}
      {agenda.length > 0 && (
        <button
          type="button"
          onClick={() => navigate("/dashboard/comercial/clientes")}
          className="mt-3 inline-flex items-center gap-1 self-start text-xs font-semibold text-blue-600 hover:text-blue-800"
        >
          Registrar visitas en Clientes <FiArrowRight size={12} />
        </button>
      )}
    </motion.section>
  );
}
