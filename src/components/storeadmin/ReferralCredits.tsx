import React,{useEffect,useRef,useState} from 'react';
import {Gift,RefreshCw,CheckCircle} from 'lucide-react';
import type {ReferralCreditState} from '../../lib/referralCredits';
import {referralFixtures} from '../../lib/referralLeads';
import {applyReferralCredit,issueReferralCredit,loadReferralCredits} from '../../lib/referralCreditsService';
const box='min-w-0 rounded-xl border border-slate-200 dark:border-[#263653] bg-slate-50 dark:bg-slate-900/50 p-4 sm:p-5';
const button='min-h-11 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm font-semibold disabled:opacity-45';
const primary='min-h-11 rounded-lg bg-blue-600 text-white px-4 py-2 text-sm font-bold disabled:opacity-45';
const date=(t:string)=>new Date(t).toLocaleDateString('es-BO',{timeZone:'America/La_Paz'});
type Actions={read:(s:AbortSignal)=>Promise<ReferralCreditState>;issue:(group:string[],confirmed:boolean,s:AbortSignal)=>Promise<ReferralCreditState>;apply:(id:string,confirmed:boolean,s:AbortSignal)=>Promise<ReferralCreditState>};
type Confirmation={kind:'issue';sources:string[]}|{kind:'apply';id:string};
export function ReferralCreditsView({actions}:{actions:Actions}){
 const [data,setData]=useState<ReferralCreditState|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState(''),[message,setMessage]=useState('');
 const [confirmation,setConfirmation]=useState<Confirmation|null>(null);
 const [attested,setAttested]=useState(false);
 const ref=useRef<AbortController|null>(null),pending=useRef(true),current=useRef(actions);current.current=actions;
 function clear(){setConfirmation(null);setAttested(false)}
 function run(action:(s:AbortSignal)=>Promise<ReferralCreditState>,success='',reload=false){
  if(pending.current&&!reload)return;
  ref.current?.abort();const c=new AbortController();ref.current=c;pending.current=true;
  setBusy(true);setError('');setMessage('');clear();
  void action(c.signal).then(d=>{if(!c.signal.aborted){setData(d);setMessage(success)}},()=>{if(!c.signal.aborted){setData(null);setError('No se pudo confirmar el estado. Actualizá los créditos antes de repetir.')}}).finally(()=>{if(!c.signal.aborted){setBusy(false);pending.current=false}});
 }
 useEffect(()=>{run(s=>current.current.read(s),'',true);return()=>{ref.current?.abort();pending.current=false}},[]);
 function confirm(){if(!confirmation||!attested)return;const a=confirmation;run(s=>a.kind==='issue'?current.current.issue(a.sources,true,s):current.current.apply(a.id,true,s),a.kind==='issue'?'Crédito de un mes simulado emitido.':'Aplicación de prueba registrada.')}
 const available=data?.credits.filter(c=>c.applied_at===null).length??0,applied=data?.credits.filter(c=>c.applied_at!==null).length??0,next=data?.next_group??[];
 return <div className="space-y-4 min-w-0">
 <header className="flex justify-between items-start gap-3"><div><h2 className="text-xl sm:text-2xl font-bold">Mis beneficios</h2><p className="text-sm text-slate-500 dark:text-slate-400 mt-1">Créditos de renovación del piloto 3C.</p></div><button className={button} onClick={()=>run(s=>current.current.read(s),'',true)} disabled={busy} aria-label="Actualizar créditos"><RefreshCw className="size-4"/></button></header>
 <p className="rounded-xl border border-amber-300/70 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-950/25 text-amber-900 dark:text-amber-200 p-3 text-sm">Solo Laboratorio. Los créditos son ficticios. Aplicarlos no cambia el plan, el importe de la suscripción, la fecha de vencimiento ni los pagos reales.</p>
 {busy&&<p role="status" className="text-sm">Verificando beneficios…</p>}
 {error&&<p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{error}</p>}
 {message&&<p role="status" className="text-sm font-semibold text-emerald-700 dark:text-emerald-300">{message}</p>}
 {data&&<>
 <section className="rounded-xl bg-gradient-to-br from-[#172449] to-[#433177] text-white p-4 sm:p-6"><div className="flex items-start justify-between gap-4"><div><p className="text-sm text-indigo-100">Próximo mes bonificado</p><h3 className="text-2xl font-bold mt-2">{next.length}/3 altas válidas</h3><p className="text-sm text-indigo-100 mt-1">{next.length===3?'Ya hay un grupo listo para emitir un crédito de prueba.':'Completá tres altas nuevas verificadas en Seguimiento.'}</p></div><Gift className="size-10 shrink-0 text-indigo-200"/></div><div className="grid grid-cols-3 gap-2 mt-4" aria-label={'Progreso '+next.length+' de tres'}>{[0,1,2].map(i=><span key={i} className={'h-2 rounded-full '+(i<next.length?'bg-emerald-300':'bg-white/20')}/>)}</div></section>
 <section className="grid grid-cols-3 gap-2 sm:gap-3">{[['Sin acreditar',data.unused_count],['Meses disponibles',available],['Meses aplicados',applied]].map(([label,n])=><div key={label} className={box+' p-3'}><p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">{label}</p><strong className="text-2xl sm:text-3xl block mt-1">{n}</strong></div>)}</section>
 <section className={box+' space-y-3'}><h3 className="font-bold">Grupo de altas</h3><p className="text-sm text-slate-500 dark:text-slate-400">{data.valid_count} {data.valid_count===1?'alta válida acumulada':'altas válidas acumuladas'}. Cada una solo puede utilizarse una vez; se toma el primer grupo completo por fecha de validación.</p>
 {next.length>0?<ul className="space-y-2">{next.map(s=><li key={s} className="text-sm flex gap-2 items-center"><CheckCircle className="size-4 shrink-0 text-emerald-500"/><span>{referralFixtures[s]} (demo) · {s}</span></li>)}</ul>:<p className="text-sm text-slate-500 dark:text-slate-400">No hay altas sin acreditar.</p>}
 {data.can_review&&next.length===3&&confirmation?.kind!=='issue'&&<button className={primary} disabled={busy} onClick={()=>{clear();setConfirmation({kind:'issue',sources:[...next]})}}>Emitir 1 mes de prueba</button>}
 {!data.can_review&&<p className="text-sm">Solo SuperAdmin puede emitir o aplicar créditos.</p>}
 {confirmation?.kind==='issue'&&<div className="space-y-3 rounded-lg border border-slate-300 dark:border-slate-600 p-3"><p className="font-semibold text-sm">Emitir un mes bonificado para estas tres altas ficticias.</p><label className="flex gap-2 items-start text-sm"><input type="checkbox" className="size-4 mt-1 shrink-0" checked={attested} onChange={e=>setAttested(e.target.checked)}/>Confirmo la emisión exclusivamente simulada.</label><div className="flex flex-wrap gap-2"><button className={primary} disabled={!attested||busy} onClick={confirm}>Confirmar emisión</button><button className={button} onClick={clear}>Cancelar</button></div></div>}
 </section>
 <section className={box+' space-y-3'}><h3 className="font-bold">Historial de créditos</h3>{data.credits.length===0&&<p className="text-sm text-slate-500 dark:text-slate-400">Aún no se emitieron créditos de prueba.</p>}
 {data.credits.map(c=><article key={c.id} className="border-t border-slate-200 dark:border-slate-700 pt-3 space-y-2"><div className="flex justify-between items-start gap-2"><div><strong className="text-sm block">1 mes bonificado</strong><p className="text-xs text-slate-500 dark:text-slate-400">BON-{c.id.slice(0,8).toUpperCase()} · {date(c.created_at)}</p></div><span className={'rounded-md px-2 py-1 font-semibold text-xs shrink-0 '+(c.applied_at?'bg-slate-200 dark:bg-slate-800':'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-200')}>{c.applied_at?'Aplicado (sim.)':'Disponible (sim.)'}</span></div>
 <p className="text-xs text-slate-500 dark:text-slate-400">{c.sources.map(s=>referralFixtures[s]).join(', ')} (demo)</p>
 {c.applied_at&&<p className="text-xs text-slate-500 dark:text-slate-400">Aplicación simulada: {date(c.applied_at)}</p>}
 {data.can_review&&!c.applied_at&&!(confirmation?.kind==='apply'&&confirmation.id===c.id)&&<button className={button} disabled={busy} onClick={()=>{clear();setConfirmation({kind:'apply',id:c.id})}}>Aplicar crédito de prueba</button>}
 {confirmation?.kind==='apply'&&confirmation.id===c.id&&<div className="space-y-3 rounded-lg border border-slate-300 dark:border-slate-600 p-3"><p className="font-semibold text-sm">Registrar la aplicación ficticia de este mes. No cambia fechas ni pagos reales.</p><label className="flex items-start gap-2 text-sm"><input type="checkbox" className="size-4 mt-1 shrink-0" checked={attested} onChange={e=>setAttested(e.target.checked)}/>Confirmo la aplicación simulada.</label><div className="flex flex-wrap gap-2"><button className={primary} disabled={!attested||busy} onClick={confirm}>Confirmar aplicación</button><button className={button} onClick={clear}>Cancelar</button></div></div>}</article>)}</section>
 </>}
 </div>
}
export function ReferralCredits({tenantId,userId}:{tenantId:string;userId:string}){
 return <ReferralCreditsView actions={{read:s=>loadReferralCredits(tenantId,userId,s),issue:(g,c,s)=>issueReferralCredit(tenantId,userId,g,c,s),apply:(id,c,s)=>applyReferralCredit(tenantId,userId,id,c,s)}}/>;
}
