import React, { useMemo, useState } from 'react';
import { Check, ChevronDown, Copy, RefreshCw, Search, Users } from 'lucide-react';
import { matchesRole, matchesUser, roleNames, type UserFilter } from '../../lib/userDirectory';
import type { SuperAdminUserRecord, StoreUserRole } from '../../types';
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
        className="inline-flex min-h-11 min-w-11 items-center justify-center rounded text-indigo-300 hover:bg-slate-800">
        {message === 'Copiado' ? <Check className="size-4" /> : <Copy className="size-4" />}
      </button>
      <span role="status">{message}</span>
    </div>
  );
}

export const AccountRow: React.FC<{ user: SuperAdminUserRecord; current: boolean }> = ({ user, current }) => {
  return (
    <li className="min-w-0">
      <details className="group min-w-0">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 p-3 hover:bg-slate-800/40">
          <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <strong className="break-words text-sm text-white">{user.fullName || 'Sin nombre'}</strong>
          {current && <span className="rounded-full bg-indigo-500/20 px-2 py-0.5 text-xs text-indigo-200">Tu cuenta</span>}
        </div>
        <p className="break-all text-xs text-slate-300">{user.email || 'Sin correo registrado'}</p>
        <div className="flex flex-wrap gap-1.5 text-[11px]">
          {([...new Set<StoreUserRole>(user.memberships.filter(link=>link.active).map(link=>link.role))]).map(role=><span key={role} className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-indigo-200">{roleNames[role]}</span>)}
          {!user.memberships.some(link=>link.active)&&<span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-300">Cliente público</span>}
          <span className="text-slate-400">{user.memberships.length} {user.memberships.length===1?'vínculo':'vínculos'}</span>
        </div>
      </div><ChevronDown aria-hidden className="size-5 shrink-0 text-slate-400 transition group-open:rotate-180"/></summary>
      <div className="grid min-w-0 gap-3 border-t border-slate-800 p-3 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <div className="min-w-0 space-y-2 text-xs">
        <p className="break-all font-mono text-[11px] text-slate-400">ID {user.id}</p>
        <dl className="grid grid-cols-2 gap-2 text-xs text-slate-300 md:grid-cols-1">
          <div><dt className="text-slate-400">Registro</dt><dd>{dateLabel(user.createdAt)}</dd></div>
          <div><dt className="text-slate-400">Último inicio de sesión</dt><dd>{dateLabel(user.lastSignIn)}</dd></div>
        </dl>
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
      </div></details>
    </li>
  );
};

export type UserSort = 'nombre' | 'registro' | 'sesion';
export function sortUsers(users:readonly SuperAdminUserRecord[], sort:UserSort) {
  const date = (x:string|null) => x&&Number.isFinite(Date.parse(x))?Date.parse(x):-Infinity;
  const name = (a:SuperAdminUserRecord,b:SuperAdminUserRecord) =>
    (a.fullName||a.email||a.id).localeCompare(b.fullName||b.email||b.id,'es')||a.id.localeCompare(b.id);
  return [...users].sort((a,b)=>sort==='registro'?date(b.createdAt)-date(a.createdAt)||name(a,b):sort==='sesion'?date(b.lastSignIn)-date(a.lastSignIn)||name(a,b):name(a,b));
}
export const SuperAdminUsers: React.FC = () => {
  const source=useUserDirectory(true);
  if (!source.owner) return <p role="alert">Acceso restringido a superadministración.</p>;
  return <UserDirectoryView key={source.owner} owner={source.owner} data={source.data?.users?{summary:source.data.summary,users:source.data.users}:null} loading={source.loading} retry={source.retry}/>;
};

type DirectoryData = {summary:NonNullable<ReturnType<typeof useUserDirectory>['data']>['summary'];users:SuperAdminUserRecord[]};
const PAGE_SIZE=12;
const field='mt-1 min-h-11 w-full min-w-0 rounded-xl border border-slate-700 bg-slate-950 px-2.5 text-base text-white sm:text-sm';
export const UserDirectoryView:React.FC<{owner:string;data:DirectoryData|null;retry:()=>void;loading?:boolean}> = ({owner,data,retry,loading=false}) => {
  const [filter,setFilter]=useState<UserFilter>('all');
  const [query,setQuery]=useState('');
  const [sort,setSort]=useState<UserSort>('nombre');
  const [limit,setLimit]=useState(PAGE_SIZE);
  const users=useMemo(()=>sortUsers((data?.users??[]).filter(user=>matchesUser(user,filter,query)),sort),[data,filter,query,sort]);
  if (loading) return <p role="status" className="p-4 text-sm text-slate-300">Consultando el directorio de usuarios…</p>;
  if (!data) return <div role="alert" className="rounded-xl border border-amber-800 p-4 text-sm text-amber-200">No se pudo consultar el directorio completo. <button type="button" onClick={retry} className="min-h-11 font-semibold underline">Reintentar</button></div>;
  const {summary}=data;
  const select=(key:UserFilter)=>{setFilter(key);setLimit(PAGE_SIZE);};
  return <section aria-labelledby="directory-heading" className="min-w-0 space-y-3">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <div><h2 id="directory-heading" className="flex items-center gap-2 text-lg font-bold text-white"><Users className="size-5 shrink-0 text-indigo-400" aria-hidden/>Directorio de usuarios</h2><p className="text-xs text-slate-400">Cuentas y vínculos de acceso registrados.</p></div>
      <button type="button" onClick={retry} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-700 px-3 text-xs font-semibold text-indigo-300 hover:bg-slate-800"><RefreshCw className="size-4" aria-hidden/>Actualizar</button>
    </header>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Resumen de cuentas">
      {([{key:'all',label:'Cuentas registradas',value:summary.all},{key:'admin',label:'Administradores',value:summary.admin},{key:'superadmin',label:'Superadministración',value:summary.superadmin},{key:'public_client',label:'Perfil de cliente público',value:summary.public_client}] as const).map(item=><button type="button" key={item.key} aria-pressed={filter===item.key} onClick={()=>select(item.key)} className={'min-w-0 rounded-xl border p-3 text-left '+(filter===item.key?'border-indigo-400 bg-indigo-500/15':'border-slate-700 bg-slate-950')}><span className="block break-words text-xs text-slate-300">{item.label}</span><strong className="text-2xl font-extrabold tabular-nums text-white">{item.value}</strong></button>)}
    </div>
    <div className="rounded-xl border border-slate-700 bg-slate-950/50 p-3 text-xs text-slate-300">
      <p>{summary.withActiveRole} {summary.withActiveRole===1?'cuenta':'cuentas'} con rol activo · {summary.storesWithAdmin} {summary.storesWithAdmin===1?'comercio':'comercios'} con administrador activo · {summary.storesWithoutAdmin} sin administrador activo.</p>
      <details className="mt-1"><summary className="min-h-11 cursor-pointer py-3 font-semibold text-indigo-300">Cómo interpretar los datos</summary><p>Una cuenta puede tener varios roles. Los vínculos administrativos no acreditan propiedad. El perfil público incluye cuentas sin vínculos activos; no acredita compras.</p></details>
    </div>
    <div className="grid min-w-0 gap-2 rounded-xl border border-slate-700 p-3 sm:grid-cols-3">
      <label className="min-w-0 text-xs font-semibold text-slate-300">Buscar cuenta o comercio<span className="relative block"><Search aria-hidden className="pointer-events-none absolute left-2 top-4 size-4 text-slate-400"/><input type="search" aria-label="Buscar por nombre, correo, comercio o ID" placeholder="Nombre, correo o ID" value={query} onChange={e=>{setQuery(e.target.value);setLimit(PAGE_SIZE);}} className={field+' pl-8'}/></span></label>
      <label className="min-w-0 text-xs font-semibold text-slate-300">Rol o vínculo<select aria-label="Rol o vínculo" value={filter} onChange={e=>select(e.target.value as UserFilter)} className={field}>{(Object.keys(filters) as UserFilter[]).map(key=><option key={key} value={key}>{filters[key]} ({summary[key]})</option>)}</select></label>
      <label className="min-w-0 text-xs font-semibold text-slate-300">Orden<select aria-label="Orden de cuentas" value={sort} onChange={e=>{setSort(e.target.value as UserSort);setLimit(PAGE_SIZE);}} className={field}><option value="nombre">Nombre</option><option value="registro">Registro reciente</option><option value="sesion">Última sesión</option></select></label>
      <button type="button" className="min-h-11 rounded-lg border border-slate-700 px-2 text-xs text-indigo-300 sm:col-span-3 sm:justify-self-end" onClick={()=>{setQuery('');setSort('nombre');select('all');}}>Limpiar filtros</button>
    </div>
    <p role="status" className="text-xs text-slate-300">Mostrando {Math.min(limit,users.length)} de {users.length} coincidencias · {summary.all} cuentas registradas.</p>
    {users.length?<ul className="min-w-0 divide-y divide-slate-800 rounded-xl border border-slate-800 bg-slate-900">{users.slice(0,limit).map(user=><AccountRow key={user.id} user={user} current={owner===user.id}/>)}</ul>:<p className="rounded-xl border border-dashed border-slate-700 p-4 text-sm text-slate-300">Ninguna cuenta coincide con los filtros.</p>}
    {limit<users.length&&<button type="button" className="min-h-11 w-full rounded-xl border border-slate-700 text-xs font-semibold text-indigo-300" onClick={()=>setLimit(n=>n+PAGE_SIZE)}>Mostrar más cuentas</button>}
  </section>;
}
