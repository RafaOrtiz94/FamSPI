// Cumplimiento del cronograma por CLIENTE/PROSPECTO del mes, no por fila planificada.
// Bug real (prod oct-2026): al sincronizar la misma ciudad en varias semanas cada cliente
// queda planificado 2-4 veces; contar filas castigaba al asesor por no volver a visitar
// en la semana 3 a quien ya visito en la semana 1. Un objetivo cuenta una sola vez y se
// da por visitado si tiene al menos una visita 'visited' en cualquier fecha del mes.
// Requiere el alias `vs` (visit_schedules) en la consulta que lo incluye.
const MONTH_START = "make_date(vs.year::int, vs.month::int, 1)";

const SCHEDULE_COVERAGE_LATERAL = `
  LEFT JOIN LATERAL (
    SELECT COUNT(*)::int AS targets_count,
           COUNT(*) FILTER (WHERE t.visited)::int AS targets_visited
    FROM (
      SELECT DISTINCT ON (COALESCE('C' || sv0.client_request_id::text, 'L' || sv0.lead_id::text,
                                   'P' || LOWER(TRIM(sv0.prospect_name)), 'V' || sv0.id::text))
        CASE
          WHEN sv0.client_request_id IS NOT NULL THEN EXISTS (
            SELECT 1 FROM client_visit_logs l
             WHERE l.client_request_id = sv0.client_request_id
               AND l.user_email = vs.user_email
               AND l.status = 'visited'
               AND l.visit_date >= ${MONTH_START}
               AND l.visit_date < ${MONTH_START} + INTERVAL '1 month')
          WHEN sv0.lead_id IS NOT NULL THEN EXISTS (
            SELECT 1 FROM prospect_visits p
             WHERE p.lead_id = sv0.lead_id
               AND LOWER(COALESCE(p.user_email, '')) = LOWER(vs.user_email)
               AND p.status = 'visited'
               AND p.visit_date >= ${MONTH_START}
               AND p.visit_date < ${MONTH_START} + INTERVAL '1 month')
          ELSE FALSE
        END AS visited
      FROM scheduled_visits sv0
      WHERE sv0.schedule_id = vs.id
    ) t
  ) cov ON TRUE`;

const coverageRatio = (row) =>
  Number(row.targets_count || 0) > 0 ? Number(row.targets_visited || 0) / Number(row.targets_count) : null;

module.exports = { SCHEDULE_COVERAGE_LATERAL, coverageRatio };
