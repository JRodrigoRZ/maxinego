import React,{useEffect,useRef,useState} from 'react';
import {ShieldCheck} from 'lucide-react';
import {supabase} from '../../lib/supabase';
import {useAuth} from '../../context/AuthContext';

const FACTOR_NAME='MaxiNego SuperAdmin';
const button='min-h-11 rounded-lg border border-slate-500 px-3 text-sm font-semibold disabled:opacity-50';
const input='block w-full min-h-11 mt-1 rounded-lg border border-slate-500 bg-white dark:bg-slate-950 px-3 text-slate-900 dark:text-white';
type Stage='idle'|'password'|'code'|'ready';
export function mfaQrImage(qr:string):string {
 if(qr.startsWith('data:image/svg+xml;utf-8,')||qr.startsWith('data:image/svg+xml;base64,'))return qr;
 if(qr.trimStart().startsWith('<svg'))return 'data:image/svg+xml;utf-8,'+encodeURIComponent(qr);
 throw Error('Formato de QR inesperado');
}
export function SuperAdminMfa({onVerified}:{onVerified?:()=>void}){
 const {user}=useAuth();
 const [stage,setStage]=useState<Stage>('idle'),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const [password,setPassword]=useState(''),[code,setCode]=useState(''),[factor,setFactor]=useState(''),[qr,setQr]=useState(''),[restart,setRestart]=useState(false),[pending,setPending]=useState(false);
 const live=useRef(true),running=useRef(false);
 useEffect(()=>{live.current=true;return()=>{live.current=false}},[]);
 const authorized=user?.profile==='superadmin'&&!!user.email&&!!user.id;
 async function ownAccount(){
  const {data,error}=await supabase.auth.getUser();
  if(error||!authorized||data.user?.id!==user?.id||data.user?.email?.toLowerCase()!==user?.email?.toLowerCase())throw Error('Sesión administrativa no confirmada. Volvé a iniciar sesión.');
 }
 async function run(action:()=>Promise<void>){
  if(running.current||!authorized)return;
  running.current=true;setBusy(true);setMessage('');
  try{await action()}catch(e){if(live.current)setMessage(e instanceof Error?e.message:'No se completó la verificación.')}
  finally{running.current=false;if(live.current)setBusy(false)}
 }
 async function inspect(){
  await ownAccount();
  const {data:aal,error:a}=await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if(a||!aal)throw Error('No se pudo comprobar el nivel de seguridad.');
  if(!live.current)return;
  if(aal.currentLevel==='aal2'){setStage('ready');onVerified?.();return}
  const {data,error}=await supabase.auth.mfa.listFactors();
  if(error||!data)throw Error('No se pudieron consultar los autenticadores.');
  if(!live.current)return;
  const existing=data.totp.find(t=>t.status==='verified');
  if(existing){setFactor(existing.id);setStage('code');return}
  if(data.all.some(t=>t.status==='verified'))throw Error('Tu cuenta usa otro método de verificación. No se modificará.');
  setPending(data.all.some(t=>t.factor_type==='totp'&&t.status==='unverified'&&t.friendly_name===FACTOR_NAME));setStage('password');
 }
 async function enroll(){
  if(!password||!user?.email)return;
  const entered=password;setPassword('');
  await ownAccount();
  const {data,error}=await supabase.auth.signInWithPassword({email:user.email,password:entered});
  if(error||data.user?.id!==user.id)throw Error('No se confirmó tu contraseña actual.');
  if(!live.current)return;
  await ownAccount();
  const {data:factors,error:e}=await supabase.auth.mfa.listFactors();
  if(e||!factors)throw Error('No se pudieron consultar los autenticadores.');
  if(!live.current)return;
  const existing=factors.totp.find(t=>t.status==='verified');
  if(existing){setFactor(existing.id);setStage('code');return}
  if(factors.all.some(t=>t.status==='verified'))throw Error('Tu cuenta usa otro método de verificación. No se modificará.');
  const unfinished=factors.all.filter(t=>t.factor_type==='totp'&&t.status==='unverified'&&t.friendly_name===FACTOR_NAME);
  if(unfinished.length&&!restart){setPending(true);throw Error('Hay un registro incompleto. Confirmá si querés reiniciarlo.')}
  for(const old of unfinished){
   if(!live.current)return;
   const {error:cancel}=await supabase.auth.mfa.unenroll({factorId:old.id});
   if(cancel)throw Error('No se pudo reiniciar el registro incompleto.');
  }
  if(!live.current)return;
  const {data:created,error:enrollment}=await supabase.auth.mfa.enroll({factorType:'totp',friendlyName:FACTOR_NAME});
  if(enrollment||!created)throw Error('No se pudo iniciar la configuración del autenticador.');
  if(!live.current)return;
  setFactor(created.id);setQr(mfaQrImage(created.totp.qr_code));setStage('code');setPending(false);setRestart(false);
 }
 async function verify(){
  if(!factor||!/^\d{6}$/.test(code))return;
  const otp=code;setCode('');
  await ownAccount();
  const {error}=await supabase.auth.mfa.challengeAndVerify({factorId:factor,code:otp});
  if(error)throw Error('Código no confirmado. Revisá tu aplicación e intentá con un código nuevo.');
  const {data,error:status}=await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if(status||data?.currentLevel!=='aal2')throw Error('La sesión todavía no tiene doble factor confirmado.');
  if(!live.current)return;
  setQr('');setFactor('');setStage('ready');onVerified?.();
 }
 if(!authorized)return null;
 return <section className="rounded-xl border border-slate-500/60 p-3 space-y-3 text-slate-900 dark:text-slate-100" aria-label="Verificación en dos pasos SuperAdmin">
 <h4 className="font-bold flex gap-2 items-center"><ShieldCheck className="size-5 text-emerald-500"/>Verificación en dos pasos</h4>
 <p className="text-xs">Protegé tu propia cuenta para realizar operaciones administrativas sensibles. No cambia las cuentas de los comercios.</p>
 {message&&<p role="alert" className="text-sm">{message}</p>}
 {(stage==='idle'||stage==='ready')&&<><button type="button" className={button} disabled={busy} onClick={()=>void run(inspect)}>{stage==='ready'?'Volver a comprobar seguridad':'Configurar o verificar autenticador'}</button>{stage==='ready'&&<p role="status" className="text-sm text-emerald-600 dark:text-emerald-400">Sesión verificada con doble factor.</p>}</>}
 {stage==='password'&&<form className="space-y-2" onSubmit={e=>{e.preventDefault();void run(enroll)}}>
 <p className="text-xs">Confirmá tu contraseña actual de MaxiNego para registrar tu autenticador. No es la contraseña de Supabase ni la de GitHub.</p>
 <label className="block text-sm font-semibold">Contraseña actual<input required type="password" autoComplete="current-password" className={input} value={password} disabled={busy} onChange={e=>setPassword(e.target.value)}/></label>
 {pending&&<label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={restart} onChange={e=>setRestart(e.target.checked)}/>Reiniciar únicamente el registro de autenticador aún no verificado de MaxiNego.</label>}
 <button type="submit" className={button} disabled={busy||!password||(pending&&!restart)}>Confirmar contraseña y crear QR</button>
 </form>}
 {stage==='code'&&<form className="space-y-2" onSubmit={e=>{e.preventDefault();void run(verify)}}>
 {qr&&<div className="space-y-2"><p className="text-sm">Escaneá este QR con tu aplicación autenticadora personal. No lo compartas, ni guardes capturas.</p><img alt="QR privado para configurar el autenticador" src={qr} className="size-44 bg-white rounded-lg mx-auto" referrerPolicy="no-referrer"/></div>}
 <label className="block text-sm font-semibold">Código de seis dígitos<input required inputMode="numeric" autoComplete="one-time-code" className={input} maxLength={6} value={code} disabled={busy} onChange={e=>setCode(e.target.value.replace(/\D/g,'').slice(0,6))}/></label>
 <button type="submit" className={button} disabled={busy||code.length!==6}>Verificar código</button>
 </form>}
 {(stage==='password'||stage==='code')&&<button type="button" className={button} disabled={busy} onClick={()=>{setPassword('');setCode('');setQr('');setFactor('');setStage('idle');setMessage('');setRestart(false)}}>Cerrar configuración</button>}
 </section>
}
