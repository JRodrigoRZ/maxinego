import React,{useEffect,useRef,useState} from 'react';
import {RefreshCw,ClipboardCheck,Gift,Link2} from 'lucide-react';
import {useAuth} from '../../context/AuthContext';
import {useRouter} from '../../context/RouterContext';
import {REFERRAL_PILOT_ID} from '../../lib/referralInvitation';
import {referralFixtures,rejectionReasons} from '../../lib/referralLeads';
import type {ReferralReport} from '../../lib/referralReport';
import {loadReferralReport} from '../../lib/referralReportService';
import {ReferralLeads} from '../storeadmin/ReferralLeads';
import {ReferralCredits} from '../storeadmin/ReferralCredits';
import {SuperAdminReferralsLive} from './SuperAdminReferralsLive';

const box='min-w-0 rounded-xl border border-slate-200 bg-white p-3 sm:p-4 dark:border-slate-700 dark:bg-slate-900';
const button='inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold dark:border-slate-600 disabled:opacity-50';
const primary='inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50';
const muted='text-xs sm:text-sm text-slate-600 dark:text-slate-400';
const date=(value:string)=>new Intl.DateTimeFormat('es-BO',{timeZone:'America/La_Paz',dateStyle:'short',timeStyle:'short',hourCycle:'h23'}).format(new Date(value));
const labels={pending:'Pendiente',validated:'Alta válida',rejected:'No válida'};
const colors={pending:'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',validated:'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200',rejected:'bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-200'};
const creditCode=(id:string)=>'BON-'+id.slice(0,8).toUpperCase();
type Tab='report'|'leads'|'credits';

export function ReferralReportContent({report,onSelect}:{report:ReferralReport;onSelect:(tab:Tab)=>void}){
 const [filter,setFilter]=useState<'all'|'pending'|'validated'|'rejected'>('all');
 const total=report.leads.length;
 const rows=report.leads.filter(l=>filter==='all'||l.status===filter);
 return <div className="space-y-3">
  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
   {([['Solicitudes',total],['Pendientes',report.pending],['Altas válidas',report.validated],['No válidas',report.rejected]] as const).map(([name,count])=><div key={name} className={box}><p className={muted}>{name}</p><strong className="mt-1 block text-2xl font-bold">{count}</strong></div>)}
  </div>
  <section className={box+' space-y-3'}>
   <h3 className="flex items-center gap-2 font-bold"><Link2 className="size-4 text-blue-500"/>Atribución y planes</h3>
   <p className="text-sm">{report.invitationIssued?'Invitación de prueba emitida':'Invitación aún no emitida'}. Los planes son solicitados, no contratados.</p>
   <div className="grid grid-cols-2 gap-2"><div className="rounded-lg bg-slate-100 p-3 dark:bg-slate-800"><p className={muted}>Basic</p><strong>{report.basic}</strong></div><div className="rounded-lg bg-slate-100 p-3 dark:bg-slate-800"><p className={muted}>Pro</p><strong>{report.pro}</strong></div></div>
  </section>
  <section className={box+' space-y-3'}>
   <h3 className="flex items-center gap-2 font-bold"><Gift className="size-4 text-indigo-500"/>Beneficios simulados</h3>
   <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{([['Altas sin acreditar',report.unused],['Grupos completos',Math.floor(report.unused/3)],['Meses disponibles',report.available],['Meses aplicados',report.applied]] as const).map(([name,count])=><div key={name} className="min-w-0 rounded-lg bg-slate-100 p-3 dark:bg-slate-800"><p className={muted}>{name}</p><strong className="mt-1 block text-xl">{count}</strong></div>)}</div>
   <div className="rounded-lg bg-indigo-50 p-3 dark:bg-indigo-950/50">
    <p className="font-semibold text-sm">Próximo grupo: {report.nextGroup.length} de 3 altas</p>
    <p className={muted}>{report.nextGroup.length?report.nextGroup.map(k=>referralFixtures[k]).join(', ')+' (demo)':'Todavía no hay altas sin acreditar.'}</p>
   </div>
   <button className={primary} onClick={()=>onSelect('credits')}>Gestionar beneficios</button>
  </section>
  <section className={box+' space-y-3'}>
   <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="flex items-center gap-2 font-bold"><ClipboardCheck className="size-4 text-blue-500"/>Trazabilidad de solicitudes</h3><select aria-label="Filtrar reporte" className={button+' bg-white dark:bg-slate-900'} value={filter} onChange={e=>setFilter(e.target.value as typeof filter)}><option value="all">Todas</option><option value="pending">Pendientes</option><option value="validated">Válidas</option><option value="rejected">No válidas</option></select></div>
   {rows.length===0?<p className={muted}>No hay solicitudes en este estado.</p>:<ul className="divide-y divide-slate-200 dark:divide-slate-700">{rows.map(l=><li key={l.fixture_key} className="space-y-1 py-3"><div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><strong className="text-sm">{referralFixtures[l.fixture_key]} (demo)</strong><p className={muted}>{l.fixture_key} · {l.plan.toUpperCase()}</p></div><span className={'rounded-md px-2 py-1 text-xs font-semibold '+colors[l.status]}>{labels[l.status]}</span></div><p className={muted}>Registro: {date(l.requested_at)}</p>{l.reviewed_at&&<p className={muted}>Revisión: {date(l.reviewed_at)}{l.rejection_reason?' · '+rejectionReasons[l.rejection_reason]:''}</p>}{l.status==='validated'&&<p className="text-xs font-semibold">{l.creditId?'Acreditada: '+creditCode(l.creditId):'Sin acreditar'}</p>}</li>)}</ul>}
   <button className={primary} onClick={()=>onSelect('leads')}>Gestionar solicitudes</button>
  </section>
  <section className={box+' space-y-3'}>
   <h3 className="font-bold">Historial de meses bonificados</h3>
   {report.credits.length===0?<p className={muted}>Todavía no se emitieron beneficios.</p>:<ul className="divide-y divide-slate-200 dark:divide-slate-700">{report.credits.map(c=><li className="space-y-1 py-3" key={c.id}><div className="flex flex-wrap items-start justify-between gap-2"><strong className="text-sm">{creditCode(c.id)} · 1 mes</strong><span className="text-xs font-semibold">{c.applied_at?'Aplicado (simulado)':'Disponible (simulado)'}</span></div><p className={muted}>Emisión: {date(c.created_at)}</p>{c.applied_at&&<p className={muted}>Aplicación: {date(c.applied_at)}</p>}<p className={muted}>Fuentes: {c.sources.map(k=>referralFixtures[k]+' ('+k+')').join(', ')}</p></li>)}</ul>}
  </section>
 </div>;
}

export function ReferralReportView({read,onSelect}:{read:(signal:AbortSignal)=>Promise<ReferralReport>;onSelect:(t:Tab)=>void}){
 const [report,setReport]=useState<ReferralReport|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState(false),[checkedAt,setCheckedAt]=useState<string|null>(null);
 const request=useRef<AbortController|null>(null),readRef=useRef(read);readRef.current=read;
 function reload(){
  request.current?.abort();const c=new AbortController();request.current=c;
  setReport(null);setBusy(true);setError(false);setCheckedAt(null);
  void readRef.current(c.signal).then(data=>{if(!c.signal.aborted){setReport(data);setCheckedAt(new Date().toISOString())}},()=>{if(!c.signal.aborted)setError(true)}).finally(()=>{if(!c.signal.aborted)setBusy(false)});
 }
 useEffect(()=>{reload();return()=>request.current?.abort()},[]);
 return <div className="space-y-3">
  <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-bold">Resumen del piloto</h3><p className={muted}>{checkedAt?'Consultado: '+date(checkedAt)+' (Bolivia)':'Consulta de solicitudes y créditos'}</p></div><button className={button} onClick={reload} disabled={busy}><RefreshCw className="size-4"/>Actualizar reporte</button></div>
  {busy&&<p role="status" className={muted}>Conciliando solicitudes y beneficios…</p>}
  {error&&<p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-900 dark:bg-rose-950 dark:text-rose-200">No se pudo verificar el reporte o tu acceso. Actualizá para volver a consultar.</p>}
  {report&&<ReferralReportContent report={report} onSelect={onSelect}/>}
 </div>;
}

export function ReferralControlView({report,leads,credits,onLab}:{key?:string;report:(select:(t:Tab)=>void)=>React.ReactNode;leads:React.ReactNode;credits:React.ReactNode;onLab:()=>void}){
 const [tab,setTab]=useState<Tab>('report');
 return <div className="min-w-0 space-y-3 text-slate-900 dark:text-white">
  <header className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><h2 className="text-xl sm:text-2xl font-bold">Control de referidos</h2><p className={muted}>SuperAdmin · Laboratorio MaxiNego</p></div><span className="rounded-md bg-indigo-100 px-2 py-1 text-xs font-bold text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200">PILOTO 3D</span></header>
  <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-200">Solo datos ficticios. Las validaciones, emisiones y aplicaciones no modifican altas, pagos, vencimientos ni planes reales.</p>
  <button className={button} onClick={onLab}>Abrir panel del Laboratorio</button>
  <nav aria-label="Control del piloto Referidos" className="flex flex-wrap gap-2">{([['report','Reportes'],['leads','Solicitudes'],['credits','Beneficios']] as const).map(([id,label])=><button key={id} aria-pressed={id===tab} className={id===tab?primary:button} onClick={()=>setTab(id)}>{label}</button>)}</nav>
  {tab==='report'?report(setTab):tab==='leads'?leads:credits}
 </div>;
}
export function SuperAdminReferrals(){
 const {user}=useAuth();const {navigate}=useRouter();
 const [mode,setMode]=useState<'live'|'lab'>('live');
 if(!user||user.profile!=='superadmin')return <p role="alert">Acceso exclusivo de SuperAdmin.</p>;
 const uid=user.id;
 return <div className="space-y-4"><nav aria-label="Entorno de referidos" className="flex flex-wrap gap-2"><button className={mode==='live'?primary:button} aria-pressed={mode==='live'} onClick={()=>setMode('live')}>Referidos comerciales</button><button className={mode==='lab'?primary:button} aria-pressed={mode==='lab'} onClick={()=>setMode('lab')}>Laboratorio</button></nav>{mode==='live'?<SuperAdminReferralsLive key={uid}/>:<ReferralControlView key={uid} report={select=><ReferralReportView read={s=>loadReferralReport(uid,s)} onSelect={select}/>} leads={<ReferralLeads tenantId={REFERRAL_PILOT_ID} userId={uid}/>} credits={<ReferralCredits tenantId={REFERRAL_PILOT_ID} userId={uid}/>} onLab={()=>navigate('/admin/'+REFERRAL_PILOT_ID)}/>}</div>;
}
