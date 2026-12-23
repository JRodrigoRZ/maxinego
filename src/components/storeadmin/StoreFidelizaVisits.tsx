import React,{useEffect,useRef,useState} from 'react';
import {Gift,RefreshCw,ShieldCheck,Check,ScanLine} from 'lucide-react';
import type {Store} from '../../types';
import {isCustomerDirectoryPilot,type CustomerEntry} from '../../lib/customerDirectory';
import type {FidelizaCard} from '../../lib/fidelizaPilot';
import {canIssueFor} from '../../lib/fidelizaPilot';
import {makeVisitAttempt,makeLinkedVisitAttempt,linkedVisitReference,VisitRpcError,type VisitAttempt,type VisitCard,type VisitSummary} from '../../lib/fidelizaVisits';
import {identifyFidelizaVisit,loadFidelizaVisits,readFidelizaVisits,recordFidelizaVisit} from '../../lib/fidelizaVisitsService';
import {FidelizaQrReader} from './FidelizaQrReader';
const box='min-w-0 rounded-xl border border-slate-200 dark:border-[#263653] bg-slate-50 dark:bg-slate-900/50 p-3 sm:p-4';
const btn='min-h-11 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm font-semibold disabled:opacity-45';
const primary='min-h-11 rounded-lg bg-blue-600 text-white px-3 py-2 text-sm font-bold disabled:opacity-45';
type VisitActions={
 identify:(token:string,signal:AbortSignal)=>Promise<VisitCard>;
 record:(token:string,attempt:VisitAttempt,signal:AbortSignal)=>Promise<VisitCard>;
 refresh:(signal:AbortSignal)=>Promise<VisitSummary>;
 reload:()=>void;
};
export function FidelizaVisitsView({summary:initial,cards,customers,actions,pilot=true}:{summary:VisitSummary;cards:FidelizaCard[];customers:CustomerEntry[];actions:VisitActions;pilot?:boolean}){
 const [summary,setSummary]=useState(initial),[selected,setSelected]=useState<VisitCard|null>(null),[reference,setReference]=useState('LAB-001');
 const [checked,setChecked]=useState(false),[confirmed,setConfirmed]=useState(false),[delivered,setDelivered]=useState(false),[busy,setBusy]=useState(false),[feedback,setFeedback]=useState(''),[error,setError]=useState('');
 const [mode,setMode]=useState<'linked'|'manual'>('linked'),[source,setSource]=useState('');
 const [attempt,setAttempt]=useState<VisitAttempt|null>(null);
 const token=useRef(''), controller=useRef<AbortController|null>(null);
 useEffect(()=>()=>{controller.current?.abort();token.current=''},[]);
 const profileNames=new Map(customers.filter(canIssueFor).map(c=>[c.profile!.id,c.name]));
 const cardNames=new Map(cards.map(c=>[c.id,profileNames.get(c.profile_id)??'Ficha no disponible']));
 const linkedOperations=customers.find(c=>c.profile?.id===selected?.profile_id)?.operations.filter(o=>
   (o.kind==='order'?o.status==='completado':o.status==='confirmed'&&Date.parse(o.date+'T'+o.start_time.slice(0,5)+':00-04:00')<Date.now())&&
   !(selected?.credited_refs??summary.recent.map(m=>m.reference)).includes(linkedVisitReference(o.kind,o.id)))??[];
 const chosen=linkedOperations.find(o=>o.kind+':'+o.id===source);
 const canOperate=!!selected&&summary.enabled&&profileNames.has(selected.profile_id);
 function clearCard(){token.current='';setSelected(null);setSource('');setAttempt(null);setChecked(false);setConfirmed(false);setDelivered(false);setFeedback('');setError('')}
 async function run(fn:(signal:AbortSignal)=>Promise<void>){
   if(controller.current)return;
   const ctl=new AbortController();controller.current=ctl;setBusy(true);setError('');setFeedback('');
   try{await fn(ctl.signal)}catch(err){if(!ctl.signal.aborted)setError(err instanceof Error?err.message:'No se pudo confirmar la operación.')}
   finally{controller.current=null;if(!ctl.signal.aborted)setBusy(false)}
 }
 function identify(raw:string){if(busy||attempt)return;clearCard();void run(async signal=>{
   const card=await actions.identify(raw,signal);
   if(signal.aborted)return;
   token.current=raw;setSelected(card);setMode(pilot?(card.stamp_mode??'linked'):'linked');
   setFeedback(pilot?'Tarjeta identificada. Verificá la operación de prueba.':'Tarjeta identificada. Verificá al titular y la operación.');
 })}
 async function execute(pending:VisitAttempt,signal:AbortSignal){
   if(!token.current||!selected)throw Error('Identificá la tarjeta primero.');
   setAttempt(pending);
   try{
     const result=await actions.record(token.current,pending,signal);
     if(signal.aborted)return;
     if(result.card_id!==selected.card_id||result.profile_id!==selected.profile_id)throw Error('No se pudo confirmar la tarjeta de la operación.');
     setSelected(result);if(pilot&&result.stamp_mode)setMode(result.stamp_mode);setSource('');setAttempt(null);setChecked(false);setConfirmed(false);setDelivered(false);
     setFeedback(result.replayed?'Este intento ya estaba registrado. No se duplicó.':pending.action!=='redeem'?(selected.compensation_due?'Sello registrado para compensar el ajuste.':'Sello registrado.'):'Canje registrado. Se descontaron los sellos.');
     try{const updated=await actions.refresh(signal);if(!signal.aborted)setSummary(updated)}
     catch{if(!signal.aborted)setError('El saldo se confirmó, pero el historial necesita actualizarse.')}
   }catch(err){
     if(!signal.aborted&&err instanceof VisitRpcError&&err.definitive){
       setAttempt(null);setChecked(false);setConfirmed(false);setDelivered(false);
       if(/cambió|revocado|reemplazado|pausado|autorizado/i.test(err.message)){token.current='';setSelected(null);}
     }
     throw err;
   }
 }
 function submit(action:'stamp'|'redeem'){void run(async signal=>{
   if(!selected||!canOperate||attempt)return;
   const p=action==='stamp'&&(!pilot||mode==='linked')?(chosen?makeLinkedVisitAttempt(selected,chosen.kind,chosen.id,confirmed,checked):null):makeVisitAttempt(selected,action,reference,action==='stamp'?confirmed:delivered,checked);
   if(!p)throw Error('Elegí una operación del historial.');
   await execute(p,signal);
 })}
 function refresh(){if(!attempt){clearCard();actions.reload()}}
 return <div className="space-y-4">
   <header className="flex flex-wrap justify-between gap-3"><div><h2 className="text-xl sm:text-2xl font-bold">Sellos y canjes</h2><p className="text-sm text-slate-500 dark:text-slate-400">{pilot?"Identificá la tarjeta y registrá movimientos de prueba.":"Identificá la tarjeta y registrá sellos o canjes."}</p></div><button className={btn} disabled={busy||!!attempt} onClick={refresh}><RefreshCw className="inline size-4 mr-2" aria-hidden/>Actualizar</button></header>
   <div className="flex gap-2 rounded-lg border border-blue-400/40 bg-blue-50 dark:bg-blue-950/40 p-3 text-sm text-blue-800 dark:text-blue-200"><ShieldCheck className="size-5 shrink-0" aria-hidden/><span>{pilot?'Piloto exclusivo. Vinculá un sello a un pedido completado o a una cita atendida del Laboratorio. Las referencias manuales LAB- siguen siendo simulaciones y usan una tarjeta de prueba distinta.':'Solo se acredita un pedido completado o una cita atendida de este comercio, previa verificación del titular. Cada operación suma una sola vez.'}</span></div>
   <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
     <div className={box}><span className="text-xs text-slate-500 dark:text-slate-400">Sellos registrados</span><strong className="block text-2xl">{summary.issued_stamps}</strong></div>
     <div className={box}><span className="text-xs text-slate-500 dark:text-slate-400">Recompensas disponibles</span><strong className="block text-2xl">{summary.available}</strong></div>
     <div className={box+' col-span-2 sm:col-span-1'}><span className="text-xs text-slate-500 dark:text-slate-400">Canjes realizados</span><strong className="block text-2xl">{summary.redeemed}</strong></div>
   </div>
   {!summary.enabled&&<p className="text-sm rounded-xl border border-slate-300 dark:border-slate-700 p-3">Habilitá el programa y emití una tarjeta desde «Programa y tarjetas» para comenzar.</p>}
   {feedback&&<p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">{feedback}</p>}
   {error&&<p role="alert" className="text-sm text-red-700 dark:text-red-300 rounded-lg border border-red-300/50 p-3">{error}</p>}
   {attempt&&error&&<div className={box+' space-y-2'}><h3 className="font-bold">Confirmación pendiente</h3><p className="text-sm">Reintentá exactamente el mismo movimiento o revisá el historial antes de volver a registrar. Nunca entregues otro premio por un mensaje incierto.</p><button className={primary} disabled={busy} onClick={()=>void run(s=>execute(attempt,s))}>Reintentar mismo intento</button><button className={btn+' ml-2'} disabled={busy} onClick={()=>{clearCard();actions.reload()}}>Revisar historial</button></div>}
   <div className="grid gap-4 xl:grid-cols-2">
     <section className={box+' space-y-3'}><h3 className="font-bold flex gap-2 items-center"><ScanLine className="size-5" aria-hidden/>Identificar tarjeta</h3>
       {!selected?<FidelizaQrReader disabled={busy||!summary.enabled||!!attempt} onToken={identify}/>:<><div className="rounded-xl border border-emerald-400/40 bg-emerald-50 dark:bg-emerald-950/20 p-3 space-y-2"><strong className="block break-words">{profileNames.get(selected.profile_id)??'Ficha no disponible'}</strong><p className="text-sm">{selected.reward}</p><strong className="text-2xl">{selected.balance}</strong><span className="text-sm ml-2">{selected.needs_review?'sellos en revisión':'sellos disponibles'}</span>
       <div className="grid grid-cols-5 gap-2 max-w-72" aria-label="Progreso hacia el próximo premio">{Array.from({length:selected.goal},(_,i)=>{const filled=i<(selected.balance>=selected.goal?selected.goal:selected.balance);return <span key={i} className={'aspect-square rounded-full grid place-items-center border text-sm '+(filled?'bg-emerald-600 text-white border-emerald-600':'border-dashed border-slate-400')}>{filled?<Check className="size-4" aria-hidden/>:i+1}</span>})}</div>
       <p className="text-sm font-semibold">{selected.needs_review?'Saldo en revisión: no se puede canjear.':selected.available>0?selected.available===1?'1 recompensa disponible':selected.available+' recompensas disponibles':'Todavía no hay una recompensa disponible.'}</p>
       {!!selected.compensation_due&&<p className="text-sm font-medium text-amber-700 dark:text-amber-300">{selected.compensation_due} sello(s) por compensar. Los próximos sellos compensan ese ajuste; no se devuelve dinero ni se retira un premio entregado.</p>}
       {!canOperate&&<p className="text-sm">La ficha o el programa no están disponibles para operar.</p>}</div>
       <button className={btn+' w-full'} disabled={busy||!!attempt} onClick={clearCard}>Identificar otra tarjeta</button></>}
     </section>
     <section className={box+' space-y-3'}><h3 className="font-bold">Registrar movimiento</h3><p className="text-xs text-slate-500 dark:text-slate-400">Un sello por operación registrada. Para una cita, verificá que la atención realmente se realizó. El sistema no acredita automáticamente por confirmar una reserva.</p>
       <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1 size-4 shrink-0" disabled={!canOperate||busy||!!attempt} checked={checked} onChange={e=>setChecked(e.target.checked)}/>{pilot?'Verifiqué presencialmente al titular de esta tarjeta ficticia.':'Verifiqué presencialmente al titular de esta tarjeta.'}</label>
       <form className="space-y-2" onSubmit={e=>{e.preventDefault();submit('stamp')}}>
         <label className="block text-sm font-medium">Origen del sello<select className="w-full min-h-11 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 mt-1" value={mode} disabled={!pilot||!canOperate||busy||!!attempt||!!selected?.stamp_mode} onChange={e=>{setMode(e.target.value as 'linked'|'manual');setConfirmed(false);setSource('')}}><option value="linked">Pedido o cita registrada</option>{pilot&&<option value="manual">Referencia ficticia (simulación)</option>}</select></label>
         {pilot&&selected?.stamp_mode&&<p className="text-xs text-slate-500">El origen queda fijo al primer sello, para no mezclar simulaciones con operaciones registradas.</p>}
         {mode==='linked'?<>
           <label className="block text-sm font-medium">Operación del cliente<select className="w-full min-h-11 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 mt-1" value={source} disabled={!canOperate||busy||!!attempt} onChange={e=>{setSource(e.target.value);setConfirmed(false)}} required><option value="">Elegí una operación</option>{linkedOperations.map(o=><option key={o.kind+o.id} value={o.kind+':'+o.id}>{o.kind==='order'?'Pedido '+(o.reference||o.id.slice(-6))+' · '+new Date(o.created_at).toLocaleDateString('es-BO',{timeZone:'America/La_Paz'}):'Cita '+o.date+' · '+o.start_time.slice(0,5)+' · '+o.id.slice(-6)}</option>)}</select></label>
           {canOperate&&!linkedOperations.length&&<p className="text-sm text-slate-500">No hay operaciones candidatas en el historial de este titular. No se crean pedidos ni citas desde Fideliza.</p>}
         </>:<label className="block text-sm font-medium">Referencia ficticia de la operación<input className="w-full min-h-11 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 mt-1 text-sm" required maxLength={60} disabled={!canOperate||busy||!!attempt} value={reference} onChange={e=>setReference(e.target.value)} placeholder="LAB-001" autoComplete="off"/></label>}
         <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1 size-4 shrink-0" disabled={!canOperate||busy||!!attempt||mode==='linked'&&!chosen} checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>{mode==='manual'?'Confirmo que la operación ficticia fue completada.':chosen?.kind==='appointment'?'Confirmo que el titular asistió y el servicio terminó.':'Confirmo que el pedido corresponde al titular y fue completado.'}</label>
         <button className={primary+' w-full'} type="submit" disabled={!canOperate||busy||!!attempt||!checked||!confirmed||mode==='linked'&&!chosen}>Registrar un sello</button>
       </form>
       <hr className="border-slate-200 dark:border-slate-700"/>
       <h3 className="font-bold flex items-center gap-2"><Gift className="size-5" aria-hidden/>Canjear recompensa</h3>
       <p className="text-sm">{selected?.needs_review?'Una operación acreditada cambió. No entregues el premio hasta revisar el saldo.':selected?.available?selected.reward+' · '+selected.goal+' sellos por canje':'No hay una recompensa lista para canjear.'}</p>
       <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1 size-4 shrink-0" disabled={!canOperate||(!selected?.available||selected?.needs_review)||busy||!!attempt} checked={delivered} onChange={e=>setDelivered(e.target.checked)}/>{pilot?'Confirmo la entrega del beneficio ficticio.':'Confirmo que entregué la recompensa al titular.'}</label>
       <button type="button" className={btn+' w-full'} disabled={!canOperate||(!selected?.available||selected?.needs_review)||busy||!!attempt||!checked||!delivered} onClick={()=>submit('redeem')}>Confirmar canje</button>
     </section>
   </div>
   <section className={box+' space-y-3'}><h3 className="font-bold">Últimos movimientos</h3>
     {!summary.recent.length?<p className="text-sm text-slate-500 dark:text-slate-400">Todavía no hay registros de sellos o canjes.</p>:<div className="divide-y divide-slate-200 dark:divide-slate-700">
       {summary.recent.map(m=><article key={m.id} className="py-3 flex justify-between gap-2"><div className="min-w-0"><strong className="text-sm block break-words">{cardNames.get(m.card_id)??'Ficha no disponible'}</strong><p className="text-xs text-slate-500 dark:text-slate-400 break-all">{m.kind==='stamp'?(m.reference?.startsWith('LAB-OP-ORDER-')?'Sello por pedido · '+m.reference.slice(-8):m.reference?.startsWith('LAB-OP-APPT-')?'Sello por atención · '+m.reference.slice(-8):'Sello ficticio · '+m.reference):'Canje de recompensa'} · {new Date(m.occurred_at).toLocaleString('es-BO',{timeZone:'America/La_Paz',hour12:false})}</p></div><strong className={m.kind==='stamp'?'text-emerald-700 dark:text-emerald-300':'text-slate-600 dark:text-slate-300'}>{m.delta>0?'+':''}{m.delta}</strong></article>)}
     </div>}
     <p className="text-xs text-slate-500 dark:text-slate-400">Hasta 50 movimientos recientes. {pilot?"Una operación registrada o referencia ficticia solo puede sumar una vez en este comercio.":"Una operación registrada solo puede sumar una vez en este comercio."} Los registros no equivalen a ingresos.</p>
   </section>
 </div>
}
export default function StoreFidelizaVisits({store,userId}:{store:Store;userId:string}){
 const [data,setData]=useState<Awaited<ReturnType<typeof loadFidelizaVisits>>|null>(null),[error,setError]=useState(false),[version,refresh]=useState(0);
 useEffect(()=>{const ctl=new AbortController();setData(null);setError(false);loadFidelizaVisits(store.id,userId,ctl.signal).then(d=>{if(!ctl.signal.aborted)setData(d)},()=>{if(!ctl.signal.aborted)setError(true)});return()=>ctl.abort()},[store.id,userId,version]);
 if(error)return <div role="alert" className="p-4 space-y-3"><p>No se pudo verificar el historial de Fideliza.</p><button className={btn} onClick={()=>refresh(v=>v+1)}>Reintentar</button></div>;
 if(!data)return <p role="status" className="p-6 text-center text-sm text-slate-500">Consultando sellos y canjes…</p>;
 return <FidelizaVisitsView summary={data.summary} pilot={isCustomerDirectoryPilot(store.id)} cards={data.cards} customers={data.customers} actions={{reload:()=>refresh(v=>v+1),identify:(token,s)=>identifyFidelizaVisit(store.id,userId,token,s),record:(token,attempt,s)=>recordFidelizaVisit(store.id,userId,token,attempt,s),refresh:s=>readFidelizaVisits(store.id,userId,s)}}/>;
}
