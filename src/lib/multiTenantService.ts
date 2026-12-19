/**
 * CentralBo — Servicio de Resolución Multi-Tenant
 *
 * Módulo 2: Autenticación y Router Multi-Tenant
 * 
 * Reglas de Seguridad & Aislamiento:
 * 1. Resuelve comercios públicos mediante su slug sin requerir credenciales.
 * 2. Solo los vínculos activos de Supabase permiten seleccionar un comercio.
 * 3. Utiliza la seguridad de Supabase y políticas RLS como autoridad principal.
 */

import { supabase } from './supabase';
import type { Store, StoreAccess, AuthenticatedUser } from '../types';
import { getSuperAdminStores } from './superadminService';

/**
 * Resuelve un comercio público a partir de su slug único
 * Consulta directamente Supabase respetando RLS y devuelve null si no existe.
 */
export async function resolveStoreBySlug(slug: string): Promise<Store | null> {
  const normalizedSlug = slug.trim().toLowerCase();

  try {
    const { data, error } = await supabase
      .from('stores')
      .select('id, name, slug, store_type, status, plan_id, logo_url, created_at, updated_at')
      .eq('slug', normalizedSlug)
      .in('status', ['activo', 'prueba'])
      .maybeSingle();

    if (!error && data) {
      return data as Store;
    }
  } catch (err) {
    console.warn('[CentralBo] Consulta remota de slug:', err);
  }

  // Respaldo de tiendas de SuperAdmin en caso de sincronización local o desconexión
  try {
    const local = getSuperAdminStores().find(
      (s) =>
        (s.slug || '').toLowerCase() === normalizedSlug &&
        (s.status === 'activo' || s.status === 'prueba')
    );
    if (local) {
      return {
        id: local.id,
        name: local.name,
        plan_id: local.plan_id === undefined ? local.subscription?.planId : local.plan_id,
        slug: local.slug,
        store_type: local.store_type,
        status: local.status,
        logo_url: local.logo_url,
        created_at: local.created_at,
        updated_at: local.updated_at,
      };
    }
  } catch (e) {
    // ignore
  }

  return null;
}

/**
 * Resuelve un comercio por su UUID tenant_id
 * Consulta directamente Supabase y devuelve null si no existe.
 */
export async function resolveStoreById(tenantId: string): Promise<Store | null> {
  try {
    const { data, error } = await supabase
      .from('stores')
      .select('id, name, slug, store_type, status, plan_id, logo_url, created_at, updated_at')
      .eq('id', tenantId)
      .maybeSingle();

    if (!error && data) {
      return data as Store;
    }
  } catch (err) {
    console.warn('[CentralBo] Consulta remota de tenant por ID:', err);
  }

  // Respaldo de tiendas de SuperAdmin en caso de sincronización local
  try {
    const local = getSuperAdminStores().find((s) => s.id === tenantId);
    if (local) {
      return {
        id: local.id,
        name: local.name,
        plan_id: local.plan_id === undefined ? local.subscription?.planId : local.plan_id,
        slug: local.slug,
        store_type: local.store_type,
        status: local.status,
        logo_url: local.logo_url,
        created_at: local.created_at,
        updated_at: local.updated_at,
      };
    }
  } catch (e) {
    // ignore
  }

  return null;
}

/**
 * Obtiene la lista de comercios públicos activos desde Supabase.
 * Si no existen comercios en la base de datos, devuelve un arreglo vacío [].
 */
export async function getPublicStores(): Promise<Store[]> {
  try {
    const { data, error } = await supabase
      .from('stores')
      .select('id, name, slug, store_type, status, plan_id, logo_url, created_at, updated_at')
      .in('status', ['activo', 'prueba'])
      .order('name');

    if (!error && data) {
      return data as Store[];
    }
  } catch (err) {
    console.warn('[CentralBo] Consulta remota de comercios públicos:', err);
  }

  return [];
}

/** La ruta solo puede seleccionar un vínculo que Supabase ya autorizó. */
export function storeAccess(user: AuthenticatedUser | null, tenantId: string) {
  if (user?.profile !== 'store_admin') return undefined;
  return user.memberships?.find(link => link.tenantId === tenantId);
}

export function selectStore(user: AuthenticatedUser, tenantId: string): AuthenticatedUser | null {
  const link = storeAccess(user, tenantId);
  if (!link) return null;
  return { ...user, tenantId, store: link.store, fullName: link.fullName, storeRole: link.role };
}

/**
 * Si hay varias tiendas, esperar a que se elija una antes de asignar el rol.
 */
export async function resolveUserProfile(
  userId: string,
  userEmail: string
): Promise<AuthenticatedUser> {
  try {
    const columns = 'user_id,tenant_id,role,is_active,full_name';
    const query = (fields: string) => supabase.from('store_users')
      .select(fields).eq('user_id', userId).eq('is_active', true);
    const joined = await query(columns + ',stores(id,name,slug,store_type,status,plan_id,logo_url,created_at,updated_at)');
    const result = joined.error ? await query(columns) : joined;
    if (result.error) throw result.error;
    const rows = (result.data ?? []) as unknown as Array<{
      user_id: string; tenant_id: string; is_active: boolean; role: string;
      full_name: string | null; stores?: Store | null;
    }>;
    const active = rows.filter(row => row.user_id === userId && row.is_active === true);
    const global = active.find(row => row.role === 'superadmin');
    if (global) {
      return {
        id: userId, email: userEmail, fullName: global.full_name || 'SuperAdmin MAXINEGO',
        profile: 'superadmin', tenantId: null, store: null, storeRole: 'superadmin',
      };
    }

    const memberships: StoreAccess[] = [];
    for (const row of active) {
      if (!row.tenant_id || (row.role !== 'admin' && row.role !== 'staff')) continue;
      if (row.stores && row.stores.id !== row.tenant_id) continue;
      memberships.push({
        tenantId: row.tenant_id, role: row.role, fullName: row.full_name || userEmail.split('@')[0],
        store: row.stores ?? null,
      });
    }
    memberships.sort((a, b) => (a.store?.name || a.tenantId).localeCompare(b.store?.name || b.tenantId, 'es')
      || a.tenantId.localeCompare(b.tenantId));
    if (memberships.length) {
      const user: AuthenticatedUser = {
        id: userId, email: userEmail, fullName: userEmail.split('@')[0], profile: 'store_admin',
        tenantId: null, store: null, storeRole: null, memberships,
      };
      return memberships.length === 1 ? selectStore(user, memberships[0].tenantId)! : user;
    }
  } catch (err) {
    console.warn('[CentralBo] Error al resolver perfil desde Supabase:', err);
  }

  // =========================================================================
  // FALLBACK SEGURO ESTRICTO (Etapa 11B)
  // =========================================================================
  // Si no existe un registro administrativo activo en Supabase (store_users con is_active=true),
  // el usuario se resuelve estrictamente como cliente público (public_client) sin privilegios
  // administrativos, sin tenantId y sin storeRole.
  // Las invitaciones locales o datos en localStorage NO pueden otorgar ni reconstruir un perfil store_admin.
  return {
    id: userId,
    email: userEmail,
    fullName: userEmail ? userEmail.split('@')[0] : 'Cliente',
    profile: 'public_client',
    tenantId: null,
    store: null,
    storeRole: null,
  };
}
