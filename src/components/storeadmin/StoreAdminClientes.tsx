import React,{useEffect,useRef,useState} from 'react';
import { Users,UserPlus,Repeat2,Clock3,CalendarClock,UserRound,RefreshCw,Search,ShieldCheck,X } from 'lucide-react';
import type { Store } from '../../types';
import { matchesCustomer,type CustomerEntry,type CustomerFilter } from '../../lib/customerDirectory';
import {isCustomerDirectoryPilot} from '../../lib/customerDirectory';
import { fetchCustomerDirectoryWithProfiles,registerManualCustomer,saveCustomerTags,prepareFidelizaProfile } from '../../lib/customerProfilesService';
import { CUSTOMER_TAGS,fidelizaPreparation,type FidelizaPreparation,type CustomerTag,type ManualCustomerInput } from '../../lib/customerProfiles';
import { whatsappNumber } from '../../lib/orderContact';
const money=new Intl.NumberFormat('es-BO',{style:'currency',currency:'BOB'});
const date=(day:string)=>day?day.split('-').reverse().join('/'):'Sin solicitudes';
const segments:ReadonlyArray<{key:CustomerFilter;label:string;description:string;icon:typeof Users}>=[
  {key:'all',label:'Total de clientes',description:'Contactos estimados',icon:Users},
  {key:'new',label:'Nuevos del mes',description:'Primer registro o solicitud este mes',icon:UserPlus},
  {key:'repeated',label:'Recurrentes',description:'2 pedidos completados o 2 citas confirmadas de fecha pasada en 90 días',icon:Repeat2},
  {key:'inactive',label:'Sin actividad reciente',description:'30 días sin solicitudes y sin cita próxima confirmada',icon:Clock3},
  {key:'upcoming',label:'Con citas próximas',description:'Al menos una cita próxima confirmada',icon:CalendarClock},
  {key:'no_operations',label:'Sin operaciones',description:'Registrados sin pedidos ni citas',icon:UserRound},
];
const card='rounded-xl border border-[#DEE7F2] dark:border-[#263653] bg-slate-50 dark:bg-slate-900/60 p-3 sm:p-4 min-w-0';
const input='min-h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm px-3 py-2';
const names:Record<string,string>={pendiente:'Pendiente',recibido:'Recibido',pagado:'Pagado',en_preparacion:'En preparación',despachado:'Despachado',completado:'Completado',cancelado:'Cancelado',pending:'Pendiente',confirmed:'Confirmada',rejected:'Rechazada'};
const pageSize=20;
const preparationLabels:Record<FidelizaPreparation,string>={prepared:'Ficha base creada',pending:'Ficha pendiente',unidentified:'Datos insuficientes'};

export function CustomerDirectoryView({customers,storeType,onRefresh,onRegister,onTags,onPrepare}:{customers:CustomerEntry[];storeType:Store['store_type'];onRefresh:()=>void;onRegister?:(input:ManualCustomerInput,signal:AbortSignal)=>Promise<void>;onTags?:(entry:CustomerEntry,tags:CustomerTag[],signal:AbortSignal)=>Promise<void>;onPrepare?:(entry:CustomerEntry,signal:AbortSignal)=>Promise<void>}) {
  const [search,setSearch]=useState('');
  const [filter,setFilter]=useState<CustomerFilter>('all');
  const [sort,setSort]=useState('recent');
  const [page,setPage]=useState(0);
  const [historyPage,setHistoryPage]=useState(0);
  const [selected,setSelected]=useState<CustomerEntry|null>(null);
  const dialog=useRef<HTMLDialogElement>(null);
  const [registering,setRegistering]=useState(false);
  const [tagFilter,setTagFilter]=useState('');
  const [fidelizaFilter,setFidelizaFilter]=useState<''|FidelizaPreparation>('');
  const [preparationError,setPreparationError]=useState('');
  const [tags,setTags]=useState<CustomerTag[]>([]);
  const [form,setForm]=useState({name:'',phone:'',email:''});
  const [saving,setSaving]=useState(false);
  const [saveError,setSaveError]=useState('');
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>()=>pending.current?.abort(),[]);
  const toggleTag=(tag:CustomerTag)=>setTags(prev=>prev.includes(tag)?prev.filter(t=>t!==tag):[...prev,tag]);
  const close=()=>{if(!pending.current)dialog.current?.close()};
  const resetDialog=()=>{setSelected(null);setRegistering(false);setSaveError('');setPreparationError('');setTags([])};
  const startRegister=()=>{setForm({name:'',phone:'',email:''});setTags([]);setSaveError('');setRegistering(true)};
  async function save(e:React.FormEvent) {
    e.preventDefault();
    if(pending.current)return;
    const controller=new AbortController();pending.current=controller;setSaving(true);setSaveError('');
    try{
      if(registering&&onRegister)await onRegister({...form,tags},controller.signal);
      else if(selected&&onTags)await onTags(selected,tags,controller.signal);
      else return;
      if(!controller.signal.aborted){dialog.current?.close();resetDialog();onRefresh()}
    }catch(err){if(!controller.signal.aborted)setSaveError(err instanceof Error?err.message:'No se pudo guardar.')}
    finally{pending.current=null;if(!controller.signal.aborted)setSaving(false)}
  }
  async function prepareCurrent(){
    if(!selected||!onPrepare||pending.current||fidelizaPreparation(selected)!=='pending')return;
    const controller=new AbortController();pending.current=controller;setSaving(true);setPreparationError('');
    try{
      await onPrepare(selected,controller.signal);
      if(!controller.signal.aborted){dialog.current?.close();resetDialog();onRefresh()}
    }catch(err){if(!controller.signal.aborted)setPreparationError(err instanceof Error?err.message:'No se pudo preparar la ficha.')}
    finally{pending.current=null;if(!controller.signal.aborted)setSaving(false)}
  }
  const tagControls=<fieldset disabled={saving} className="space-y-2"><legend className="text-sm font-semibold">Etiquetas comerciales</legend><div className="flex flex-wrap gap-2">{CUSTOMER_TAGS.map(t=><button key={t} type="button" aria-pressed={tags.includes(t)} onClick={()=>toggleTag(t)} className={'min-h-11 rounded-lg border px-3 text-sm '+(tags.includes(t)?'bg-blue-100 text-blue-700 border-blue-500 dark:bg-blue-900/50 dark:text-blue-200':'border-slate-300 dark:border-slate-700')}>{t}</button>)}</div><p className="text-xs text-slate-500">Son etiquetas internas, no autorizan promociones.</p></fieldset>;
  const feedback=saveError&&<p role="alert" className="text-sm text-red-600 dark:text-red-300">{saveError}</p>;
  const saveButton=<button disabled={saving} type="submit" className="w-full min-h-11 px-3 rounded-xl bg-blue-600 text-white text-sm font-bold disabled:opacity-50">{saving?'Guardando…':registering?'Registrar cliente':'Guardar etiquetas'}</button>;
  const shown=customers.filter(c=>matchesCustomer(c,filter,search)&&(!tagFilter||c.profile?.tags.includes(tagFilter as CustomerTag))&&(!fidelizaFilter||fidelizaPreparation(c)===fidelizaFilter));
  if(sort==='name')shown.sort((a,b)=>a.name.localeCompare(b.name,'es'));
  if(sort==='amount')shown.sort((a,b)=>b.orderAmount-a.orderAmount);
  if(sort==='frequency')shown.sort((a,b)=>(b.activity.recentCompletedOrders+b.activity.recentPastConfirmedAppointments)-(a.activity.recentCompletedOrders+a.activity.recentPastConfirmedAppointments));
  const activePage=Math.min(page,Math.max(0,Math.ceil(shown.length/pageSize)-1));
  const service=storeType==='servicios';
  const preparationCounts={prepared:0,pending:0,unidentified:0};
  if(onPrepare)for(const customer of customers)preparationCounts[fidelizaPreparation(customer)]++;
  useEffect(()=>{const d=dialog.current;if((selected||registering)&&d&&!d.open)d.showModal();},[selected,registering]);
  const setGroup=(k:CustomerFilter)=>{setFilter(k);setPage(0)};
  return <div className="space-y-4 text-slate-900 dark:text-white">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 className="text-xl sm:text-2xl font-bold">Clientes</h2><p className="text-sm text-slate-600 dark:text-slate-400">Tu cartera e historial de pedidos y citas.</p></div>
      <div className="flex gap-2 flex-wrap">{onRegister&&<button onClick={startRegister} className="min-h-11 rounded-xl px-3 bg-blue-600 text-white font-semibold text-sm flex items-center gap-2"><UserPlus className="size-4"/>Registrar cliente</button>}<button onClick={onRefresh} className={input+' flex items-center justify-center gap-2'}><RefreshCw className="size-4" aria-hidden/>Actualizar</button></div>
    </header>
    <div className="grid grid-cols-2 xl:grid-cols-3 gap-2 sm:gap-3">{segments.map(({key:k,label,description,icon:Icon})=><button type="button" key={k} aria-pressed={k===filter} onClick={()=>setGroup(k)} className={card+' text-left space-y-1.5 '+(k===filter?'ring-1 ring-blue-500':'')}>
      <span className="flex gap-2 items-center text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300"><Icon className="size-4 text-blue-600 dark:text-blue-400 shrink-0" aria-hidden/>{label}</span>
      <strong className="block text-2xl tabular-nums">{customers.filter(c=>matchesCustomer(c,k,'')).length}</strong>
      <span className="block text-xs text-slate-500 dark:text-slate-400">{description}</span>
    </button>)}</div>
    {onPrepare&&<section aria-label="Preparación para Fideliza" className={card+' flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2'}>
      <div className="min-w-0"><h3 className="text-sm font-bold">Preparación para Fideliza</h3>
      <p className="text-xs text-slate-600 dark:text-slate-400">{preparationCounts.prepared} {preparationCounts.prepared===1?'ficha base':'fichas base'} · {preparationCounts.pending} {preparationCounts.pending===1?'pendiente':'pendientes'} · {preparationCounts.unidentified} sin identificar</p>
      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Solo preparación interna. La inscripción voluntaria se realiza desde Fideliza.</p></div>
      <select className={input+' w-full sm:w-auto'} aria-label="Filtrar preparación para Fideliza" value={fidelizaFilter} onChange={e=>{setFidelizaFilter(e.target.value as ''|FidelizaPreparation);setPage(0)}}>
        <option value="">Todas las fichas</option><option value="prepared">Ficha base creada</option><option value="pending">Ficha pendiente</option><option value="unidentified">Datos insuficientes</option>
      </select>
    </section>}
    <section className={card+' space-y-3'} aria-label="Cartera de clientes">
      <div className="flex flex-wrap items-end justify-between gap-2"><div><h3 className="font-bold text-base">Cartera de clientes</h3><p className="text-xs text-slate-500 dark:text-slate-400">{shown.length} de {customers.length} contactos</p></div></div>
      <div className="flex flex-col sm:flex-row gap-2"><label className={input+' flex flex-1 items-center gap-2 min-w-0'}><Search className="size-4 text-slate-500 shrink-0" aria-hidden/><input className="min-w-0 w-full bg-transparent outline-none" placeholder="Buscar por nombre o teléfono" aria-label="Buscar clientes" value={search} onChange={e=>{setSearch(e.target.value);setPage(0)}}/></label>
      <select className={input} aria-label="Ordenar clientes" value={sort} onChange={e=>{setSort(e.target.value);setPage(0)}}><option value="recent">Última solicitud</option><option value="name">Nombre A–Z</option><option value="amount">Mayor importe completado</option><option value="frequency">Mayor frecuencia (90 días)</option></select>{onTags&&<select className={input} aria-label="Filtrar por etiqueta" value={tagFilter} onChange={e=>{setTagFilter(e.target.value);setPage(0)}}><option value="">Todas las etiquetas</option>{CUSTOMER_TAGS.map(t=><option key={t}>{t}</option>)}</select>}</div>
      <div className="flex items-center justify-between gap-2"><span className="text-xs font-medium text-slate-600 dark:text-slate-300" aria-live="polite">Segmento: {segments.find(s=>s.key===filter)?.label}</span>{filter!=='all'&&<button onClick={()=>setGroup('all')} className="min-h-10 px-2 text-sm font-semibold text-blue-600 dark:text-blue-300">Ver todos</button>}</div>
      <div className="hidden lg:grid grid-cols-[minmax(10rem,2fr)_minmax(5rem,1fr)_minmax(4rem,1fr)_minmax(5rem,1fr)_5rem] gap-3 text-xs font-semibold text-slate-500 dark:text-slate-400 px-3"><span>Cliente</span><span>{service?'Citas confirmadas':'Pedidos completados'}</span><span>{service?'Pedidos completados':'Importe completado'}</span><span>Última solicitud</span><span>Ficha</span></div>
      <div className="divide-y divide-slate-200 dark:divide-slate-700">{shown.slice(activePage*pageSize,(activePage+1)*pageSize).map(c=><article key={c.key} className="grid grid-cols-2 lg:grid-cols-[minmax(10rem,2fr)_minmax(5rem,1fr)_minmax(4rem,1fr)_minmax(5rem,1fr)_5rem] items-center gap-2 lg:gap-3 py-3 lg:px-3">
        <div className="col-span-2 lg:col-span-1 min-w-0 flex items-center gap-2.5"><span className="size-10 shrink-0 grid place-items-center rounded-xl bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300 font-bold">{c.name.split(/\s+/).slice(0,2).map(s=>s[0]).join('')}</span><div className="min-w-0"><strong className="block text-sm break-words">{c.name}</strong><p className="text-xs text-slate-500 break-all dark:text-slate-400">{c.phone||'Sin teléfono'} · {c.identity==='account'?'Cuenta':c.identity==='declared'?'Contacto declarado':c.identity==='manual'?'Registro manual':'Sin coincidencia'}</p>{onPrepare&&<p className={'text-xs font-medium mt-1 '+(fidelizaPreparation(c)==='prepared'?'text-emerald-700 dark:text-emerald-300':'text-slate-500 dark:text-slate-400')}>Fideliza: {preparationLabels[fidelizaPreparation(c)]}</p>}{!!c.profile?.tags.length&&<div className="flex flex-wrap gap-1 mt-1">{c.profile.tags.map(t=><span key={t} className="rounded-full px-2 py-0.5 text-xs bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-200">{t}</span>)}</div>}</div></div>
        <div className="text-sm font-semibold"><span className="block text-xs font-normal text-slate-500 lg:hidden dark:text-slate-400">{service?'Citas confirmadas':'Pedidos completados'}</span>{service?c.confirmedAppointments:c.completedOrders}</div>
        <div className="text-sm font-semibold break-words"><span className="block text-xs font-normal text-slate-500 lg:hidden dark:text-slate-400">{service?'Pedidos completados':'Importe completado'}</span>{service?c.completedOrders:money.format(c.orderAmount)}</div>
        <div className="text-xs text-slate-600 dark:text-slate-300"><span className="block lg:hidden text-slate-500">Última solicitud</span>{date(c.lastDay)}{c.activity.daysSinceLastRequest!==null&&<span className="block text-slate-500 dark:text-slate-400">{c.activity.daysSinceLastRequest===0?'Hoy':'Hace '+c.activity.daysSinceLastRequest+' d'}</span>}{c.activity.nextAppointment&&<span className="block text-blue-600 dark:text-blue-300">Próxima: {date(c.activity.nextAppointment.date)}</span>}</div>
        <button className="min-h-11 rounded-lg border border-blue-300 text-blue-700 dark:border-blue-800 dark:text-blue-300 text-sm font-semibold" onClick={()=>{setHistoryPage(0);setSelected(c);setTags(c.profile?.tags??[]);setSaveError('');setPreparationError('')}}>Ver ficha</button>
      </article>)}</div>
      {!shown.length&&<div className="text-center py-9 text-sm text-slate-500 dark:text-slate-400">{customers.length?'No encontramos contactos con estos filtros.':'Todavía no hay clientes registrados, pedidos ni citas.'}</div>}
      {shown.length>pageSize&&<div className="flex justify-between items-center text-sm"><button disabled={!activePage} className={input+' disabled:opacity-40'} onClick={()=>setPage(activePage-1)}>Anterior</button><span>{activePage+1}/{Math.ceil(shown.length/pageSize)}</span><button disabled={(activePage+1)*pageSize>=shown.length} className={input+' disabled:opacity-40'} onClick={()=>setPage(activePage+1)}>Siguiente</button></div>}
      <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">Los contactos declarados son coincidencias estimadas, no identidades verificadas. Las fichas manuales no crean cuentas ni operaciones.</p>
    </section>
    <p className="flex items-start gap-2 text-xs text-slate-500 dark:text-slate-400"><ShieldCheck className="size-4 shrink-0 text-emerald-600" aria-hidden/>Solo información del comercio seleccionado. Frecuencia: últimos 90 días civiles de Bolivia, pedidos por fecha de solicitud y citas por fecha programada. Una cita confirmada no acredita asistencia ni pago. Los segmentos pueden coincidir y se recalculan al actualizar. Las ventas solo incluyen pedidos completados.</p>
    <dialog ref={dialog} aria-labelledby="customer-detail-title" onClose={resetDialog} onCancel={e=>{if(saving)e.preventDefault()}} className="m-auto w-[calc(100%-1.5rem)] max-w-xl max-h-[85dvh] overflow-auto rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#101B32] p-4 sm:p-6 text-slate-900 dark:text-white shadow-xl backdrop:bg-black/60">
      {registering&&<form onSubmit={save} className="space-y-4">
      <header className="flex items-start justify-between gap-2"><div><h3 id="customer-detail-title" className="text-lg font-bold">Registrar cliente</h3><p className="text-sm text-slate-500">Sin crear una cuenta ni enviar mensajes.</p></div><button type="button" disabled={saving} aria-label="Cerrar registro" className="min-h-11 min-w-11 grid place-items-center rounded-xl border border-slate-300 dark:border-slate-700" onClick={close}><X className="size-5"/></button></header>
      <fieldset disabled={saving} className="space-y-3">
      <label className="block text-sm font-medium">Nombre<input required minLength={2} maxLength={100} autoComplete="off" className={input+' block w-full mt-1'} value={form.name} onChange={e=>setForm(f=>({...f,name:e.target.value}))}/></label>
      <label className="block text-sm font-medium">Teléfono<input type="tel" required maxLength={30} autoComplete="off" className={input+' block w-full mt-1'} placeholder="+591" value={form.phone} onChange={e=>setForm(f=>({...f,phone:e.target.value}))}/></label>
      <label className="block text-sm font-medium">Correo (opcional)<input type="email" maxLength={254} autoComplete="off" className={input+' block w-full mt-1'} value={form.email} onChange={e=>setForm(f=>({...f,email:e.target.value}))}/></label>
      </fieldset>
      {tagControls}<p className="text-xs leading-relaxed text-slate-500">Registrá solo datos de contacto necesarios. El teléfono compartido no identifica por sí solo a una persona.</p>{feedback}{saveButton}
      </form>}
      {selected&&<div className="space-y-4"><header className="flex justify-between items-start gap-3"><div><h3 id="customer-detail-title" className="text-lg font-bold break-words">{selected.name}</h3><p className="text-sm text-slate-500 dark:text-slate-400">Desde {date(selected.firstDay)}</p></div><button aria-label="Cerrar ficha" className="min-h-11 min-w-11 grid place-items-center rounded-xl border border-slate-300 dark:border-slate-700" disabled={saving} onClick={close}><X className="size-5"/></button></header>
      <div className="grid grid-cols-2 gap-2"><div className={card}><span className="block text-xs">Pedidos completados</span><strong>{selected.completedOrders}</strong></div><div className={card}><span className="block text-xs">Importe completado</span><strong>{money.format(selected.orderAmount)}</strong></div><div className={card}><span className="block text-xs">Citas confirmadas</span><strong>{selected.confirmedAppointments}</strong></div><div className={card}><span className="block text-xs">Última solicitud</span><strong>{date(selected.lastDay)}</strong></div></div>
      <section aria-label="Frecuencia y próximas citas" className={card+' space-y-3'}>
      <h4 className="font-bold text-sm">Frecuencia y próximas citas</h4>
      <div className="grid grid-cols-2 gap-3 text-sm">
        <div><span className="block text-xs text-slate-500 dark:text-slate-400">Pedidos completados (90 días)</span><strong>{selected.activity.recentCompletedOrders}</strong></div>
        <div><span className="block text-xs text-slate-500 dark:text-slate-400">Citas confirmadas pasadas (90 días)</span><strong>{selected.activity.recentPastConfirmedAppointments}</strong></div>
        <div><span className="block text-xs text-slate-500 dark:text-slate-400">Días desde última solicitud</span><strong>{selected.activity.daysSinceLastRequest??'Sin solicitudes'}</strong></div>
        <div><span className="block text-xs text-slate-500 dark:text-slate-400">Citas próximas confirmadas</span><strong>{selected.activity.upcomingConfirmedAppointments}</strong></div>
      </div>
      {selected.activity.nextAppointment&&<p className="text-xs font-medium text-blue-700 dark:text-blue-300">Próxima cita: {date(selected.activity.nextAppointment.date)} a las {selected.activity.nextAppointment.time}</p>}
      <p className="text-xs text-slate-500 dark:text-slate-400">Una cita confirmada de fecha pasada no implica que el cliente haya asistido ni pagado.</p>
      </section>
      <div className="space-y-1 text-sm break-words"><p>Teléfono: {selected.phone||'No registrado'}</p><p>Correo: {selected.email||'No registrado'}</p><p className="text-xs text-slate-500 dark:text-slate-400">{selected.identity==='manual'?'Contacto registrado manualmente.':'Contacto de la última operación.'} No se presume consentimiento promocional.</p></div>
      {onPrepare&&<section aria-label="Ficha base para Fideliza" className={card+' space-y-2'}>
      <header className="flex flex-wrap justify-between items-center gap-2"><h4 className="font-bold text-sm">MaxiNego Fideliza</h4><span className="text-xs font-semibold text-slate-600 dark:text-slate-300">{preparationLabels[fidelizaPreparation(selected)]}</span></header>
      {fidelizaPreparation(selected)==='prepared'?<p className="text-sm text-slate-600 dark:text-slate-300">Referencia corta: <strong className="font-mono">{selected.profile?.id.slice(0,8).toUpperCase()}</strong>. La ficha se conserva en este comercio.</p>:
       fidelizaPreparation(selected)==='pending'?<><p className="text-sm text-slate-600 dark:text-slate-300">Prepará una ficha estable con el historial existente, sin duplicar los datos de contacto.</p><button type="button" onClick={prepareCurrent} disabled={saving} className="min-h-11 w-full px-3 rounded-xl border border-blue-500 text-blue-700 dark:text-blue-300 text-sm font-semibold disabled:opacity-50">{saving?'Guardando…':'Preparar ficha base'}</button></>:
       <p className="text-sm text-slate-600 dark:text-slate-300">Esta operación no tiene datos de contacto suficientes. No se puede fusionar o preparar automáticamente.</p>}
      {preparationError&&<p role="alert" className="text-sm text-red-600 dark:text-red-300">{preparationError}</p>}
      <p className="text-xs text-slate-500 dark:text-slate-400">No es una afiliación, una tarjeta ni una autorización de promociones. No acredita identidad ni concede puntos.</p>
      </section>}
      {onTags&&<form onSubmit={save} className="space-y-3 border-y border-slate-200 dark:border-slate-700 py-3">{tagControls}{feedback}{saveButton}</form>}
      <h4 className="font-bold">Historial ({selected.operations.length})</h4>{!selected.operations.length&&<p className="text-sm text-slate-500">Sin pedidos ni citas registrados.</p>}<ul className="divide-y divide-slate-200 dark:divide-slate-700 max-h-72 overflow-y-auto">{selected.operations.slice(historyPage*25,(historyPage+1)*25).map(o=><li key={o.kind+o.id} className="py-2 flex justify-between gap-2 text-sm"><div className="min-w-0"><strong className="break-words">{o.kind==='order'?'Pedido '+(o.reference||o.id.slice(-6)):'Solicitud de cita'}</strong><p className="text-xs text-slate-500 dark:text-slate-400">{o.kind==='appointment'?date(o.date)+' · '+o.start_time.slice(0,5):new Date(o.created_at).toLocaleDateString('es-BO',{timeZone:'America/La_Paz'})} · {names[o.status]}</p></div>{o.kind==='order'&&<span className="shrink-0">{money.format(o.total)}<small className="block text-xs text-slate-500">{o.status==='completado'?'Completado':'No computado'}</small></span>}</li>)}</ul>
      {selected.operations.length>25&&<div className="flex items-center justify-between text-sm"><button disabled={!historyPage} className={input+' disabled:opacity-40'} onClick={()=>setHistoryPage(p=>p-1)}>Anterior</button><span>{historyPage+1}/{Math.ceil(selected.operations.length/25)}</span><button disabled={(historyPage+1)*25>=selected.operations.length} className={input+' disabled:opacity-40'} onClick={()=>setHistoryPage(p=>p+1)}>Siguiente</button></div>}
      {whatsappNumber(selected.phone)&&<a href={'https://wa.me/'+whatsappNumber(selected.phone)} target="_blank" rel="noopener noreferrer" className="block text-center min-h-11 py-3 rounded-xl bg-blue-600 text-white text-sm font-bold">Contactar por WhatsApp</a>}
      <p className="text-xs text-slate-500 dark:text-slate-400">Contacto directo para gestionar una operación; no implica permiso para campañas.</p></div>}
    </dialog>
  </div>;
}

export function StoreAdminClientes({store,userId,fidelizaEnabled=isCustomerDirectoryPilot(store.id)}:{store:Store;userId:string;fidelizaEnabled?:boolean}) {
  const [version,refresh]=useState(0);
  const [notice,setNotice]=useState('');
  const [state,setState]=useState<{data?:CustomerEntry[];error?:string}>({});
  useEffect(()=>{
    const controller=new AbortController();setState({});
    fetchCustomerDirectoryWithProfiles(store.id,userId,controller.signal).then(data=>{if(!controller.signal.aborted)setState({data})},
      (err)=>{if(!controller.signal.aborted)setState({error:err instanceof Error && err.message==='La cartera necesita paginación avanzada para este volumen.'?err.message:'No se pudo verificar la cartera completa. Revisá tu conexión y permisos o intentá actualizar.'})});
    return ()=>controller.abort();
  },[store.id,userId,version]);
  return <>{notice&&state.data&&<p role="status" className="text-sm rounded-xl border border-emerald-400/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 p-3 mb-3">{notice}</p>}{state.error?<div role="alert" className="p-5 text-center space-y-3"><p>{state.error}</p><button className={input} onClick={()=>refresh(v=>v+1)}>Reintentar</button></div>:state.data?<CustomerDirectoryView customers={state.data} storeType={store.store_type} onRefresh={()=>refresh(v=>v+1)} onRegister={async(input,signal)=>{setNotice('');await registerManualCustomer(store.id,userId,input,signal);if(!signal.aborted)setNotice('Cliente registrado correctamente.')}} onPrepare={fidelizaEnabled?async(entry,signal)=>{setNotice('');await prepareFidelizaProfile(store.id,userId,entry,signal);if(!signal.aborted)setNotice('Ficha base preparada. La inscripción voluntaria se completa en Fideliza.')}:undefined} onTags={async(entry,tags,signal)=>{setNotice('');await saveCustomerTags(store.id,userId,entry,tags,signal);if(!signal.aborted)setNotice('Etiquetas guardadas.')}}/>:<p role="status" className="p-8 text-center text-sm text-slate-500">Consultando la cartera del comercio…</p>}</>;
}
