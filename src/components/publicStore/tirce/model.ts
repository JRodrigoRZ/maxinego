import { whatsappNumber } from '../../../lib/orderContact';
import type { Product, ProfessionalItem, Store } from '../../../types';

const TIRCE_TENANT_ID = '9e371582-a1a4-4bcf-bc8a-f389906c51a8';
const INITIAL_SERVICE = '3abf3137-0d4e-4102-bbad-5f7c7c310d70';
const BOLIVIAN_PRICE = new Intl.NumberFormat('es-BO', { maximumFractionDigits: 2 });

export function isTirceStorefront(store: Pick<Store, 'id' | 'slug' | 'store_type'>, disabled = false) {
  return !disabled && store.id === TIRCE_TENANT_ID && store.slug === 'tirce' && (store.store_type === 'servicios' || store.store_type === 'salud');
}

export function listTirceServices(tenantId: string, products: Product[]) {
  return products
    .filter((p) => p.tenant_id === tenantId && p.status === 'activo' && p.attributes?.is_service !== false)
    .sort((a, b) => Number(b.id === INITIAL_SERVICE) - Number(a.id === INITIAL_SERVICE));
}

export function isTirceServiceBookable(service: Product, professionals: ProfessionalItem[]) {
  return service.is_available && professionals.some(
    (p) => p.tenant_id === service.tenant_id && p.isActive && p.serviceIds?.includes(service.id)
  );
}

export function tircePrice(value: number) {
  return Number.isFinite(value) ? 'Bs ' + BOLIVIAN_PRICE.format(value) : null;
}

const DAY_NAMES = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const DAYS = [1, 2, 3, 4, 5, 6, 0];

export function tirceHours(schedule: ProfessionalItem['schedule']) {
  const groups: { days: number[]; start: string; end: string }[] = [];
  for (const [index, day] of DAYS.entries()) {
    const item = schedule?.find((entry) => entry.dayOfWeek === day);
    if (!item?.isOpen || !/^\d{2}:\d{2}$/.test(item.startTime) || !/^\d{2}:\d{2}$/.test(item.endTime)) continue;
    const prev = groups.at(-1);
    if (prev && prev.days.at(-1) === index - 1 && prev.start === item.startTime && prev.end === item.endTime) {
      prev.days.push(index);
    } else {
      groups.push({ days: [index], start: item.startTime, end: item.endTime });
    }
  }
  const dayName = (index: number) => DAY_NAMES[DAYS[index]];
  return groups.map(({ days, start, end }) => {
    const label = days.length === 1 ? dayName(days[0]) : dayName(days[0]) + ' a ' + dayName(days[days.length - 1]);
    return label + ' · ' + start + ' a ' + end;
  });
}

// Tirce's seed profile contains an example phone. Don't send visitors there.
// Conservar + o 00 hasta que cada vista cree su enlace.
export function tirceContactSource(...numbers: (string | null | undefined)[]) {
  for (const number of numbers) {
    if (!number) continue;
    const digits = whatsappNumber(number);
    if (!digits || digits === '59170000000') continue;
    if (!digits.startsWith('591') || /^591[67]\d{7}$/.test(digits)) return number.trim();
  }
  return '';
}

export function tirceContact(...numbers: (string | null | undefined)[]) {
  return whatsappNumber(tirceContactSource(...numbers));
}
