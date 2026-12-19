import React, { useMemo, useState } from 'react';
import { Check, Copy, RefreshCw, Search, Users } from 'lucide-react';
import { matchesRole, matchesUser, roleNames, type UserFilter } from '../../lib/userDirectory';
import type { SuperAdminUserRecord } from '../../types';
import { useUserDirectory } from './useUserDirectory';

const filters: Record<UserFilter, string> = {
  all: 'Todas las cuentas',
  superadmin: roleNames.superadmin,
  admin: 'Administradores',
  staff: roleNames.staff,
  public_client: 'Perfil de cliente público',
  unlinked: 'Sin vínculos',
  inactiveOnly: 'Solo vínculos inactivos',
};

function dateLabel(value: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return 'Sin registro';
  return new Date(value).toLocaleDateString('es-BO', { timeZone: 'America/La_Paz' });
}

function StoreId({ id }: { id: string }) {
  const [message, setMessage] = useState('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(id);
      setMessage('Copiado');
    } catch {
      setMessage('Selecciona el ID para copiarlo');
    }
    setTimeout(() => setMessage(''), 2500);
  }
  return (
    <div className="flex flex-wrap items-center gap-1 text-[11px] text-slate-400">
      <code className="break-all">{id}</code>
      <button type="button" onClick={copy} aria-label={'Copiar ID del comercio ' + id}
        className="rounded p-1 text-indigo-300 hover:bg-slate-800">
        {message === 'Copiado' ? <Check className="size-4" /> : <Copy className="size-4" />}
      </button>
      <span role="status">{message}</span>
    </div>
  );
}

export const AccountRow: React.FC<{ user: SuperAdminUserRecord; current: boolean }> = ({ user, current }) => {
  return (
    <li className="grid gap-4 p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)_9rem] md:items-start">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <strong className="break-words text-sm text-white">{user.fullName || 'Sin nombre'}</strong>
          {current && <span className="rounded-full bg-indigo-500/20 px-2 py-0.5 text-xs text-indigo-200">Tu cuenta</span>}
        </div>
        <p className="break-all text-xs text-slate-300">{user.email || 'Sin correo registrado'}</p>
        <p className="break-all font-mono text-[11px] text-slate-400">ID {user.id}</p>
      </div>
      <div className="min-w-0 space-y-2 text-xs">
        {matchesRole(user, 'public_client') && (
          <p className="font-semibold text-emerald-300">
            Cliente público · {user.memberships.length ? 'Solo vínculos inactivos' : 'Sin vínculos'}
          </p>
        )}
        {user.memberships.map(link => (
          <div key={link.role + '-' + link.tenantId} className="space-y-1 rounded-xl border border-slate-800 bg-slate-950/50 px-3 py-2">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <span className="font-semibold text-slate-200">
                {roleNames[link.role]}{link.role === 'superadmin' && ' global'}
              </span>
              <span className={link.active ? 'text-emerald-300' : 'text-amber-300'}>
                {link.active ? 'Vínculo activo' : 'Vínculo inactivo'}
              </span>
            </div>
            {link.tenantId && (
              <>
                <p className="break-words text-slate-300">
                  {link.storeName || 'Comercio sin nombre'}{link.storeSlug && ' · /' + link.storeSlug}
                </p>
                <StoreId id={link.tenantId} />
              </>
            )}
          </div>
        ))}
      </div>
      <dl className="grid grid-cols-2 gap-2 text-xs text-slate-300 md:grid-cols-1">
        <div><dt className="text-slate-400">Registro</dt><dd>{dateLabel(user.createdAt)}</dd></div>
        <div><dt className="text-slate-400">Último inicio de sesión</dt><dd>{dateLabel(user.lastSignIn)}</dd></div>
      </dl>
    </li>
  );
};

export const SuperAdminUsers: React.FC = () => {
  const { owner, data, loading, retry } = useUserDirectory(true);
  const [filter, setFilter] = useState<UserFilter>('all');
  const [query, setQuery] = useState('');
  const users = useMemo(() => data?.users?.filter(user => matchesUser(user, filter, query)) ?? [], [data, filter, query]);

  if (!owner) return <p role="alert">Acceso restringido a superadministración.</p>;
  if (loading) return <p role="status" className="p-5 text-sm text-slate-300">Consultando el directorio de usuarios…</p>;
  if (!data) return (
    <div role="alert" className="rounded-2xl border border-amber-800 p-5 text-sm text-amber-200">
      No se pudo consultar el directorio completo.{' '}
      <button type="button" onClick={retry} className="underline">Reintentar</button>
    </div>
  );

  const { summary } = data;
  return (
    <section aria-labelledby="directory-heading" className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="directory-heading" className="flex items-center gap-2 text-lg font-bold text-white">
          <Users className="size-5 text-indigo-400" /> Directorio de usuarios
        </h2>
        <button type="button" onClick={retry}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-xs text-indigo-300 hover:bg-slate-800">
          <RefreshCw className="size-4" /> Actualizar
        </button>
      </header>
      <div className="space-y-2 rounded-2xl border border-slate-800 bg-slate-900/80 p-4 text-xs leading-relaxed text-slate-300">
        <p className="text-sm font-semibold text-white">
          {summary.all} cuentas · {summary.withActiveRole} con rol activo
        </p>
        <p>Comercios con administrador activo · {summary.storesWithAdmin} &nbsp; / &nbsp; Sin administrador activo · {summary.storesWithoutAdmin}</p>
        <p>Cada cuenta aparece una sola vez por rol activo, aunque administre varios comercios.
          Los vínculos de administración no acreditan la propiedad del comercio.</p>
        <p>El perfil de cliente público incluye las cuentas sin vínculos y las que solo tienen vínculos inactivos.
          Este perfil no indica si se realizó una compra.</p>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar cuentas por rol o vínculo">
        {(Object.keys(filters) as UserFilter[]).map(key => (
          <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}
            className={'rounded-xl border px-3 py-2 text-xs transition ' + (filter === key
              ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
              : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-600')}>
            {filters[key]} <strong className="ml-1">{summary[key]}</strong>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="relative block w-full sm:max-w-md">
          <Search className="absolute left-3 top-3 size-4 text-slate-400" />
          <input type="search" value={query} onChange={event => setQuery(event.target.value)}
            aria-label="Buscar por nombre, correo, comercio o ID" placeholder="Buscar por nombre, correo, comercio o ID"
            className="w-full rounded-xl border border-slate-700 bg-slate-900 py-2.5 pl-9 pr-3 text-sm text-white placeholder:text-slate-400 focus:border-indigo-400" />
        </label>
        <span role="status" className="text-xs text-slate-300">{users.length} de {summary.all} cuentas</span>
      </div>
      {users.length ? (
        <ul className="divide-y divide-slate-800 rounded-2xl border border-slate-800 bg-slate-900/80">
          {users.map(user => <AccountRow key={user.id} user={user} current={owner === user.id} />)}
        </ul>
      ) : (
        <p className="p-6 text-center text-sm text-slate-400">Ninguna cuenta coincide con los filtros.</p>
      )}
    </section>
  );
};

