import {useEffect,useRef,useState} from 'react';
import {ShieldCheck,RefreshCw,Pause,Play} from 'lucide-react';
import {fetchCrmPilotControl,type CrmPilotControl} from '../../lib/crmPilotControl';
import {MODULE_LAB_ID} from '../../lib/storeModules';
import {useRouter} from '../../context/RouterContext';
const box='min-w-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 sm:p-4';
const button='min-h-11 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm font-semibold disabled:opacity-50';
const muted='text-xs text-slate-500 dark:text-slate-400';
const date=(s:string)=>new Date(s).toLocaleString('es-BO',{timeZone:'America/La_Paz',hourCycle:'h23'});
export function CrmControlView({data,busy,error,onRefresh,onToggle,onLab}:{data:CrmPilotControl|null;busy:boolean;error:string;onRefresh:()=>void;onToggle:(enabled:boolean,revision:string)=>void;onLab:()=>void}){
 const [confirm,setConfirm]=useState(false);
 return <div className="space-y-3 text-slate-900 dark:text-white">
  <div className={box+' flex flex-wrap gap-2 justify-between items-start'}><div><h2 className="text-xl font-bold flex items-center gap-2"><ShieldCheck className="size-5 text-blue-500"/>Control CRM y Marketing</h2><p className={muted}>Etapa 6D · acceso exclusivo de SuperAdmin</p></div><button className={button+' flex items-center gap-2'} disabled={busy} onClick={()=>{setConfirm(false);onRefresh()}}><RefreshCw className="size-4"/>Actualizar</button></div>
  <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-sm"><strong>Laboratorio exclusivo.</strong> La activación solo habilita simulaciones. No permite campañas reales ni concede acceso a otros comercios.</div>
  {error&&<p role="alert" className="p-3 rounded-xl border border-red-300 bg-red-50 dark:bg-red-950/40 text-sm">{error}</p>}
  {!data?<p role="status" className={box}>{busy?'Consultando estado…':'Estado no confirmado. Actualizá antes de operar.'}</p>:<>
   <section className={box+' space-y-3'}><div className="flex flex-wrap gap-2 justify-between items-start"><div><h3 className="font-bold">Laboratorio MaxiNego</h3><p className={muted}>Última actualización: {date(data.changed_at)}</p></div><span className={'font-bold text-sm '+(data.enabled?'text-emerald-700 dark:text-emerald-300':'text-amber-700 dark:text-amber-300')}>{data.enabled?'Piloto activo':'Piloto pausado'}</span></div>
   <p className="text-sm">Pausar bloquea las consultas y operaciones de CRM en el panel del comercio. El historial queda conservado y SuperAdmin puede ver sus totales.</p><p className="text-sm font-semibold">Envíos reales: deshabilitados permanentemente en este piloto.</p>
   <label className="flex gap-2 items-start text-sm"><input type="checkbox" className="mt-1" checked={confirm} disabled={busy} onChange={e=>setConfirm(e.target.checked)}/>Confirmo {data.enabled?'pausar':'reactivar'} solo el piloto del Laboratorio.</label>
   <div className="grid sm:grid-cols-2 gap-2"><button disabled={!confirm||busy} className={button+' flex items-center justify-center gap-2'} onClick={()=>{setConfirm(false);onToggle(!data.enabled,data.revision)}}>{data.enabled?<Pause className="size-4"/>:<Play className="size-4"/>}{data.enabled?'Pausar CRM':'Reactivar CRM'}</button><button className={button} disabled={busy||!data.enabled} onClick={onLab}>Abrir Laboratorio</button></div></section>
   <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">{[['Decisiones ficticias',data.consent_events],['Borradores',data.drafts],['Simulaciones',data.simulations],['Selecciones acumuladas',data.selections]].map(([label,value])=><section key={label} className={box}><p className={muted}>{label}</p><strong className="text-2xl tabular-nums">{value}</strong></section>)}</div>
   <p className={muted}>Selecciones acumuladas, no destinatarios únicos. Mensajes reales enviados: 0. No se muestran nombres, teléfonos ni mensajes de clientes.</p>
   <section className={box+' space-y-2'}><h3 className="font-bold">Últimos cambios de control</h3>{!data.events.length?<p className={muted}>Todavía no hay cambios manuales de estado.</p>:<ul className="divide-y divide-slate-200 dark:divide-slate-800">{data.events.map(e=><li key={e.id} className="py-2 flex justify-between gap-2 flex-wrap text-sm"><strong>{e.enabled?'Reactivado':'Pausado'}</strong><span className={muted}>{date(e.changed_at)}</span></li>)}</ul>}<p className={muted}>Se muestran hasta 20 cambios; el servidor conserva el registro de cada responsable.</p></section>
  </>}
 </div>
}
export function SuperAdminCrmControl(){
 const {navigate}=useRouter();const [data,setData]=useState<CrmPilotControl|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState('');
 const req=useRef<AbortController|null>(null);
 async function load(change?:{enabled:boolean;revision:string}){
  if(req.current)return;
  const c=new AbortController();req.current=c;setBusy(true);setData(null);setError('');
  try{const d=await fetchCrmPilotControl(c.signal,undefined,change);if(!c.signal.aborted)setData(d)}
  catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:'Estado no confirmado.')}
  finally{if(req.current===c)req.current=null;if(!c.signal.aborted)setBusy(false)}
 }
 useEffect(()=>{load();return()=>{req.current?.abort();req.current=null}},[]);
 return <CrmControlView data={data} busy={busy} error={error} onRefresh={()=>load()} onToggle={(enabled,revision)=>load({enabled,revision})} onLab={()=>navigate('/admin/'+MODULE_LAB_ID)}/>;
}
