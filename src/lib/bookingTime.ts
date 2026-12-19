// La agenda usa días civiles de Bolivia, independientemente del dispositivo o servidor.
const formatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/La_Paz', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function bookingClock(now = Date.now()) {
  const parts = Object.fromEntries(formatter.formatToParts(now).map(p => [p.type, p.value]));
  const today = parts.year + '-' + parts.month + '-' + parts.day;
  const next = new Date(today + 'T00:00:00Z');
  next.setUTCDate(next.getUTCDate() + 1);
  return { today, tomorrow: next.toISOString().slice(0, 10), time: parts.hour + ':' + parts.minute };
}

export function validBookingDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(value + 'T00:00:00Z');
  return Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === value;
}

export function validBookingTime(value: unknown): value is string {
  return typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

// Las entradas ya están normalizadas como YYYY-MM-DD y HH:mm.
export function isFutureSlot(date: string, time: string, clock = bookingClock()) {
  return date > clock.today || (date === clock.today && time > clock.time);
}

export function bookingDateLabel(date: string, clock = bookingClock()) {
  if (date === clock.today) return 'Hoy (' + date + ')';
  if (date === clock.tomorrow) return 'Mañana (' + date + ')';
  return date;
}
