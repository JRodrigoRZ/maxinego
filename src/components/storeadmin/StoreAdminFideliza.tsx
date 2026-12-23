import React,{useEffect,useRef,useState} from 'react';
import {Gift,RefreshCw,ShieldCheck,Download,QrCode,UserRound,Check} from 'lucide-react';
import type {Store} from '../../types';
import {canIssueFor,FIDELIZA_THEMES,initialProgram,themeColors,qrPayload,type FidelizaState,type FidelizaCard,type IssuedCard,type ProgramInput} from '../../lib/fidelizaPilot';
import {isCustomerDirectoryPilot,type CustomerEntry} from '../../lib/customerDirectory';
import {configureFidelizaPilot,issueFidelizaCard,loadFidelizaPilot,revokeFidelizaCard,rotateFidelizaCard} from '../../lib/fidelizaPilotService';

const box='min-w-0 rounded-xl border border-slate-200 dark:border-[#263653] bg-slate-50 dark:bg-slate-900/50 p-3 sm:p-4';
const input='w-full min-h-11 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm';
const button='min-h-11 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm font-semibold disabled:opacity-45';
const primary='min-h-11 rounded-lg bg-blue-600 text-white px-3 py-2 text-sm font-bold disabled:opacity-45';
const themeNames={indigo:'Azul y violeta',ocean:'Verde petróleo',coral:'Coral'};
const fmt=(value:string)=>new Date(value).toLocaleDateString('es-BO',{timeZone:'America/La_Paz'});
type Actions={
 refresh:()=>void;
 configure:(data:ProgramInput,revision:string|null,signal:AbortSignal)=>Promise<void>;
 issue:(profileId:string,consent:boolean,checked:boolean,signal:AbortSignal)=>Promise<IssuedCard>;
 rotate:(card:FidelizaCard,checked:boolean,signal:AbortSignal)=>Promise<IssuedCard>;
 revoke:(card:FidelizaCard,signal:AbortSignal)=>Promise<void>;
};
function CardPreview({program,storeName,qr,pilot=true}:{program:Pick<ProgramInput,'goal'|'reward'|'theme'>;storeName:string;qr?:string;pilot?:boolean}){
  const [from,to]=themeColors[program.theme];
  return <div className="min-w-0 rounded-2xl text-white p-4 sm:p-5 space-y-4" style={{background:`linear-gradient(135deg,${from},${to})`}}>
    <header className="flex items-center gap-3"><span className="size-10 shrink-0 grid place-items-center rounded-xl bg-white/15"><Gift className="size-6" aria-hidden/></span><div className="min-w-0"><strong className="block break-words">{storeName}</strong><span className="text-xs text-white/90">MaxiNego Fideliza{pilot?' · Piloto':''}</span></div></header>
    <h3 className="text-xl font-bold break-words">{program.reward||'Tu recompensa'}</h3>
    <div className="grid grid-cols-5 gap-2 max-w-72" aria-label={`Meta de ${program.goal} sellos, ilustrativa`}>{Array.from({length:program.goal},(_,i)=><span key={i} className="aspect-square grid place-items-center rounded-full border border-dashed border-white/70 bg-white/10 text-white text-sm">{i===program.goal-1?<Gift className="size-4" aria-hidden/>:i+1}</span>)}</div>
    <div className="flex justify-between gap-2 text-sm font-medium"><span>Meta: {program.goal} sellos</span>{pilot&&<span>Solo prueba</span>}</div>
    {qr&&<img className="block w-44 max-w-full h-auto rounded-lg bg-white mx-auto" src={qr} alt="QR de identificación de la tarjeta, sin datos personales"/>}
  </div>
}
export function FidelizaPilotView({state,customers,storeName,actions,pilot=true}:{state:FidelizaState;customers:CustomerEntry[];storeName:string;actions:Actions;pilot?:boolean}){
  const [draft,setDraft]=useState<ProgramInput>(state.program??initialProgram);
  const [selected,setSelected]=useState('');
  const [consent,setConsent]=useState(false);
  const [checked,setChecked]=useState(false);
  const [busy,setBusy]=useState(false);
  const [feedback,setFeedback]=useState('');
  const [error,setError]=useState('');
  const [issued,setIssued]=useState<IssuedCard|null>(null);
  const [qr,setQr]=useState('');
  const [qrError,setQrError]=useState('');
  const [manage,setManage]=useState<{card:FidelizaCard;action:'rotate'|'revoke'}|null>(null);
  const [manageChecked,setManageChecked]=useState(false);
  const controller=useRef<AbortController|null>(null);
  useEffect(()=>()=>controller.current?.abort(),[]);
  useEffect(()=>setDraft(state.program??initialProgram),[state.program?.revision]);
  useEffect(()=>{
    setQr('');setQrError('');
    if(!issued)return;
    let alive=true;
    import('qrcode').then(mod=>mod.toDataURL(qrPayload(issued.token),{width:320,margin:3,errorCorrectionLevel:'M'}))
      .then(data=>{if(alive)setQr(data)},()=>{if(alive)setQrError('No se pudo generar la imagen. Actualizá o reemití la tarjeta tras verificar al titular.')});
    return()=>{alive=false};
  },[issued]);
  const byProfile=new Map(customers.filter(canIssueFor).map(c=>[c.profile!.id,c]));
  const cards=state.cards;
  const eligible=customers.filter(c=>canIssueFor(c)&&!cards.some(x=>x.profile_id===c.profile!.id));
  const active=cards.filter(c=>!c.revoked_at).length;
  const program=state.program;
  async function run(fn:(s:AbortSignal)=>Promise<void>){
    if(controller.current)return;const ctl=new AbortController();controller.current=ctl;setBusy(true);setError('');setFeedback('');
    try{await fn(ctl.signal)}
    catch(e){if(!ctl.signal.aborted)setError(e instanceof Error?e.message:'No se pudo confirmar la operación.')}
    finally{controller.current=null;if(!ctl.signal.aborted)setBusy(false)}
  }
  const reload=()=>{setIssued(null);setManage(null);setManageChecked(false);setConsent(false);setChecked(false);setError('');actions.refresh()};
  return <div className="space-y-4 min-w-0">
    <header className="flex flex-wrap justify-between items-start gap-3"><div><h2 className="text-xl sm:text-2xl font-bold">MaxiNego Fideliza</h2><p className="text-sm text-slate-500 dark:text-slate-400">Configurá la recompensa y emití tarjetas de fidelidad.</p></div><button type="button" disabled={busy} className={button} onClick={reload}><RefreshCw className="size-4 inline mr-2" aria-hidden/>Actualizar</button></header>
    <div className="flex items-start gap-2 rounded-lg border border-blue-400/40 bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200 p-3 text-sm"><ShieldCheck className="size-5 shrink-0" aria-hidden/><span>{pilot?'Piloto exclusivo del Laboratorio. Solo personas ficticias. Esta vista prepara tarjetas; sellos y canjes están en su propia sección. No hay acceso público ni mensajes reales.':'Inscribí únicamente a clientes que acepten voluntariamente las reglas del comercio. El QR no contiene información personal ni tiene acceso público. No se envían mensajes ni se autoriza publicidad.'}</span></div>
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2"><div className={box}><span className="text-xs text-slate-500 dark:text-slate-400">Tarjetas activas</span><strong className="block text-2xl">{active}</strong></div><div className={box}><span className="text-xs text-slate-500 dark:text-slate-400">Fichas por inscribir</span><strong className="block text-2xl">{eligible.length}</strong></div><div className={box+' col-span-2 sm:col-span-1'}><span className="text-xs text-slate-500 dark:text-slate-400">Programa</span><strong className="block text-lg">{program?.enabled?(pilot?'Habilitado para prueba':'Habilitado'):program?'Pausado':'Sin configurar'}</strong></div></div>
    {error&&<p role="alert" className="text-sm text-red-700 dark:text-red-300 rounded-lg border border-red-400/40 p-3">{error}</p>}
    {feedback&&<p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">{feedback}</p>}
    {issued&&<section aria-label="Tarjeta emitida" className={box+' space-y-3'}>
      <h3 className="font-bold flex items-center gap-2"><QrCode className="size-5"/>Tarjeta emitida</h3><p className="text-sm">{pilot?'Entregá el QR a la persona de prueba.':'Entregá el QR únicamente al titular verificado.'} Se muestra solo ahora. No lo compartas con terceros; una reemisión invalida el anterior.</p>
      <div className="max-w-sm"><CardPreview storeName={storeName} pilot={pilot} program={issued} qr={qr||undefined}/></div>
      {qr?<a className={primary+' inline-flex items-center gap-2'} href={qr} download={pilot?"maxinego-fideliza-piloto.png":"maxinego-fideliza.png"}><Download className="size-4" aria-hidden/>Descargar QR de tarjeta</a>:<p role="status" className="text-sm">{qrError||'Generando QR…'}</p>}
      <button className={button+' block'} onClick={()=>setIssued(null)}>Ocultar tarjeta</button>
      <p className="text-xs text-slate-500 dark:text-slate-400">El QR contiene una credencial aleatoria. Nunca incluye el teléfono, nombre, correo o historial. El comercio puede leer el QR desde Sellos y canjes. No tiene acceso público.</p>
    </section>}
    <div className="grid gap-4 xl:grid-cols-2">
      <section className={box+' space-y-3'}><h3 className="font-bold">Programa de fidelidad</h3>
      <form className="space-y-3" onSubmit={e=>{e.preventDefault();void run(async signal=>{await actions.configure(draft,program?.revision??null,signal);if(!signal.aborted)setFeedback('Configuración guardada.')})}}>
        <fieldset disabled={busy||cards.length>0} className="space-y-3">
          <label className="block text-sm font-medium">Sellos necesarios<select className={input+' mt-1'} value={draft.goal} onChange={e=>setDraft(d=>({...d,goal:Number(e.target.value)}))}>{Array.from({length:9},(_,i)=>i+2).map(n=><option key={n} value={n}>{n} sellos</option>)}</select></label>
          <label className="block text-sm font-medium">Recompensa<input required minLength={3} maxLength={100} placeholder="Ej. descuento en próxima visita" className={input+' mt-1'} value={draft.reward} onChange={e=>setDraft(d=>({...d,reward:e.target.value}))}/></label>
          <fieldset className="space-y-1"><legend className="text-sm font-medium">Diseño de tarjeta</legend><div className="flex flex-wrap gap-2">{FIDELIZA_THEMES.map(t=><button key={t} type="button" aria-label={themeNames[t]} aria-pressed={draft.theme===t} onClick={()=>setDraft(d=>({...d,theme:t}))} className="size-11 rounded-lg border-2 grid place-items-center border-white/40" style={{background:`linear-gradient(135deg,${themeColors[t].join(',')})`}}>{draft.theme===t&&<Check className="text-white size-5"/>}</button>)}</div></fieldset>
        </fieldset>
        {cards.length>0&&<p className="text-xs text-slate-500 dark:text-slate-400">Las reglas de tarjetas ya emitidas están protegidas. Podés pausar el programa; las modificaciones de reglas vendrán con versiones de programa.</p>}
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1 size-4 shrink-0" disabled={busy} checked={draft.enabled} onChange={e=>setDraft(d=>({...d,enabled:e.target.checked}))}/>{pilot?"Habilitar inscripción de prueba":"Habilitar inscripciones"}</label>
        <button className={primary+' w-full'} type="submit" disabled={busy}>{busy?'Guardando…':'Guardar programa'}</button>
      </form></section>
      <section className={box+' space-y-3'}><h3 className="font-bold">Vista previa de tarjeta</h3><CardPreview storeName={storeName} pilot={pilot} program={draft}/><p className="text-xs text-slate-500 dark:text-slate-400">La vista es ilustrativa. El QR solo se genera al confirmar una inscripción.</p></section>
    </div>
    <section className={box+' space-y-3'}><h3 className="font-bold">Inscripción voluntaria</h3><p className="text-sm text-slate-500 dark:text-slate-400">Elegí una ficha preparada en Clientes. No se crea una cuenta ni se usa el contacto como prueba de identidad.</p>
      <form className="space-y-3" onSubmit={e=>{e.preventDefault();void run(async signal=>{
        setIssued(null);const result=await actions.issue(selected,consent,checked,signal);
        if(!signal.aborted){setIssued(result);setSelected('');setConsent(false);setChecked(false);setFeedback(pilot?'Tarjeta emitida para la prueba.':'Tarjeta emitida.')}
      })}}>
        <label className="block text-sm font-medium">Ficha preparada<select required className={input+' mt-1'} value={selected} onChange={e=>{setSelected(e.target.value);setConsent(false);setChecked(false)}} disabled={busy||!program?.enabled}><option value="">{pilot?"Elegir cliente de prueba":"Elegir cliente"}</option>{eligible.map(c=><option key={c.profile!.id} value={c.profile!.id}>{c.name} ({c.profile!.id.slice(0,8).toUpperCase()})</option>)}</select></label>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)} disabled={busy||!selected||!program?.enabled} className="mt-1 size-4 shrink-0"/>{pilot?'Verifiqué presencialmente que la persona corresponde a esta ficha de prueba.':'Verifiqué presencialmente que la persona corresponde a esta ficha.'}</label>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)} disabled={busy||!selected||!program?.enabled} className="mt-1 size-4 shrink-0"/>{pilot?'La persona aceptó voluntariamente el programa y sus reglas. No autoriza publicidad.':'Expliqué las reglas y el uso de sus datos para gestionar tarjeta, saldo y canjes; la persona aceptó voluntariamente el programa. No autoriza publicidad.'}</label>
        <button type="submit" disabled={busy||!program?.enabled||!selected||!checked||!consent||!!issued||!!manage} className={primary+' w-full sm:w-auto'}>{pilot?"Emitir tarjeta QR de prueba":"Emitir tarjeta QR"}</button>
      </form>
    </section>
    <section className={box+' space-y-3'}><h3 className="font-bold flex items-center gap-2"><UserRound className="size-5"/>Participantes</h3>
      {!cards.length&&<p className="text-sm text-slate-500 dark:text-slate-400">Todavía no se emitieron tarjetas.</p>}
      {cards.map(c=><article key={c.id} className="border-t border-slate-200 dark:border-slate-700 pt-3 flex flex-col sm:flex-row sm:items-center gap-3 sm:justify-between">
        <div className="min-w-0"><strong className="block text-sm break-words">{byProfile.get(c.profile_id)?.name??'Ficha no disponible'}</strong><span className="text-xs text-slate-500 dark:text-slate-400">{c.revoked_at?'Revocada':'Activa'} · Inscripción {fmt(c.consent_at)} · Referencia {c.id.slice(0,8).toUpperCase()}</span></div>
        {!c.revoked_at&&<div className="flex gap-2 flex-wrap"><button className={button} disabled={busy||!program?.enabled||!byProfile.has(c.profile_id)||!!issued} onClick={()=>{setManageChecked(false);setManage({card:c,action:'rotate'})}}>Reemitir QR</button><button className={button+' text-red-700 dark:text-red-300'} disabled={busy||!!issued} onClick={()=>{setManageChecked(false);setManage({card:c,action:'revoke'})}}>Revocar</button></div>}
      </article>)}
      {manage&&<div role="group" aria-label="Confirmar cambio de tarjeta" className="border border-slate-300 dark:border-slate-700 rounded-lg p-3 space-y-3">
        <p className="text-sm font-semibold">{manage.action==='rotate'?'Reemitir invalida el QR anterior.':pilot?'Revocar invalida el QR de forma definitiva en este piloto.':'Revocar invalida el QR de forma definitiva. No elimina el historial.'}</p>
        {manage.action==='rotate'&&<label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1 size-4" checked={manageChecked} onChange={e=>setManageChecked(e.target.checked)}/>Verifiqué presencialmente al titular de la ficha.</label>}
        <div className="flex flex-wrap gap-2"><button className={button} onClick={()=>setManage(null)} disabled={busy}>Cancelar</button><button className={primary} disabled={busy||manage.action==='rotate'&&!manageChecked} onClick={()=>void run(async signal=>{
          if(manage.action==='rotate'){const result=await actions.rotate(manage.card,manageChecked,signal);if(!signal.aborted){setIssued(result);setFeedback('QR anterior invalidado. Nueva tarjeta emitida.')}}else{await actions.revoke(manage.card,signal);if(!signal.aborted)setFeedback('Tarjeta revocada.')}
          if(!signal.aborted){setManage(null);setManageChecked(false)}
        })}>{manage.action==='rotate'?'Confirmar reemisión':'Confirmar revocación'}</button></div>
      </div>}
    </section>
    <p className="text-xs text-slate-500 dark:text-slate-400">{pilot?'Los sellos y canjes de prueba se registran por separado. Antes de habilitar comercios reales deben verificarse revisión y eliminación de datos, respaldo y restauración.':'Los sellos y canjes se registran por separado. Para retirar la participación, revocá el QR. Las solicitudes de revisión o eliminación de datos se gestionan en administracion@maxinego.app.'}</p>
  </div>
}

function StoreAdminFidelizaEnrollment({store,userId}:{store:Store;userId:string}){
  const [state,setState]=useState<Awaited<ReturnType<typeof loadFidelizaPilot>>|null>(null);
  const [error,setError]=useState(false);
  const [version,refresh]=useState(0);
  const reload=()=>refresh(v=>v+1);
  useEffect(()=>{const c=new AbortController();setState(null);setError(false);
    loadFidelizaPilot(store.id,userId,c.signal).then(v=>{if(!c.signal.aborted)setState(v)},()=>{if(!c.signal.aborted)setError(true)});
    return()=>c.abort();
  },[store.id,userId,version]);
  async function update(signal:AbortSignal){const data=await loadFidelizaPilot(store.id,userId,signal);if(!signal.aborted)setState(data)}
  if(error)return <div role="alert" className="p-4 space-y-3"><p>No se pudo verificar Fideliza. Revisá acceso y conexión.</p><button onClick={reload} className={button}>Reintentar</button></div>;
  if(!state)return <p role="status" className="p-8 text-center text-sm text-slate-500">Consultando Fideliza…</p>;
  return <FidelizaPilotView state={state} customers={state.customers} storeName={store.name} pilot={isCustomerDirectoryPilot(store.id)} actions={{
    refresh:reload,
    configure:async(d,r,s)=>{await configureFidelizaPilot(store.id,userId,d,r,s);await update(s)},
    issue:async(id,c,v,s)=>{if(!state.program)throw Error('Configurá el programa primero.');const issued=await issueFidelizaCard(store.id,userId,id,state.program,c,v,s);await update(s);return issued},
    rotate:async(card,v,s)=>{const issued=await rotateFidelizaCard(store.id,userId,card,v,s);await update(s);return issued},
    revoke:async(card,s)=>{await revokeFidelizaCard(store.id,userId,card,s);await update(s)},
  }}/>;
}

const StoreFidelizaVisits=React.lazy(()=>import('./StoreFidelizaVisits'));
const StoreFidelizaReports=React.lazy(()=>import('./StoreFidelizaReports'));
export function StoreAdminFideliza({store,userId}:{store:Store;userId:string}){
 const [section,setSection]=useState<'enrollment'|'visits'|'reports'>('enrollment');
 return <div className="space-y-4"><nav aria-label="Secciones de Fideliza" className="grid sm:flex grid-cols-1 min-[360px]:grid-cols-3 gap-2">{([['enrollment','Programa y tarjetas'],['visits','Sellos y canjes'],['reports','Reportes']] as const).map(([key,label])=><button key={key} type="button" aria-current={section===key?'page':undefined} onClick={()=>setSection(key)} className={section===key?primary:button}>{label}</button>)}</nav>
 {section==='enrollment'?<StoreAdminFidelizaEnrollment store={store} userId={userId}/>:<React.Suspense fallback={<p role="status" className="p-6">Cargando Fideliza…</p>}>{section==='visits'?<StoreFidelizaVisits store={store} userId={userId}/>:<StoreFidelizaReports store={store} userId={userId}/>}</React.Suspense>}</div>;
}
