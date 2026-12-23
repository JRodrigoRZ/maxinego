import React,{useEffect,useRef,useState} from 'react';
import {RefreshCw,ShieldCheck,Stethoscope,MessageCircle} from 'lucide-react';
import type {Store} from '../../types';
import {validBookingDate} from '../../lib/bookingTime';
import {saludActions,saludBookable,saludCanReschedule,saludDateLabel,saludDay,saludKeys,saludName,saludSlots,saludSpecialties,saludStatuses,saludTime,saludTimeline,saludWeekday,type SaludAppointment,type SaludMode,type SaludSpecialty,type SaludState,type SaludStatus} from '../../lib/saludAgenda';
import {saludAgenda,type SaludCommand} from '../../lib/saludAgendaService';
import {saludWhatsAppDraft,type SaludWhatsAppKind} from '../../lib/saludWhatsApp';

const panel='min-w-0 rounded-xl border border-slate-200 bg-white p-3 sm:p-4 dark:border-[#263653] dark:bg-slate-900/60';
const muted='text-sm text-slate-600 dark:text-slate-400';
const btn='min-h-11 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold dark:border-slate-700 disabled:opacity-45';
const primary='min-h-11 rounded-lg bg-blue-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-45';
const input='w-full min-w-0 min-h-11 rounded-lg border border-slate-300 bg-white px-2 py-2 dark:border-slate-700 dark:bg-slate-950';
const colors:Record<SaludStatus,string>={
 pending:'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950 dark:text-amber-200 dark:border-amber-800',
 confirmed:'bg-blue-100 text-blue-900 border-blue-300 dark:bg-blue-950 dark:text-blue-200 dark:border-blue-800',
 arrived:'bg-cyan-100 text-cyan-900 border-cyan-300 dark:bg-cyan-950 dark:text-cyan-200 dark:border-cyan-800',
 attended:'bg-emerald-100 text-emerald-900 border-emerald-300 dark:bg-emerald-950 dark:text-emerald-200 dark:border-emerald-800',
 absent:'bg-rose-100 text-rose-900 border-rose-300 dark:bg-rose-950 dark:text-rose-200 dark:border-rose-800',
 rejected:'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-600',
};
const verbs:Record<SaludStatus,string>={pending:'Solicitar',confirmed:'Confirmar cita',rejected:'Rechazar cita',arrived:'Registrar llegada',absent:'No asistió',attended:'Marcar atendida'};
const Badge=({status}:{status:SaludStatus})=><span className={'inline-flex rounded-md border px-2 py-1 text-xs font-semibold whitespace-nowrap '+colors[status]}>{saludStatuses[status]}</span>;
export function SaludWhatsAppPreview({appointment,kind,onDismiss}:{appointment:SaludAppointment;kind:SaludWhatsAppKind;onDismiss?:()=>void}){
 const [simulatedRevision,setSimulatedRevision]=useState<string|null>(null);
 const draft=saludWhatsAppDraft(appointment,kind);
 if(!draft)return null;
 const noticeKey=appointment.id+':'+appointment.revision+':'+kind;
 const simulated=simulatedRevision===noticeKey;
 return <section aria-label="Aviso de WhatsApp simulado" className="min-w-0 rounded-lg border border-emerald-300 bg-white p-3 space-y-2 dark:border-emerald-800 dark:bg-slate-950/40">
  <div className="flex justify-between items-start gap-2"><div className="flex items-center gap-2"><MessageCircle aria-hidden className="size-5 shrink-0 text-emerald-600 dark:text-emerald-400"/><div><h4 className="font-bold">{kind==='request'?'Avisar al profesional por WhatsApp':'Confirmar al paciente por WhatsApp'}</h4><p className={muted}>Para: {draft.recipient} (ficticio)</p></div></div>{onDismiss&&<button type="button" className={btn} onClick={onDismiss}>Cerrar</button>}</div>
  <div className="rounded-lg bg-emerald-50 p-3 text-sm text-slate-900 dark:bg-emerald-950/50 dark:text-slate-100 break-words">{draft.message}</div>
  <p className={muted}>Vista previa. No contiene datos clínicos ni números reales; no se abre WhatsApp ni se envía un mensaje.</p>
  <button type="button" disabled={simulated} className="min-h-11 w-full sm:w-auto rounded-lg bg-emerald-700 px-3 py-2 text-sm font-bold text-white disabled:opacity-60 flex items-center justify-center gap-2" onClick={()=>setSimulatedRevision(noticeKey)}><MessageCircle className="size-4" aria-hidden/>{simulated?'Aviso simulado':'Simular aviso por WhatsApp'}</button>
  {simulated&&<p role="status" className="text-sm font-semibold text-emerald-700 dark:text-emerald-300">Simulación completada. Ningún mensaje real fue enviado.</p>}
 </section>;
}
type View='home'|'agenda'|'requests'|'booking';
const order=(a:SaludAppointment,b:SaludAppointment)=>a.date.localeCompare(b.date)||a.start_minute-b.start_minute||a.patient_no-b.patient_no;
function DateSelection({day,today,onChange,disabled=false}:{day:string;today:string;onChange:(day:string)=>void;disabled?:boolean}){
 const range=Array.from({length:7},(_,i)=>saludDay(day,i-2));
 return <div className="space-y-2"><div className="grid grid-cols-7 gap-1">{range.map(d=><button key={d} className={'min-h-14 rounded-lg border px-0.5 py-1 text-xs font-semibold '+(d===day?'bg-blue-600 text-white border-blue-600':'border-slate-200 dark:border-slate-700')} aria-pressed={day===d} disabled={disabled} onClick={()=>onChange(d)}><span className="block">{new Intl.DateTimeFormat('es-BO',{weekday:'short',timeZone:'UTC'}).format(new Date(d+'T12:00:00Z'))}</span><b className="text-base">{d.slice(-2)}</b></button>)}</div><div className="flex items-center gap-2"><label className="text-sm font-semibold flex-1 min-w-0">Fecha<input className={input+' mt-1'} type="date" value={day} disabled={disabled} onChange={e=>{if(validBookingDate(e.target.value))onChange(e.target.value)}}/></label><button className={btn+' mt-6'} disabled={disabled} onClick={()=>onChange(today)}>Hoy</button></div></div>;
}
function AgendaList({rows,select,busy}:{rows:SaludAppointment[];select:(r:SaludAppointment)=>void;busy:boolean}){
 if(!rows.length)return <p className={muted+' py-5 text-center'}>No hay citas para mostrar en esta vista.</p>;
 return <div className="divide-y divide-slate-200 dark:divide-slate-700">{[...rows].sort(order).map(r=><button key={r.id} type="button" disabled={busy} onClick={()=>select(r)} className="w-full grid grid-cols-[3.5rem_minmax(0,1fr)_auto] gap-2 sm:gap-4 items-center text-left py-3 disabled:opacity-50">
  <div className="font-bold tabular-nums">{saludTime(r.start_minute)}<span className="block text-xs font-normal text-slate-500 dark:text-slate-400">{r.duration_minutes} min</span></div>
  <div className="min-w-0"><b className="block text-sm sm:text-base">{saludName(r.patient_no)}</b><span className={muted+' block break-words'}>{saludSpecialties[r.specialty].service}</span><span className="text-xs text-slate-500 dark:text-slate-400">{saludSpecialties[r.specialty].professional} · {saludDateLabel(r.date)}</span></div><Badge status={r.status}/>
 </button>)}</div>;
}
export function SaludTimelineView({rows,keys,status,select,busy}:{rows:SaludAppointment[];keys:SaludSpecialty[];status:SaludStatus|'all';select:(r:SaludAppointment)=>void;busy:boolean}){
 const rejected=rows.filter(a=>a.status==='rejected'&&keys.includes(a.specialty)&&(status==='all'||status==='rejected'));
 return <div className="space-y-3">
  <p className={muted}>Compará turnos simultáneos. En celular deslizá las columnas o elegí un solo profesional.</p>
  <div className="flex flex-wrap gap-1">{(Object.keys(saludStatuses) as SaludStatus[]).filter(s=>s!=='rejected').map(s=><span key={s}><Badge status={s}/></span>)}</div>
  {status!=='all'&&<p className={muted}>Los otros estados se atenúan para conservar la referencia de ocupación.</p>}
  {([['Mañana',540,720],['Tarde',840,1080]] as const).map(([label,start,end])=>{
   const rowsCount=(end-start)/15,blocks=saludTimeline(rows,keys,start,end,status);
   return <section key={label} className="space-y-2"><h4 className="font-bold">{label} <span className={muted+' font-normal'}>{saludTime(start)}–{saludTime(end)}</span></h4>
   <div className="max-w-full min-w-0 overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700" tabIndex={0} role="region" aria-label={'Agenda por profesional '+label}>
   <div className="relative grid bg-slate-50 dark:bg-slate-950/50" style={{gridTemplateColumns:`56px repeat(${keys.length},minmax(145px,1fr))`,gridTemplateRows:`54px repeat(${rowsCount},35px)`,minWidth:56+145*keys.length}}>
    <div className="sticky left-0 z-20 col-start-1 row-start-1 flex items-center justify-center text-xs font-bold border-b border-r bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700">Hora</div>
    {keys.map((key,i)=><div key={key} className="row-start-1 border-b border-r p-2 min-w-0 flex justify-center flex-col bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700" style={{gridColumn:i+2}}><b className="text-sm leading-tight">{saludSpecialties[key].professional}</b><span className="text-xs text-slate-600 dark:text-slate-400">{saludSpecialties[key].area}</span></div>)}
    {Array.from({length:rowsCount},(_,i)=>{const n=start+15*i;return <React.Fragment key={i}><div aria-hidden className="sticky left-0 z-10 col-start-1 border-r border-b text-xs font-semibold text-center pt-1 bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800" style={{gridRow:i+2}}>{n%30===0?saludTime(n):''}</div>{keys.map((key,col)=><div key={key} aria-hidden className={'border-r border-b border-slate-200 dark:border-slate-800 '+(n%60===0?'border-t border-t-slate-300 dark:border-t-slate-700':'')} style={{gridRow:i+2,gridColumn:col+2}}/>)}</React.Fragment>})}
    {blocks.map(b=><button key={b.appointment.id} type="button" disabled={busy} className={'z-[1] overflow-hidden text-left flex flex-col justify-center gap-0.5 rounded-md border m-0.5 px-2 py-1 leading-tight min-w-0 '+colors[b.appointment.status]+(b.dim?' opacity-45 hover:opacity-100 focus:opacity-100':'')} style={{gridColumn:b.column,gridRow:`${b.row} / span ${b.span}`}} onClick={()=>select(b.appointment)} aria-label={saludName(b.appointment.patient_no)+' '+saludSpecialties[b.appointment.specialty].professional+' '+saludTime(b.appointment.start_minute)+' '+saludStatuses[b.appointment.status]}><b className="text-xs truncate max-w-full">{saludName(b.appointment.patient_no)}</b><span className="text-xs tabular-nums">{saludTime(b.appointment.start_minute)}–{saludTime(b.appointment.start_minute+b.appointment.duration_minutes)}</span><span className="text-[11px] font-bold">{saludStatuses[b.appointment.status]}</span></button>)}
   </div></div></section>;
  })}
  {rejected.length>0&&<section><h4 className="font-bold">Rechazadas (no ocupan horario)</h4><AgendaList rows={rejected} select={select} busy={busy}/></section>}
 </div>;
}

export function SaludPilotView({call}:{call:(cmd:SaludCommand,signal:AbortSignal)=>Promise<SaludState>}){
 const [state,setState]=useState<SaludState|null>(null),[view,setView]=useState<View>('home'),[day,setDay]=useState(''),[mode,setMode]=useState<SaludMode>('reception'),[compare,setCompare]=useState(false);
 const [professional,setProfessional]=useState<SaludSpecialty|'all'>('all'),[status,setStatus]=useState<SaludStatus|'all'>('all');
 const [specialty,setSpecialty]=useState<SaludSpecialty>('nut'),[bookingDate,setBookingDate]=useState(''),[minute,setMinute]=useState<number|null>(null);
 const [selected,setSelected]=useState<string|null>(null),[identity,setIdentity]=useState(false),[detailEdit,setDetailEdit]=useState(false),[newDate,setNewDate]=useState(''),[newMinute,setNewMinute]=useState<number|null>(null);
 const [busy,setBusy]=useState(true),[failed,setFailed]=useState(false),[message,setMessage]=useState(''),[created,setCreated]=useState<string|null>(null),[confirmationNotice,setConfirmationNotice]=useState<string|null>(null);
 const requestId=useRef<string|null>(null),request=useRef<AbortController|null>(null),inFlight=useRef(false),current=useRef(call),dialog=useRef<HTMLDialogElement>(null);
 current.current=call;
 function run(cmd:SaludCommand,success='',after?:(s:SaludState)=>void){
  if(inFlight.current)return;
  inFlight.current=true;const c=new AbortController();request.current=c;setBusy(true);setFailed(false);setMessage('');
  void current.current(cmd,c.signal).then(s=>{
   if(c.signal.aborted)return;
   setState(s);setDay(v=>v||s.today);setBookingDate(v=>v||s.today);
   if(cmd.action==='read'&&requestId.current&&s.appointments.some(a=>a.id===requestId.current)){setCreated(requestId.current);setView('booking')}
   setMessage(success);after?.(s);
  }).catch(e=>{if(!c.signal.aborted){setFailed(true);setState(null);setSelected(null);setMessage(e instanceof Error?e.message:'No se confirmó la operación. Actualizá antes de repetir.')}}).finally(()=>{if(!c.signal.aborted){inFlight.current=false;setBusy(false)}});
 }
 useEffect(()=>{run({action:'read',input:{}});return()=>{request.current?.abort();inFlight.current=false}},[]);
 const item=state?.appointments.find(a=>a.id===selected);
 useEffect(()=>{const el=dialog.current;if(!el)return;if(item&&!el.open)el.showModal();else if(!item&&el.open)el.close()},[item?.id]);
 const open=(r:SaludAppointment)=>{setSelected(r.id);setIdentity(false);setDetailEdit(false);setNewDate(r.date);setNewMinute(null)};
 const close=()=>{if(busy)return;setSelected(null);setIdentity(false);setDetailEdit(false)};
 const goto=(v:View)=>{setSelected(null);setConfirmationNotice(null);setView(v)};
 const listDay=state?.appointments.filter(a=>a.date===day)??[];
 const filtered=listDay.filter(a=>(professional==='all'||a.specialty===professional)&&(status==='all'||a.status===status));
 const pending=state?.appointments.filter(a=>a.status==='pending')??[];
 const bookingSlots=state&&bookingDate?saludSlots(state,specialty,bookingDate):[];
 const newSlots=item&&state&&newDate?saludSlots(state,item.specialty,newDate,item.id).filter(s=>!(newDate===item.date&&s.minute===item.start_minute)):[];
 const createdAppointment=state?.appointments.find(a=>a.id===created);
 const confirmedNotice=state?.appointments.find(a=>a.id===confirmationNotice&&a.status==='confirmed');
 const blocked=busy||failed||!state;
 function create(){
  if(blocked||minute===null||!bookingSlots.find(s=>s.minute===minute&&s.available))return;
  const id=requestId.current??crypto.randomUUID();requestId.current=id;
  run({action:'create',input:{id,specialty,date:bookingDate,start_minute:minute}},'Solicitud ficticia registrada.',()=>{setCreated(id);setMinute(null)});
 }
 function transition(target:SaludStatus){
  if(!item||blocked||!saludActions(item,mode).includes(target)||(target==='arrived'&&!identity))return;
  run({action:'transition',input:{id:item.id,revision:item.revision,target,mode,identity_verified:target==='arrived'||target==='attended'}},'Estado actualizado: '+saludStatuses[target],s=>{setSelected(null);if(target==='confirmed'&&s.appointments.some(a=>a.id===item.id&&a.status==='confirmed'))setConfirmationNotice(item.id)});
 }
 function reschedule(){
  if(!item||blocked||!saludCanReschedule(item,mode)||newMinute===null||!newSlots.find(s=>s.minute===newMinute&&s.available))return;
  run({action:'reschedule',input:{id:item.id,revision:item.revision,date:newDate,start_minute:newMinute,mode:'reception'}},'Cita reprogramada sin duplicados.',s=>{setSelected(null);setDay(newDate);setView('agenda');if(s.appointments.some(a=>a.id===item.id&&a.status==='confirmed'))setConfirmationNotice(item.id)});
 }
 return <div className="space-y-3 min-w-0">
  <header className="flex flex-wrap justify-between gap-2 items-start"><div className="min-w-0"><h2 className="text-xl sm:text-2xl font-bold flex items-center gap-2"><Stethoscope className="size-5 text-blue-500"/> MaxiNego Salud</h2><p className={muted}>Agenda y recepción · Piloto 1A · Laboratorio</p></div><button className={btn+' flex items-center gap-2'} disabled={busy} onClick={()=>run({action:'read',input:{}},'Agenda actualizada.')}><RefreshCw className="size-4"/>Actualizar</button></header>
  <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-200">Prueba privada, sin alta real del rubro Salud. Solo identidades ficticias generadas por el servidor. No hay citas públicas, datos clínicos, envíos por WhatsApp ni cobros reales.</div>
  <div className="flex flex-wrap items-center gap-2"><label className="text-sm font-semibold">Rol simulado<select className={input+' mt-1'} value={mode} disabled={busy||!!item} onChange={e=>setMode(e.target.value as SaludMode)}><option value="reception">Recepción</option><option value="professional">Profesional</option></select></label><span className={muted+' max-w-sm'}>La selección simula el flujo; los permisos clínicos reales se diseñarán en Salud 1B.</span></div>
  {message&&<p role={failed?'alert':'status'} className={'rounded-lg p-3 text-sm '+(failed?'bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-200':'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200')}>{message}</p>}
  {busy&&!state&&<p role="status" className={panel}>Cargando agenda de prueba…</p>}
  {failed&&!state&&<div className={panel+' '+muted}>Actualizá para recuperar el estado confirmado por el servidor antes de repetir una operación.</div>}
  {state&&<>
   {confirmedNotice&&<SaludWhatsAppPreview appointment={confirmedNotice} kind="confirmation" onDismiss={()=>setConfirmationNotice(null)}/>}
   <nav aria-label="Salud" className="grid grid-cols-2 sm:flex gap-2">{([['home','Inicio'],['agenda','Agenda'],['requests','Solicitudes ('+pending.length+')'],['booking','Simular cita']] as const).map(([v,label])=><button key={v} disabled={busy} onClick={()=>goto(v)} aria-pressed={v===view} className={v===view?primary:btn}>{label}</button>)}</nav>
   {view==='home'&&<><div className="flex justify-between items-center gap-2"><h3 className="font-bold">Recepción · {saludDateLabel(day)}</h3><button className={btn} disabled={busy} onClick={()=>setDay(state.today)}>Hoy</button></div>
   <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">{([['all','Citas del día'],['pending','Pendientes'],['confirmed','Confirmadas'],['attended','Atendidas']] as const).map(([k,label])=><button key={k} className={panel+' text-left'} disabled={busy} onClick={()=>{setStatus(k);setProfessional('all');setCompare(false);setView('agenda')}}><span className={muted}>{label}</span><b className="block text-2xl">{listDay.filter(a=>k==='all'||a.status===k).length}</b></button>)}</div>
   <section className={panel+' space-y-2'}><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">Agenda del día</h3><button className={btn} disabled={busy} onClick={()=>{setStatus('all');setProfessional('all');setCompare(true);goto('agenda')}}>Comparar profesionales</button></div><AgendaList rows={listDay} select={open} busy={busy}/></section>
   <section className={panel+' flex gap-3 items-start'}><ShieldCheck className="size-5 text-emerald-500 shrink-0"/><div><b>Expedientes Salud 1B</b><p className={muted}>Las citas atendidas se pueden vincular al expediente de prueba. Se requiere una cuenta clínica independiente del rol comercial.</p><a href="/#/salud/expedientes" className={primary+' inline-flex items-center mt-2'}>Abrir expedientes de prueba</a></div></section></>}
   {view==='agenda'&&<section className={panel+' space-y-3'}><h3 className="font-bold">Agenda · horario de Bolivia, 24 h</h3><DateSelection day={day} today={state.today} onChange={setDay} disabled={busy}/>
    <div className="grid grid-cols-2 gap-2"><button aria-pressed={!compare} disabled={busy} className={!compare?primary:btn} onClick={()=>setCompare(false)}>Lista general</button><button aria-pressed={compare} disabled={busy} className={compare?primary:btn} onClick={()=>setCompare(true)}>Por profesional</button></div>
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2"><label className="text-sm font-semibold">Profesional<select className={input+' mt-1'} value={professional} disabled={busy} onChange={e=>setProfessional(e.target.value as SaludSpecialty|'all')}><option value="all">Todos</option>{saludKeys.map(k=><option key={k} value={k}>{saludSpecialties[k].professional} – {saludSpecialties[k].area}</option>)}</select></label><label className="text-sm font-semibold">Estado<select className={input+' mt-1'} value={status} disabled={busy} onChange={e=>setStatus(e.target.value as SaludStatus|'all')}><option value="all">Todos</option>{Object.entries(saludStatuses).map(([k,v])=><option value={k} key={k}>{v}</option>)}</select></label></div>
    <p className={muted}>{filtered.length} citas · {saludDateLabel(day)}</p>
    {compare&&saludWeekday(day)?<SaludTimelineView rows={listDay} keys={professional==='all'?saludKeys:[professional]} status={status} select={open} busy={busy}/>:<AgendaList rows={filtered} select={open} busy={busy}/>}
   </section>}
   {view==='requests'&&<section className={panel}><h3 className="font-bold">Solicitudes pendientes · {pending.length}</h3><p className={muted}>Estas solicitudes necesitan confirmación de recepción o del profesional simulado.</p><AgendaList rows={pending} select={open} busy={busy}/></section>}
   {view==='booking'&&<section className={panel+' space-y-3'}><div><h3 className="font-bold text-lg">Vista del paciente de prueba</h3><p className={muted}>Simulación de solicitud sin crear cuenta. El identificador se genera automáticamente; no se ingresan datos reales.</p></div>
   {createdAppointment?<div className="space-y-3 rounded-lg border border-emerald-300 bg-emerald-50 p-3 dark:border-emerald-800 dark:bg-emerald-950/30"><strong>Solicitud registrada: {saludName(createdAppointment.patient_no)}</strong><p className={muted}>{saludSpecialties[createdAppointment.specialty].service} · {saludDateLabel(createdAppointment.date)} · {saludTime(createdAppointment.start_minute)}</p><Badge status={createdAppointment.status}/>{createdAppointment.status==='pending'&&<SaludWhatsAppPreview appointment={createdAppointment} kind="request"/>}<div className="flex flex-wrap gap-2"><button className={primary} disabled={busy} onClick={()=>goto('requests')}>Ver solicitudes</button><button className={btn} disabled={busy} onClick={()=>{requestId.current=null;setCreated(null);setMinute(null)}}>Simular otra cita</button></div></div>:<>
   <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">{saludKeys.map(k=><button key={k} type="button" disabled={busy} aria-pressed={specialty===k} onClick={()=>{setSpecialty(k);setMinute(null)}} className={'rounded-xl border p-3 text-left min-w-0 '+(specialty===k?'border-blue-500 bg-blue-50 dark:bg-blue-950/30':'border-slate-200 dark:border-slate-700')}><b className="block">{saludSpecialties[k].service}</b><span className={muted+' block'}>{saludSpecialties[k].professional} · {saludSpecialties[k].duration} min</span><span className="font-bold text-blue-600 dark:text-blue-300">Bs {saludSpecialties[k].price} <small className={muted}>de ejemplo</small></span></button>)}</div>
   <label className="block text-sm font-semibold">Fecha de prueba<input className={input+' mt-1'} type="date" min={state.today} max={saludDay(state.today,30)} value={bookingDate} disabled={busy} onChange={e=>{setBookingDate(e.target.value);setMinute(null)}}/></label>
   <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">{bookingSlots.map(s=><button className={minute===s.minute?primary:btn} disabled={busy||!s.available} key={s.minute} aria-pressed={minute===s.minute} onClick={()=>setMinute(s.minute)}>{saludTime(s.minute)}{!s.available&&<span className="block text-[10px]">Ocupado</span>}</button>)}</div>
   {!bookingDate||!saludBookable(bookingDate,state.today)?<p className={muted}>Elegí un día hábil dentro de los próximos 30 días.</p>:null}
   <div className="rounded-lg bg-slate-100 dark:bg-slate-800 p-3 text-sm"><b>Identidad ficticia automática</b><p className={muted}>No se solicita nombre, teléfono, correo, diagnóstico ni notas clínicas.</p></div>
   <button className={primary+' w-full sm:w-auto'} disabled={blocked||minute===null||!bookingSlots.find(s=>s.minute===minute&&s.available)} onClick={create}>Solicitar cita de prueba</button>
   </>}</section>}
  </>}
  <dialog ref={dialog} className="w-[calc(100%_-_24px)] max-w-lg max-h-[90dvh] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 p-4 backdrop:bg-black/70" onCancel={e=>{e.preventDefault();close()}}>
   {item&&state&&<div className="space-y-3"><div className="flex justify-between gap-2 items-start"><div><h3 className="font-bold text-lg">{saludName(item.patient_no)}</h3><Badge status={item.status}/></div><button className={btn} disabled={busy} onClick={close}>Cerrar</button></div>
    <dl className="grid grid-cols-[6rem_minmax(0,1fr)] gap-2 text-sm"><dt className={muted}>Servicio</dt><dd>{saludSpecialties[item.specialty].service}</dd><dt className={muted}>Profesional</dt><dd>{saludSpecialties[item.specialty].professional}</dd><dt className={muted}>Horario</dt><dd>{item.date} · {saludTime(item.start_minute)}–{saludTime(item.start_minute+item.duration_minutes)}</dd><dt className={muted}>Identidad</dt><dd>{item.identity_verified?'Verificada (ficticia)':'Pendiente de verificación'}</dd></dl>
    {detailEdit?<div className="space-y-2 border-t border-slate-200 dark:border-slate-700 pt-3"><h4 className="font-bold">Reprogramar sin duplicar cita</h4><label className="block text-sm font-semibold">Nueva fecha<input className={input+' mt-1'} type="date" min={state.today} max={saludDay(state.today,30)} value={newDate} disabled={busy} onChange={e=>{setNewDate(e.target.value);setNewMinute(null)}}/></label><div className="grid grid-cols-3 gap-2">{newSlots.map(s=><button key={s.minute} className={s.minute===newMinute?primary:btn} aria-pressed={s.minute===newMinute} disabled={busy||!s.available} onClick={()=>setNewMinute(s.minute)}>{saludTime(s.minute)}</button>)}</div><div className="flex gap-2 flex-wrap"><button className={primary} disabled={busy||newMinute===null} onClick={reschedule}>Guardar cambio</button><button className={btn} disabled={busy} onClick={()=>setDetailEdit(false)}>Volver</button></div></div>:<>
    {saludActions(item,mode).includes('arrived')&&<label className="flex gap-2 text-sm items-center"><input type="checkbox" checked={identity} disabled={busy} onChange={e=>setIdentity(e.target.checked)}/>Identidad verificada en persona (simulación)</label>}
    <div className="flex flex-wrap gap-2">{saludActions(item,mode).map(target=><button className={target==='rejected'||target==='absent'?btn:primary} key={target} disabled={busy||(target==='arrived'&&!identity)} onClick={()=>transition(target)}>{verbs[target]}</button>)}{saludCanReschedule(item,mode)&&<button className={btn} disabled={busy} onClick={()=>setDetailEdit(true)}>Reprogramar</button>}</div>
    {item.status==='confirmed'&&<SaludWhatsAppPreview appointment={item} kind="confirmation"/>}
    {saludActions(item,mode).length===0&&['pending','confirmed','arrived'].includes(item.status)&&<p className={muted}>Cerrá esta ficha y elegí el rol simulado {item.status==='arrived'?'Profesional':'Recepción'} para continuar.</p>}
    </>}
    <p className={muted}>No hay expediente clínico en esta fase.</p>
   </div>}
  </dialog>
 </div>;
}
export function StoreAdminSalud({store,userId}:{store:Store;userId:string}){
 return <SaludPilotView call={(cmd,signal)=>saludAgenda(store.id,userId,cmd,signal)}/>;
}
