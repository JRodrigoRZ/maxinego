import type { SupabaseClient } from '@supabase/supabase-js';
import type { Store, StoreUser, SuperAdminUserRecord } from '../types.js';
import { readPages } from '../lib/readPages.js';
import { matchesRole, summarizeUsers } from '../lib/userDirectory.js';

type StoreRef = Pick<Store, 'id' | 'name' | 'slug'>;
type Membership = Pick<StoreUser, 'id' | 'user_id' | 'tenant_id' | 'role' | 'is_active' | 'full_name'>;

async function readAccounts(client: SupabaseClient) {
  const accounts = new Map<string, SuperAdminUserRecord>();
  const perPage = 100;
  let expected: number | undefined;
  for (let page = 1; ; page++) {
    const { data, error } = await client.auth.admin.listUsers({ page, perPage });
    if (error || !('total' in data) || !Array.isArray(data.users)) throw new Error('Error de lectura de cuentas.');
    // El SDK puede omitir el total cuando no hay cabeceras de paginación.
    if (data.total > 0) {
      if (expected !== undefined && data.total !== expected) throw new Error('El directorio cambió.');
      expected = data.total;
    }
    for (const account of data.users) {
      if (!account.id || accounts.has(account.id)) throw new Error('Página de cuentas inconsistente.');
      const name = account.user_metadata?.full_name;
      accounts.set(account.id, {
        id: account.id,
        fullName: typeof name === 'string' ? name.trim() || null : null,
        email: account.email || null,
        createdAt: account.created_at,
        lastSignIn: account.last_sign_in_at || null,
        memberships: [],
      });
    }
    if (expected !== undefined) {
      if (accounts.size === expected) break;
      if (accounts.size > expected || !data.users.length) throw new Error('Faltan cuentas.');
    } else if (!data.nextPage && data.users.length < perPage) {
      break;
    } else if (!data.users.length) {
      throw new Error('Página de cuentas vacía.');
    }
  }
  return accounts;
}

// Solo servidor. El llamante ya validó la sesión y la identidad global configurada.
export async function readUserDirectory(client: SupabaseClient, userId: string, detail: boolean) {
  const { data, error } = await client.from('store_users').select('id')
    .eq('user_id', userId).eq('role', 'superadmin').eq('is_active', true).limit(1);
  if (error) throw new Error('No se pudo comprobar el rol global.');
  if (!data?.length) return null;

  const stores = new Map<string, StoreRef>();
  const links: Membership[] = [];
  const [accounts] = await Promise.all([
    readAccounts(client),
    readPages<StoreRef>((from, to) => client.from('stores')
      .select('id,name,slug', { count: 'exact' }).order('id').range(from, to),
      store => stores.set(store.id, store)),
    readPages<Membership>((from, to) => client.from('store_users')
      .select('id,user_id,tenant_id,role,is_active,full_name', { count: 'exact' })
      .order('id').range(from, to), row => links.push(row)),
  ]);

  for (const link of links) {
    const account = accounts.get(link.user_id);
    const store = stores.get(link.tenant_id);
    if (!account || (!store && (link.tenant_id || link.role !== 'superadmin')) ||
        !['admin', 'staff', 'superadmin'].includes(link.role) || typeof link.is_active !== 'boolean') {
      throw new Error('Vínculo de cuenta inconsistente.');
    }
    account.fullName ||= link.full_name?.trim() || null;
    account.memberships.push({
      role: link.role, active: link.is_active, tenantId: link.tenant_id,
      storeName: store?.name ?? null, storeSlug: store?.slug ?? null,
    });
  }
  const caller = accounts.get(userId);
  if (!caller || !matchesRole(caller, 'superadmin')) return null;

  const users = Array.from(accounts.values());
  const summary = summarizeUsers(users, stores.size);
  if (!detail) return { summary };
  users.sort((a, b) => (a.fullName || a.email || a.id).localeCompare(b.fullName || b.email || b.id, 'es'));
  return { summary, users };
}
