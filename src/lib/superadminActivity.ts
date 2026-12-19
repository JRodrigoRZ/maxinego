import { supabase } from './supabase';
import type { Store } from '../types';

type Page<T> = { data: T[] | null; error: unknown; count: number | null };
type Item = { id: string; tenant_id: string; created_at: string; updated_at: string };
type OrderRow = Item & { status: string; total: number };
type Summary = { count: number; cents: number; latestDate?: string };

// El límite del servidor puede ser menor que el tamaño solicitado. Solo se publica
// el resultado completo, aun cuando un error ocurra después de la primera página.
async function readPages<T extends { id: string }>(
  page: (from: number, to: number) => PromiseLike<Page<T>>,
  consume: (row: T) => void,
) {
  const seen = new Set<string>();
  const pageSize = 500;
  let expected: number | null = null;
  do {
    const { data, count, error } = await page(seen.size, seen.size + pageSize - 1);
    if (error || !Array.isArray(data) || count == null || !Number.isSafeInteger(count) ||
        (expected !== null && expected !== count) || seen.size + data.length > count ||
        (!data.length && seen.size < count)) {
      throw new Error('Consulta incompleta o datos modificados durante la lectura.');
    }
    expected = count;
    for (const row of data) {
      if (!row?.id || seen.has(row.id)) throw new Error('Fila ausente o repetida.');
      seen.add(row.id);
      consume(row);
    }
  } while (seen.size < expected);
}

export async function readStores() {
  const stores: Store[] = [];
  await readPages<Store>((from, to) => supabase.from('stores')
    .select('id,name,slug,store_type,status,plan_id,logo_url,created_at,updated_at', { count: 'exact' })
    .order('created_at', { ascending: false }).order('id').range(from, to),
    store => stores.push(store));
  return stores;
}

function add(summary: Map<string, Summary>, row: Item, cents: number, date: string) {
  const current = summary.get(row.tenant_id) ?? { count: 0, cents: 0 };
  current.count++;
  current.cents += cents;
  if (!Number.isSafeInteger(current.cents)) throw new Error('Importe fuera de rango.');
  if (date && (!current.latestDate || Date.parse(date) > Date.parse(current.latestDate))) {
    current.latestDate = date;
  }
  summary.set(row.tenant_id, current);
}

// null indica que faltan datos. Un mapa vacío indica una consulta correcta sin filas.
export async function readOrders(tenants: Set<string>) {
  const summary = new Map<string, Summary>();
  try {
    await readPages<OrderRow>((from, to) => supabase.from('orders')
      .select('id,tenant_id,total,status,created_at,updated_at', { count: 'exact' })
      .order('id').range(from, to), row => {
        if (!tenants.has(row.tenant_id) || !row.status || !Number.isFinite(row.total) || row.total < 0) {
          throw new Error('Pedido incompleto.');
        }
        const cents = row.status === 'completado' ? Math.round(row.total * 100) : 0;
        add(summary, row, cents, row.created_at || row.updated_at);
      });
    return summary;
  } catch {
    return null;
  }
}

export async function readProducts(tenants: Set<string>) {
  const summary = new Map<string, Summary>();
  try {
    await readPages<Item>((from, to) => supabase.from('products')
      .select('id,tenant_id,created_at,updated_at', { count: 'exact' })
      .order('id').range(from, to), row => {
        if (!tenants.has(row.tenant_id)) throw new Error('Producto sin comercio válido.');
        add(summary, row, 0, row.updated_at || row.created_at);
      });
    return summary;
  } catch {
    return null;
  }
}
