import { supabase } from './supabase';

export async function buyerHeaders(buyerId?: string) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (buyerId) {
    const { data, error } = await supabase.auth.getSession();
    if (error || !data.session?.access_token || data.session.user.id !== buyerId) {
      return null;
    }
    headers.Authorization = 'Bearer ' + data.session.access_token;
  }
  return headers;
}

export function appointmentStatus(value: unknown) {
  switch (value) {
    case 'confirmed': case 'confirmada': return 'confirmada';
    case 'rejected': case 'rechazada': return 'rechazada';
    case 'pending': case 'pendiente': return 'pendiente';
    default: return null;
  }
}

export type HistoryTab = 'orders' | 'appointments';
export type BuyerEntry = {
  id: string; tenantId: string; createdAt: string; storeName: string; status: string;
  subtotal?: number; discount?: number; shippingCost?: number; paymentMethod?: string;
  orderNumber?: string; total?: number; deliveryMethod?: string; scheduledDate?: string; scheduledSlot?: string;
  items?: { productName: string; quantity: number; unitPrice: number; size?: string; color?: {name?: string} }[];
  serviceName?: string; professionalName?: string; date?: string; time?: string; durationMinutes?: number; notes?: string;
};

export async function buyerPage(buyerId: string, kind: HistoryTab, tenantId: string | null, last?: BuyerEntry) {
  const { data, error } = await supabase.rpc('buyer_history', {
    p_kind: kind, p_tenant_id: tenantId, p_before: last?.createdAt ?? null, p_before_id: last?.id ?? null,
  });
  if (error || !buyerId || data?.buyerId !== buyerId || data.kind !== kind || !Array.isArray(data.entries) ||
      typeof data.hasMore !== 'boolean' || data.entries.length > 20 || (data.hasMore && data.entries.length !== 20)) {
    throw new Error('No se pudo verificar el historial.');
  }
  const seen = new Set<string>();
  const entries: BuyerEntry[] = data.entries.map((row: any) => {
    if (!row?.id || !row.tenantId || (tenantId && tenantId !== row.tenantId) || seen.has(row.id) ||
        !Number.isFinite(Date.parse(row.createdAt)) || typeof row.storeName !== 'string') {
      throw new Error('Comprobante incorrecto.');
    }
    seen.add(row.id);
    if (kind === 'appointments') {
      const status = appointmentStatus(row.status);
      if (!status || typeof row.serviceName !== 'string' || !row.date || !row.time) throw new Error('Cita incompleta.');
      return { ...row, status };
    }
    if (!row.orderNumber || !Number.isFinite(row.total) || !Array.isArray(row.items) ||
        !row.items.length || row.items.length !== row.itemCount ||
        row.items.some((item: any) => !item?.productName || !Number.isFinite(item.unitPrice) || !(item.quantity > 0)) ||
        !['pendiente','recibido','pagado','en_preparacion','despachado','completado','cancelado'].includes(row.status)) {
      throw new Error('Pedido incompleto.');
    }
    return row;
  });
  return { entries, more: data.hasMore as boolean };
}
