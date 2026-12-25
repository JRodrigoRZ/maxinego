import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Megaphone,RefreshCw,ShieldCheck,Users,Search} from 'lucide-react';
import type {Store} from '../../types';
import {CRM_SEGMENTS,matchesCrmSegment,type CrmAudience,type CrmConsentState,type CrmDecision,type CrmSegment} from '../../lib/crmMarketingPilot';
import {fetchCrmAudience,recordCrmSimulation} from '../../lib/crmMarketingPilotService';
const StoreAdminCrmCampaigns=React.lazy(()=>import('./StoreAdminCrmCampaigns').then(m=>({default:m.StoreAdminCrmCampaigns})));
const StoreAdminCrmReports=React.lazy(()=>import('./StoreAdminCrmReports').then(m=>({default:m.StoreAdminCrmReports})));
const card='rounded-xl border border-slate-200 dark:border-[#263653] bg-white dark:bg-[#111b2e] p-3 sm:p-4 min-w-0';
const control='min-h-11 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm font-semibold disabled:opacity-50';
const states:Record<CrmConsentState,string>={simulated_granted:'Autorización simulada',simulated_revoked:'Baja simulada',pending:'Sin autorización',no_profile:'Sin ficha estable',invalid_phone:'Teléfono no válido',shared_phone:'Teléfono compartido'};
const date=(d:string|null)=>d?d.split('-').reverse().join('/'):'Sin pedidos completados';
export function CrmMarketingView({rows,onRefresh,onRecord}:{rows:CrmAudience[];onRefresh:()=>void;onRecord:(row:CrmAudience,decision:CrmDecision,signal:AbortSignal)=>Promise<void>}) {
 const [segment,setSegment]=useState<CrmSegment>('all'),[query,setQuery]=useState(''),[page,setPage]=useState(0);
 const [selected,setSelected]=useState<string|null>(null),[confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const abort=useRef<AbortController|null>(null);
 const dialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>()=>abort.current?.abort(),[]);
 const shown=useMemo(()=>rows.filter(r=>matchesCrmSegment(r,segment)&&(!query.trim()||r.entry.name.toLocaleLowerCase('es').includes(query.trim().toLocaleLowerCase('es'))||r.entry.profile?.tags.some(t=>t.toLocaleLowerCase('es').includes(query.trim().toLocaleLowerCase('es'))))),[rows,segment,query]);
 const current=rows.find(r=>r.entry.key===selected),pageSize=20,activePage=Math.min(page,Math.max(0,Math.ceil(shown.length/pageSize)-1));
 const eligible=rows.filter(r=>r.state==='simulated_granted').length;
 useEffect(()=>{const d=dialog.current;if(current&&d&&!d.open)d.showModal();else if(!current&&d?.open)d.close()},[selected,current]);
 const allowed=!!current&&!!current.entry.profile&&!['no_profile','invalid_phone','shared_phone'].includes(current.state);
 async function record(decision:CrmDecision){
  if(!current||!allowed||!confirm||abort.current)return;
  const controller=new AbortController();abort.current=controller;setBusy(true);setNotice('');
  try{await onRecord(current,decision,controller.signal);if(!controller.signal.aborted){setSelected(null);setConfirm(false);setNotice('Decisión ficticia registrada correctamente. No se envió ningún mensaje.');onRefresh();}}
  catch(e){if(!controller.signal.aborted)setNotice(e instanceof Error?e.message:'No se pudo confirmar. Actualizá la cartera.');}
  finally{if(!controller.signal.aborted){setBusy(false);abort.current=null}}
 }
 return <div className="space-y-4 text-slate-900 dark:text-white">
  <header className="flex items-start justify-between flex-wrap gap-2"><div><h2 className="text-xl sm:text-2xl font-bold flex gap-2 items-center"><Megaphone className="size-5 text-blue-600 dark:text-blue-400 shrink-0"/>CRM y Marketing</h2><p className="text-sm text-slate-500 dark:text-slate-400">Audiencias comerciales y permisos por canal · etapa 6A</p></div><button type="button" disabled={busy} className={control+' flex items-center gap-2'} onClick={onRefresh}><RefreshCw className="size-4"/>Actualizar</button></header>
  <p className="rounded-xl p-3 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-sm flex gap-2 items-start"><ShieldCheck className="size-5 shrink-0 text-blue-600 dark:text-blue-400"/><span><strong>Laboratorio exclusivo.</strong> Solo pruebas ficticias. Los permisos simulados nunca autorizan campañas reales; no se utilizan citas ni expedientes clínicos.</span></p>
  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2"><section className={card}><span className="text-xs text-slate-500 dark:text-slate-400">Cartera comercial</span><strong className="block text-2xl tabular-nums">{rows.length}</strong></section><section className={card}><span className="text-xs text-slate-500 dark:text-slate-400">Permisos simulados</span><strong className="block text-2xl text-emerald-600 dark:text-emerald-300">{eligible}</strong></section><section className={card+' col-span-2 sm:col-span-1'}><span className="text-xs text-slate-500 dark:text-slate-400">Excluidos de simulación</span><strong className="block text-2xl">{rows.length-eligible}</strong></section></div>
  <h3 className="font-bold">Segmentos de clientes</h3>
  <div className="grid grid-cols-2 xl:grid-cols-3 gap-2">{CRM_SEGMENTS.map(s=><button key={s.key} type="button" disabled={busy} aria-pressed={segment===s.key} className={card+' text-left '+(segment===s.key?'ring-1 ring-blue-500':'')} onClick={()=>{setSegment(s.key);setPage(0)}}><strong className="block text-sm">{s.label}</strong><span className="block text-xl font-bold tabular-nums">{rows.filter(r=>matchesCrmSegment(r,s.key)).length}</span><span className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{s.help}</span></button>)}</div>
  <section className={card+' space-y-3'}><div className="flex gap-2 flex-wrap items-center justify-between"><h3 className="font-bold flex gap-2 items-center"><Users className="size-4 text-blue-500"/>Cartera comercial</h3><label className={control+' flex items-center gap-2 max-w-full'}><Search className="size-4 shrink-0"/><input disabled={busy} value={query} onChange={e=>{setQuery(e.target.value);setPage(0)}} placeholder="Buscar nombre o etiqueta" aria-label="Buscar audiencia" className="bg-transparent outline-none w-full min-w-0"/></label></div>
  <p className="text-xs text-slate-500 dark:text-slate-400" aria-live="polite">{shown.length} contactos · {shown.filter(r=>r.state==='simulated_granted').length} con permiso simulado</p>
  <div className="divide-y divide-slate-200 dark:divide-slate-700">
   {shown.slice(activePage*pageSize,(activePage+1)*pageSize).map(r=><article key={r.entry.key} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 items-center py-3"><div className="min-w-0 space-y-1"><strong className="block break-words text-sm">{r.entry.name}</strong><p className="text-xs text-slate-500 dark:text-slate-400">{r.entry.profile?.tags.join(', ')||'Sin etiquetas'} · {r.entry.completedOrders} pedidos completados</p><p className={'text-xs font-semibold '+(r.state==='simulated_granted'?'text-emerald-700 dark:text-emerald-300':r.state==='simulated_revoked'?'text-amber-700 dark:text-amber-300':'text-slate-500 dark:text-slate-400')}>WhatsApp marketing: {states[r.state]}</p><p className="text-xs text-slate-500 dark:text-slate-400">Fecha de solicitud del último pedido completado: {date(r.lastCompletedOrderRequest)}</p></div><button disabled={busy} type="button" className={control} onClick={()=>{setSelected(r.entry.key);setConfirm(false);setNotice('')}}>Ver ficha</button></article>)}
   {!shown.length&&<p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">No hay contactos para este segmento.</p>}
  </div>
  {shown.length>pageSize&&<div className="flex justify-between items-center text-sm"><button disabled={!activePage||busy} className={control} onClick={()=>setPage(activePage-1)}>Anterior</button><span>{activePage+1}/{Math.ceil(shown.length/pageSize)}</span><button disabled={(activePage+1)*pageSize>=shown.length||busy} className={control} onClick={()=>setPage(activePage+1)}>Siguiente</button></div>}
  </section>
  <dialog ref={dialog} aria-labelledby="crm-ficha-title" onClose={()=>{if(!busy){setSelected(null);setConfirm(false)}}} onCancel={e=>{if(busy)e.preventDefault()}} className="m-auto w-[calc(100%-1.5rem)] max-w-xl max-h-[85dvh] overflow-auto rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#101B32] p-4 sm:p-6 text-slate-900 dark:text-white shadow-xl backdrop:bg-black/60">{current&&<section className="space-y-3" aria-label="Ficha y permisos"><div className="flex justify-between items-start gap-2"><div><h3 id="crm-ficha-title" className="font-bold break-words">{current.entry.name}</h3><p className="text-xs text-slate-500">WhatsApp · Marketing · Solo simulación</p></div><button disabled={busy} className={control} type="button" onClick={()=>dialog.current?.close()}>Cerrar</button></div><p className="text-sm font-semibold">{states[current.state]}</p>{current.latest&&<p className="text-xs text-slate-500 dark:text-slate-400">Última decisión registrada: {new Date(current.latest.recorded_at).toLocaleString('es-BO',{timeZone:'America/La_Paz',hourCycle:'h23'})}</p>}
   {allowed?<><label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirm} disabled={busy} onChange={e=>setConfirm(e.target.checked)} className="mt-1 shrink-0"/>Confirmo que estoy registrando exclusivamente una decisión ficticia del Laboratorio.</label><div className="grid sm:grid-cols-2 gap-2"><button disabled={!confirm||busy||current.state==='simulated_granted'} type="button" onClick={()=>record('granted')} className="min-h-11 rounded-xl px-3 bg-blue-600 text-white text-sm font-semibold disabled:opacity-50">Simular autorización</button><button disabled={!confirm||busy||current.state==='simulated_revoked'} type="button" onClick={()=>record('revoked')} className={control}>Simular baja</button></div></>:<p className="text-sm text-slate-500 dark:text-slate-400">Para una prueba segura necesitás una ficha preparada en Clientes y un teléfono válido, no compartido.</p>}</section>}</dialog>
  {notice&&<p role="status" className="text-sm rounded-lg p-3 bg-slate-100 dark:bg-slate-800">{notice}</p>}
  <p className="text-xs text-slate-500 dark:text-slate-400">La recuperación considera la fecha de solicitud del pedido que figura como completado, no su fecha exacta de entrega. Una solicitud pendiente posterior no reinicia este segmento. Las compras, las reservas y Fideliza no conceden consentimiento.</p>
 </div>
}
function StoreAdminCrmAudiences({store,userId}:{store:Store;userId:string}){
 const [version,setVersion]=useState(0),[state,setState]=useState<{rows?:CrmAudience[];error?:boolean}>({});
 useEffect(()=>{const controller=new AbortController();setState({});fetchCrmAudience(store.id,userId,controller.signal).then(rows=>{if(!controller.signal.aborted)setState({rows})},()=>{if(!controller.signal.aborted)setState({error:true})});return()=>controller.abort()},[store.id,userId,version]);
 if(state.error)return <div role="alert" className={card+' space-y-3'}><p>No se pudo verificar el acceso o consultar la audiencia completa.</p><button className={control} onClick={()=>setVersion(v=>v+1)}>Reintentar</button></div>;
 if(!state.rows)return <p role="status" className="p-6 text-center text-slate-500">Consultando CRM del Laboratorio…</p>;
 return <CrmMarketingView rows={state.rows} onRefresh={()=>setVersion(v=>v+1)} onRecord={(r,d,s)=>recordCrmSimulation(store.id,userId,r.entry.profile!.id,r.contactHash,d,r.latest?.position??null,s)}/>;
}

export function StoreAdminCrmMarketing({store,userId}:{store:Store;userId:string}){
 const [view,setView]=useState<'audiences'|'campaigns'|'reports'>('audiences');
 return <div className="space-y-4">
  <nav aria-label="CRM y Marketing" className="flex gap-2 flex-wrap">
   <button aria-pressed={view==='audiences'} type="button" className={control+(view==='audiences'?' bg-blue-600 text-white border-blue-600':'')} onClick={()=>setView('audiences')}>Audiencias</button>
   <button aria-pressed={view==='campaigns'} type="button" className={control+(view==='campaigns'?' bg-blue-600 text-white border-blue-600':'')} onClick={()=>setView('campaigns')}>Campañas</button>
   <button aria-pressed={view==='reports'} type="button" className={control+(view==='reports'?' bg-blue-600 text-white border-blue-600':'')} onClick={()=>setView('reports')}>Seguimiento</button>
  </nav>
  {view==='audiences'?<StoreAdminCrmAudiences store={store} userId={userId}/>:<React.Suspense fallback={<p role="status" className="p-6 text-slate-500">Cargando CRM…</p>}>{view==='campaigns'?<StoreAdminCrmCampaigns key={store.id+userId} tenantId={store.id} userId={userId}/>:<StoreAdminCrmReports key={store.id+userId} tenantId={store.id} userId={userId}/>}</React.Suspense>}
 </div>
}
