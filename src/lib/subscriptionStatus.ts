import type { StoreStatus, SubscriptionStatus } from '../types';
import { validBookingDate } from './bookingTime';

const statusByStore: Record<StoreStatus, SubscriptionStatus> = {
  activo: 'activa', prueba: 'prueba', suspendido: 'suspendida', inactivo: 'inactiva',
};

export function subscriptionStatus(status: StoreStatus): SubscriptionStatus {
  return statusByStore[status];
}

export const subscriptionLabels: Record<SubscriptionStatus, string> = {
  activa: 'Activa', prueba: 'En prueba', suspendida: 'Suspendida', inactiva: 'Inactiva',
};

export const paymentLabels = {
  vigente: 'Pago vigente',
  vencido: 'Periodo vencido',
  sin_pago: 'Sin pago verificado',
};

export type PaymentTerm = keyof typeof paymentLabels;

// La fecha de renovación es inclusiva en el calendario de Bolivia.
// La ausencia de un abono nunca decide si el comercio puede operar.
export function paymentTerm(renewal: string | undefined, today: string): PaymentTerm {
  if (renewal === undefined) return 'sin_pago';
  if (!validBookingDate(renewal)) throw new Error('Fecha de renovación inválida.');
  return renewal < today ? 'vencido' : 'vigente';
}

export function countPaymentTerms(
  stores: readonly { id: string }[],
  renewals: ReadonlyMap<string, { renewal_on: string }>,
  today: string,
) {
  const counts: Record<PaymentTerm, number> = { vigente: 0, vencido: 0, sin_pago: 0 };
  for (const store of stores) counts[paymentTerm(renewals.get(store.id)?.renewal_on, today)]++;
  return counts;
}
