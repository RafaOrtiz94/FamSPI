-- SLA de tickets TI en horas LABORABLES (L-V 09:00-18:00, sin feriados: 9 h = 1 dia laborable).
-- Implementacion no tiene SLA (depende de lo que desarrollo pueda solventar; TI puede fijar fecha comprometida).
-- Solo cambia filas que jefe_ti no haya editado (updated_by IS NULL).

DELETE FROM public.support_ticket_sla_policies WHERE ticket_type = 'implementacion';

UPDATE public.support_ticket_sla_policies p
   SET resolution_hours = v.hours, updated_at = NOW()
  FROM (VALUES
    ('fallo', 'critica', 9), ('fallo', 'alta', 18), ('fallo', 'media', 27), ('fallo', 'baja', 45),
    ('problema', 'critica', 27), ('problema', 'alta', 45), ('problema', 'media', 90), ('problema', 'baja', 135),
    ('requerimiento', 'critica', 18), ('requerimiento', 'alta', 36), ('requerimiento', 'media', 63), ('requerimiento', 'baja', 90)
  ) AS v(ticket_type, priority, hours)
 WHERE p.ticket_type = v.ticket_type AND p.priority = v.priority AND p.updated_by IS NULL;
