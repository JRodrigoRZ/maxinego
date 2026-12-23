import React,{useEffect,useRef,useState} from 'react';
import {CalendarClock,RefreshCw,Plus} from 'lucide-react';
import {isBilliardsPilot,formatBilliardsRate,formatBilliardsTime} from '../../lib/billiardsConfiguration';
import {actionsFor,billarDateTime,labels,nextNight,validateCriteria,type BillarAction,type BillarAgenda,type BillarCriteria,type BillarRequest,type BillarReservation,type BillarSlot,type BillarSource} from '../../lib/billiardsReservations';
import {actBillarReservation,createBillarReservation,loadBillarAgenda,loadBillarSlots} from '../../lib/billiardsReservationService';
const box='min-w-0 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-[#263653] dark:bg-slate-900/50';
const muted='text-sm text-slate-600 dark:text-slate-400';
const button='min-h-11 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold inline-flex items-center justify-center gap-2 dark:border-slate-700 disabled:opacity-45';
const primary='min-h-11 rounded-lg bg-blue-600 text-white px-3 py-2 text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-45';
const input='min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-base dark:bg-slate-950 dark:border-slate-700';
const actionLabels:Record<BillarAction,string>={receipt:'Simular comprobante',verify:'Verificar anticipo y confirmar',arrive:'Registrar llegada',reject:'Rechazar y liberar',cancel:'Cancelar y liberar'};
const actionCopy:Record<BillarAction,string>={receipt:'Se registra solo un comprobante ficticio. No confirma un pago.',verify:'Confirmás la recepción simulada de una hora de tarifa. No hay transferencia ni cobro real.',arrive:'Registrá que el grupo de prueba llegó dentro del plazo. Luego iniciá la partida desde Sala en vivo.',reject:'Se libera la mesa. No se emite devolución automática.',cancel:'Se libera el turno; cualquier anticipo simulado queda para revisión.'};
type Actions={read:(s:AbortSignal)=>Promise<BillarAgenda>;slots:(c:BillarCriteria,s:AbortSignal)=>Promise<BillarAgenda>;create:(r:BillarRequest,s:AbortSignal)=>Promise<BillarAgenda>;act:(a:BillarAction,r:BillarReservation,s:AbortSignal)=>Promise<BillarAgenda>};
type Confirm={type:'create';request:BillarRequest;slot:BillarSlot;tableName:string}|{type:'action';action:BillarAction;row:BillarReservation};
export function BillarReservationsView({actions,pilot=true}:{actions:Actions;pilot?:boolean}){
 const [data,setData]=useState<BillarAgenda|null>(null),[mode,setMode]=useState<'list'|'create'>('list');
 const [criteria,setCriteria]=useState<BillarCriteria|null>(null),[selected,setSelected]=useState<BillarSlot|null>(null),[searched,setSearched]=useState(false);
 const [busy,setBusy]=useState(true),[failed,setFailed]=useState(false),[message,setMessage]=useState(''),[confirmation,setConfirmation]=useState<Confirm|null>(null),[attested,setAttested]=useState(false);
 const [filter,setFilter]=useState('all');
 const current=useRef(actions);current.current=actions;
 const ctrl=useRef<AbortController|null>(null),pending=useRef(true);
 const reset=()=>{setConfirmation(null);setAttested(false)};
 function run(fn:(s:AbortSignal)=>Promise<BillarAgenda>,success='',initial=false,after?:(value:BillarAgenda)=>void){
  if(pending.current&&!initial)return;
  ctrl.current?.abort();const c=new AbortController();ctrl.current=c;pending.current=true;
  setBusy(true);setFailed(false);setMessage('');reset();
  void fn(c.signal).then(value=>{if(!c.signal.aborted){setData(value);setMessage(success);after?.(value)}},()=>{if(!c.signal.aborted){setFailed(true);setMessage('No se confirmó la operación. Actualizá antes de intentar otra vez.');setSearched(false);setSelected(null)}}).finally(()=>{if(!c.signal.aborted){pending.current=false;setBusy(false)}});
 }
 useEffect(()=>{run(s=>current.current.read(s),'',true);return()=>{ctrl.current?.abort();pending.current=false}},[]);
 useEffect(()=>{if(mode!=='list'||confirmation||failed)return;const timer=setInterval(()=>{if(!pending.current)run(s=>current.current.read(s))},30000);return()=>clearInterval(timer)},[mode,confirmation,failed]);
 const table=data?.tables.find(t=>t.id===criteria?.table_id&&t.enabled);
 const active=data?.reservations.filter(r=>!r.game_closed&&(r.status==='pending'||r.status==='confirmed'||r.status==='arrived'))??[];
 function start(source:BillarSource){
  if(!data)return;
  setMode('create');setCriteria({source,night:data.today,table_id:data.tables.find(t=>t.enabled)?.id??'',duration:60});setSelected(null);setSearched(false);reset();setMessage('');
 }
 function change(patch:Partial<BillarCriteria>){setCriteria(prev=>prev?{...prev,...patch}:prev);setSelected(null);setSearched(false);reset();setMessage('')}
 function search(){
  if(!criteria)return;
  try{validateCriteria(criteria);setSelected(null);setSearched(false);run(s=>current.current.slots(criteria,s),'',false,()=>setSearched(true))}catch(e){setMessage((e as Error).message)}
 }
 function prepare(){
  if(!criteria||!data||!table||!selected?.available)return;
  setConfirmation({type:'create',request:{...criteria,id:crypto.randomUUID(),config_revision:data.config_revision,rate_cents:table.rate_cents,start_minute:selected.start_minute,confirmed:true,...(!pilot?{deposit_verified:true as const}:{})},slot:selected,tableName:table.name});setAttested(false);
 }
 function confirm(){
  if(!confirmation||!attested)return;const c=confirmation;
  if(c.type==='create')run(s=>current.current.create(c.request,s),pilot?'Reserva de prueba guardada.':'Reserva confirmada y guardada.',false,()=>{setMode('list');setSelected(null);setSearched(false)});
  else run(s=>current.current.act(c.action,c.row,s),pilot?'Operación simulada registrada.':'Operación registrada.');
 }
 return <div className="space-y-3 min-w-0">
  <header className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="text-xl font-bold flex items-center gap-2"><CalendarClock className="size-5 text-blue-500"/>Reservas por mesa</h3><p className={muted}>{pilot?'Anticipo de una hora. Dos plazos de 30 min.':'Anticipo de una hora y 30 min de tolerancia de llegada.'}</p></div><button className={button} disabled={busy} onClick={()=>{setSearched(false);setSelected(null);run(s=>current.current.read(s))}}><RefreshCw className="size-4"/>Actualizar agenda</button></header>
  <p className="rounded-lg bg-amber-50 border border-amber-300 p-3 text-sm text-amber-900 dark:bg-amber-950/30 dark:border-amber-700 dark:text-amber-200">{pilot?'Prueba cerrada al Laboratorio. 30 min para verificar el anticipo ficticio y 30 min de tolerancia desde la hora de reserva. Si vence un plazo, la mesa se libera desde el servidor. No se procesan pagos ni se recopilan datos personales.':'Reservas exclusivamente en recepción, con un anticipo de una hora recibido y verificado por el comercio. Tolerancia de 30 min desde la hora reservada; después la mesa se libera. No hay reserva pública, cobros ni devoluciones automáticas.'}</p>
  {data&&<p className={muted}>Hora del servidor (Bolivia): {billarDateTime(data.now)}. La agenda se actualiza cada 30 segundos al consultar solicitudes.</p>}
  {busy&&<p role="status" className={muted}>Consultando…</p>}
  {message&&<p role={failed?'alert':'status'} className={'rounded-lg p-3 text-sm '+(failed?'bg-rose-50 text-rose-900 dark:bg-rose-950 dark:text-rose-200':'bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200')}>{message}</p>}
  {data&&mode==='list'&&<><div className="grid grid-cols-2 sm:grid-cols-3 gap-2">{[['Pendientes',active.filter(r=>r.status==='pending').length],['Confirmadas',active.filter(r=>r.status==='confirmed').length],['Llegadas',active.filter(r=>r.status==='arrived').length]].map(([k,v])=><div className={box} key={k}><span className={muted}>{k}</span><strong className="block text-2xl">{v}</strong></div>)}</div>
   <div className="flex flex-wrap gap-2">{pilot&&<button className={primary} disabled={busy||failed} onClick={()=>start('online')}><Plus className="size-4"/>Simular reserva online</button>}<button className={button} disabled={busy||failed} onClick={()=>start('manual')}>Reserva en recepción</button></div>
   <section className={box+' space-y-3'}><div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-bold">{pilot?'Solicitudes del Laboratorio':'Reservas registradas'}</h4><select aria-label="Filtrar reservas" className={input+' !w-auto'} value={filter} onChange={e=>{setFilter(e.target.value);reset()}}><option value="all">Todas</option><option value="finished">Partidas finalizadas</option>{Object.entries(labels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></div>
   {data.reservations.filter(r=>filter==='all'||(filter==='finished'?r.game_closed:!r.game_closed&&r.status===filter)).map(r=><article key={r.id} className="border-t border-slate-200 dark:border-slate-700 pt-3 space-y-2">
    <div className="flex flex-wrap justify-between items-start gap-2"><div><strong className="text-sm">{r.table_name}</strong><p className="text-xs text-slate-500 dark:text-slate-400">BIL-{r.id.slice(0,8).toUpperCase()} · {pilot?(r.source==='online'?'Online (sim.)':'Recepción (sim.)'):'Recepción'}</p></div><span className="rounded-md px-2 py-1 bg-blue-100 text-blue-900 dark:bg-blue-950 dark:text-blue-200 text-xs font-bold">{r.game_closed?'Partida finalizada':labels[r.status]}</span></div>
    <p className="text-sm">{billarDateTime(r.starts_at)} a {billarDateTime(r.ends_at)} · {r.duration} min</p>
    <div className="grid grid-cols-2 gap-2"><div className="rounded-lg bg-white dark:bg-slate-950 p-2"><p className={muted}>Anticipo de 1 hora</p><strong>{formatBilliardsRate(r.rate_cents)}</strong><p className="text-xs">{r.deposit_verified_at?(pilot?'Verificado (sim.)':'Verificado por recepción'):r.receipt_at?(pilot?'Comprobante simulado':'Comprobante registrado'):'Sin verificar'}</p></div><div className="rounded-lg bg-white dark:bg-slate-950 p-2"><p className={muted}>Estimado del turno</p><strong>{formatBilliardsRate(r.quoted_cents)}</strong></div></div>
    {r.status==='pending'&&<p className={muted}>Verificar antes de {billarDateTime(r.payment_due_at)}</p>}{r.status==='confirmed'&&<p className={muted}>Llegar antes de {billarDateTime(r.arrival_due_at)}</p>}
    {r.arrived_at&&<p className={muted}>Llegada: {billarDateTime(r.arrived_at)}</p>}
    {r.deposit_verified_at&&['cancelled','no_show','rejected'].includes(r.status)&&<p className="text-sm text-amber-700 dark:text-amber-300">{pilot?'Anticipo simulado pendiente de revisión; no se devuelve automáticamente.':'Anticipo pendiente de revisión manual; no se devuelve automáticamente.'}</p>}
    <div className="flex flex-wrap gap-2">{actionsFor(r,data.now).map(a=><button key={a} className={a==='verify'||a==='arrive'?primary:button} disabled={busy||failed||!!confirmation} onClick={()=>{setConfirmation({type:'action',action:a,row:r});setAttested(false)}}>{actionLabels[a]}</button>)}</div>
   </article>)}
   {data.reservations.filter(r=>filter==='all'||(filter==='finished'?r.game_closed:!r.game_closed&&r.status===filter)).length===0&&<p className={muted}>No hay reservas en este estado.</p>}</section></>}
  {data&&mode==='create'&&criteria&&<section className={box+' space-y-3'}><div className="flex flex-wrap justify-between gap-2"><h4 className="font-bold">{criteria.source==='online'?'Vista cliente simulada':'Reserva manual de recepción'}</h4><button className={button} onClick={()=>{setMode('list');reset()}} disabled={busy}>Volver a agenda</button></div>
   <p className={muted}>{criteria.source==='online'?'Los turnos online requieren al menos 30 minutos de anticipación para tener el plazo de pago completo.':pilot?'La recepción debe comprobar el anticipo al registrar el turno ficticio.':'La recepción debe haber recibido y verificado el anticipo de una hora antes de registrar el turno.'}</p>
   <div className="grid gap-3 sm:grid-cols-3"><label className="text-sm font-semibold">Mesa<select aria-label="Mesa" className={input+' mt-1'} value={criteria.table_id} onChange={e=>change({table_id:e.target.value})} disabled={busy||failed}><option value="">Elegí una mesa</option>{data.tables.filter(t=>t.enabled).map(t=><option key={t.id} value={t.id}>{t.name} · {formatBilliardsRate(t.rate_cents)}/h</option>)}</select></label>
   <label className="text-sm font-semibold">Noche del<input type="date" className={input+' mt-1'} min={nextNight(data.today,-1)} max={nextNight(data.today,7)} value={criteria.night} onChange={e=>change({night:e.target.value})} disabled={busy||failed}/></label>
   <label className="text-sm font-semibold">Duración<select aria-label="Duración" className={input+' mt-1'} value={criteria.duration} onChange={e=>change({duration:Number(e.target.value)})} disabled={busy||failed}><option value={60}>1 hora</option><option value={90}>90 minutos</option><option value={120}>2 horas</option></select></label></div>
   <button className={primary} disabled={busy||failed||!criteria.table_id||!criteria.night} onClick={search}>Buscar horarios</button>
   {!data.tables.some(t=>t.enabled)&&<p className={muted}>Habilitá una mesa en la configuración.</p>}
   {searched&&<><p className={muted}>Los turnos después de medianoche se indican como día siguiente.</p><div className="grid grid-cols-3 gap-2 sm:grid-cols-6">{data.slots.map(s=><button key={s.start_minute} disabled={!s.available||busy||failed} className={selected?.start_minute===s.start_minute?primary:button} aria-pressed={selected?.start_minute===s.start_minute} onClick={()=>{setSelected(s);reset()}}><span className="flex flex-col text-xs sm:text-sm">{formatBilliardsTime(s.start_minute)}{s.start_minute>=1440?' (+1 día)':''}<span className="text-[11px] font-normal">{s.available?'Libre':'No disponible'}</span></span></button>)}</div>{!data.slots.some(s=>s.available)&&<p className={muted}>No hay horarios libres. Revisá la configuración semanal o elegí otra fecha.</p>}</>}
   {selected&&table&&<div className="rounded-lg border border-blue-300 dark:border-blue-800 p-3 space-y-2"><p className="font-semibold">{billarDateTime(selected.starts_at)} a {billarDateTime(selected.ends_at)}</p><p className="text-sm">Anticipo: {formatBilliardsRate(table.rate_cents)} · Estimado: {formatBilliardsRate(Math.round(table.rate_cents*criteria.duration/60))}</p><button className={primary} disabled={busy||failed} onClick={prepare}>Revisar reserva</button></div>}
  </section>}
  {confirmation&&<section className={box+' space-y-3 border-blue-400 dark:border-blue-700'} role="group" aria-label={pilot?"Confirmación de prueba":"Confirmación de reserva"}><h4 className="font-bold">{confirmation.type==='create'?(pilot?'Confirmar reserva ficticia':'Confirmar reserva en recepción'):actionLabels[confirmation.action]}</h4>{confirmation.type==='create'?<p className="text-sm">{confirmation.tableName} · {billarDateTime(confirmation.slot.starts_at)} a {billarDateTime(confirmation.slot.ends_at)}. Anticipo {formatBilliardsRate(confirmation.request.rate_cents)}.{confirmation.request.source==='manual'?(pilot?' Confirmás haber recibido el anticipo de prueba.':' Confirmás haber recibido y verificado el anticipo de una hora fuera de MaxiNego.'):' No se cobra dinero.'}</p>:<p className="text-sm">{confirmation.row.table_name}: {pilot?actionCopy[confirmation.action]:({arrive:'Registrá la llegada del grupo dentro del plazo; luego iniciá la partida.',cancel:'Se libera el turno; cualquier anticipo queda pendiente de revisión manual.',reject:'Se libera la mesa; no hay devoluciones automáticas.',receipt:'Comprobante recibido fuera de MaxiNego.',verify:'Verificá el anticipo fuera de MaxiNego.'})[confirmation.action]}</p>}<label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={attested} onChange={e=>setAttested(e.target.checked)} className="size-4 mt-1 shrink-0"/>{pilot?'Confirmo que es exclusivamente una simulación.':confirmation.type==='create'?'Confirmo que he recibido y verificado el anticipo indicado.':'Confirmo la operación solicitada.'}</label><div className="flex flex-wrap gap-2"><button className={primary} disabled={!attested||busy||failed} onClick={confirm}>{pilot?'Confirmar operación de prueba':'Confirmar operación'}</button><button className={button} disabled={busy} onClick={reset}>Cancelar</button></div></section>}
 </div>;
}
export function BillarReservations({tenantId,userId}:{tenantId:string;userId:string}){
 return <BillarReservationsView pilot={isBilliardsPilot(tenantId)} actions={{read:s=>loadBillarAgenda(tenantId,userId,s),slots:(c,s)=>loadBillarSlots(tenantId,userId,c,s),create:(r,s)=>createBillarReservation(tenantId,userId,r,s),act:(a,r,s)=>actBillarReservation(tenantId,userId,a,r,s)}}/>;
}
