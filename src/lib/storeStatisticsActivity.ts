import type { OrderStatus, StoreStatistics } from '../types';
import { readPages } from './readPages';
import { supabase } from './supabase';
import { orderGroupIncludes } from './adminMobileLists';

export type OrderBreakdown = { attention: number; progress: number; completed: number; cancelled: number };
export type AppointmentBreakdown = { pending: number; confirmed: number; rejected: number };
type StatusRow = { id: string; tenant_id: string; status: string };
const orderStatuses: ReadonlySet<string> = new Set<OrderStatus>([
  'pendiente', 'recibido', 'pagado', 'en_preparacion', 'despachado', 'completado', 'cancelado',
]);

// Una segunda consulta únicamente de id/tenant/status evita cargar contactos, notas
// o importes de cada cliente. No se usa caché y se comprueba el total contra el RPC.
async function readStatuses(tenantId: string, table: 'orders' | 'appointments',
  signal: AbortSignal, consume: (status: string) => void) {
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(tenantId)) throw new Error('Comercio no válido.');
  await readPages<StatusRow>((from, to) => {
    signal.throwIfAborted();
    return supabase.from(table).select('id,tenant_id,status', { count: 'exact' })
      .eq('tenant_id', tenantId).order('id').range(from, to).abortSignal(signal);
  }, row => {
    if (row.tenant_id !== tenantId) throw new Error('Registro de otro comercio.');
    consume(row.status);
  });
  signal.throwIfAborted();
}

export async function getOrderBreakdown(tenantId: string, stats: Pick<StoreStatistics, 'totalOrders' | 'completedOrders'>, signal: AbortSignal): Promise<OrderBreakdown> {
  const counts: OrderBreakdown = { attention: 0, progress: 0, completed: 0, cancelled: 0 };
  await readStatuses(tenantId, 'orders', signal, status => {
    if (!orderStatuses.has(status)) throw new Error('Estado del pedido no reconocido.');
    if (orderGroupIncludes('attention', status as OrderStatus)) counts.attention++;
    else if (orderGroupIncludes('progress', status as OrderStatus)) counts.progress++;
    else if (status === 'completado') counts.completed++;
    else if (status === 'cancelado') counts.cancelled++;
  });
  if (Object.values(counts).reduce((a, b) => a + b, 0) !== stats.totalOrders || counts.completed !== stats.completedOrders)
    throw new Error('El historial cambió durante la consulta.');
  return counts;
}

export async function getAppointmentBreakdown(tenantId: string, stats: Pick<StoreStatistics, 'appointments'>, signal: AbortSignal): Promise<AppointmentBreakdown> {
  const counts: AppointmentBreakdown = { pending: 0, confirmed: 0, rejected: 0 };
  await readStatuses(tenantId, 'appointments', signal, status => {
    if (status === 'pending' || status === 'pendiente') counts.pending++;
    else if (status === 'confirmed' || status === 'confirmada') counts.confirmed++;
    else if (status === 'rejected' || status === 'rechazada') counts.rejected++;
    else throw new Error('Estado de cita no reconocido.');
  });
  if (counts.pending + counts.confirmed + counts.rejected !== stats.appointments)
    throw new Error('El historial de citas cambió durante la consulta.');
  return counts;
}
