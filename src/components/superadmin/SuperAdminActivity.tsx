import React,{useMemo,useState} from 'react';
import { Activity, RefreshCw, Search } from 'lucide-react';
import { ActivityNotice, ActivityValue, useActivitySummary } from './ActivitySummary';
import type { SuperAdminStoreRecord } from '../../types';

type Source=ReturnType<typeof useActivitySummary>;
type Sort='nombre'|'visitas'|'pedidos'|'productos'|'ventas';
type StatusFilter='todos'|SuperAdminStoreRecord['status']|'incompletos';
const fields=['visitas','pedidos','productos','ventas'] as const;
const statusNames={activo:'Activo',prueba:'En prueba',inactivo:'Inactivo',suspendido:'Suspendido'};
export function filterActivity(stores:readonly SuperAdminStoreRecord[],query:string,filter:StatusFilter,sort:Sort) {
  const q=query.trim().toLocaleLowerCase('es');
  const missing=(store:SuperAdminStoreRecord)=>fields.some(f=>store.activity?.[f]==null);
  const name=(a:SuperAdminStoreRecord,b:SuperAdminStoreRecord)=>a.name.localeCompare(b.name,'es')||a.id.localeCompare(b.id);
  return stores.filter(s=>(!q||`${s.name} ${s.slug??''}`.toLocaleLowerCase('es').includes(q))&&(filter==='todos'||(filter==='incompletos'?missing(s):s.status===filter))).sort((a,b)=>{
    if(sort==='nombre')return name(a,b);
    const x=a.activity?.[sort],y=b.activity?.[sort];
    if(x==null)return y==null?name(a,b):1;
    if(y==null)return -1;
    return y-x||name(a,b);
  });
}
const PAGE_SIZE=12;
const field='mt-1 min-h-11 w-full min-w-0 rounded-xl border border-slate-700 bg-slate-950 px-2.5 text-base text-white sm:text-sm';
export const SuperAdminActivity:React.FC=()=> <ActivityView source={useActivitySummary()}/>;
export function ActivityView({source}:{source:Source}) {
 const {stores,metrics,isLoading,warning,retry}=source;
 const [query,setQuery]=useState('');const [filter,setFilter]=useState<StatusFilter>('todos');const [sort,setSort]=useState<Sort>('nombre');const [limit,setLimit]=useState(PAGE_SIZE);
 const synced=!isLoading&&metrics.activity.storesSynced;
 const results=useMemo(()=>synced?filterActivity(stores,query,filter,sort):[],[synced,stores,query,filter,sort]);
 const summary=[
  {label:'Visitas registradas',value:metrics.activity.totalVisitas},
  {label:'Pedidos registrados',value:metrics.activity.totalPedidos},
  {label:'Productos registrados',value:metrics.activity.totalProductos},
  {label:'Importe de pedidos completados',value:metrics.activity.totalVentasBs,money:true}
 ];
 return <section className="min-w-0 space-y-3" aria-label="Actividad general">
   <header className="flex flex-wrap items-center justify-between gap-2"><div className="min-w-0"><h2 className="flex items-center gap-2 text-lg font-bold text-white"><Activity className="size-5 shrink-0 text-indigo-300" aria-hidden/>Actividad de comercios</h2><p className="text-xs text-slate-400">Datos registrados, no auditoría de acciones de usuarios.</p></div><button type="button" onClick={retry} disabled={isLoading} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-700 px-3 text-xs font-semibold text-indigo-300 disabled:opacity-60"><RefreshCw className={'size-4 '+(isLoading?'animate-spin':'')} aria-hidden/>{isLoading?'Consultando…':'Actualizar'}</button></header>
   <ActivityNotice warning={warning} retry={retry}/>
   <section aria-label="Totales globales" className="grid grid-cols-3 gap-2 sm:grid-cols-4">
     {summary.map(item=><div key={item.label} className={'min-w-0 rounded-xl border border-slate-800 bg-slate-950 p-2.5 '+(item.money?'col-span-3 sm:col-span-1':'')}><span className="block text-xs leading-snug text-slate-300">{item.label}</span><strong className="block break-words text-xl font-extrabold tabular-nums text-white"><ActivityValue value={synced?item.value:null} loading={isLoading} money={item.money}/></strong></div>)}
   </section>
   <p className="text-xs text-slate-400">Totales de todos los comercios, independientemente de los filtros. Los importes pertenecen a pedidos completados de comercios; no son ingresos de MaxiNego.</p>
   <p className="text-xs text-slate-300">Última actividad registrada: {synced?metrics.activity.ultimaActividadGeneral:isLoading?'Consultando…':'No disponible'}.</p>
   <div className="grid min-w-0 gap-2 rounded-xl border border-slate-700 p-3 sm:grid-cols-3">
    <label className="min-w-0 text-xs font-semibold text-slate-300">Buscar comercio<span className="relative block"><Search aria-hidden className="pointer-events-none absolute left-2 top-4 size-4 text-slate-400"/><input type="search" aria-label="Buscar comercio por nombre o enlace" placeholder="Nombre o enlace" value={query} onChange={e=>{setQuery(e.target.value);setLimit(PAGE_SIZE);}} className={field+' pl-8'}/></span></label>
    <label className="min-w-0 text-xs font-semibold text-slate-300">Estado comercial<select aria-label="Filtrar actividad" className={field} value={filter} onChange={e=>{setFilter(e.target.value as StatusFilter);setLimit(PAGE_SIZE);}}><option value="todos">Todos</option>{Object.entries(statusNames).map(([id,label])=><option key={id} value={id}>{label}</option>)}<option value="incompletos">Datos incompletos</option></select></label>
    <label className="min-w-0 text-xs font-semibold text-slate-300">Orden<select aria-label="Orden de actividad" className={field} value={sort} onChange={e=>{setSort(e.target.value as Sort);setLimit(PAGE_SIZE);}}><option value="nombre">Nombre</option><option value="visitas">Más visitas</option><option value="pedidos">Más pedidos</option><option value="productos">Más productos</option><option value="ventas">Mayor importe completado</option></select></label>
    <button type="button" className="min-h-11 rounded-lg border border-slate-700 px-2 text-xs text-indigo-300 sm:col-span-3 sm:justify-self-end" onClick={()=>{setFilter('todos');setSort('nombre');setQuery('');setLimit(PAGE_SIZE);}}>Limpiar filtros</button>
   </div>
   <h3 className="text-sm font-bold text-white">Actividad por comercio</h3>
   <p role="status" className="text-xs text-slate-300">{isLoading?'Consultando comercios…':!synced?'Listado no disponible':`Mostrando ${Math.min(limit,results.length)} de ${results.length} coincidencias · ${stores.length} comercios consultados.`}</p>
   <div className="space-y-2">
    {results.slice(0,limit).map(s=><article key={s.id} className="min-w-0 rounded-xl border border-slate-700 bg-slate-950/50 p-3">
     <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><h4 className="break-words text-sm font-bold text-white">{s.name}</h4><span className="break-all text-xs text-slate-400">/{s.slug}</span></div><span className="rounded-md bg-slate-800 px-2 py-1 text-xs text-slate-200">{statusNames[s.status]}</span></div>
     <dl className="mt-2 grid min-w-0 grid-cols-3 gap-2 sm:grid-cols-4">
       {([{label:'Visitas',value:s.activity?.visitas},{label:'Pedidos',value:s.activity?.pedidos},{label:'Productos',value:s.activity?.productos},{label:'Pedidos completados (Bs)',value:s.activity?.ventas,money:true}]).map(m=><div key={m.label} className={'min-w-0 rounded-lg bg-slate-900 p-2 '+(m.money?'col-span-3 sm:col-span-1':'')}><dt className="text-[11px] text-slate-400">{m.label}</dt><dd className="break-words font-bold tabular-nums text-slate-100"><ActivityValue value={m.value??null} loading={false} money={m.money}/></dd></div>)}
     </dl>
     <p className="mt-2 break-words text-xs text-slate-400">Última actividad: {s.activity?.ultimaActividad??'No disponible'}</p>
    </article>)}
   </div>
   {synced&&!results.length&&<p className="rounded-xl border border-dashed border-slate-700 p-4 text-sm text-slate-300">Ningún comercio coincide con los filtros.</p>}
   {limit<results.length&&<button type="button" className="min-h-11 w-full rounded-xl border border-slate-700 text-xs font-semibold text-indigo-300" onClick={()=>setLimit(n=>n+PAGE_SIZE)}>Mostrar más comercios</button>}
 </section>;
}
