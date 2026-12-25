import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Megaphone,Plus,RefreshCw,ShieldCheck,Save} from 'lucide-react';
import {CRM_SEGMENTS,type CrmAudience,type CrmSegment} from '../../lib/crmMarketingPilot';
import {campaignAudience,cleanCrmDraft,previewCrmMessage,type CrmDraft,type CrmDraftInput,type CrmSimulation} from '../../lib/crmCampaignsPilot';
import {fetchCrmCampaigns,saveCrmDraft,simulateCrmCampaign} from '../../lib/crmCampaignsPilotService';
import {simulationLabel} from '../../lib/crmCampaignReports';
import {fetchCrmAudience} from '../../lib/crmMarketingPilotService';
const card='rounded-xl border border-slate-200 dark:border-[#263653] bg-white dark:bg-[#111b2e] p-3 sm:p-4 min-w-0';
const control='min-h-11 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm font-semibold disabled:opacity-50';
const input='w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm p-3';
const initial:CrmDraftInput={name:'',template:'¡Hola, {nombre}! Nos gustaría verte de nuevo. Tenemos una promoción para tu próxima visita.',segment:'winback'};
const segmentName=(s:CrmSegment)=>CRM_SEGMENTS.find(x=>x.key===s)?.label||s;
export function StoreAdminCrmCampaigns({tenantId,userId}:{tenantId:string;userId:string}){
 const [rows,setRows]=useState<CrmAudience[]>([]),[drafts,setDrafts]=useState<CrmDraft[]>([]),[history,setHistory]=useState<CrmSimulation[]>([]);
 const [form,setForm]=useState<CrmDraftInput>(initial),[selected,setSelected]=useState<CrmDraft|undefined>();
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[confirmed,setConfirmed]=useState(false);
 const pending=useRef<AbortController|null>(null);const mounted=useRef(false);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;pending.current?.abort()}},[]);
 async function refresh(signal:AbortSignal){
  const [aud,data]=await Promise.all([fetchCrmAudience(tenantId,userId,signal),fetchCrmCampaigns(tenantId,userId,signal)]);
  if(!signal.aborted&&mounted.current){setRows(aud);setDrafts(data.drafts);setHistory(data.history);setLoading(false);}
  return data;
 }
 useEffect(()=>{const controller=new AbortController();pending.current=controller;setLoading(true);setError('');refresh(controller.signal).catch(()=>{if(!controller.signal.aborted&&mounted.current){setError('No se pudo confirmar la audiencia y las campañas.');setLoading(false)}}).finally(()=>{if(pending.current===controller)pending.current=null});return()=>controller.abort()},[tenantId,userId]);
 const audience=useMemo(()=>campaignAudience(rows,form.segment),[rows,form.segment]);
 const unchanged=!!selected&&selected.name===form.name.trim()&&selected.template===form.template.trim()&&selected.segment===form.segment;
 const valid=(()=>{try{cleanCrmDraft(form);return true}catch{return false}})();
 function edit<K extends keyof CrmDraftInput>(key:K,value:CrmDraftInput[K]){setForm(f=>({...f,[key]:value}));setConfirmed(false);setNotice('')}
 function choose(draft?:CrmDraft){setSelected(draft);setForm(draft?{name:draft.name,template:draft.template,segment:draft.segment}:{...initial});setConfirmed(false);setNotice('');setError('')}
 async function action(kind:'save'|'simulate'|'refresh'){
  if(pending.current||loading)return;
  const controller=new AbortController();pending.current=controller;setBusy(true);setError('');setNotice('');
  try{
   if(kind==='save'){
    const d=await saveCrmDraft(tenantId,userId,form,selected,controller.signal);
    if(!controller.signal.aborted&&mounted.current){choose(d);setNotice('Borrador guardado. No se envió ningún mensaje.')}
   }else if(kind==='simulate'){
    if(!selected||!unchanged||!confirmed||!audience.positions.length)return;
    const r=await simulateCrmCampaign(tenantId,userId,selected,audience.positions,crypto.randomUUID(),controller.signal);
    if(!controller.signal.aborted&&mounted.current){setConfirmed(false);setNotice('Simulación registrada: '+r.count+' contactos autorizados de forma ficticia. Mensajes reales: 0.')}
   }
   const data=await refresh(controller.signal);
   if(kind==='refresh'&&selected){const fresh=data.drafts.find(d=>d.id===selected.id);if(fresh&&fresh.revision!==selected.revision){choose(fresh);setNotice('El borrador cambió; se actualizó a la última revisión.')}setConfirmed(false)}
  }catch(e){if(!controller.signal.aborted&&mounted.current){setError(e instanceof Error?e.message:'No se pudo confirmar la operación.');setConfirmed(false)}}
  finally{if(pending.current===controller)pending.current=null;if(!controller.signal.aborted&&mounted.current){setBusy(false);setLoading(false)}}
 }
 if(loading)return <p role="status" className="p-6 text-center text-slate-500">Consultando campañas y permisos…</p>;
 return <div className="space-y-4 text-slate-900 dark:text-white">
  <header className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="font-bold text-xl flex gap-2 items-center"><Megaphone className="size-5 text-blue-500"/>Campañas</h2><p className="text-sm text-slate-500 dark:text-slate-400">Prepará mensajes para tu audiencia comercial.</p></div><button className={control+' flex items-center gap-2'} disabled={busy} onClick={()=>action('refresh')}><RefreshCw className="size-4"/>Actualizar</button></header>
  <div className="rounded-xl p-3 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-sm flex gap-2 items-start"><ShieldCheck className="size-5 shrink-0 text-blue-500"/><span><strong>Simulación exclusiva del Laboratorio.</strong> No se contacta a nadie. Usá únicamente textos de prueba, no datos privados reales.</span></div>
  {error&&<p role="alert" className="p-3 border border-red-300 dark:border-red-800 rounded-xl bg-red-50 dark:bg-red-950/30 text-sm">{error}</p>}
  <div className="grid xl:grid-cols-2 gap-3">
   <form className={card+' space-y-4'} onSubmit={e=>{e.preventDefault();if(valid)action('save')}}>
    <div className="flex items-center justify-between gap-2"><h3 className="font-bold">{selected?'Editar borrador':'Nueva campaña'}</h3><button type="button" disabled={busy} onClick={()=>choose()} className={control+' flex items-center gap-1'}><Plus className="size-4"/>Nuevo</button></div>
    <label className="block space-y-1 text-sm font-semibold">Nombre interno<input className={input} value={form.name} minLength={2} maxLength={80} required placeholder="Ej. Recuperación de clientes" disabled={busy} onChange={e=>edit('name',e.target.value)}/></label>
    <label className="block space-y-1 text-sm font-semibold">Audiencia<select className={input} value={form.segment} disabled={busy} onChange={e=>edit('segment',e.target.value as CrmSegment)}>{CRM_SEGMENTS.map(s=><option key={s.key} value={s.key}>{s.label}</option>)}</select></label>
    <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 bg-slate-50 dark:bg-slate-900/50"><div className="flex items-center gap-3"><strong className="text-2xl text-emerald-700 dark:text-emerald-300 tabular-nums">{audience.eligible.length}</strong><span className="text-sm font-semibold">Destinatarios ficticios habilitados</span></div><p className="text-xs text-slate-500 dark:text-slate-400">{audience.all.length} contactos en el segmento · {audience.excluded} excluidos</p></div>
    <label className="block space-y-1 text-sm font-semibold">Mensaje<textarea className={input+' min-h-32 resize-y'} rows={5} required maxLength={500} value={form.template} disabled={busy} onChange={e=>edit('template',e.target.value)}/><span className="block text-xs font-normal text-slate-500">{form.template.length}/500 caracteres · Variable disponible: {'{nombre}'}</span></label>
    <button disabled={!valid||busy||unchanged} className="w-full min-h-11 flex items-center justify-center gap-2 rounded-xl bg-blue-600 text-white text-sm font-semibold disabled:opacity-50"><Save className="size-4"/>Guardar borrador</button>
    <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1 shrink-0" disabled={busy||!unchanged||!audience.eligible.length} checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>Confirmo que solo deseo simular la audiencia del Laboratorio.</label>
    <button type="button" disabled={busy||!unchanged||!confirmed||!audience.eligible.length} onClick={()=>action('simulate')} className={control+' w-full'}>Simular campaña</button>
    {!unchanged&&<p className="text-xs text-slate-500">Guardá el borrador antes de simular.</p>}
    {unchanged&&!audience.eligible.length&&<p className="text-xs text-slate-500">Ningún contacto con permiso ficticio; no se permite simular.</p>}
   </form>
   <section className={card+' space-y-4'}><h3 className="font-bold">Vista previa</h3><div className="max-w-sm mx-auto rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden bg-[#e0efe7] dark:bg-[#102e25]"><div className="p-4 bg-[#17634f] text-white font-bold">WhatsApp <span className="block text-xs font-normal">Vista simulada, canal no conectado</span></div><div className="p-4 min-h-48"><p className="rounded-xl rounded-br-sm p-3 bg-white text-slate-900 dark:bg-[#235840] dark:text-white ml-4 text-sm whitespace-pre-wrap break-words">{previewCrmMessage(form.template,'Cliente de ejemplo')||'Escribí el mensaje'}</p></div><p className="p-3 text-xs text-slate-600 dark:text-slate-300 text-center">No es una conversación real.</p></div><p className="text-xs text-slate-500 dark:text-slate-400">El destinatario de esta vista previa siempre es ficticio. Para la simulación se vuelven a comprobar los permisos, y no se guarda una copia de los contactos.</p></section>
  </div>
  {notice&&<p role="status" className="text-sm p-3 rounded-xl border border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30">{notice}</p>}
  <section className={card+' space-y-3'}><h3 className="font-bold">Borradores guardados</h3>{!drafts.length&&<p className="text-sm text-slate-500">Todavía no guardaste campañas.</p>}<ul className="divide-y divide-slate-200 dark:divide-slate-700">{drafts.slice(0,50).map(d=><li key={d.id} className="py-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2"><div className="min-w-0"><strong className="text-sm break-words">{d.name}</strong><p className="text-xs text-slate-500 dark:text-slate-400">Borrador · {segmentName(d.segment)}</p></div><button disabled={busy} onClick={()=>choose(d)} className={control}>Editar</button></li>)}</ul>{drafts.length>50&&<p className="text-xs text-slate-500">Se muestran los 50 borradores más recientes.</p>}</section>
  <section className={card+' space-y-3'}><h3 className="font-bold">Simulaciones registradas</h3>{!history.length&&<p className="text-sm text-slate-500">Todavía no hay simulaciones.</p>}<ul className="divide-y divide-slate-200 dark:divide-slate-700">{history.slice(0,20).map(s=><li key={s.id} className="py-3 flex flex-wrap items-start justify-between gap-2"><div><strong className="text-sm">{simulationLabel(s,drafts.find(d=>d.id===s.campaign_id))}</strong><p className="text-xs text-slate-500">{new Date(s.recorded_at).toLocaleString('es-BO',{timeZone:'America/La_Paz',hourCycle:'h23'})} · {s.selected_count} permisos ficticios seleccionados</p></div><span className="text-xs text-emerald-700 dark:text-emerald-300 font-semibold">0 mensajes reales</span></li>)}</ul></section>
 </div>
}
