import { bookingClock } from './bookingTime.js';

// Las fechas de Supabase son días civiles YYYY-MM-DD. Ambos límites son inclusivos.
export function promotionDay(now = Date.now()) {
  return bookingClock(now).today;
}

export function promotionPeriod(start?: string | null, end?: string | null, today = promotionDay()) {
  if (start && today < start) return 'upcoming';
  if (end && today > end) return 'expired';
  return 'current';
}

export function defaultPromotionDates(now = Date.now()) {
  const startDate = promotionDay(now);
  const last = new Date(startDate + 'T00:00:00Z');
  last.setUTCDate(last.getUTCDate() + 30);
  return { startDate, endDate: last.toISOString().slice(0, 10) };
}
