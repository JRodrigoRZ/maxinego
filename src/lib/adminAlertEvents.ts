import { supabase } from './supabase';

export type AlertKind = 'order' | 'appointment';
type AlertEvent = { id: string; kind: AlertKind; createdAt: number };
export const ALERT_CHECK_MS = 15_000;
const MAX_AGE_MS = 120_000;

export type AlertDelivery = ReturnType<typeof createAlertDelivery>;
export function createAlertDelivery() {
  const delivered = new Map<string, number>();
  return (events: readonly AlertEvent[], startedAt: number, now: number): AlertKind[] => {
    const cutoff = Math.max(startedAt, now - MAX_AGE_MS);
    for (const [key, at] of delivered) if (at < cutoff) delivered.delete(key);
    const kinds = new Set<AlertKind>();
    for (const event of events) {
      const key = event.kind + ':' + event.id;
      if (event.createdAt < cutoff || event.createdAt > now || delivered.has(key)) continue;
      delivered.set(key, event.createdAt);
      kinds.add(event.kind);
    }
    return [...kinds];
  };
}

export async function readRecentAdminAlerts(tenantId: string, agenda: boolean, startedAt: number, signal: AbortSignal): Promise<AlertEvent[]> {
  const cutoff = new Date(Math.max(startedAt, Date.now() - MAX_AGE_MS)).toISOString();
  const read = async (table: 'orders' | 'appointments', kind: AlertKind) => {
    const response = await supabase.from(table)
      .select('id,tenant_id,created_at', { count: 'exact' }).eq('tenant_id', tenantId)
      .gte('created_at', cutoff).order('created_at', { ascending: false }).order('id').limit(200).abortSignal(signal);
    if (response.error || !response.data || response.count !== response.data.length) throw new Error('No se pudo comprobar el flujo de avisos.');
    return response.data.map(row => {
      const createdAt = Date.parse(row.created_at);
      if (row.tenant_id !== tenantId || typeof row.id !== 'string' || !row.id || !Number.isFinite(createdAt)) throw new Error('Aviso no válido.');
      return { id: row.id, kind, createdAt };
    });
  };
  const result = await Promise.allSettled([
    read('orders', 'order'),
    ...(agenda ? [read('appointments', 'appointment')] : []),
  ]);
  if (result.some(entry => entry.status === 'rejected')) throw new Error('No se pudo comprobar el flujo de avisos.');
  return result.flatMap(entry => entry.status === 'fulfilled' ? entry.value : []);
}
