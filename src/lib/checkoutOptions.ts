import { bookingClock, validBookingDate } from './bookingTime.js';

type Payments = {
  qrSimple?: boolean;
  qrImageUrl?: string | null;
  cashOnDelivery?: boolean;
  bankTransfer?: boolean;
};
type Schedule = {
  enabled: boolean;
  availableSlots: string[];
  minAdvanceHours: number;
  maxAdvanceDays: number;
};

export function checkoutPayments(settings?: Payments | null): string[] {
  const options: string[] = [];
  if (settings?.qrSimple === true && typeof settings.qrImageUrl === 'string' && settings.qrImageUrl.trim()) {
    options.push('qr');
  }
  if (settings?.bankTransfer === true) options.push('transferencia');
  if (settings?.cashOnDelivery === true) options.push('contra_entrega');
  return options.length ? options : ['acordado'];
}

export function validDeliverySlot(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 120) return false;
  const match = /^([01]\d|2[0-3]):([0-5]\d)\s*[-–]\s*([01]\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
  return !!match && match[1] + match[2] < match[3] + match[4];
}

export function orderWindow(settings?: Schedule | null, now = Date.now()) {
  if (settings?.enabled !== true || !Array.isArray(settings.availableSlots)) return null;
  const { minAdvanceHours: hours, maxAdvanceDays: days } = settings;
  if (!Number.isFinite(hours) || hours < 0 || hours > 72 ||
      !Number.isInteger(days) || days < 0 || days > 60) return null;
  // El máximo usa días calendario en Bolivia. La anticipación se cuenta hasta el inicio.
  const today = bookingClock(now).today;
  const last = new Date(today + 'T00:00:00Z');
  last.setUTCDate(last.getUTCDate() + days);
  const maxDate = last.toISOString().slice(0, 10);
  const firstMinute = Math.ceil(Math.max(now + 1, now + hours * 3600000) / 60000);
  const earliest = bookingClock(firstMinute * 60000);
  const slots = [...new Set(settings.availableSlots.filter(validDeliverySlot).map(s => s.trim()))];
  function slotsFor(date: string) {
    if (!validBookingDate(date) || date < earliest.today || date > maxDate) return [];
    return slots.filter(slot => date > earliest.today || slot.slice(0, 5) >= earliest.time);
  }
  const minDate = slotsFor(earliest.today).length ? earliest.today : earliest.tomorrow;
  if (!slots.length || minDate > maxDate) return null;
  return { minDate, maxDate, slotsFor };
}

export function checkoutError(
  order: { paymentMethod: string; isScheduled: boolean; scheduledDate?: string; scheduledSlot?: string },
  payments: Payments | null, schedule: Schedule | null, now = Date.now()
): string | null {
  if (!checkoutPayments(payments).includes(order.paymentMethod)) {
    return 'El comercio no ofrece ese método de pago. Actualiza la tienda y elige una opción disponible.';
  }
  if (!order.isScheduled) return null;
  const window = orderWindow(schedule, now);
  if (!window) return 'El comercio no tiene horarios disponibles. Desactiva la programación para pedir ahora.';
  const { scheduledDate: date, scheduledSlot: slot } = order;
  if (!validBookingDate(date) || !validDeliverySlot(slot) || !window.slotsFor(date).includes(slot.trim())) {
    return 'La fecha o el horario ya no están disponibles. Revisa la anticipación y elige otro turno.';
  }
  return null;
}
