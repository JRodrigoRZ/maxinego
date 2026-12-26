import {useEffect,useRef,useState} from 'react';
import {ShieldCheck,RefreshCw,Pause,Play,MessageCircle,LockKeyhole} from 'lucide-react';
import {fetchConversaPilotControl,type ConversaPilotControl} from '../../lib/conversaPilotControl';
import {MODULE_LAB_ID} from '../../lib/storeModules';
import {useRouter} from '../../context/RouterContext';
const box='min-w-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 sm:p-4';
const button='min-h-11 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm font-semibold disabled:opacity-50';
const muted='text-xs text-slate-500 dark:text-slate-400';
const date=(s:string)=>new Date(s).toLocaleString('es-BO',{timeZone:'America/La_Paz',hourCycle:'h23'});
export function ConversaControlView({data,busy,error,onRefresh,onToggle,onLab}:{data:ConversaPilotControl|null;busy:boolean;error:string;onRefresh:()=>void;onToggle:(enabled:boolean,revision:string)=>void;onLab:()=>void}){
 const [confirmedRevision,setConfirmedRevision]=useState<string|null>(null);
 const confirmed=!!data&&confirmedRevision===data.revision;
 const clear=()=>setConfirmedRevision(null);
 return <div className="min-w-0 space-y-3 text-slate-900 dark:text-white">
  <header className={box+' flex flex-wrap gap-2 justify-between items-start'}><div><h2 className="text-xl font-bold flex items-center gap-2"><MessageCircle className="size-5 shrink-0 text-blue-500"/>Control MaxiNego Conversa</h2><p className={muted}>Etapa 7D · exclusivo de SuperAdmin</p></div><button className={button+' flex items-center gap-2'} disabled={busy} onClick={()=>{clear();onRefresh()}}><RefreshCw className="size-4"/>Actualizar</button></header>
  <div className="flex gap-2 items-start p-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-sm"><ShieldCheck className="size-5 shrink-0 text-blue-500"/><p><strong>Laboratorio exclusivo.</strong> La activación solo permite simulaciones. No conecta una cuenta de WhatsApp ni autoriza envíos reales.</p></div>
  {error&&<p role="alert" className="p-3 rounded-xl border border-red-300 bg-red-50 dark:bg-red-950/40 text-sm">{error}</p>}
  {!data?<p role="status" className={box}>{busy?'Consultando estado…':'Estado no confirmado. Actualizá antes de operar.'}</p>:<>
   <section className={box+' space-y-3'}><div className="flex flex-wrap gap-2 justify-between items-start"><div><h3 className="font-bold">Laboratorio MaxiNego</h3><p className={muted}>Último cambio: {date(data.changed_at)}</p></div><span className={'font-bold text-sm '+(data.enabled?'text-emerald-700 dark:text-emerald-300':'text-amber-700 dark:text-amber-300')}>{data.enabled?'Piloto activo':'Piloto pausado'}</span></div>
   <p className="text-sm">Pausar bloquea el acceso, la conexión ficticia, las campañas y la bandeja. Conserva historial, preferencias y colas; reactivar no envía ningún mensaje ni avanza la cola.</p>
   <p className="text-sm font-semibold flex items-center gap-2"><LockKeyhole className="size-4 shrink-0"/>API oficial desconectada · Envíos reales: 0</p>
   <p className={muted}>Conexión de simulación guardada: {data.simulated_connected?'activada':'desactivada'}</p>
   <label className="flex gap-2 items-start text-sm min-h-11"><input type="checkbox" className="size-5 shrink-0 mt-0.5" checked={confirmed} disabled={busy} onChange={e=>setConfirmedRevision(e.target.checked?data.revision:null)}/>Confirmo {data.enabled?'pausar':'reactivar'} únicamente el piloto de Conversa.</label>
   <div className="grid sm:grid-cols-2 gap-2"><button disabled={!confirmed||busy} className={button+' flex items-center justify-center gap-2'} onClick={()=>{clear();onToggle(!data.enabled,data.revision)}}>{data.enabled?<Pause className="size-4"/>:<Play className="size-4"/>}{data.enabled?'Pausar Conversa':'Reactivar Conversa'}</button><button className={button} disabled={busy||!data.enabled} onClick={onLab}>Abrir Laboratorio</button></div></section>
   <section className={box+' space-y-3'}><h3 className="font-bold">Límites del piloto</h3><p className={muted}>Últimos 60 minutos. Límites internos de prueba, no cuotas de Meta.</p>
    <div className="grid sm:grid-cols-2 gap-3">{[['Campañas nuevas',data.runs_hour,data.run_limit],['Eventos de bandeja',data.inbox_hour,data.inbox_limit]].map(([label,used,limit])=><div key={label} className="min-w-0 p-3 rounded-lg bg-slate-100 dark:bg-slate-800"><div className="flex flex-wrap gap-2 justify-between items-center"><strong className="text-sm">{label}</strong><span className="tabular-nums text-sm font-bold">{used}/{limit}</span></div><progress className="w-full h-2 mt-2 accent-blue-600" aria-label={String(label)} value={Math.min(Number(used),Number(limit))} max={Number(limit)}/><p className={muted}>{Number(used)>=Number(limit)?'Límite alcanzado':'Disponible para pruebas'}</p></div>)}</div><p className={muted}>Máximo una cola activa. Una baja ficticia nueva no consume la cuota de bandeja; las anteriores no se duplican.</p></section>
   <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">{[['Plantillas de prueba',data.templates],['Contactos ficticios',data.recipients],['Permisos ficticios',data.authorized],['Campañas acumuladas',data.runs],['Colas abiertas',data.active_runs],['Eventos de cola',data.queue_events],['Eventos de bandeja',data.inbox_events],['Bajas ficticias',data.optouts]].map(([label,value])=><section key={label} className={box}><p className={muted}>{label}</p><strong className="text-2xl tabular-nums">{value}</strong></section>)}</div>
   <p className={muted}>Mensajes reales enviados: 0. No se muestran datos personales ni contenido de conversaciones.</p>
   <section className={box+' space-y-2'}><h3 className="font-bold">Últimos cambios de control</h3>{!data.events.length?<p className={muted}>Todavía no hay cambios manuales.</p>:<ul className="divide-y divide-slate-200 dark:divide-slate-800">{data.events.map(e=><li key={e.id} className="py-2 flex justify-between gap-2 flex-wrap text-sm"><strong>{e.enabled?'Reactivado':'Pausado'}</strong><span className={muted}>{date(e.changed_at)}</span></li>)}</ul>}<p className={muted}>Hasta 20 cambios visibles; el servidor conserva fecha y responsable de cada cambio.</p></section>
  </>}
 </div>
}
export function SuperAdminConversaControl(){
 const {navigate}=useRouter();const [data,setData]=useState<ConversaPilotControl|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState('');
 const req=useRef<AbortController|null>(null);
 async function load(change?:{enabled:boolean;revision:string}){
  if(req.current)return;
  const c=new AbortController();req.current=c;setBusy(true);setData(null);setError('');
  try{const d=await fetchConversaPilotControl(c.signal,undefined,change);if(!c.signal.aborted)setData(d)}
  catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:'Estado no confirmado.')}
  finally{if(req.current===c)req.current=null;if(!c.signal.aborted)setBusy(false)}
 }
 useEffect(()=>{load();return()=>{req.current?.abort();req.current=null}},[]);
 return <ConversaControlView data={data} busy={busy} error={error} onRefresh={()=>load()} onToggle={(enabled,revision)=>load({enabled,revision})} onLab={()=>navigate('/admin/'+MODULE_LAB_ID)}/>;
}
