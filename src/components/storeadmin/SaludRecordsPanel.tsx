import React,{useEffect,useMemo,useRef,useState} from 'react';
import {ShieldCheck,Stethoscope,LockKeyhole,RefreshCw} from 'lucide-react';
import {createClinicalPilotClient} from '../../lib/supabase';
import {bodyOptions,clinicalCall,decodeClinicalCards,decodeClinicalRole,detailOptions,referralEntries,sampleBody,specialtyTitle,
 type ClinicalAction,type ClinicalBody,type ClinicalClient,type ClinicalRole,type ClinicalRecord,type ClosedEntry,type CopyStatus,type Draft,type Grant,type Intake,type RecordCard,type Recipient,type ClinicalAudit} from '../../lib/saludRecords';
const card='min-w-0 rounded-xl border border-slate-200 bg-white p-3 sm:p-4 dark:border-slate-700 dark:bg-slate-900/60';
const muted='text-sm text-slate-600 dark:text-slate-400';
const btn='min-h-11 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold dark:border-slate-700 disabled:opacity-45';
const primary='min-h-11 rounded-lg bg-blue-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-45';
const input='w-full min-w-0 min-h-11 rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950';
const stamp=(x:string|null)=>x?new Intl.DateTimeFormat('es-BO',{dateStyle:'short',timeStyle:'short',timeZone:'America/La_Paz',hour12:false}).format(new Date(x)):'Pendiente';
const msg='No se confirmó la operación. Actualizá antes de repetir.';
const fields=[['reason','Motivo'],['background','Antecedentes'],['assessment','Valoración'],['plan','Plan y seguimiento']] as const;

function Entry({entry}:{entry:ClosedEntry}){
 return <article className={card+' space-y-2'}><h4 className="font-bold">{specialtyTitle(entry.body.specialty)} · Consulta cerrada</h4><p className={muted}>{stamp(entry.closed_at)} · Autor {entry.author_id.slice(0,8)}</p>
  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">{fields.map(([key,label])=><div key={key}><dt className={muted}>{label}</dt><dd>{entry.body[key]}</dd></div>)}<div><dt className={muted}>Detalle simulado</dt><dd>{entry.body.detail}</dd></div></dl>
  {entry.addenda.map(a=><p key={a.id} className="text-sm border-t border-slate-200 dark:border-slate-700 pt-2">{a.body} · {stamp(a.created_at)}</p>)}
 </article>
}

export function ClinicalWorkspace({client,profile,onExit}:{client:ClinicalClient;profile:ClinicalRole;onExit:()=>void}){
 const [cards,setCards]=useState<RecordCard[]>([]),[intakes,setIntakes]=useState<Intake[]>([]),[recipients,setRecipients]=useState<Recipient[]>([]);
 const [selected,setSelected]=useState<string|null>(null),[record,setRecord]=useState<ClinicalRecord|null>(null),[grants,setGrants]=useState<Grant[]>([]),[copies,setCopies]=useState<CopyStatus[]>([]),[audit,setAudit]=useState<ClinicalAudit[]>([]);
 const [copyEntries,setCopyEntries]=useState<ClosedEntry[]|null>(null),[edit,setEdit]=useState<Draft|null>(null),[body,setBody]=useState<ClinicalBody|null>(null);
 const [to,setTo]=useState(''),[purpose,setPurpose]=useState('Segunda opinión de ejemplo'),[duration,setDuration]=useState('24h'),[share,setShare]=useState<string[]>([]),[consent,setConsent]=useState(false),[identity,setIdentity]=useState(false),[copyIdentity,setCopyIdentity]=useState(false);
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState(false),[filter,setFilter]=useState('');
 const abort=useRef<AbortController|null>(null),working=useRef(false),generation=useRef(0);
 const role=profile.role,chosen=cards.find(c=>c.id===selected),owner=chosen?.access==='owner',readOnly=chosen?.access==='referral';
 const clearDetail=()=>{setSelected(null);setRecord(null);setGrants([]);setCopies([]);setAudit([]);setCopyEntries(null);setBody(null);setEdit(null);setShare([]);setConsent(false);setIdentity(false);setCopyIdentity(false)};
 function clear(){abort.current?.abort();generation.current++;working.current=false;clearDetail();setCards([]);setIntakes([]);setRecipients([]);setBusy(false)}
 async function load(signal:AbortSignal){
  // Re-evaluate server membership and role each time, not the client's selector.
  const verified=decodeClinicalRole(await clinicalCall<unknown>(client,'profile',null,{},signal));
  if(verified.user_id!==profile.user_id||verified.aal!=='aal2'||verified.role!==profile.role||verified.specialty!==profile.specialty)throw Error('Acceso no vigente.');
  const [list,queue,dir]=await Promise.all([clinicalCall<unknown>(client,'list',null,{},signal),role==='reception'?clinicalCall<Intake[]>(client,'intakes',null,{},signal):Promise.resolve([]),role==='professional'?clinicalCall<Recipient[]>(client,'directory',null,{},signal):Promise.resolve([])]);
  signal.throwIfAborted();setCards(decodeClinicalCards(list));setIntakes(queue);setRecipients(dir);return decodeClinicalCards(list);
 }
 async function detail(id:string,list:RecordCard[],signal:AbortSignal){
  const p=list.find(x=>x.id===id);if(!p){clearDetail();return}
  setSelected(id);setRecord(null);setGrants([]);setCopies([]);setAudit([]);setCopyEntries(null);setEdit(null);setBody(null);setShare([]);setConsent(false);setIdentity(false);setCopyIdentity(false);
  const requests:Array<Promise<void>>=[];
  if(p.access==='owner'||p.access==='reception')requests.push(clinicalCall<CopyStatus[]>(client,'copy_status',id,{},signal).then(v=>{signal.throwIfAborted();setCopies(v)}));
  if(p.access==='referral'||(p.access==='owner'&&p.verified_at&&p.consent_at)){
   requests.push(clinicalCall<ClinicalRecord>(client,'open',id,{},signal).then(v=>{signal.throwIfAborted();if(v.access!==p.access||v.patient.id!==id)throw Error('Alcance inesperado.');setRecord(v)}));
   if(p.access==='owner')requests.push(clinicalCall<Grant[]>(client,'referrals',id,{},signal).then(v=>{signal.throwIfAborted();setGrants(v)}));
  }
  await Promise.all(requests);
 }
 function run(work:(signal:AbortSignal)=>Promise<void>,success=''){
  if(working.current)return;working.current=true;const c=new AbortController();abort.current=c;const g=++generation.current;setBusy(true);setNotice('');setError(false);
  void work(c.signal).then(()=>{if(!c.signal.aborted&&g===generation.current)setNotice(success)}).catch(()=>{if(!c.signal.aborted&&g===generation.current){clearDetail();setCards([]);setIntakes([]);setRecipients([]);setNotice(msg);setError(true)}}).finally(()=>{if(!c.signal.aborted&&g===generation.current){setBusy(false);working.current=false}});
 }
 const refresh=()=>run(async signal=>{clearDetail();await load(signal)},'Listado actualizado.');
 useEffect(()=>{
  refresh();const hidden=()=>{if(document.hidden)clear();else refresh()};
  document.addEventListener('visibilitychange',hidden);window.addEventListener('pagehide',clear);
  return()=>{document.removeEventListener('visibilitychange',hidden);window.removeEventListener('pagehide',clear);abort.current?.abort();generation.current++;working.current=false};
 },[]);
 useEffect(()=>{
  if(record?.access!=='referral')return;
  const now=Date.now(),expires=record.grants.map(r=>Date.parse(r.expires_at)).filter(x=>x>now);
  if(!expires.length){clearDetail();return}
  const timer=window.setTimeout(()=>{clear();refresh()},Math.min(30000,Math.max(100,Math.min(...expires)-now)));
  return()=>window.clearTimeout(timer);
 },[record]);
 const open=(id:string)=>run(async signal=>{await detail(id,await load(signal),signal)});
 const mutate=(op:ClinicalAction,p:string,data:Record<string,unknown>,ok:string,openAfter=p)=>run(async signal=>{
  const result=await clinicalCall<{id?:string}>(client,op,p,data,signal);
  const next=await load(signal);await detail(op==='register'&&result.id?result.id:openAfter,next,signal);
 },ok);
 const visible=useMemo(()=>cards.filter(p=>p.code.toLowerCase().includes(filter.toLowerCase())||specialtyTitle(p.specialty).toLowerCase().includes(filter.toLowerCase())),[cards,filter]);
 const entries=record?referralEntries(record):[];
 return <div className="space-y-4 max-w-6xl mx-auto">
  <header className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h1 className="text-2xl font-extrabold flex items-center gap-2"><Stethoscope className="size-6 text-blue-500"/>Expedientes Salud</h1><p className={muted}>{role==='reception'?'Recepción':specialtyTitle(profile.specialty!)} · Cuenta clínica individual</p></div><div className="flex flex-wrap gap-2"><button disabled={busy} className={btn+' flex items-center gap-1'} onClick={refresh}><RefreshCw className="size-4"/>Actualizar</button><button className={btn} onClick={()=>{clear();onExit()}}>Cerrar sesión clínica</button></div></header>
  <p className="rounded-lg bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200 p-3 text-sm">Laboratorio privado. Solo pacientes y consultas ficticias. No ingreses nombres, antecedentes, imágenes ni datos reales.</p>
  {notice&&<p role={error?'alert':'status'} className={'rounded-lg p-3 text-sm '+(error?'bg-rose-100 dark:bg-rose-950 text-rose-800 dark:text-rose-200':'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-200')}>{notice}</p>}
  {busy&&<p role="status" className={muted}>Verificando permisos y datos de prueba…</p>}
  <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)] gap-3 items-start">
   <section className={card+' space-y-3'}><h2 className="font-bold">Pacientes de prueba ({cards.length})</h2><label className={muted}>Buscar por código o especialidad<input className={input+' mt-1'} value={filter} onChange={e=>setFilter(e.target.value)} placeholder="SAL-DEMO"/></label>
    {visible.map(p=><button key={p.id} className={'w-full text-left rounded-lg p-3 border '+(selected===p.id?'border-blue-500 bg-blue-50 dark:bg-blue-950/50':'border-slate-200 dark:border-slate-700')} disabled={busy} onClick={()=>open(p.id)}><b className="block">{p.code}</b><span className={muted+' block'}>{specialtyTitle(p.specialty)} · {p.access==='referral'?'Derivación':p.verified_at?'Identidad verificada':'Identidad pendiente'}</span></button>)}
    {!visible.length&&<p className={muted}>No hay fichas autorizadas para mostrar.</p>}
    {role==='reception'&&<section className="space-y-2 border-t border-slate-200 dark:border-slate-700 pt-3"><h3 className="font-bold">Citas atendidas disponibles</h3>{intakes.map(i=><div key={i.id} className="rounded-lg border border-slate-200 dark:border-slate-700 p-2"><b>{i.code}</b><p className={muted}>{specialtyTitle(i.specialty)} · {i.date}</p><button disabled={busy} className={primary+' w-full mt-1'} onClick={()=>mutate('register',i.id,{},'Ficha de prueba registrada.')}>Registrar ficha</button></div>)}{!intakes.length&&<p className={muted}>Sin citas ficticias atendidas con profesional asignado.</p>}</section>}
   </section>
   <section className={card+' space-y-3'}>
    {!chosen?<p className={muted}>Elegí una ficha de la lista. Los permisos se verifican en cada operación.</p>:<>
     <div className="flex items-center justify-between gap-2"><div><h2 className="font-bold text-lg">{chosen.code}</h2><p className={muted}>{specialtyTitle(chosen.specialty)} · {readOnly?'Solo lectura autorizada':owner?'Profesional titular':'Vista administrativa'}</p></div><button disabled={busy} className={btn} onClick={clearDetail}>Cerrar ficha</button></div>
     {role==='reception'&&!chosen.verified_at&&<div className="space-y-2"><label className="flex gap-2 text-sm"><input type="checkbox" checked={identity} onChange={e=>setIdentity(e.target.checked)}/>Identidad comprobada presencialmente (simulación).</label><button className={primary} disabled={busy||!identity} onClick={()=>mutate('verify_identity',chosen.id,{evidence:'presential_demo'},'Identidad de prueba verificada.')}>Verificar identidad</button></div>}
     {owner&&chosen.verified_at&&!chosen.consent_at&&<div className="space-y-2"><label className="flex gap-2 text-sm"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>Consentimiento de ejemplo registrado.</label><button className={primary} disabled={busy||!consent} onClick={()=>mutate('record_consent',chosen.id,{version:'SALUD-DEMO-1',accepted:true},'Consentimiento de prueba registrado.')}>Abrir expediente</button></div>}
     {role==='reception'&&<p className={muted}>Recepción no puede leer consultas, valoración ni antecedentes.</p>}
     {owner&&!chosen.verified_at&&<p className={muted}>Recepción debe verificar identidad antes de abrir el expediente.</p>}
     {readOnly&&<p className="rounded-lg bg-blue-50 dark:bg-blue-950 p-2 text-sm">Acceso temporal de solo lectura. No se comparten nuevos documentos, borradores ni aclaraciones posteriores.</p>}
     {entries.map(entry=><div key={entry.id} className="space-y-2"><Entry entry={entry}/>{owner&&<><button className={btn} disabled={busy} onClick={()=>mutate('addendum',chosen.id,{id:crypto.randomUUID(),consultation_id:entry.id,body:'Aclaración ficticia'},'Aclaración añadida.')}>Añadir aclaración de prueba</button><label className="flex gap-2 text-sm"><input type="checkbox" checked={share.includes(entry.id)} onChange={e=>setShare(s=>e.target.checked?[...s,entry.id]:s.filter(i=>i!==entry.id))}/>Seleccionar para derivar</label></>}</div>)}
     {record?.access==='owner'&&<>
      <div className="flex flex-wrap gap-2"><button className={primary} disabled={busy} onClick={()=>{setEdit(null);setBody(sampleBody(chosen.specialty))}}>Nueva consulta ficticia</button>{record.drafts.map(d=><button key={d.id} className={btn} disabled={busy} onClick={()=>{setEdit(d);setBody({...d.body})}}>Editar borrador · rev. {d.revision}</button>)}</div>
      {body&&<section className={card+' space-y-3'}><h3 className="font-bold">{edit?'Editar borrador':'Nueva consulta'} · {specialtyTitle(body.specialty)}</h3>{fields.map(([key,label])=><label key={key} className="block text-sm font-semibold">{label}<select className={input+' mt-1'} value={body[key]} onChange={e=>setBody({...body,[key]:e.target.value})}>{bodyOptions[key].map(o=><option key={o}>{o}</option>)}</select></label>)}<label className="block text-sm font-semibold">Detalle de especialidad<select className={input+' mt-1'} value={body.detail} onChange={e=>setBody({...body,detail:e.target.value})}>{detailOptions[body.specialty].map(v=><option key={v}>{v}</option>)}</select></label>
       <div className="flex flex-wrap gap-2"><button disabled={busy} className={primary} onClick={()=>mutate(edit?'save_draft':'create_draft',chosen.id,edit?{id:edit.id,revision:edit.revision,body}:{id:crypto.randomUUID(),body},'Borrador guardado.')}>Guardar borrador</button>{edit&&<button disabled={busy} className={btn} onClick={()=>{if(JSON.stringify(body)===JSON.stringify(edit.body))mutate('close',chosen.id,{id:edit.id,revision:edit.revision},'Consulta cerrada e inmutable.');else{setNotice('Guardá los cambios antes de cerrar.');setError(true)}}}>Cerrar consulta guardada</button>}<button disabled={busy} className={btn} onClick={()=>{setBody(null);setEdit(null)}}>Cancelar edición</button></div>
      </section>}
      <section className={card+' space-y-2'}><h3 className="font-bold">Derivaciones autorizadas</h3><p className={muted}>Seleccioná consultas cerradas arriba. Se comparte solo esa selección.</p><label className={muted}>Profesional receptor<select className={input} value={to} onChange={e=>setTo(e.target.value)}><option value="">Elegir</option>{recipients.map(r=><option key={r.id} value={r.id}>{specialtyTitle(r.specialty)} · {r.id.slice(0,8)}</option>)}</select></label><div className="grid grid-cols-1 sm:grid-cols-2 gap-2"><label className={muted}>Motivo<select value={purpose} className={input} onChange={e=>setPurpose(e.target.value)}><option>Segunda opinión de ejemplo</option><option>Interconsulta ficticia</option></select></label><label className={muted}>Vigencia<select value={duration} className={input} onChange={e=>setDuration(e.target.value)}><option value="24h">24 horas</option><option value="7d">7 días</option></select></label></div><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>Consentimiento específico simulado para compartir</label><button disabled={busy||!to||!consent||!share.length} className={primary} onClick={()=>mutate('refer',chosen.id,{id:crypto.randomUUID(),recipient_id:to,purpose,duration,consent:true,consent_version:'DERIVACION-DEMO-1',consultations:share},'Derivación otorgada.')}>Autorizar {share.length} consultas</button>
       {grants.map(g=><div key={g.id} className="text-sm border-t border-slate-200 dark:border-slate-700 pt-2"><b>{g.purpose}</b><p className={muted}>Vence {stamp(g.expires_at)} · {g.revoked_at?'Revocada':Date.parse(g.expires_at)<=Date.now()?'Vencida':'Vigente'}</p>{!g.revoked_at&&<button disabled={busy} className={btn} onClick={()=>mutate('revoke',chosen.id,{id:g.id},'Acceso revocado.')}>Revocar</button>}</div>)}
      </section>
     </>}
     {!readOnly&&chosen.verified_at&&<section className={card+' space-y-2'}><h3 className="font-bold">Solicitudes de copia</h3><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={copyIdentity} onChange={e=>setCopyIdentity(e.target.checked)}/>Comprobación presencial ficticia</label><button disabled={busy||!copyIdentity} className={btn} onClick={()=>mutate('request_copy',chosen.id,{evidence:'presential_demo'},'Solicitud registrada.')}>Solicitar copia</button>{copies.map(c=><div key={c.id} className="rounded-lg border border-slate-200 dark:border-slate-700 p-2"><b>{c.delivered_at?'Entregada':c.prepared_at?'Preparada':'Pendiente'}</b><p className={muted}>{stamp(c.requested_at)}</p>{owner&&!c.prepared_at&&record&&<button disabled={busy} className={btn} onClick={()=>mutate('prepare_copy',chosen.id,{id:c.id},'Copia ficticia preparada.')}>Preparar copia</button>}{owner&&c.prepared_at&&<button disabled={busy} className={btn} onClick={()=>run(async signal=>{const q=await clinicalCall<{entries:ClosedEntry[]}>(client,'read_copy',chosen.id,{id:c.id},signal);setCopyEntries(q.entries)})}>Ver copia</button>}{role==='reception'&&c.prepared_at&&!c.delivered_at&&<button disabled={busy||!copyIdentity} className={btn} onClick={()=>mutate('deliver_copy',chosen.id,{id:c.id,evidence:'presential_demo'},'Entrega ficticia registrada.')}>Registrar entrega</button>}</div>)}{copyEntries&&<><button className={btn} onClick={()=>setCopyEntries(null)}>Cerrar copia</button>{copyEntries.map(e=><div key={e.id}><Entry entry={e}/></div>)}</>}</section>}
     {record?.access==='owner'&&<section className={card+' space-y-2'}><h3 className="font-bold">Trazabilidad</h3><button className={btn} disabled={busy} onClick={()=>run(async signal=>setAudit(await clinicalCall<ClinicalAudit[]>(client,'audit',chosen.id,{},signal)))}>Consultar accesos</button>{audit.map(a=><p key={a.id} className={muted}>{stamp(a.created_at)} · {a.action} · {a.allowed?'Permitido':'Denegado'} · {a.actor_id?.slice(0,8)}</p>)}</section>}
     <p className={muted}>Archivos y descargas reales no habilitados. Las acciones de identidad y consentimiento son pruebas, no actos clínicos reales.</p>
    </>}
   </section>
  </div>
 </div>
}

export function SaludRecordsPanel(){
 const [client]=useState(createClinicalPilotClient),[profile,setProfile]=useState<ClinicalRole|null>(null);
 const [email,setEmail]=useState(''),[password,setPassword]=useState(''),[code,setCode]=useState(''),[factor,setFactor]=useState(''),[qr,setQr]=useState(''),[secret,setSecret]=useState('');
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[stage,setStage]=useState<'login'|'mfa'|'ready'>('login');
 const alive=useRef(true),lock=useRef(false),epoch=useRef(0);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;epoch.current++;void client.auth.signOut({scope:'local'})}},[client]);
 async function execute(task:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);setNotice('');try{await task()}catch{if(alive.current)setNotice('No fue posible verificar la cuenta de prueba. Revisá el acceso o el código e intentá nuevamente.')}finally{lock.current=false;if(alive.current)setBusy(false)}}
 async function authorize(){
  const p=decodeClinicalRole(await clinicalCall<unknown>(client,'profile'));if(!alive.current)return;setProfile(p);
  if(p.aal==='aal2'){setStage('ready');setQr('');setSecret('');setCode('');return}
  const {data,error}=await client.auth.mfa.listFactors();if(error)throw error;if(!alive.current)return;setFactor(data.totp.find(t=>t.status==='verified')?.id??'');setStage('mfa');
 }
 const exit=()=>{epoch.current++;setStage('login');setProfile(null);setQr('');setSecret('');setFactor('');setPassword('');setCode('');void client.auth.signOut({scope:'local'})};
 if(stage==='ready'&&profile)return <ClinicalWorkspace client={client} profile={profile} onExit={exit}/>;
 return <section className={card+' max-w-lg mx-auto space-y-4'}><header><LockKeyhole className="size-8 text-blue-500"/><h1 className="font-extrabold text-2xl">Salud · Expedientes de prueba</h1><p className={muted}>MaxiNego · Laboratorio. Acceso exclusivo para una cuenta clínica de prueba asignada. El SuperAdmin comercial no recibe acceso automático.</p></header>
 {notice&&<p role="alert" className="rounded-lg bg-rose-50 text-rose-800 dark:bg-rose-950 dark:text-rose-100 p-3 text-sm">{notice}</p>}
 {stage==='login'?<form className="space-y-3" onSubmit={e=>{e.preventDefault();void execute(async()=>{const current=epoch.current;const {error}=await client.auth.signInWithPassword({email:email.trim(),password});setPassword('');if(error)throw error;if(current!==epoch.current||!alive.current){void client.auth.signOut({scope:'local'});return}try{await authorize()}catch(e){exit();throw e}})}}><label className="block text-sm font-semibold">Correo de cuenta de prueba<input type="email" required autoComplete="username" className={input+' mt-1'} value={email} onChange={e=>setEmail(e.target.value)}/></label><label className="block text-sm font-semibold">Contraseña<input type="password" required autoComplete="current-password" className={input+' mt-1'} value={password} onChange={e=>setPassword(e.target.value)}/></label><button disabled={busy} className={primary+' w-full'}>Entrar al piloto</button></form>:<section className="space-y-3"><h2 className="font-bold flex items-center gap-2"><ShieldCheck className="size-5 text-emerald-500"/>Verificación en dos pasos</h2><p className={muted}>Cuenta asignada: {profile?.role==='reception'?'Recepción':specialtyTitle(profile?.specialty??'nut')}. Usá una aplicación autenticadora.</p>
 {!factor&&<button disabled={busy} className={primary} onClick={()=>void execute(async()=>{const {data,error}=await client.auth.mfa.enroll({factorType:'totp',friendlyName:'MaxiNego Salud piloto'});if(error)throw error;if(!alive.current)return;setFactor(data.id);setQr(data.totp.qr_code);setSecret(data.totp.secret)})}>Configurar autenticador de prueba</button>}
 {qr&&<div className="space-y-2"><img alt="QR temporal para configurar el autenticador" src={qr} className="size-44 bg-white rounded-lg mx-auto"/><p className="text-xs break-all select-all">Clave manual: {secret}</p></div>}
 {factor&&<form className="space-y-2" onSubmit={e=>{e.preventDefault();void execute(async()=>{const {error}=await client.auth.mfa.challengeAndVerify({factorId:factor,code});setCode('');if(error)throw error;await authorize()})}}><label className="block text-sm font-semibold">Código de seis dígitos<input value={code} onChange={e=>setCode(e.target.value.replace(/\D/g,'').slice(0,6))} inputMode="numeric" autoComplete="one-time-code" className={input+' mt-1'}/></label><button disabled={busy||code.length!==6} className={primary+' w-full'}>Verificar y entrar</button></form>}
 <button disabled={busy} className={btn} onClick={exit}>Salir</button></section>}
 <a href="/#/" className="text-sm font-semibold text-blue-600 dark:text-blue-400">Volver a MaxiNego</a>
 </section>;
}
