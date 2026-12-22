import type { StoreShippingSettings } from '../types';
import { bookingClock, validBookingDate } from './bookingTime.js';
import { orderWindow, validDeliverySlot } from './checkoutOptions.js';

export const shippingDays = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

type Hours = { start: number; end: number };
type Schedule = Parameters<typeof orderWindow>[0];

function minutes(time: string) {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

// Acepta el formato del panel, incluso con pausa de mediodía.
// Una franja que cruza una pausa no se puede ofrecer completa.
export function shippingHours(value: string): Hours[] {
  if (!value || typeof value !== 'string' || value.length > 300) return [];
  const intervals: Hours[] = [];
  for (const part of value.trim().split(/\s*(?:[,;/]|\by\b)\s*/i)) {
    const match = /^([01]?\d:[0-5]\d|2[0-3]:[0-5]\d)\s*(?:a|hasta|[-–—])\s*([01]?\d:[0-5]\d|2[0-3]:[0-5]\d|24:00)$/i.exec(part);
    if (!match) return [];
    const start = minutes(match[1]);
    const end = minutes(match[2]);
    if (end <= start) return [];
    intervals.push({ start, end });
  }
  return intervals.sort((a, b) => a.start - b.start);
}

function shipsOn(settings: StoreShippingSettings, date: string) {
  if (!validBookingDate(date)) return false;
  const weekday = new Date(date + 'T00:00:00Z').getUTCDay();
  return settings.availableDays.includes(shippingDays[(weekday + 6) % 7]);
}

export function coversDeliverySlot(settings: StoreShippingSettings, date: string, slot: string) {
  if (!settings.offersShipping || !shipsOn(settings, date) || !validDeliverySlot(slot)) return false;
  const [start, end] = slot.trim().split(/\s*[-–]\s*/).map(minutes);
  return shippingHours(settings.availableHours).some(range => start >= range.start && end <= range.end);
}

// La programación general rige también el retiro. Solo el domicilio añade
// las restricciones de reparto. La lista excluye los días sin franjas completas.
export function shippingWindow(settings: StoreShippingSettings, schedule: Schedule, now = Date.now()) {
  const general = orderWindow(schedule, now);
  if (!general || !settings.offersShipping) return null;
  const byDate = new Map<string, string[]>();
  const date = new Date(general.minDate + 'T00:00:00Z');
  for (let i = 0; i <= 60; i++, date.setUTCDate(date.getUTCDate() + 1)) {
    const day = date.toISOString().slice(0, 10);
    if (day > general.maxDate) break;
    if (!shipsOn(settings, day)) continue;
    const slots = general.slotsFor(day).filter(slot => coversDeliverySlot(settings, day, slot));
    if (slots.length) byDate.set(day, slots);
  }
  const dates = [...byDate.keys()];
  if (!dates.length) return null;
  return { dates, minDate: dates[0], maxDate: dates[dates.length - 1], slotsFor: (day: string) => byDate.get(day) ?? [] };
}

export const DEFAULT_STORE_SHIPPING: StoreShippingSettings = {
  offersShipping: false,
  shippingType: 'fixed',
  fixedCost: 15,
  minOrderAmount: 0,
  minDeliveryAmount: 0,
  maxOrderAmount: 0,
  availableDays: shippingDays.slice(0, 6),
  availableHours: '11:00 a 20:30',
};

function validMoney(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

export function shippingSettingsError(value: unknown): string | null {
  const s = value as Partial<StoreShippingSettings> | null;
  if (!s || typeof s.offersShipping !== 'boolean' || !['fixed', 'free'].includes(s.shippingType ?? '') ||
      !Array.isArray(s.availableDays) || typeof s.availableHours !== 'string') {
    return 'Revisa la configuración de reparto.';
  }
  if (![s.fixedCost, s.minOrderAmount, s.maxOrderAmount, s.minDeliveryAmount ?? 0].every(validMoney)) {
    return 'Los importes de reparto deben ser números positivos o cero.';
  }
  if (s.quoteByWhatsapp!==undefined&&typeof s.quoteByWhatsapp!=='boolean')return 'Revisa la modalidad de cotización.';
  if (s.quoteByWhatsapp&&s.offersShipping)return 'Elige una sola modalidad: envío en carrito o cotización por WhatsApp.';
  if (!s.offersShipping&&!s.quoteByWhatsapp) return null;
  if (s.maxOrderAmount && s.maxOrderAmount < (s.minDeliveryAmount ?? 0)) {
    return 'El máximo de reparto no puede ser inferior al pedido mínimo.';
  }
  if (!s.availableDays.length || !s.availableDays.every(day => shippingDays.includes(day))) {
    return 'Selecciona al menos un día válido de reparto.';
  }
  if (!shippingHours(s.availableHours).length) {
    return 'Indica un horario válido, por ejemplo 11:30 a 15:00 y 18:30 a 22:00.';
  }
  return null;
}

// No se escribe al leer. minOrderAmount conserva el umbral de gratuidad
// histórico y minDeliveryAmount es el mínimo independiente para despachar.
export function readShipping(value: unknown): StoreShippingSettings {
  if (shippingSettingsError(value)) return structuredClone(DEFAULT_STORE_SHIPPING);
  const saved = value as StoreShippingSettings;
  return { ...saved, minDeliveryAmount: saved.minDeliveryAmount ?? 0 };
}

export function whatsappDeliverySettings(value:unknown) {
  if(shippingSettingsError(value))return null;
  const s=value as StoreShippingSettings;
  return s.quoteByWhatsapp===true&&!s.offersShipping?s:null;
}

export function deliveryQuote(settings: StoreShippingSettings, subtotal: number, now = Date.now()) {
  const { today, time } = bookingClock(now);
  const current = minutes(time);
  const open = settings.offersShipping && shipsOn(settings, today) &&
    shippingHours(settings.availableHours).some(h => h.start <= current && current < h.end);
  const minimum = settings.minDeliveryAmount ?? 0;
  const maximum = settings.maxOrderAmount;
  const error = !settings.offersShipping ? (settings.quoteByWhatsapp?'El envío se cotiza por WhatsApp; no se calcula dentro del carrito.':'Este comercio solo ofrece retiro en tienda.')
    : subtotal < minimum ? `El pedido mínimo a domicilio es de Bs ${minimum.toFixed(2)}.`
    : maximum > 0 && subtotal > maximum ? `El pedido máximo a domicilio es de Bs ${maximum.toFixed(2)}.`
    : null;
  const free = settings.shippingType === 'free' ||
    (settings.minOrderAmount > 0 && subtotal >= settings.minOrderAmount);
  const cost = settings.offersShipping && !free ? Number(settings.fixedCost.toFixed(2)) : 0;
  return { cost, open, error };
}

// checkoutError ya comprueba la programación general, la anticipación y el plazo.
// La franja completa también debe caber en el horario de reparto.
export function shippingError(
  settings: StoreShippingSettings,
  subtotal: number,
  order: { deliveryMethod: 'delivery' | 'pickup'; isScheduled: boolean; scheduledDate?: string; scheduledSlot?: string },
  now = Date.now()
) {
  if (order.deliveryMethod === 'pickup') return null;
  const quote = deliveryQuote(settings, subtotal, now);
  if (quote.error) return quote.error;
  if (order.isScheduled) {
    return coversDeliverySlot(settings, order.scheduledDate ?? '', order.scheduledSlot ?? '')
      ? null : 'El día o la franja no están dentro del horario de reparto. Elige otro turno o retira en tienda.';
  }
  return quote.open ? null : 'Fuera del horario de reparto. Programa una entrega disponible o elige retiro en tienda.';
}
