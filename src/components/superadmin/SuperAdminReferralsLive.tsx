import React,{useEffect,useRef,useState} from 'react';
import {CheckCircle2,RefreshCw,ShieldCheck} from 'lucide-react';
import {manageLiveReferral} from '../../lib/referralLiveService';
import {validLiveReferralCode,isRefUuid,type LiveReferralAdmin,REFERRAL_LAB} from '../../lib/referralLive';

const box='min-w-0 rounded-xl border border-slate-200 dark:border-slate-700 p-4 bg-white dark:bg-slate-900';
const btn='inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm font-semibold disabled:opacity-50';
const primary='inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50';
const input='block min-h-11 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm';
const muted='text-sm text-slate-600 dark:text-slate-400';
type Confirm = {action:'attribute';referredTenant:string} | {action:'reconcile';sources:string[]};
export function SuperAdminReferralsLive(){
 const [code,setCode]=useState(''),[tenant,setTenant]=useState(''),[report,setReport]=useState<LiveReferralAdmin|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[confirm,setConfirm]=useState<Confirm|null>(null);
 const request=useRef<AbortController|null>(null);
 useEffect(()=>()=>request.current?.abort(),[]);
 async function run(action:{action:'read'}|Confirm){
  request.current?.abort();const c=new AbortController();request.current=c;
  const lookup=code.trim();setBusy(true);setError('');setMessage('');setConfirm(null);
  try{
   const result=await manageLiveReferral(lookup,action.action==='read'?action:{...action,confirmed:true},c.signal);
   if(!c.signal.aborted){setReport(result);if(action.action==='attribute'){setTenant('');setMessage('Alta comercial atribuida con pago verificado.')}if(action.action==='reconcile')setMessage('Revisión administrativa registrada. No se cambió ningún vencimiento.');}
  }catch(e){if(!c.signal.aborted){setReport(null);setError(e instanceof Error?e.message:'No se pudo verificar la operación.');}}
  finally{if(!c.signal.aborted)setBusy(false)}
 }
 return <div className="space-y-4">
  <header><h2 className="font-bold text-xl">Referidos comerciales</h2><p className={muted}>Atribución y conciliación reales. El Laboratorio permanece separado.</p></header>
  <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">Atribuí únicamente códigos recibidos del comercio durante su alta. El servidor exige una tienda nueva activa, un primer pago verificado y evita duplicados y autorreferidos. Nunca se altera automáticamente una suscripción.</p>
  <section className={box+' space-y-3'}>
   <label className="block font-semibold text-sm">Código recibido en la solicitud<input className={input+' mt-1 font-mono'} disabled={busy} value={code} onChange={e=>{setCode(e.target.value);setReport(null);setConfirm(null);setError('');setMessage('')}} placeholder="MXN-…" autoComplete="off"/></label>
   <button className={primary} disabled={busy||!validLiveReferralCode(code.trim())} onClick={()=>void run({action:'read'})}><RefreshCw className="size-4"/>Consultar invitación</button>
  </section>
  {busy&&<p role="status" className={muted}>Verificando información comercial…</p>}
  {error&&<p role="alert" className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-sm text-rose-900 dark:bg-rose-950 dark:text-rose-200">{error}</p>}
  {message&&<p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">{message}</p>}
  {report&&!busy&&<>
   <section className={box+' space-y-2'}><h3 className="font-bold">{report.referrer_name}</h3><p className={muted}>{report.enabled?'Módulo habilitado':'Módulo deshabilitado: solo lectura'}</p>
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">{([['Altas verificadas',report.verified_count],['Sin conciliar',report.unused_count],['Grupos conciliados',report.reconciled_groups]] as const).map(([label,count])=><div key={label} className="rounded-lg bg-slate-100 dark:bg-slate-800 p-3"><p className={muted}>{label}</p><strong>{count}</strong></div>)}</div>
   </section>
   <section className={box+' space-y-3'}><h3 className="font-bold flex gap-2"><ShieldCheck className="size-5"/>Atribuir alta real</h3>
    <label className="block font-semibold text-sm">ID (UUID) del nuevo comercio<input className={input+' mt-1 font-mono'} disabled={!report.enabled||!!confirm} value={tenant} onChange={e=>setTenant(e.target.value)} placeholder="Copiá el ID desde Comercios" autoComplete="off"/></label>
    <p className={muted}>El comercio debe haberse creado después de la emisión del código. La verificación bancaria debe constar en el panel de suscripciones.</p>
    <button className={primary} disabled={!report.enabled||!!confirm||!isRefUuid(tenant.trim())||tenant.trim()===REFERRAL_LAB} onClick={()=>setConfirm({action:'attribute',referredTenant:tenant.trim()})}>Revisar atribución</button>
   </section>
   <section className={box+' space-y-2'}><h3 className="font-bold">Conciliación de beneficios</h3><p className={muted}>Próximo grupo: {report.next_group.length} de 3 altas. Registrá una conciliación únicamente si las condiciones comerciales fueron revisadas y el beneficio ya fue resuelto manualmente.</p>
    <button className={btn} disabled={!report.enabled||!!confirm||report.next_group.length!==3} onClick={()=>setConfirm({action:'reconcile',sources:report.next_group.slice()})}>Registrar conciliación de grupo</button>
   </section>
   {confirm&&<div role="alert" className={box+' space-y-3 border-amber-500'}><p className="font-semibold">{confirm.action==='attribute'?'Confirmá que este código corresponde a la solicitud original del nuevo comercio.':'Confirmá que revisaste las tres altas y resolviste el beneficio según las reglas comerciales. Solo se registrará la conciliación.'}</p>
    {confirm.action==='attribute'&&<p className={muted}>Código: {report.code}. Comercio: {confirm.referredTenant}</p>}
    <div className="flex flex-wrap gap-2"><button className={primary} onClick={()=>void run(confirm)}><CheckCircle2 className="size-4"/>Confirmar</button><button className={btn} onClick={()=>setConfirm(null)}>Cancelar</button></div>
   </div>}
   <section className={box+' space-y-2'}><h3 className="font-bold">Últimas altas atribuidas (hasta 50)</h3>{report.recent.length?<ul className="divide-y divide-slate-200 dark:divide-slate-700">{report.recent.map((r,i)=><li className="py-2 text-sm flex items-center justify-between flex-wrap gap-1" key={i}><div><strong>{r.name}</strong><p className={muted}>{new Intl.DateTimeFormat('es-BO',{timeZone:'America/La_Paz',dateStyle:'medium'}).format(new Date(r.verified_at))}</p></div><span>{r.reconciled?'Conciliado':'Por conciliar'}</span></li>)}</ul>:<p className={muted}>Todavía no hay altas reales atribuidas a esta invitación.</p>}</section>
  </>}
 </div>;
}
