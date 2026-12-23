import React,{useEffect,useRef,useState} from 'react';
import {CheckCircle,RefreshCw,ClipboardList} from 'lucide-react';
import {referralFixtures,rejectionReasons,parseReferralDraft,type ReferralLead,type ReferralLeadState,type RejectionReason} from '../../lib/referralLeads';
import {loadReferralLeads,registerReferralLead,reviewReferralLead} from '../../lib/referralLeadsService';
const box='min-w-0 rounded-xl border border-slate-200 dark:border-[#263653] bg-slate-50 dark:bg-slate-900/50 p-4';
const button='min-h-11 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm font-semibold disabled:opacity-45';
const primary='min-h-11 rounded-lg bg-blue-600 text-white px-4 py-2 text-sm font-bold disabled:opacity-45';
const input='w-full min-h-11 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm';
const labels={pending:'Pendiente',validated:'Alta válida (sim.)',rejected:'No válida'};
const colors={pending:'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200',validated:'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200',rejected:'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200'};
const date=(t:string)=>new Date(t).toLocaleDateString('es-BO',{timeZone:'America/La_Paz'});
type Actions={read:(s:AbortSignal)=>Promise<ReferralLeadState>;register:(ref:string,confirmed:boolean,s:AbortSignal)=>Promise<ReferralLeadState>;review:(lead:ReferralLead,decision:'validate'|'reject',paid:boolean,active:boolean,reason:RejectionReason,confirmed:boolean,s:AbortSignal)=>Promise<ReferralLeadState>};

export function ReferralLeadsView({actions}:{actions:Actions}){
 const [data,setData]=useState<ReferralLeadState|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState(''),[message,setMessage]=useState('');
 const [draft,setDraft]=useState(''),[attested,setAttested]=useState(false),[filter,setFilter]=useState<'all'|ReferralLead['status']>('all');
 const [review,setReview]=useState<{lead:ReferralLead;decision:'validate'|'reject'}|null>(null),[paid,setPaid]=useState(false),[active,setActive]=useState(false),[confirmed,setConfirmed]=useState(false),[reason,setReason]=useState<RejectionReason>('no_pago');
 const ref=useRef<AbortController|null>(null),pending=useRef(true),current=useRef(actions);current.current=actions;
 const resetReview=()=>{setReview(null);setPaid(false);setActive(false);setConfirmed(false);setReason('no_pago')};
 function run(operation:(s:AbortSignal)=>Promise<ReferralLeadState>,success='',reload=false){
   if(pending.current&&!reload)return;
   ref.current?.abort();const c=new AbortController();ref.current=c;pending.current=true;
   setBusy(true);setError('');setMessage('');resetReview();
   void operation(c.signal).then(v=>{
      if(!c.signal.aborted){setData(v);setMessage(success);if(success.startsWith('Solicitud')){setDraft('');setAttested(false)}}
   },()=>{if(!c.signal.aborted){setData(null);setError('No se pudo confirmar el estado. Actualizá antes de repetir la operación.')}}).finally(()=>{if(!c.signal.aborted){setBusy(false);pending.current=false}});
 }
 useEffect(()=>{run(s=>current.current.read(s),'',true);return()=>{ref.current?.abort();pending.current=false}},[]);
 let parsed:ReturnType<typeof parseReferralDraft>|null=null;try{parsed=parseReferralDraft(draft)}catch{}
 const selected=review?.lead,leads=data?.leads??[],valid=leads.filter(x=>x.status==='validated').length,pend=leads.filter(x=>x.status==='pending').length;
 return <div className="space-y-4 min-w-0">
 <header className="flex justify-between gap-3 items-start"><div><h2 className="text-xl sm:text-2xl font-bold">Seguimiento de referidos</h2><p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Solicitudes, pagos y activaciones ficticios del piloto 3B.</p></div><button className={button} aria-label="Actualizar seguimiento" disabled={busy} onClick={()=>run(s=>current.current.read(s),'',true)}><RefreshCw className="size-4"/></button></header>
 <p className="rounded-xl border border-amber-300/70 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-950/25 text-amber-900 dark:text-amber-200 text-sm p-3">Solo Laboratorio. Los comercios y los pagos son ejemplos. No se modifican tiendas, suscripciones ni vencimientos. Los beneficios todavía no se generan.</p>
 {busy&&<p role="status" className="text-sm">Verificando seguimiento…</p>}
 {error&&<p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{error}</p>}
 {message&&<p role="status" className="text-sm font-semibold text-emerald-700 dark:text-emerald-300">{message}</p>}
 {data&&<><section className="grid grid-cols-3 gap-2 sm:gap-3">{[['Solicitudes',leads.length],['Pendientes',pend],['Altas válidas',valid]].map(([label,n])=><div key={label} className={box+' p-3'}><p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">{label}</p><strong className="text-2xl sm:text-3xl block mt-1">{n}</strong></div>)}</section>
 <section className={box+' space-y-3'}><div className="flex items-center gap-2"><ClipboardList className="size-5 text-blue-500"/><h3 className="font-bold">Registrar una solicitud de prueba</h3></div>
 {!data.invitation_issued?<p className="text-sm text-slate-500 dark:text-slate-400">Generá primero el enlace desde Invitación.</p>:<>
 <p className="text-sm text-slate-500 dark:text-slate-400">Abrí tu invitación, elegí un comercio ficticio y copiá la referencia. Pegala aquí para comprobar la atribución y guardarla en el piloto.</p>
 <label className="block text-sm font-medium">Referencia de solicitud<input className={input+' mt-1 font-mono'} value={draft} maxLength={75} placeholder="MXR-…|LAB-REF-01|basic" onChange={e=>{setDraft(e.target.value);setAttested(false)}} disabled={busy}/></label>
 {parsed&&<p className="text-sm font-semibold text-slate-700 dark:text-slate-200">{referralFixtures[parsed.fixture_key]} · Plan {parsed.plan.toUpperCase()} (ficticio)</p>}
 <label className="flex items-start gap-2 text-sm"><input className="size-4 mt-1 shrink-0" type="checkbox" checked={attested} onChange={e=>setAttested(e.target.checked)} disabled={!parsed||busy}/>Confirmo que recibí una solicitud ficticia y que no contiene datos de un comercio real.</label>
 <button className={primary} disabled={busy||!parsed||!attested} onClick={()=>run(s=>current.current.register(draft,attested,s),'Solicitud de prueba registrada o ya existente.')}>Registrar solicitud</button>
 </>}</section>
 <section className={box+' space-y-3'}><div className="flex flex-wrap justify-between gap-2 items-center"><div><h3 className="font-bold">Solicitudes registradas</h3><p className="text-xs text-slate-500 dark:text-slate-400">{data.can_review?'Sesión SuperAdmin: podés revisar.':'Solo SuperAdmin puede validar o rechazar.'}</p></div><select aria-label="Filtrar solicitudes" className={input+' w-auto'} value={filter} onChange={e=>{setFilter(e.target.value as typeof filter);resetReview()}}><option value="all">Todas</option><option value="pending">Pendientes</option><option value="validated">Válidas</option><option value="rejected">No válidas</option></select></div>
 {leads.filter(l=>filter==='all'||l.status===filter).map(l=><article className="border-t border-slate-200 dark:border-slate-700 pt-3 space-y-2" key={l.fixture_key}>
 <div className="flex items-start justify-between gap-2"><div className="min-w-0"><strong className="block break-words text-sm">{referralFixtures[l.fixture_key]} <span className="text-xs font-normal">(demo)</span></strong><p className="text-xs text-slate-500 dark:text-slate-400">{l.fixture_key} · {l.plan.toUpperCase()} · {date(l.requested_at)}</p></div><span className={'rounded-md text-xs px-2 py-1 font-semibold shrink-0 '+colors[l.status]}>{labels[l.status]}</span></div>
 {l.reviewed_at&&<p className="text-xs text-slate-500 dark:text-slate-400">Revisada el {date(l.reviewed_at)}{l.rejection_reason?' · '+rejectionReasons[l.rejection_reason]:''}</p>}
 {data.can_review&&l.status==='pending'&&selected?.fixture_key!==l.fixture_key&&<div className="flex flex-wrap gap-2"><button className={button} disabled={busy} onClick={()=>{resetReview();setReview({lead:l,decision:'validate'})}}>Revisar alta</button><button className={button} disabled={busy} onClick={()=>{resetReview();setReview({lead:l,decision:'reject'})}}>Marcar no válida</button></div>}
 {selected?.fixture_key===l.fixture_key&&review&&<div className="rounded-xl border border-slate-300 dark:border-slate-600 p-3 space-y-3 bg-white dark:bg-slate-950">
 <h4 className="text-sm font-bold">{review.decision==='validate'?'Validar alta ficticia':'Rechazar solicitud ficticia'}</h4>
 {review.decision==='validate'?<><label className="flex gap-2 items-start text-sm"><input type="checkbox" className="size-4 mt-1 shrink-0" checked={paid} onChange={e=>setPaid(e.target.checked)}/>Primer pago simulado confirmado</label><label className="flex gap-2 items-start text-sm"><input type="checkbox" className="size-4 mt-1 shrink-0" checked={active} onChange={e=>setActive(e.target.checked)}/>Activación simulada confirmada</label></>:<label className="block text-sm">Motivo<select className={input+' mt-1'} value={reason} onChange={e=>setReason(e.target.value as RejectionReason)}>{Object.entries(rejectionReasons).map(([v,name])=><option key={v} value={v}>{name}</option>)}</select></label>}
 <label className="flex gap-2 items-start text-sm"><input type="checkbox" className="size-4 mt-1 shrink-0" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>Confirmo que la revisión es ficticia y definitiva para esta etapa.</label>
 <div className="flex flex-wrap gap-2"><button className={primary} disabled={busy||!confirmed||(review.decision==='validate'&&(!paid||!active))} onClick={()=>run(s=>current.current.review(l,review.decision,paid,active,reason,confirmed,s),'Revisión simulada guardada.')}>Confirmar revisión</button><button className={button} onClick={resetReview}>Cancelar</button></div></div>}
 </article>)}
 {leads.filter(l=>filter==='all'||l.status===filter).length===0&&<p className="text-sm text-slate-500 dark:text-slate-400">No hay solicitudes en este estado.</p>}
 </section>
 <section className={box+' flex gap-3 items-start'}><CheckCircle className="size-5 text-emerald-500 shrink-0"/><div><h3 className="font-bold">Progreso del piloto</h3><p className="text-sm text-slate-500 dark:text-slate-400">Altas ficticias válidas: {valid}. Grupos de tres preparados: {Math.floor(valid/3)}. La etapa 3C implementará los créditos simulados; no hay meses otorgados ahora.</p></div></section>
 </>}
 </div>
}
export function ReferralLeads({tenantId,userId}:{tenantId:string;userId:string}){
 return <ReferralLeadsView actions={{read:s=>loadReferralLeads(tenantId,userId,s),register:(r,c,s)=>registerReferralLead(tenantId,userId,r,c,s),review:(l,d,p,a,r,c,s)=>reviewReferralLead(tenantId,userId,l,d,p,a,r,c,s)}}/>;
}
