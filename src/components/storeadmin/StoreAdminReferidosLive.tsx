import React,{useEffect,useRef,useState} from 'react';
import {Copy,Download,ExternalLink,RefreshCw,QrCode} from 'lucide-react';
import type {Store} from '../../types';
import {getLiveReferral} from '../../lib/referralLiveService';
import {liveReferralUrl,type LiveReferral} from '../../lib/referralLive';

const box='min-w-0 rounded-xl border border-slate-200 dark:border-slate-700 p-4 bg-white dark:bg-slate-900';
const btn='inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm font-semibold disabled:opacity-50';
const primary='inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50';
const input='block w-full min-h-11 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm';
const muted='text-sm text-slate-600 dark:text-slate-400';
export function StoreAdminReferidosLive({store,userId}:{store:Store;userId:string}){
 const [state,setState]=useState<LiveReferral|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState(''),[feedback,setFeedback]=useState(''),[confirm,setConfirm]=useState(false),[qr,setQr]=useState('');
 const request=useRef<AbortController|null>(null);
 function load(action:'read'|'issue'){
  request.current?.abort();const c=new AbortController();request.current=c;
  setBusy(true);setError('');setFeedback('');setConfirm(false);
  void getLiveReferral(store.id,userId,action,c.signal).then(r=>{if(!c.signal.aborted){
   setState(r); if(action==='issue')setFeedback('Invitación comercial emitida.');
  }},e=>{if(!c.signal.aborted){setState(null);setError(e instanceof Error?e.message:'No se pudo verificar el estado.')}}).finally(()=>{if(!c.signal.aborted)setBusy(false)});
 }
 useEffect(()=>{setState(null);load('read');return()=>request.current?.abort()},[store.id,userId]);
 const url=state?.invitation?liveReferralUrl(state.invitation.code):'';
 useEffect(()=>{let active=true;setQr('');if(url)void import('qrcode').then(q=>q.toDataURL(url,{width:360,margin:4,errorCorrectionLevel:'M'})).then(v=>{if(active)setQr(v)},()=>{});return()=>{active=false}},[url]);
 const copy=async()=>{try{await navigator.clipboard.writeText(url);setFeedback('Enlace copiado.')}catch{setFeedback('Copiá el enlace manualmente desde el campo.')}};
 return <div className="space-y-4 min-w-0">
  <header className="flex flex-wrap justify-between items-start gap-2"><div><h2 className="text-xl font-bold">Mis referidos</h2><p className={muted}>Recomendá MaxiNego a nuevos negocios.</p></div><button className={btn} disabled={busy} onClick={()=>load('read')}><RefreshCw className="size-4"/>Actualizar</button></header>
  <section className="rounded-xl bg-gradient-to-br from-[#172449] to-[#433177] text-white p-4 sm:p-5">
   <h3 className="text-lg font-bold">Tres altas verificadas, un grupo para revisión de beneficios.</h3>
   <p className="text-sm mt-2 text-indigo-100">Compartí tu invitación. Solo se contabiliza una nueva tienda real, activa y con su primer pago confirmado. Administración revisa los beneficios según las condiciones comerciales aplicables.</p>
  </section>
  {busy&&<p role="status" className={muted}>Verificando referidos comerciales…</p>}
  {error&&<p role="alert" className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-sm text-rose-900 dark:bg-rose-950 dark:text-rose-200">{error}</p>}
  {!busy&&state&&<>
   <section className="grid grid-cols-2 sm:grid-cols-3 gap-2">{([['Altas verificadas',state.verified_count],['Grupos por revisar',Math.floor(state.unused_count/3)],['Grupos conciliados',state.reconciled_groups]] as const).map(([label,count])=><div key={label} className={box}><p className={muted}>{label}</p><strong className="block text-2xl mt-1">{count}</strong></div>)}</section>
   <section className={box+' space-y-3'}><h3 className="font-bold">Mi invitación</h3>
    {state.invitation?<div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_180px]"><div className="space-y-3 min-w-0"><label className={muted}>Código<input readOnly className={input+' mt-1 font-mono'} value={state.invitation.code} onFocus={e=>e.currentTarget.select()}/></label>
    <label className={muted}>Enlace de alta<input readOnly className={input+' mt-1'} value={url} onFocus={e=>e.currentTarget.select()}/></label>
    <div className="flex flex-wrap gap-2"><button className={primary} onClick={()=>void copy()}><Copy className="size-4"/>Copiar enlace</button><a className={btn} href={url} target="_blank" rel="noopener noreferrer"><ExternalLink className="size-4"/>Ver invitación</a></div></div>
    <div className="flex flex-col items-center gap-2">{qr?<><img className="w-44 h-44 bg-white rounded-lg" src={qr} alt="QR del enlace de referidos"/><a href={qr} download="maxinego-referidos.png" className={btn}><Download className="size-4"/>Descargar QR</a></>:<QrCode className="size-20 text-slate-400"/>}</div></div>:
    confirm?<div className="space-y-3"><p className={muted}>¿Emitir tu enlace comercial? Cada comercio tiene un código único; no se crea una suscripción ni se envía ningún mensaje.</p><button className={primary} onClick={()=>load('issue')}>Confirmar emisión</button><button className={btn+' ml-2'} onClick={()=>setConfirm(false)}>Cancelar</button></div>:<button className={primary} onClick={()=>setConfirm(true)}><QrCode className="size-4"/>Generar enlace y QR</button>}
    {feedback&&<p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">{feedback}</p>}
   </section>
   <section className={box+' space-y-2'}><h3 className="font-bold">Seguimiento y conciliación</h3><p className={muted}>Referencias pendientes de conciliación: {state.unused_count}. Los datos del otro comercio y sus pagos no se comparten en tu panel. No se modifican automáticamente tu plan ni tu fecha de vencimiento.</p></section>
  </>}
 </div>;
}
