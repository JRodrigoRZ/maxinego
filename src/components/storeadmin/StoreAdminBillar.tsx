import React,{useEffect,useRef,useState} from 'react';
import {Clock,Plus,RefreshCw,Save,Settings,CheckCircle2} from 'lucide-react';
import type {Store} from '../../types';
import {isBilliardsPilot,billiardsDays,centsFromBs,formatBilliardsRate,formatBilliardsTime,validateTable,validateWeek,type BilliardsDay,type BilliardsState,type BilliardsTable,type BilliardsTableInput} from '../../lib/billiardsConfiguration';
import {addBilliardsTable,initBilliards,loadBilliards,saveBilliardsSchedule,updateBilliardsTable} from '../../lib/billiardsConfigurationService';

const BillarReports=React.lazy(()=>import('./BillarReports').then(m=>({default:m.BillarReports})));
const BillarLiveRoom=React.lazy(()=>import('./BillarLiveRoom').then(m=>({default:m.BillarLiveRoom})));
const BillarReservations=React.lazy(()=>import('./BillarReservations').then(m=>({default:m.BillarReservations})));
const box='min-w-0 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-[#263653] dark:bg-slate-900/50';
const muted='text-sm text-slate-600 dark:text-slate-400';
const button='min-h-11 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold inline-flex items-center justify-center gap-2 dark:border-slate-700 disabled:opacity-45';
const primary='min-h-11 rounded-lg bg-blue-600 text-white px-3 py-2 text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-45';
const input='min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2 py-2 text-base dark:bg-slate-950 dark:border-slate-700';
const timeOptions=Array.from({length:96},(_,i)=>i*15);
const weekdays=billiardsDays;
type Actions={
 read:(s:AbortSignal)=>Promise<BilliardsState>;init:(s:AbortSignal)=>Promise<BilliardsState>;
 saveSchedule:(revision:string,days:BilliardsDay[],s:AbortSignal)=>Promise<BilliardsState>;
 addTable:(revision:string,input:BilliardsTableInput,s:AbortSignal)=>Promise<BilliardsState>;
 updateTable:(revision:string,id:string,input:BilliardsTableInput,s:AbortSignal)=>Promise<BilliardsState>;
};
type Editor={id:string|null;name:string;rate:string;enabled:boolean};
export function BillarConfigurationView({actions,reservations,room,reports,pilot=true,native=false}:{actions:Actions;pilot?:boolean;reservations?:React.ReactNode;room?:React.ReactNode;reports?:React.ReactNode;native?:boolean}){
 const [state,setState]=useState<BilliardsState|null>(null),[tab,setTab]=useState<'tables'|'schedule'|'reservations'|'room'|'reports'>('tables');
 const [schedule,setSchedule]=useState<BilliardsDay[]>([]),[editor,setEditor]=useState<Editor|null>(null);
 const [busy,setBusy]=useState(true),[failed,setFailed]=useState(false),[message,setMessage]=useState(''),[confirmInit,setConfirmInit]=useState(false);
 const [formError,setFormError]=useState('');
 const current=useRef(actions);current.current=actions;
 const controller=useRef<AbortController|null>(null),inFlight=useRef(true);
 const cfg=state?.config;
 const dirtySchedule=!!cfg&&JSON.stringify(schedule)!==JSON.stringify(cfg.schedule);
 const dirty=!!editor||dirtySchedule;
 function run(operation:(s:AbortSignal)=>Promise<BilliardsState>,success='',reload=false){
  if(inFlight.current&&!reload)return;
  controller.current?.abort();const c=new AbortController();controller.current=c;inFlight.current=true;
  setBusy(true);setFailed(false);setFormError('');setMessage('');setConfirmInit(false);
  void operation(c.signal).then(result=>{
   if(!c.signal.aborted){setState(result);setSchedule(result.config?.schedule??[]);setEditor(null);setMessage(success)}
  },()=>{
   if(!c.signal.aborted){setFailed(true);setMessage('No se pudo confirmar la operación. Actualizá antes de volver a guardar.')}
  }).finally(()=>{if(!c.signal.aborted){setBusy(false);inFlight.current=false}});
 }
 useEffect(()=>{run(s=>current.current.read(s),'',true);return()=>{controller.current?.abort();inFlight.current=false}},[]);
 function changeTab(t:'tables'|'schedule'|'reservations'|'room'|'reports'){if(t===tab)return;if(dirty){setFormError('Guardá o descartá los cambios antes de cambiar de sección.');return}setTab(t);setFormError('')}
 function edit(t?:BilliardsTable){
  if(dirty)return;
  setFormError('');
  setEditor(t?{id:t.id,name:t.name,rate:String(t.rate_cents/100),enabled:t.enabled}:{id:null,name:'Mesa '+String((state?.tables.length??0)+1).padStart(2,'0'),rate:pilot?'25':'',enabled:false});
 }
 function saveTable(){
  if(!cfg||!editor||failed||busy)return;
  try{
   const value=validateTable({name:editor.name,rate_cents:centsFromBs(editor.rate),enabled:editor.enabled}),id=editor.id;
   if(state?.tables.some(t=>t.id!==id&&t.name.toLowerCase()===value.name.toLowerCase()))throw Error('Ya existe una mesa con ese nombre.');
   run(s=>id?current.current.updateTable(cfg.revision,id,value,s):current.current.addTable(cfg.revision,value,s),'Mesa guardada y verificada.');
  }catch(e){setFormError((e as Error).message)}
 }
 function setDay(i:number,patch:Partial<BilliardsDay>){setSchedule(prev=>prev.map((d,k)=>k===i?{...d,...patch}:d));setFormError('')}
 function saveWeek(){
  if(!cfg||failed||busy)return;
  try{const value=validateWeek(schedule);run(s=>current.current.saveSchedule(cfg.revision,value,s),'Horario semanal guardado y verificado.')}
  catch(e){setFormError((e as Error).message)}
 }
 function discard(){setSchedule(cfg?.schedule??[]);setEditor(null);setFormError('')}
 return <div className="min-w-0 space-y-4">
  <header className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="text-xl sm:text-2xl font-bold">MaxiNego Billar</h2><p className={muted+' mt-1'}>Mesas, tarifas y horarios del salón.</p></div><span className="rounded-md bg-indigo-100 px-2 py-1 text-xs font-bold text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200">{pilot?'PILOTO 4D':native?'BILLAR':'MÓDULO HABILITADO'}</span></header>
  <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-200">{pilot?'Solo Laboratorio. La configuración, las reservas y partidas simuladas se guardan en el servidor. No hay reservas públicas, pedidos ni cobros reales.':'Gestión interna del salón: reservas en recepción, partidas y cuentas. Los pagos se comprueban fuera de MaxiNego. No se procesan cobros, consultas públicas ni pedidos; el inventario se gestiona aparte.'}</p>
  <div className="flex flex-wrap items-center justify-between gap-2"><p className={muted}>{cfg?'Último guardado: '+new Date(cfg.updated_at).toLocaleString('es-BO',{timeZone:'America/La_Paz',hourCycle:'h23'}):pilot?'Configuración de prueba':'Sin configurar'}</p><button className={button} disabled={busy||dirty&&!failed} onClick={()=>run(s=>current.current.read(s),'',true)}><RefreshCw className="size-4"/>Actualizar datos</button></div>
  {busy&&<p role="status" className={muted}>Verificando configuración…</p>}
  {message&&<p role={failed?'alert':'status'} className={'rounded-lg p-3 text-sm '+(failed?'bg-rose-50 text-rose-900 dark:bg-rose-950 dark:text-rose-200':'bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200')}>{message}</p>}
  {formError&&<p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-900 dark:bg-rose-950 dark:text-rose-200">{formError}</p>}
  {state&&!cfg&&!failed&&<section className={box+' space-y-3'}><h3 className="font-bold">{pilot?'Prepará tu salón de prueba':'Prepará tu salón'}</h3><p className={muted}>Iniciá con todos los días cerrados y sin mesas. Luego podrás cargar el salón a tu medida.</p>{confirmInit?<div className="space-y-2"><p className="text-sm font-semibold">{pilot?'¿Inicializar Billar únicamente en el Laboratorio?':'¿Inicializar Billar para este comercio?'}</p><div className="flex flex-wrap gap-2"><button className={primary} disabled={busy} onClick={()=>run(s=>current.current.init(s),pilot?'Configuración de prueba creada.':'Configuración creada.')}>Confirmar inicialización</button><button className={button} onClick={()=>setConfirmInit(false)}>Cancelar</button></div></div>:<button className={primary} disabled={busy} onClick={()=>setConfirmInit(true)}>Inicializar Billar</button>}</section>}
  {cfg&&state&&<>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{[['Mesas registradas',state.tables.length],['Mesas habilitadas',state.tables.filter(t=>t.enabled).length],['Días abiertos',cfg.schedule.filter(d=>d.enabled).length]].map(([label,n])=><div className={box+' p-3'} key={label}><p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">{label}</p><strong className="block text-2xl mt-1">{n}</strong></div>)}</div>
    <nav className="flex flex-wrap gap-2" aria-label="Configuración Billar"><button className={tab==='tables'?primary:button} aria-pressed={tab==='tables'} onClick={()=>changeTab('tables')}>Mesas y tarifas</button><button className={tab==='schedule'?primary:button} aria-pressed={tab==='schedule'} onClick={()=>changeTab('schedule')}><Clock className="size-4"/>Horario semanal</button>{reservations&&<button className={tab==='reservations'?primary:button} aria-pressed={tab==='reservations'} onClick={()=>changeTab('reservations')}>{pilot?'Reservas (piloto)':'Reservas'}</button>}{room&&<button className={tab==='room'?primary:button} aria-pressed={tab==='room'} onClick={()=>changeTab('room')}>Sala en vivo</button>}{reports&&<button className={tab==='reports'?primary:button} aria-pressed={tab==='reports'} onClick={()=>changeTab('reports')}>Reportes</button>}</nav>
    {dirty&&<div className="flex flex-wrap justify-between items-center gap-2 rounded-lg bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-200 p-3"><span className="text-sm font-semibold">Cambios sin guardar</span><button className={button} disabled={busy} onClick={discard}>Descartar cambios</button></div>}
    {tab==='reports'?reports:tab==='room'?room:tab==='reservations'?reservations:tab==='tables'?<section className={box+' space-y-3'}>
     <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="font-bold">Mesas del salón</h3><p className={muted}>{pilot?'Hasta 12 mesas de prueba.':'Hasta 12 mesas.'} La tarifa se registra en bolivianos por hora.</p></div><button className={primary} onClick={()=>edit()} disabled={busy||failed||dirty||state.tables.length>=12}><Plus className="size-4"/>Agregar mesa</button></div>
     {state.tables.length===0&&!editor&&<p className={muted}>Todavía no hay mesas registradas.</p>}
     {editor&&<div className="rounded-lg border border-blue-300 bg-white p-3 space-y-3 dark:border-blue-800 dark:bg-slate-950"><h4 className="font-semibold">{editor.id?'Editar mesa':'Nueva mesa'}</h4>
      <div className="grid gap-3 sm:grid-cols-2"><label className="block text-sm font-semibold">Nombre de mesa<input className={input+' mt-1'} value={editor.name} maxLength={40} onChange={e=>setEditor({...editor,name:e.target.value})} disabled={busy||failed}/></label><label className="block text-sm font-semibold">Tarifa por hora (Bs)<input inputMode="decimal" className={input+' mt-1'} value={editor.rate} onChange={e=>setEditor({...editor,rate:e.target.value})} disabled={busy||failed}/></label></div>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1 size-4 shrink-0" checked={editor.enabled} onChange={e=>setEditor({...editor,enabled:e.target.checked})} disabled={busy||failed}/>{pilot?'Habilitar mesa para futuras pruebas de reserva':'Habilitar mesa para reservas y partidas'}</label>
      <div className="flex flex-wrap gap-2"><button className={primary} disabled={busy||failed} onClick={saveTable}><Save className="size-4"/>Guardar mesa</button><button className={button} disabled={busy} onClick={discard}>Cancelar edición</button></div>
     </div>}
     <div className="grid gap-3 sm:grid-cols-2">{state.tables.map(t=><article key={t.id} className="min-w-0 rounded-lg border border-slate-200 p-3 dark:border-slate-700 bg-white dark:bg-slate-950/40">
      <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-semibold break-words">{t.name}</h4><span className={'text-xs rounded-md px-2 py-1 '+(t.enabled?'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-200':'bg-slate-200 dark:bg-slate-800')}>{t.enabled?'Habilitada':'Fuera de servicio'}</span></div>
      <div aria-hidden className="relative h-16 sm:h-20 rounded-xl border-[5px] border-amber-900 bg-emerald-900 my-3 shadow-inner"><span className="absolute size-2.5 bg-white rounded-full top-1/2 left-1/4"/><span className="absolute size-2.5 bg-amber-300 rounded-full top-1/3 right-1/4"/><span className="absolute size-2.5 bg-rose-400 rounded-full bottom-1/3 right-[30%]"/></div>
      <p className="font-bold text-lg">{formatBilliardsRate(t.rate_cents)} <span className={muted}>/ hora</span></p><p className="text-xs text-slate-500 dark:text-slate-400">Mesa n.º {String(t.table_no).padStart(2,'0')}</p>
      <button className={button+' mt-3 w-full'} disabled={busy||failed||dirty} onClick={()=>edit(t)}><Settings className="size-4"/>Editar mesa</button>
     </article>)}</div>
    </section>:<section className={box+' space-y-3'}>
     <div><h3 className="font-bold">Horario semanal del salón</h3><p className={muted}>Formato 24 h en Bolivia. Marcá «Día siguiente» para cerrar después de medianoche.</p></div>
     <button className={button} disabled={busy||failed} onClick={()=>{setSchedule(prev=>prev.map((d,i)=>({...prev[0],day:i})));setFormError('')}}>Copiar lunes a toda la semana</button>
     <div className="space-y-2">{schedule.map((day,i)=><div key={day.day} className="rounded-lg border border-slate-300 dark:border-slate-700 p-3 space-y-3 bg-white dark:bg-slate-950/30"><div className="flex items-center justify-between gap-2"><strong>{weekdays[i]}</strong><label className="flex gap-2 items-center text-sm"><input type="checkbox" checked={day.enabled} disabled={failed||busy} onChange={e=>setDay(i,e.target.checked?{enabled:true}:day.close<=day.open||day.close>day.open+1440?{enabled:false,open:900,close:1620}:{enabled:false})}/> {day.enabled?'Abierto':'Cerrado'}</label></div>
      {day.enabled&&<><div className="grid grid-cols-2 gap-2"><label className="text-sm font-semibold">Apertura<select aria-label={'Apertura '+weekdays[i]} className={input+' mt-1'} value={day.open} disabled={busy||failed} onChange={e=>setDay(i,{open:Number(e.target.value)})}>{timeOptions.map(v=><option key={v} value={v}>{formatBilliardsTime(v)}</option>)}</select></label>
      <label className="text-sm font-semibold">Cierre<select aria-label={'Cierre '+weekdays[i]} className={input+' mt-1'} value={day.close%1440} disabled={busy||failed} onChange={e=>setDay(i,{close:Number(e.target.value)+(day.close>=1440?1440:0)})}>{timeOptions.map(v=><option key={v} value={v}>{formatBilliardsTime(v)}</option>)}</select></label></div>
      <label className="flex gap-2 items-center text-sm"><input type="checkbox" aria-label={'Cierre al día siguiente '+weekdays[i]} checked={day.close>=1440} disabled={busy||failed} onChange={e=>setDay(i,{close:day.close%1440+(e.target.checked?1440:0)})}/>Cierre al día siguiente</label><p className="text-xs text-slate-600 dark:text-slate-400">{formatBilliardsTime(day.open)} a {formatBilliardsTime(day.close)}{day.close>=1440?' (+1 día)':''}</p></>}
     </div>)}</div>
     <button className={primary+' w-full sm:w-auto'} disabled={!dirtySchedule||busy||failed} onClick={saveWeek}><Save className="size-4"/>Guardar horarios</button>
    </section>}
   </>}
   <section className={box+' flex items-start gap-3'}><CheckCircle2 className="size-5 shrink-0 text-emerald-500"/><div><h3 className="font-bold">{pilot?'Piloto completo':'Control interno del salón'}</h3><p className={muted}>{pilot?'Las cuatro etapas están disponibles para verificar en el Laboratorio. Todas las operaciones son de prueba.':'Configurá el horario y los precios antes de abrir la sala. Las cuentas y reservas son registros internos del comercio.'}</p></div></section>
 </div>;
}
export function StoreAdminBillar({store,userId}:{key?:string;store:Store;userId:string}){
 return <BillarConfigurationView pilot={isBilliardsPilot(store.id)} native={store.store_type==='billar'} reports={<React.Suspense fallback={<p role="status">Cargando reportes…</p>}><BillarReports tenantId={store.id} userId={userId}/></React.Suspense>} room={<React.Suspense fallback={<p role="status">Cargando sala…</p>}><BillarLiveRoom tenantId={store.id} userId={userId}/></React.Suspense>} reservations={<React.Suspense fallback={<p role="status">Cargando reservas…</p>}><BillarReservations tenantId={store.id} userId={userId}/></React.Suspense>} actions={{read:s=>loadBilliards(store.id,userId,s),init:s=>initBilliards(store.id,userId,true,s),saveSchedule:(r,d,s)=>saveBilliardsSchedule(store.id,userId,r,d,s),addTable:(r,d,s)=>addBilliardsTable(store.id,userId,r,d,s),updateTable:(r,id,d,s)=>updateBilliardsTable(store.id,userId,r,id,d,s)}}/>;
}
