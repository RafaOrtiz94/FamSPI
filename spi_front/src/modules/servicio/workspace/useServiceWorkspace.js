import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "../../../core/auth/AuthContext";
import { getTechnicalScheduleFeed, getTeamAvailability, updateAvailabilityStatus } from "../../../core/api/availabilityApi";
import { getServicioActionQueue } from "../../../core/api/servicioApi";
import { addDays, dateKey, isAvailable } from "./activityModel";

const LEAD_ROLES = ["jefe_servicio", "jefe_servicio_tecnico", "jefe_tecnico", "gerencia", "gerencia_general", "director", "admin", "administrador"];

const roleTokens = (user) =>
  [user?.role, user?.scope, ...(Array.isArray(user?.roles) ? user.roles : [])]
    .flatMap((value) => String(value || "").toLowerCase().split(/[,\s]+/))
    .filter(Boolean);

// Corregir actividades del cronograma: solo jefatura de servicio (grupo jefe_servicio del backend) y admin.
const CHIEF_ROLES = ["jefe_servicio", "jefe_tecnico", "jefe_de_tecnico", "jefe_servicio_tecnico", "jefe_de_servicio_tecnico", "admin", "administrador"];
export const isServiceChief = (user) =>
  [...roleTokens(user), ...(Array.isArray(user?.extra_roles) ? user.extra_roles.map((r) => String(r).toLowerCase()) : [])]
    .some((token) => CHIEF_ROLES.includes(token));

export const isServiceLead = (user) => roleTokens(user).some((token) => LEAD_ROLES.includes(token));

/**
 * Datos del área de servicio para una vista: cronograma (feed unificado), cola de acciones y disponibilidad.
 * scope "mine" = solo lo asignado al usuario; "team" = todo el equipo (solo jefatura, el backend lo valida).
 */
export default function useServiceWorkspace({ scope = "mine", days = 14, from: fromProp = null } = {}) {
  const { user } = useAuth();
  const [feed, setFeed] = useState({ rows: [], backlog: [], summary: {} });
  const [queue, setQueue] = useState([]);
  const [team, setTeam] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const range = useMemo(() => {
    const start = fromProp ? new Date(fromProp) : new Date();
    return { from: dateKey(start), to: dateKey(addDays(start, days)) };
  }, [fromProp, days]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [feedResult, queueResult, teamResult] = await Promise.allSettled([
      getTechnicalScheduleFeed({ ...range, scope }),
      getServicioActionQueue({ scope }),
      getTeamAvailability(),
    ]);
    if (feedResult.status === "fulfilled") setFeed(feedResult.value);
    else setError("No se pudo cargar el cronograma.");
    if (queueResult.status === "fulfilled") setQueue(Array.isArray(queueResult.value?.items) ? queueResult.value.items : []);
    if (teamResult.status === "fulfilled") setTeam(teamResult.value);
    setLoading(false);
  }, [range, scope]);

  useEffect(() => {
    load();
  }, [load]);

  const me = useMemo(() => team.find((row) => Number(row.user_id) === Number(user?.id)) || null, [team, user?.id]);

  const toggleMyAvailability = useCallback(async () => {
    const next = isAvailable(me?.status) ? "no_disponible" : "disponible";
    await updateAvailabilityStatus(next);
    setTeam((prev) => {
      const exists = prev.some((row) => Number(row.user_id) === Number(user?.id));
      const updated = { ...(me || {}), user_id: user?.id, status: next, updated_at: new Date().toISOString() };
      return exists ? prev.map((row) => (Number(row.user_id) === Number(user?.id) ? { ...row, ...updated } : row)) : [...prev, updated];
    });
  }, [me, user?.id]);

  return { user, feed, queue, team, me, loading, error, range, reload: load, toggleMyAvailability };
}
