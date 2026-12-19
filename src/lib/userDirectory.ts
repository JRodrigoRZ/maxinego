import type { StoreUserRole, SuperAdminUserRecord } from '../types';

export const roleNames = {
  superadmin: 'Superadministración',
  admin: 'Administración de comercio',
  staff: 'Personal',
  public_client: 'Cliente público',
};

export type UserFilter = 'all' | StoreUserRole | 'public_client' | 'inactiveOnly' | 'unlinked';

// Igual que resolveUserProfile, el perfil público corresponde a una cuenta
// sin ningún rol administrativo activo. No acredita una compra.
export function matchesRole(user: SuperAdminUserRecord, filter: UserFilter) {
  const links = user.memberships;
  switch (filter) {
    case 'all': return true;
    case 'public_client': return !links.some(link => link.active);
    case 'inactiveOnly': return links.length > 0 && !links.some(link => link.active);
    case 'unlinked': return links.length === 0;
    default: return links.some(link => link.active && link.role === filter);
  }
}

export function matchesUser(user: SuperAdminUserRecord, filter: UserFilter, search: string) {
  if (!matchesRole(user, filter)) return false;
  const query = search.trim().toLowerCase();
  const includes = (value: string | null) => value?.toLowerCase().includes(query);
  return !query || includes(user.fullName) || includes(user.email) || includes(user.id)
    || user.memberships.some(link => includes(link.storeName) || includes(link.storeSlug) || includes(link.tenantId));
}

export function summarizeUsers(users: SuperAdminUserRecord[], storeCount: number) {
  const count = (filter: UserFilter) => users.filter(user => matchesRole(user, filter)).length;
  const managed = new Set<string>();
  for (const user of users) {
    for (const link of user.memberships) {
      if (link.active && link.role === 'admin' && link.tenantId) managed.add(link.tenantId);
    }
  }
  const publicClients = count('public_client');
  return {
    all: users.length,
    withActiveRole: users.length - publicClients,
    superadmin: count('superadmin'),
    admin: count('admin'),
    staff: count('staff'),
    public_client: publicClients,
    unlinked: count('unlinked'),
    inactiveOnly: count('inactiveOnly'),
    storesWithAdmin: managed.size,
    storesWithoutAdmin: storeCount - managed.size,
  };
}

export type UserSummary = ReturnType<typeof summarizeUsers>;
