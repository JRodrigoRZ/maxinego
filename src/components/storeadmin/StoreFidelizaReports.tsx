import React,{useEffect,useRef,useState} from 'react';
import {RefreshCw,ShieldCheck,AlertTriangle} from 'lucide-react';
import type {Store} from '../../types';
import {isCustomerDirectoryPilot,type CustomerEntry} from '../../lib/customerDirectory';
import {makeReconcileAttempt,type FidelizaReport,type ReconcileAttempt,type ReviewMovement} from '../../lib/fidelizaReports';
import {loadFidelizaReport,reconcileFideliza} from '../../lib/fidelizaReportsService';
import {VisitRpcError} from '../../lib/fidelizaVisits';
const box='min-w-0 rounded-xl border border-slate-200 dark:border-[#263653] bg-slate-50 dark:bg-slate-900/50 p-3 sm:p-4';
const btn='min-h-11 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm font-semibold disabled:opacity-45';
const primary='min-h-11 rounded-lg bg-blue-600 text-white px-3 py-2 text-sm font-bold disabled:opacity-45';
const fmt=(date:string)=>new Date(date).toLocaleString('es-BO',{timeZone:'America/La_Paz',hour12:false});
const source=(ref:string)=>(ref.startsWith('LAB-OP-ORDER-')?'Pedido':'Atención')+' · '+ref.slice(-8);
type Data={report:FidelizaReport;customers:CustomerEntry[]};
type Actions={refresh:(s:AbortSignal)=>Promise<Data>;reconcile:(a:ReconcileAttempt,s:AbortSignal)=>Promise<{movement_id:string;replayed:boolean}>};
export function FidelizaReportsView({initial,actions,pilot=true}:{initial:Data;actions:Actions;pilot?:boolean}){
 const [data,setData]=useState(initial),[selection,setSelection]=useState<ReviewMovement|null>(null),[checked,setChecked]=useState(false),[attempt,setAttempt]=useState<ReconcileAttempt|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const controller=useRef<AbortController|null>(null);
 useEffect(()=>()=>controller.current?.abort(),[]);
 const r=data.report,names=new Map(data.customers.filter(c=>c.profile).map(c=>[c.profile!.id,c.name]));
 function clear(){setSelection(null);setChecked(false);setAttempt(null)}
 async function run(fn:(s:AbortSignal)=>Promise<void>){if(controller.current)return;const c=new AbortController();controller.current=c;setBusy(true);setError('');setNotice('');try{await fn(c.signal)}catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:'No se pudo confirmar la operación.')}finally{controller.current=null;if(!c.signal.aborted)setBusy(false)}}
 async function refresh(s:AbortSignal){const d=await actions.refresh(s);if(!s.aborted)setData(d)}
 async function reconcile(p:ReconcileAttempt,s:AbortSignal){
   setAttempt(p);
   try{const result=await actions.reconcile(p,s);if(s.aborted)return;clear();setNotice(result.replayed?'El ajuste ya estaba registrado. No se duplicó.':'Ajuste registrado. El sello original queda en el historial.');
     try{await refresh(s)}catch{if(!s.aborted)setError('El ajuste se confirmó, pero falta actualizar el reporte.')}
   }catch(e){if(!s.aborted&&e instanceof VisitRpcError&&e.definitive){clear();try{await refresh(s)}catch{/* conserva error original */}}throw e}
 }
 return <div className="space-y-4">
   <header className="flex flex-wrap gap-2 justify-between items-start"><div><h2 className="text-xl sm:text-2xl font-bold">Reportes y conciliación</h2><p className="text-sm text-slate-500 dark:text-slate-400">Seguimiento de tarjetas, sellos emitidos y recompensas.</p></div><button className={btn} disabled={busy||!!attempt} onClick={()=>void run(async s=>{clear();await refresh(s)})}><RefreshCw className="inline size-4 mr-2" aria-hidden/>Actualizar</button></header>
   <div className="flex gap-2 p-3 rounded-lg bg-blue-50 dark:bg-blue-950/40 text-sm text-blue-800 dark:text-blue-200 border border-blue-400/40"><ShieldCheck className="size-5 shrink-0"/>{pilot?'Piloto exclusivo. Los reportes reflejan el historial completo del Laboratorio.':'Los reportes reflejan el historial de este comercio.'} Los sellos emitidos incluyen los ajustados. No representan ingresos ni pagos.</div>
   <section className="grid grid-cols-2 lg:grid-cols-4 gap-2">
    {([['Tarjetas activas',r.active_cards],['Tarjetas revocadas',r.revoked_cards],['Sellos por pedidos',r.orders],['Sellos por atención',r.services],['Sellos ficticios',r.simulations],['Sellos ajustados',r.adjustments],['Canjes entregados',r.redeemed],['Recompensas acumuladas',r.available]] as const).filter(([label])=>pilot||label!=='Sellos ficticios').map(([label,value])=><div className={box} key={label}><p className="text-xs text-slate-500 dark:text-slate-400">{label}</p><strong className="text-2xl">{value}</strong></div>)}
   </section>
   {!r.enabled&&<p className="text-sm">Programa pausado o aún sin configurar. Las recompensas acumuladas no se pueden canjear mientras esté deshabilitado.</p>}
   <section className={box+' space-y-3'}>
    <h3 className="font-bold flex gap-2 items-center"><AlertTriangle className="size-5 text-amber-500"/>Operaciones en revisión <span className="text-sm font-normal">({r.pending_reviews})</span></h3>
    <p className="text-sm text-slate-500 dark:text-slate-400">Un sello de una operación que ya no cumple las condiciones bloquea el canje. Confirmá un ajuste solo si la operación ya no corresponde.</p>
    {!!r.compensation_due&&<p className="text-sm font-semibold text-amber-700 dark:text-amber-300">{r.compensation_due} sello(s) por compensar en tarjetas activas. Los próximos sellos compensarán el ajuste; no se exige devolver premios ni dinero.</p>}
    {notice&&<p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">{notice}</p>}
    {error&&<p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
    {!r.reviews.length&&<p className="text-sm">No hay operaciones pendientes de revisión.</p>}
    {r.reviews.map(m=><article key={m.movement_id} className="border-t border-slate-200 dark:border-slate-700 pt-3 flex flex-col sm:flex-row sm:items-center gap-2 sm:justify-between"><div className="min-w-0"><strong className="block break-words">{names.get(m.profile_id)??'Ficha no disponible'}</strong><p className="text-sm">{source(m.reference)} · {fmt(m.occurred_at)}</p><p className="text-xs text-slate-500 dark:text-slate-400">{m.revoked?'Tarjeta revocada':'Tarjeta activa'} · {m.net_balance>=1?m.net_balance+' sellos en saldo':'Sin saldo para descontar'}</p></div><button type="button" className={btn} disabled={busy||!!attempt} onClick={()=>{setSelection(m);setChecked(false);setNotice('');setError('')}}>Revisar ajuste</button></article>)}
    {r.pending_reviews>r.reviews.length&&<p className="text-xs">Se muestran los primeros 50 pendientes. Actualizá tras resolverlos para continuar.</p>}
    {selection&&<div className="border border-amber-400/50 rounded-lg p-3 space-y-3" role="group" aria-label="Confirmar ajuste"><strong>Descontar un sello de {source(selection.reference)}</strong><p className="text-sm">{selection.net_balance>=1?'Se descuenta un sello del saldo actual.':'No hay saldo suficiente. El próximo sello compensará el ajuste, sin recuperar premios entregados.'} Se conserva el movimiento original y el registro del ajuste. Esta corrección no se revierte.</p>
      <label className="text-sm flex gap-2 items-start"><input type="checkbox" className="mt-1 size-4 shrink-0" checked={checked} disabled={busy||!!attempt} onChange={e=>setChecked(e.target.checked)}/>Confirmo que la operación fue revisada y no corresponde conservar este sello.</label>
      <div className="flex flex-wrap gap-2">{attempt?<><button className={primary} disabled={busy} onClick={()=>void run(s=>reconcile(attempt,s))}>Reintentar mismo ajuste</button><button className={btn} disabled={busy} onClick={()=>void run(async s=>{await refresh(s);clear()})}>Revisar historial</button></>:<><button className={btn} disabled={busy} onClick={clear}>Cancelar</button><button className={primary} disabled={busy||!checked} onClick={()=>void run(s=>reconcile(makeReconcileAttempt(selection,checked),s))}>Confirmar ajuste</button></>}</div>
    </div>}
   </section>
   <section className={box+' space-y-3'}><h3 className="font-bold">Historial de ajustes</h3>
   {!r.recent_adjustments.length&&<p className="text-sm text-slate-500">Todavía no hay ajustes registrados.</p>}
   {r.recent_adjustments.map(m=><article key={m.movement_id} className="border-t border-slate-200 dark:border-slate-700 pt-3 flex justify-between gap-2"><div className="min-w-0"><strong className="text-sm break-words">{names.get(m.profile_id)??'Ficha no disponible'}</strong><p className="text-xs">{source(m.reference)} · {fmt(m.occurred_at)}</p></div><strong className="text-amber-700 dark:text-amber-300">−1 sello</strong></article>)}
   <p className="text-xs text-slate-500">Últimos 50 ajustes. Un movimiento solo puede ajustarse una vez.</p></section>
 </div>
}
export default function StoreFidelizaReports({store,userId}:{store:Store;userId:string}){
 const [data,setData]=useState<Data|null>(null),[error,setError]=useState(false),[version,reload]=useState(0);
 useEffect(()=>{const c=new AbortController();setData(null);setError(false);loadFidelizaReport(store.id,userId,c.signal).then(d=>{if(!c.signal.aborted)setData(d)},()=>{if(!c.signal.aborted)setError(true)});return()=>c.abort()},[store.id,userId,version]);
 if(error)return <p role="alert" className="p-4">No se pudo verificar el reporte. <button className={btn} onClick={()=>reload(x=>x+1)}>Reintentar</button></p>;
 if(!data)return <p role="status" className="p-6 text-center text-sm">Consultando reportes…</p>;
 return <FidelizaReportsView initial={data} pilot={isCustomerDirectoryPilot(store.id)} actions={{refresh:s=>loadFidelizaReport(store.id,userId,s),reconcile:(a,s)=>reconcileFideliza(store.id,userId,a,s)}}/>;
}
