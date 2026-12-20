// Horario laboral de TI para el SLA de tickets: lunes a viernes 09:00-18:00 (America/Guayaquil, UTC-5 fijo,
// Ecuador no tiene horario de verano), sin feriados de config/holidays.ec.json. Fuera de ese horario el plazo no corre.
const { getHolidaysForYear } = require("../security/security.holidays.ec");

const START_HOUR = 9;
const END_HOUR = 18;
const HOURS_PER_DAY = END_HOUR - START_HOUR;
const OFFSET_MS = -5 * 3600 * 1000;
const DAY_MS = 86400000;
const BUSINESS_HOURS_LABEL = "lunes a viernes de 09:00 a 18:00, excepto feriados";

// "Reloj local": un Date cuyos campos UTC son la hora de Guayaquil.
const toLocal = (date) => new Date(new Date(date).getTime() + OFFSET_MS);
const fromLocal = (local) => new Date(local.getTime() - OFFSET_MS);

function isBusinessDay(local) {
  const dow = local.getUTCDay();
  if (dow === 0 || dow === 6) return false;
  const key = local.toISOString().slice(0, 10);
  return !getHolidaysForYear(local.getUTCFullYear()).includes(key);
}

const dayAt = (local, hour) =>
  new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), hour));

// Suma horas laborables a una fecha. Si empieza fuera de horario, cuenta desde la siguiente apertura.
function addBusinessHours(start, hours) {
  let remaining = Math.round(Number(hours) * 60) * 60000;
  let cur = toLocal(start);
  for (let guard = 0; guard < 3660; guard += 1) {
    const open = dayAt(cur, START_HOUR);
    const close = dayAt(cur, END_HOUR);
    if (!isBusinessDay(cur) || cur >= close) {
      cur = dayAt(new Date(cur.getTime() + DAY_MS), START_HOUR);
      continue;
    }
    if (cur < open) cur = open;
    const available = close - cur;
    if (remaining <= available) return fromLocal(new Date(cur.getTime() + remaining));
    remaining -= available;
    cur = dayAt(new Date(cur.getTime() + DAY_MS), START_HOUR);
  }
  throw new Error("addBusinessHours: plazo fuera de rango");
}

// Horas laborables entre dos fechas (negativo si to < from).
function businessHoursBetween(from, to) {
  const a = new Date(from);
  const b = new Date(to);
  if (b < a) return -businessHoursBetween(b, a);
  const la = toLocal(a);
  const lb = toLocal(b);
  let total = 0;
  for (let day = dayAt(la, 0); day <= lb; day = new Date(day.getTime() + DAY_MS)) {
    if (!isBusinessDay(day)) continue;
    const s = Math.max(dayAt(day, START_HOUR).getTime(), la.getTime());
    const e = Math.min(dayAt(day, END_HOUR).getTime(), lb.getTime());
    if (e > s) total += e - s;
  }
  return total / 3600000;
}

module.exports = {
  START_HOUR,
  END_HOUR,
  HOURS_PER_DAY,
  BUSINESS_HOURS_LABEL,
  addBusinessHours,
  businessHoursBetween,
};
