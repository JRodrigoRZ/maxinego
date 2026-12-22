import React,{useEffect,useRef,useState} from 'react';
import { Users,UserPlus,Repeat2,Clock3,RefreshCw,Search,ShieldCheck,X } from 'lucide-react';
import type { Store } from '../../types';
import { matchesCustomer,type CustomerEntry,type CustomerFilter } from '../../lib/customerDirectory';
import { fetchCustomerDirectory } from '../../lib/customerDirectoryService';
import { whatsappNumber } from '../../lib/orderContact';
const money=new Intl.NumberFormat('es-BO',{style:'currency',currency:'BOB'});
const date=(day:string)=>day.split('-').reverse().join('/');
const labels:Record<CustomerFilter,string>={all:'Total de clientes',new:'Nuevos del mes',repeated:'Actividad recurrente',inactive:'Sin actividad'};
const card='rounded-xl border border-[#DEE7F2] dark:border-[#263653] bg-slate-50 dark:bg-slate-900/60 p-3 sm:p-4 min-w-0';
const input='min-h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm px-3 py-2';
const names:Record<string,string>={pendiente:'Pendiente',recibido:'Recibido',pagado:'Pagado',en_preparacion:'En preparación',despachado:'Despachado',completado:'Completado',cancelado:'Cancelado',pending:'Pendiente',confirmed:'Confirmada',rejected:'Rechazada'};
const pageSize=20;

export function CustomerDirectoryView({customers,storeType,onRefresh}:{customers:CustomerEntry[];storeType:Store['store_type'];onRefresh:()=>void}) {
  const [search,setSearch]=useState('');
  const [filter,setFilter]=useState<CustomerFilter>('all');
  const [sort,setSort]=useState('recent');
  const [page,setPage]=useState(0);
  const [historyPage,setHistoryPage]=useState(0);
  const [selected,setSelected]=useState<CustomerEntry|null>(null);
  const dialog=useRef<HTMLDialogElement>(null);
  const shown=customers.filter(c=>matchesCustomer(c,filter,search));
  if(sort==='name')shown.sort((a,b)=>a.name.localeCompare(b.name,'es'));
  if(sort==='amount')shown.sort((a,b)=>b.orderAmount-a.orderAmount);
  const activePage=Math.min(page,Math.max(0,Math.ceil(shown.length/pageSize)-1));
  const service=storeType==='servicios';
  const icons=[Users,UserPlus,Repeat2,Clock3];
  useEffect(()=>{const d=dialog.current;if(selected&&d&&!d.open)d.showModal();},[selected]);
  const setGroup=(k:CustomerFilter)=>{setFilter(k);setPage(0)};
  return <div className="space-y-4 text-slate-900 dark:text-white">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 className="text-xl sm:text-2xl font-bold">Clientes</h2><p className="text-sm text-slate-600 dark:text-slate-400">Tu cartera e historial de pedidos y citas.</p></div>
      <button onClick={onRefresh} className={input+' flex items-center justify-center gap-2'}><RefreshCw className="size-4" aria-hidden/>Actualizar</button>
    </header>
    <div className="grid grid-cols-2 xl:grid-cols-4 gap-2 sm:gap-3">{(Object.keys(labels) as CustomerFilter[]).map((k,i)=>{const Icon=icons[i];return <button type="button" key={k} aria-pressed={k===filter} onClick={()=>setGroup(k)} className={card+' text-left space-y-2 '+(k===filter?'ring-1 ring-blue-500':'')}>
      <span className="flex gap-2 items-center text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300"><Icon className="size-4 text-blue-600 dark:text-blue-400 shrink-0" aria-hidden/>{labels[k]}</span>
      <strong className="block text-2xl tabular-nums">{customers.filter(c=>matchesCustomer(c,k,'')).length}</strong>
      <span className="block text-xs text-slate-500 dark:text-slate-400">{['Contactos estimados','Primera operación este mes','2 pedidos completados o 2 citas confirmadas','30 días desde la última solicitud'][i]}</span>
    </button>})}</div>
    <section className={card+' space-y-3'} aria-label="Cartera de clientes">
      <div className="flex flex-wrap items-end justify-between gap-2"><div><h3 className="font-bold text-base">Cartera de clientes</h3><p className="text-xs text-slate-500 dark:text-slate-400">{shown.length} de {customers.length} contactos</p></div></div>
      <div className="flex flex-col sm:flex-row gap-2"><label className={input+' flex flex-1 items-center gap-2 min-w-0'}><Search className="size-4 text-slate-500 shrink-0" aria-hidden/><input className="min-w-0 w-full bg-transparent outline-none" placeholder="Buscar por nombre o teléfono" aria-label="Buscar clientes" value={search} onChange={e=>{setSearch(e.target.value);setPage(0)}}/></label>
      <select className={input} aria-label="Ordenar clientes" value={sort} onChange={e=>{setSort(e.target.value);setPage(0)}}><option value="recent">Actividad reciente</option><option value="name">Nombre A–Z</option><option value="amount">Mayor importe completado</option></select></div>
      <div className="flex flex-wrap gap-2">{(Object.keys(labels) as CustomerFilter[]).map(k=><button key={k} aria-pressed={k===filter} className={'rounded-lg border px-2.5 min-h-10 text-xs sm:text-sm '+(k===filter?'border-blue-500 bg-blue-100 dark:bg-blue-900/40':'border-slate-200 dark:border-slate-700')} onClick={()=>setGroup(k)}>{k==='all'?'Todos':labels[k]}</button>)}</div>
      <div className="hidden lg:grid grid-cols-[minmax(10rem,2fr)_minmax(5rem,1fr)_minmax(4rem,1fr)_minmax(5rem,1fr)_5rem] gap-3 text-xs font-semibold text-slate-500 dark:text-slate-400 px-3"><span>Cliente</span><span>{service?'Citas confirmadas':'Pedidos completados'}</span><span>{service?'Pedidos completados':'Importe completado'}</span><span>Última actividad</span><span>Ficha</span></div>
      <div className="divide-y divide-slate-200 dark:divide-slate-700">{shown.slice(activePage*pageSize,(activePage+1)*pageSize).map(c=><article key={c.key} className="grid grid-cols-2 lg:grid-cols-[minmax(10rem,2fr)_minmax(5rem,1fr)_minmax(4rem,1fr)_minmax(5rem,1fr)_5rem] items-center gap-2 lg:gap-3 py-3 lg:px-3">
        <div className="col-span-2 lg:col-span-1 min-w-0 flex items-center gap-2.5"><span className="size-10 shrink-0 grid place-items-center rounded-xl bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300 font-bold">{c.name.split(/\s+/).slice(0,2).map(s=>s[0]).join('')}</span><div className="min-w-0"><strong className="block text-sm break-words">{c.name}</strong><p className="text-xs text-slate-500 break-all dark:text-slate-400">{c.phone||'Sin teléfono'} · {c.identity==='account'?'Cuenta':c.identity==='declared'?'Contacto declarado':'Sin coincidencia'}</p></div></div>
        <div className="text-sm font-semibold"><span className="block text-xs font-normal text-slate-500 lg:hidden dark:text-slate-400">{service?'Citas confirmadas':'Pedidos completados'}</span>{service?c.confirmedAppointments:c.completedOrders}</div>
        <div className="text-sm font-semibold break-words"><span className="block text-xs font-normal text-slate-500 lg:hidden dark:text-slate-400">{service?'Pedidos completados':'Importe completado'}</span>{service?c.completedOrders:money.format(c.orderAmount)}</div>
        <div className="text-xs text-slate-600 dark:text-slate-300"><span className="block lg:hidden text-slate-500">Última actividad</span>{date(c.lastDay)}</div>
        <button className="min-h-11 rounded-lg border border-blue-300 text-blue-700 dark:border-blue-800 dark:text-blue-300 text-sm font-semibold" onClick={()=>{setHistoryPage(0);setSelected(c)}}>Ver ficha</button>
      </article>)}</div>
      {!shown.length&&<div className="text-center py-9 text-sm text-slate-500 dark:text-slate-400">{customers.length?'No encontramos contactos con estos filtros.':'Todavía no hay pedidos ni citas para mostrar.'}</div>}
      {shown.length>pageSize&&<div className="flex justify-between items-center text-sm"><button disabled={!activePage} className={input+' disabled:opacity-40'} onClick={()=>setPage(activePage-1)}>Anterior</button><span>{activePage+1}/{Math.ceil(shown.length/pageSize)}</span><button disabled={(activePage+1)*pageSize>=shown.length} className={input+' disabled:opacity-40'} onClick={()=>setPage(activePage+1)}>Siguiente</button></div>}
      <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">Los contactos declarados son coincidencias estimadas, no identidades verificadas. Todavía no se guardan fichas manuales ni etiquetas.</p>
    </section>
    <p className="flex items-start gap-2 text-xs text-slate-500 dark:text-slate-400"><ShieldCheck className="size-4 shrink-0 text-emerald-600" aria-hidden/>Solo información del comercio seleccionado. Las citas confirmadas no acreditan atención ni pago. No se cuenta como venta un pedido cancelado o sin completar.</p>
    <dialog ref={dialog} aria-labelledby="customer-detail-title" onClose={()=>setSelected(null)} className="m-auto w-[calc(100%-1.5rem)] max-w-xl max-h-[85dvh] overflow-auto rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#101B32] p-4 sm:p-6 text-slate-900 dark:text-white shadow-xl backdrop:bg-black/60">
      {selected&&<div className="space-y-4"><header className="flex justify-between items-start gap-3"><div><h3 id="customer-detail-title" className="text-lg font-bold break-words">{selected.name}</h3><p className="text-sm text-slate-500 dark:text-slate-400">Desde {date(selected.firstDay)}</p></div><button aria-label="Cerrar ficha" className="min-h-11 min-w-11 grid place-items-center rounded-xl border border-slate-300 dark:border-slate-700" onClick={()=>dialog.current?.close()}><X className="size-5"/></button></header>
      <div className="grid grid-cols-2 gap-2"><div className={card}><span className="block text-xs">Pedidos completados</span><strong>{selected.completedOrders}</strong></div><div className={card}><span className="block text-xs">Importe completado</span><strong>{money.format(selected.orderAmount)}</strong></div><div className={card}><span className="block text-xs">Citas confirmadas</span><strong>{selected.confirmedAppointments}</strong></div><div className={card}><span className="block text-xs">Última actividad</span><strong>{date(selected.lastDay)}</strong></div></div>
      <div className="space-y-1 text-sm break-words"><p>Teléfono: {selected.phone||'No registrado'}</p><p>Correo: {selected.email||'No registrado'}</p><p className="text-xs text-slate-500 dark:text-slate-400">Contacto de la última operación. No se presume consentimiento promocional.</p></div>
      <h4 className="font-bold">Historial ({selected.operations.length})</h4><ul className="divide-y divide-slate-200 dark:divide-slate-700 max-h-72 overflow-y-auto">{selected.operations.slice(historyPage*25,(historyPage+1)*25).map(o=><li key={o.kind+o.id} className="py-2 flex justify-between gap-2 text-sm"><div className="min-w-0"><strong className="break-words">{o.kind==='order'?'Pedido '+(o.reference||o.id.slice(-6)):'Solicitud de cita'}</strong><p className="text-xs text-slate-500 dark:text-slate-400">{o.kind==='appointment'?date(o.date)+' · '+o.start_time.slice(0,5):new Date(o.created_at).toLocaleDateString('es-BO',{timeZone:'America/La_Paz'})} · {names[o.status]}</p></div>{o.kind==='order'&&<span className="shrink-0">{money.format(o.total)}<small className="block text-xs text-slate-500">{o.status==='completado'?'Completado':'No computado'}</small></span>}</li>)}</ul>
      {selected.operations.length>25&&<div className="flex items-center justify-between text-sm"><button disabled={!historyPage} className={input+' disabled:opacity-40'} onClick={()=>setHistoryPage(p=>p-1)}>Anterior</button><span>{historyPage+1}/{Math.ceil(selected.operations.length/25)}</span><button disabled={(historyPage+1)*25>=selected.operations.length} className={input+' disabled:opacity-40'} onClick={()=>setHistoryPage(p=>p+1)}>Siguiente</button></div>}
      {whatsappNumber(selected.phone)&&<a href={'https://wa.me/'+whatsappNumber(selected.phone)} target="_blank" rel="noopener noreferrer" className="block text-center min-h-11 py-3 rounded-xl bg-blue-600 text-white text-sm font-bold">Contactar por WhatsApp</a>}
      <p className="text-xs text-slate-500 dark:text-slate-400">Contacto directo para gestionar una operación; no implica permiso para campañas.</p></div>}
    </dialog>
  </div>;
}

export function StoreAdminClientes({store,userId}:{store:Store;userId:string}) {
  const [version,refresh]=useState(0);
  const [state,setState]=useState<{data?:CustomerEntry[];error?:string}>({});
  useEffect(()=>{
    const controller=new AbortController();setState({});
    fetchCustomerDirectory(store.id,userId,controller.signal).then(data=>{if(!controller.signal.aborted)setState({data})},
      (err)=>{if(!controller.signal.aborted)setState({error:err instanceof Error && err.message==='La cartera necesita paginación avanzada para este volumen.'?err.message:'No se pudo verificar la cartera completa. Revisá tu conexión y permisos o intentá actualizar.'})});
    return ()=>controller.abort();
  },[store.id,userId,version]);
  return <>{state.error?<div role="alert" className="p-5 text-center space-y-3"><p>{state.error}</p><button className={input} onClick={()=>refresh(v=>v+1)}>Reintentar</button></div>:state.data?<CustomerDirectoryView customers={state.data} storeType={store.store_type} onRefresh={()=>refresh(v=>v+1)}/>:<p role="status" className="p-8 text-center text-sm text-slate-500">Consultando la cartera del comercio…</p>}</>;
}
