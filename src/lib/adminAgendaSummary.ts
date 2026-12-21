import { supabase } from './supabase';
import { bookingClock, validBookingDate, validBookingTime } from './bookingTime';

export type AdminAgendaSummary = { pending: number; next: { date: string; time: string } | null };

// Inicio solo necesita el recuento y el horario. No lee nombres, contactos ni notas.
export async function fetchAdminAgendaSummary(tenantId: string, signal: AbortSignal): Promise<AdminAgendaSummary> {
  const { today, time } = bookingClock();
  const [pending, next] = await Promise.all([
    supabase.from('appointments')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId).eq('status', 'pending').abortSignal(signal),
    supabase.from('appointments').select('date,start_time')
      .eq('tenant_id', tenantId).eq('status', 'confirmed')
      .or(`date.gt.${today},and(date.eq.${today},start_time.gt.${time})`)
      .order('date').order('start_time').limit(1).abortSignal(signal).maybeSingle(),
  ]);
  if (pending.error || pending.count === null || next.error) throw new Error('No se pudo consultar la agenda.');
  if (!next.data) return { pending: pending.count, next: null };
  const startTime = next.data.start_time?.slice(0, 5);
  if (!validBookingDate(next.data.date) || !validBookingTime(startTime)) throw new Error('Horario no válido.');
  return { pending: pending.count, next: { date: next.data.date, time: startTime } };
}
