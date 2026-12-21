import { readPages } from './readPages';
import { supabase } from './supabase';
import { bookingClock, validBookingDate } from './bookingTime';
import type { PlanBillingCycle, PlanId } from '../types';

export interface SubscriptionPayment {
  id: string;
  tenant_id: string;
  plan_id: PlanId;
  cycle: PlanBillingCycle;
  amount: number;
  paid_on: string;
  reference: string;
  status: 'pending' | 'verified' | 'rejected';
  reported_at: string;
  reviewed_at: string | null;
  period_started_on: string | null;
  renewal_on: string | null;
  rejection_reason: string | null;
}

export interface PaymentInput {
  amount: string;
  paidOn: string;
  reference: string;
  cycle: PlanBillingCycle;
}

export type Review = { status: 'verified'; bankConfirmed: boolean } | { status: 'rejected'; reason: string };

const fields = 'id,tenant_id,plan_id,cycle,amount,paid_on,reference,status,reported_at,reviewed_at,period_started_on,renewal_on,rejection_reason';
const table = 'subscription_payments';
const uncertain = 'No se pudo confirmar la operación. Actualiza el historial antes de volver a intentarlo.';

// Solo para anticipar el resultado antes de confirmar. La fecha persistida viene de Supabase.
export function renewalPreview(startOn: string, cycle: PlanBillingCycle) {
  const months = { mensual: 1, semestral: 6, anual: 12 }[cycle];
  if (!validBookingDate(startOn) || !months) throw new Error('Fecha o ciclo no válido.');
  const [year, month, day] = startOn.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month + months, 0));
  lastDay.setUTCDate(Math.min(day, lastDay.getUTCDate()));
  return lastDay.toISOString().slice(0, 10);
}

// La fecha la asigna Supabase en la misma transacción que verifica el abono.
// El orden de llegada de los reportes puede diferir del orden de verificación.
type RenewalRow = Pick<SubscriptionPayment, 'id' | 'tenant_id' | 'status' | 'reviewed_at' | 'renewal_on'>;

export function renewalByStore<T extends RenewalRow>(rows: T[]) {
  const latest = new Map<string, T & { renewal_on: string; reviewed_at: string }>();
  for (const row of rows) {
    if (row.status !== 'verified' || !row.reviewed_at || !validBookingDate(row.renewal_on)) continue;
    const current = latest.get(row.tenant_id);
    // PostgREST devuelve las marcas de la sesión en UTC, con precisión de microsegundos.
    if (!current || row.reviewed_at > current.reviewed_at
      || (row.reviewed_at === current.reviewed_at && row.id > current.id)) {
      latest.set(row.tenant_id, { ...row, renewal_on: row.renewal_on, reviewed_at: row.reviewed_at });
    }
  }
  return latest;
}

export function reportFields(tenantId: string, input: PaymentInput) {
  const amount = input.amount.trim().replace(',', '.');
  const reference = input.reference.trim();
  if (!/^\d{1,10}(?:\.\d{1,2})?$/.test(amount) || Number(amount) <= 0) {
    throw new Error('Indica el importe en Bs con hasta dos decimales.');
  }
  if (!validBookingDate(input.paidOn) || input.paidOn > bookingClock().today) {
    throw new Error('Indica una fecha válida que no sea futura.');
  }
  if (reference.length < 3 || reference.length > 80 || !/[a-z0-9]/i.test(reference) || /[\r\n\t]/.test(reference)) {
    throw new Error('Indica la referencia bancaria de 3 a 80 caracteres.');
  }
  if (!['mensual','semestral','anual'].includes(input.cycle)) throw new Error('Selecciona el ciclo del plan.');
  return { tenant_id: tenantId, amount: Number(amount), paid_on: input.paidOn, reference, cycle: input.cycle };
}

function checkRenewal(row: RenewalRow) {
  if (!row.tenant_id || (row.status === 'verified' &&
    (!row.reviewed_at || !Number.isFinite(Date.parse(row.reviewed_at)) || !validBookingDate(row.renewal_on)))) {
    throw new Error('No se pudo comprobar la renovación.');
  }
}

// El resumen no necesita importes ni referencias bancarias.
export async function listVerifiedRenewals() {
  const rows: RenewalRow[] = [];
  await readPages<RenewalRow>((from, to) => supabase.from(table)
    .select('id,tenant_id,status,reviewed_at,renewal_on', { count: 'exact' })
    .eq('status', 'verified').order('id').range(from, to), row => {
      checkRenewal(row);
      if (row.status !== 'verified') throw new Error('Estado de pago inesperado.');
      rows.push(row);
    });
  return renewalByStore(rows);
}

// Lecturas con la sesión actual. No se copian referencias bancarias al almacenamiento local.
export async function listPayments(tenantId?: string): Promise<SubscriptionPayment[]> {
  const rows: SubscriptionPayment[] = [];
  await readPages<SubscriptionPayment>((from, to) => {
    let query = supabase.from(table).select(fields, { count: 'exact' })
      .order('reported_at', { ascending: false }).order('id', { ascending: false });
    if (tenantId) query = query.eq('tenant_id', tenantId);
    return query.range(from, to);
  }, row => {
    if (tenantId && row.tenant_id !== tenantId) throw new Error('No se pudo consultar el historial de pagos.');
    checkRenewal(row);
    rows.push(row);
  });
  return rows;
}

export async function reportPayment(tenantId: string, input: PaymentInput) {
  const payload = reportFields(tenantId, input);
  const { data, error } = await supabase.from(table).insert(payload).select(fields).single();
  if (error?.code === '23505') throw new Error('Esta referencia ya está pendiente o verificada. Revisa el historial.');
  if (error || !data || !data.id || data.tenant_id !== tenantId || data.status !== 'pending'
    || data.paid_on !== payload.paid_on || data.reference !== payload.reference
    || data.amount !== payload.amount || data.cycle !== payload.cycle
    || data.period_started_on !== null || data.renewal_on !== null) throw new Error(uncertain);
  return data as SubscriptionPayment;
}

export async function reviewPayment(payment: SubscriptionPayment, decision: Review) {
  if (payment.status !== 'pending') throw new Error('El reporte ya fue revisado.');
  const verified = decision.status === 'verified';
  const reason = decision.status === 'rejected' ? decision.reason.trim() : null;
  if (decision.status === 'verified' && !decision.bankConfirmed) throw new Error('Primero comprueba el abono en el banco.');
  if (!verified && (!reason || reason.length < 3 || reason.length > 300)) throw new Error('Indica el motivo del rechazo.');
  const { data, error } = await supabase.from(table)
    .update({ status: decision.status, bank_confirmed: verified, rejection_reason: reason })
    .eq('tenant_id', payment.tenant_id).eq('id', payment.id).eq('status', 'pending')
    .select(fields).single();
  if (error?.code === '23505') throw new Error('La referencia ya se verificó. Revisa el movimiento antes de continuar.');
  if (error?.code === 'PGRST116') throw new Error('El reporte dejó de estar pendiente o no tienes acceso. Actualiza la lista.');
  if (error || !data || data.id !== payment.id || data.tenant_id !== payment.tenant_id
    || data.status !== decision.status || data.paid_on !== payment.paid_on || data.cycle !== payment.cycle
    || !data.reviewed_at || !Number.isFinite(Date.parse(data.reviewed_at))
    || data.rejection_reason !== reason) throw new Error(uncertain);
  if (verified) {
    const confirmedOn = bookingClock(Date.parse(data.reviewed_at)).today;
    if (data.period_started_on !== confirmedOn
      || data.renewal_on !== renewalPreview(confirmedOn, payment.cycle)) throw new Error(uncertain);
  } else if (data.period_started_on !== null || data.renewal_on !== null) {
    throw new Error(uncertain);
  }
  return data as SubscriptionPayment;
}
