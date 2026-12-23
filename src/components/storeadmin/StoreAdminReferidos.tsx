import React,{useEffect,useRef,useState} from 'react';
import {Check,Copy,Download,ExternalLink,Link2,QrCode,RefreshCw} from 'lucide-react';
import type {Store} from '../../types';
import {referralInvitationUrl,type ReferralInvitation} from '../../lib/referralInvitation';
import {getReferralInvitation} from '../../lib/referralInvitationService';

const ReferralCredits=React.lazy(()=>import('./ReferralCredits').then(m=>({default:m.ReferralCredits})));
const ReferralLeads=React.lazy(()=>import('./ReferralLeads').then(m=>({default:m.ReferralLeads})));

const card='min-w-0 rounded-xl border border-slate-200 dark:border-[#263653] bg-slate-50 dark:bg-slate-900/50 p-4 sm:p-5';
const btn='min-h-11 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50';
const primary='min-h-11 rounded-lg bg-blue-600 text-white px-4 py-2 text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50';
type Actions={read:(s:AbortSignal)=>Promise<ReferralInvitation|null>;issue:(s:AbortSignal)=>Promise<ReferralInvitation|null>};
export function ReferralInvitationView({actions}:{actions:Actions}){
 const [invitation,setInvitation]=useState<ReferralInvitation|null>(null);
 const [busy,setBusy]=useState(true),[failed,setFailed]=useState(false),[confirm,setConfirm]=useState(false);
 const [feedback,setFeedback]=useState(''),[qr,setQr]=useState(''),[qrError,setQrError]=useState(false);
 const controller=useRef<AbortController|null>(null);
 const currentActions=useRef(actions);currentActions.current=actions;
 const canClick=useRef(false);
 function load(action:'read'|'issue'){
   controller.current?.abort();
   const c=new AbortController();controller.current=c;canClick.current=false;
   setBusy(true);setFailed(false);setFeedback('');setInvitation(null);setConfirm(false);
   void currentActions.current[action](c.signal).then(result=>{
    if(!c.signal.aborted){setInvitation(result); if(action==='issue')setFeedback('Invitación de prueba guardada.')}
   },()=>{if(!c.signal.aborted)setFailed(true)}).finally(()=>{if(!c.signal.aborted){setBusy(false);canClick.current=true}});
 }
 useEffect(()=>{load('read');return()=>{controller.current?.abort();canClick.current=false}},[]);
 const url=invitation?referralInvitationUrl(invitation.code):'';
 useEffect(()=>{let current=true;setQr('');setQrError(false);
   if(url)void import('qrcode').then(q=>q.toDataURL(url,{width:360,margin:4,errorCorrectionLevel:'M'})).then(img=>{if(current)setQr(img)},()=>{if(current)setQrError(true)});
   return()=>{current=false}
 },[url]);
 async function copy(){
    try{await navigator.clipboard.writeText(url);setFeedback('Enlace de prueba copiado.')}
    catch{setFeedback('Seleccioná el enlace en el campo y copialo manualmente.')}
 }
 return <div className="space-y-4 min-w-0">
 <header className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="text-xl sm:text-2xl font-bold">Mis referidos</h2><p className="text-sm text-slate-500 dark:text-slate-400 mt-1">Tu invitación para recomendar MaxiNego a otros negocios.</p></div><span className="text-xs font-bold rounded-md bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-200 px-2 py-1">PILOTO 3C</span></header>
 <section className="rounded-xl bg-gradient-to-br from-[#172449] to-[#433177] text-white p-5 sm:p-6">
  <p className="text-sm text-indigo-100">Programa comercial de prueba</p><h3 className="text-2xl sm:text-3xl font-bold mt-2">Recomendá 3 negocios. Ganá 1 mes.</h3>
  <p className="text-sm text-indigo-100 mt-3 max-w-xl">La regla aprobada para el prototipo contempla tres altas con pago y activación verificados. El piloto permite consolidar tres altas ficticias y emitir un mes de prueba desde Mis beneficios.</p>
 </section>
 <p className="rounded-xl border border-amber-300/70 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-950/25 text-amber-900 dark:text-amber-200 text-sm p-3">Exclusivo del Laboratorio. El enlace abre una solicitud ficticia sin datos personales, WhatsApp, pagos ni créditos.</p>
 <section className={card+' space-y-4'} aria-label="Invitación personal">
   <div className="flex items-start justify-between gap-2"><h3 className="font-bold text-lg flex items-center gap-2"><Link2 className="size-5 shrink-0"/>Tu invitación</h3><button className={btn} onClick={()=>{if(canClick.current)load('read')}} disabled={busy} aria-label="Actualizar invitación"><RefreshCw className="size-4"/></button></div>
   {busy?<p role="status" className="text-sm">Verificando invitación…</p>:failed?<div role="alert" className="space-y-2 text-sm"><p>No pudimos comprobar el estado. Actualizá antes de intentar otra emisión.</p><button className={btn} onClick={()=>load('read')}>Reintentar consulta</button></div>:invitation?<div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_180px] items-start">
    <div className="space-y-3 min-w-0"><p className="text-sm font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-2"><Check className="size-4"/>Invitación emitida para la prueba</p>
    <label className="block text-sm font-medium">Código de referido<input readOnly value={invitation.code} className="block w-full min-h-11 mt-1 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 p-2.5 font-mono text-xs" onFocus={e=>e.currentTarget.select()}/></label>
    <label className="block text-sm font-medium">Enlace de invitación<input readOnly value={url} className="block w-full min-h-11 mt-1 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 p-2.5 text-sm" onFocus={e=>e.currentTarget.select()}/></label>
    <div className="grid gap-2 sm:flex sm:flex-wrap"><button onClick={()=>void copy()} className={primary}><Copy className="size-4"/>Copiar enlace</button><a href={url} target="_blank" rel="noopener noreferrer" className={btn}><ExternalLink className="size-4"/>Abrir invitación de prueba</a></div>
    <p className="text-xs text-slate-500 dark:text-slate-400">Código permanente durante el piloto. No contiene datos de clientes ni autoriza acciones.</p>
    </div><div className="flex flex-col items-center gap-2"><div className="size-44 bg-white rounded-lg p-1 grid place-items-center">{qr?<img className="w-full h-full" src={qr} alt="Código QR de invitación de prueba"/>:<QrCode className="size-24 text-slate-300"/>}</div>
    {qr?<a href={qr} download="maxinego-referidos-piloto.png" className={btn+' w-full'}><Download className="size-4"/>Descargar QR</a>:<p role="status" className="text-sm">{qrError?'QR no disponible. Usá el enlace.':'Generando QR…'}</p>}</div>
   </div>:<div className="space-y-3"><p className="text-sm text-slate-500 dark:text-slate-400">Todavía no hay un enlace de prueba emitido.</p>{confirm?<div className="rounded-lg border border-slate-300 dark:border-slate-700 p-3 space-y-3"><p className="text-sm">¿Crear la única invitación del Laboratorio? No activará el programa para otros negocios.</p><div className="flex flex-wrap gap-2"><button className={primary} onClick={()=>{if(canClick.current)load('issue')}}>Confirmar emisión de prueba</button><button className={btn} onClick={()=>setConfirm(false)}>Cancelar</button></div></div>:<button className={primary} onClick={()=>setConfirm(true)}><QrCode className="size-4"/>Generar enlace y QR</button>}</div>}
   {feedback&&<p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">{feedback}</p>}
 </section>
 <section className={card}><h3 className="font-bold">Módulo en prueba</h3><ul className="mt-3 space-y-2 text-sm text-slate-600 dark:text-slate-300"><li>Seguimiento de solicitudes y altas ficticias desde la pestaña Seguimiento.</li><li>Un mes de prueba por cada tres altas ficticias, desde Mis beneficios.</li><li>Próxima etapa: control y reportes desde SuperAdmin.</li></ul></section>
 </div>
}
export function StoreAdminReferidos({store,userId}:{store:Store;userId:string}){
 const [tab,setTab]=useState<'invitation'|'leads'|'credits'>('invitation');
 return <div className="space-y-4"><nav aria-label="Secciones de Referidos" className="flex flex-wrap gap-2">{([['invitation','Invitación'],['leads','Seguimiento'],['credits','Mis beneficios']] as const).map(([value,label])=><button key={value} className={tab===value?primary:btn} aria-pressed={tab===value} onClick={()=>setTab(value)}>{label}</button>)}</nav>{tab==='invitation'?<ReferralInvitationView actions={{read:s=>getReferralInvitation(store.id,userId,'read',s),issue:s=>getReferralInvitation(store.id,userId,'issue',s)}}/>:tab==='leads'?<React.Suspense fallback={<p role="status">Cargando seguimiento…</p>}><ReferralLeads tenantId={store.id} userId={userId}/></React.Suspense>:<React.Suspense fallback={<p role="status">Cargando beneficios…</p>}><ReferralCredits tenantId={store.id} userId={userId}/></React.Suspense>}</div>;
}
