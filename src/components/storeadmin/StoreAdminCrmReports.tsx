import {lazy,Suspense,useEffect,useMemo,useState} from 'react';
import {BarChart3,RefreshCw,ShieldCheck,CalendarDays} from 'lucide-react';
import {buildCrmCampaignReport,simulationLabel,type CrmReportPeriod} from '../../lib/crmCampaignReports';
import {fetchCrmCampaigns} from '../../lib/crmCampaignsPilotService';
import {fetchCrmAudience} from '../../lib/crmMarketingPilotService';
import type {CrmDraft,CrmSimulation} from '../../lib/crmCampaignsPilot';
import type {CrmAudience} from '../../lib/crmMarketingPilot';
const CrmConversaFeedback=lazy(()=>import('./StoreAdminConversaQueue').then(m=>({default:m.CrmConversaFeedback})));
const card='rounded-xl border border-slate-200 dark:border-[#263653] bg-white dark:bg-[#111b2e] p-3 sm:p-4 min-w-0';
const control='min-h-11 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm font-semibold disabled:opacity-50';
const muted='text-xs text-slate-500 dark:text-slate-400';
const date=(x:string)=>new Date(x).toLocaleString('es-BO',{timeZone:'America/La_Paz',hourCycle:'h23'});
const civil=(x:string)=>x.split('-').reverse().join('/');
const fmt=(n:number)=>n.toLocaleString('es-BO');
type ReportData={drafts:CrmDraft[];history:CrmSimulation[];rows:CrmAudience[];checkedAt:number};
export function CrmReportsView({tenantId,data,onRefresh}:{tenantId:string;data:ReportData;onRefresh:()=>void}){
 const [period,setPeriod]=useState<CrmReportPeriod>(30),[page,setPage]=useState(0),[draftPage,setDraftPage]=useState(0),[dayPage,setDayPage]=useState(0);
 const result=useMemo(()=>{try{return buildCrmCampaignReport(tenantId,data.drafts,data.history,data.rows,period,data.checkedAt)}catch{return null}},[tenantId,data,period]);
 if(!result)return <div role="alert" className={card}><p>No se pudo verificar el reporte completo.</p><button className={control+' mt-2'} onClick={onRefresh}>Actualizar</button></div>;
 const byId=new Map(data.drafts.map(d=>[d.id,d]));
 const size=10;
 const maxDaySimulations=Math.max(1,...result.days.map(x=>x.simulations));
 function pagination(total:number,index:number,set:(n:number)=>void){
  const pages=Math.ceil(total/size);
  if(pages<=1)return null;
  return <div className="flex justify-between items-center gap-2 text-sm"><button className={control} disabled={!index} onClick={()=>set(index-1)}>Anterior</button><span>{index+1}/{pages}</span><button className={control} disabled={index+1>=pages} onClick={()=>set(index+1)}>Siguiente</button></div>;
 }
 return <div className="space-y-4 text-slate-900 dark:text-white">
  <header className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="text-xl font-bold flex gap-2 items-center"><BarChart3 className="size-5 text-blue-500"/>Seguimiento comercial</h2><p className={muted}>Historial y oportunidades de recuperación · CRM 6C</p></div><button className={control+' flex items-center gap-2'} onClick={onRefresh}><RefreshCw className="size-4"/>Actualizar</button></header>
  <div className="rounded-xl p-3 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-sm flex gap-2 items-start"><ShieldCheck className="size-5 shrink-0 text-blue-500"/><span><strong>Solo Laboratorio.</strong> Estos resultados corresponden a simulaciones. No hay canal de mensajería conectado; entregas, respuestas y ventas atribuidas no se pueden medir todavía.</span></div>
  <div className={card+' flex flex-wrap items-center justify-between gap-3'}><label className="flex gap-2 items-center text-sm font-semibold"><CalendarDays className="size-4 text-blue-500"/>Período<select className={control+' bg-white dark:bg-slate-900'} value={period} onChange={e=>{setPeriod(e.target.value==='all'?'all':Number(e.target.value) as 7|30|90);setPage(0);setDraftPage(0);setDayPage(0)}}><option value={7}>Últimos 7 días</option><option value={30}>Últimos 30 días</option><option value={90}>Últimos 90 días</option><option value="all">Todo el historial</option></select></label><p className={muted}>{result.from?civil(result.from)+' al ':''}{civil(result.today)} · hora Bolivia</p></div>
  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
   {[['Borradores actuales',result.draftCount],['Campañas simuladas',result.simulatedCampaigns],['Simulaciones del período',result.simulationCount],['Selecciones ficticias',result.selections]].map(([label,n])=><section className={card} key={label}><p className={muted}>{label}</p><strong className="text-2xl sm:text-3xl font-bold tabular-nums">{fmt(Number(n))}</strong></section>)}
  </div>
  <p className={muted}>Los borradores se cuentan al día de hoy; las simulaciones y selecciones corresponden al período. Una persona puede figurar en varias simulaciones: no representan alcance único ni conversiones.</p>
  <section className={card+' space-y-3'}><div className="flex items-start justify-between flex-wrap gap-2"><h3 className="font-bold">Actividad por día</h3><span className="font-semibold text-sm text-emerald-700 dark:text-emerald-300">0 mensajes reales enviados</span></div>
   {!result.days.length?<p className="p-5 text-center text-sm text-slate-500">No hay simulaciones en este período.</p>:<ul className="space-y-3">{result.days.slice(dayPage*size,(dayPage+1)*size).map(d=><li key={d.day}><div className="flex items-center justify-between gap-2 flex-wrap text-sm"><strong>{civil(d.day)}</strong><span>{fmt(d.simulations)} simulaciones · {fmt(d.selections)} selecciones</span></div><div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 mt-1 overflow-hidden"><div className="h-full bg-blue-600 rounded-full" style={{width:(d.simulations/maxDaySimulations*100)+'%'}}/></div></li>)}</ul>}{pagination(result.days.length,dayPage,setDayPage)}
  </section>
  <section className={card+' space-y-3'}><h3 className="font-bold">Oportunidades actuales</h3><p className="text-sm text-slate-500 dark:text-slate-400">Cartera comercial: {fmt(result.currentAudience.total)} contactos, {fmt(result.currentAudience.eligible)} con permiso ficticio vigente y {fmt(result.currentAudience.excluded)} excluidos.</p><ul className="divide-y divide-slate-200 dark:divide-slate-700">{result.segments.map(s=><li key={s.key} className="py-3 flex flex-wrap gap-2 justify-between items-center"><div><strong className="text-sm">{s.label}</strong><p className={muted}>{fmt(s.total)} contactos · {fmt(s.excluded)} excluidos</p></div><span className="text-sm font-semibold text-emerald-700 dark:text-emerald-300">{fmt(s.eligible)} habilitados para simular</span></li>)}</ul><p className={muted}>Segmentos actuales, no históricos; pueden superponerse. Las compras no otorgan consentimiento. Recuperación: solicitud del último pedido actualmente completado hace 30 días o más.</p></section>
  <section className={card+' space-y-3'}><h3 className="font-bold">Seguimiento de borradores</h3><p className={muted}>Estado de la versión actual dentro del período seleccionado.</p>{!result.activities.length&&<p className={muted}>No hay borradores guardados.</p>}<ul className="divide-y divide-slate-200 dark:divide-slate-700">{result.activities.slice(draftPage*size,(draftPage+1)*size).map(a=><li key={a.draft.id} className="py-3 flex flex-wrap justify-between gap-2"><div className="min-w-0"><strong className="text-sm break-words">{a.draft.name}</strong><p className={muted}>{a.simulations} simulaciones · {a.selected} selecciones ficticias</p>{a.latest&&<p className={muted}>Última del período: {date(a.latest.recorded_at)}</p>}</div><span className={'text-xs font-semibold '+(a.currentVersion?'text-emerald-700 dark:text-emerald-300':'text-amber-700 dark:text-amber-300')}>{a.currentVersion?'Versión actual simulada':a.simulations?'Solo versiones anteriores':'Sin simulación en el período'}</span></li>)}</ul>{pagination(result.activities.length,draftPage,setDraftPage)}</section>
  <section className={card+' space-y-3'}><h3 className="font-bold">Historial de simulaciones</h3>{result.earlierRevisionCount>0&&<p className={muted}>{result.earlierRevisionCount} pruebas corresponden a versiones anteriores. No se guardó el texto ni el nombre original de esas versiones.</p>}{!result.recent.length&&<p className={muted}>No hay registros en el período.</p>}<ul className="divide-y divide-slate-200 dark:divide-slate-700">{result.recent.slice(page*size,(page+1)*size).map(s=><li className="py-3 flex flex-wrap gap-2 items-start justify-between" key={s.id}><div className="min-w-0"><strong className="text-sm break-words">{simulationLabel(s,byId.get(s.campaign_id))}</strong><p className={muted}>{date(s.recorded_at)} · {fmt(s.selected_count)} selecciones ficticias</p></div><span className={muted}>Sin envío</span></li>)}</ul>{pagination(result.recent.length,page,setPage)}</section>
  <p className={muted}>Última consulta: {date(new Date(data.checkedAt).toISOString())}. Este panel solo consulta datos; no programa campañas ni registra contactos nuevos.</p>
 </div>;
}
export function StoreAdminCrmReports({tenantId,userId}:{tenantId:string;userId:string}){
 const [version,setVersion]=useState(0),[state,setState]=useState<{data?:ReportData;error?:boolean}>({});
 useEffect(()=>{const controller=new AbortController();setState({});Promise.all([fetchCrmCampaigns(tenantId,userId,controller.signal),fetchCrmAudience(tenantId,userId,controller.signal)]).then(([c,rows])=>{if(!controller.signal.aborted)setState({data:{...c,rows,checkedAt:Date.now()}})},()=>{if(!controller.signal.aborted)setState({error:true})});return()=>controller.abort()},[tenantId,userId,version]);
 const refresh=()=>{setState({});setVersion(v=>v+1)};
 if(state.error)return <div role="alert" className={card}><p>No se pudo consultar el seguimiento completo o verificar los permisos.</p><button className={control+' mt-2'} onClick={refresh}>Reintentar</button></div>;
 if(!state.data)return <p role="status" className="p-6 text-center text-slate-500">Consultando seguimiento del Laboratorio…</p>;
 return <><CrmReportsView tenantId={tenantId} data={state.data} onRefresh={refresh}/><Suspense fallback={null}><CrmConversaFeedback tenantId={tenantId} userId={userId} version={version}/></Suspense></>;
}
