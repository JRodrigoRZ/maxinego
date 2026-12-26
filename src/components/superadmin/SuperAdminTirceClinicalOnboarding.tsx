import React,{useEffect,useRef,useState} from 'react';
import {supabase} from '../../lib/supabase';
import {tirceClinicalOnboarding,type OnboardingStatus} from '../../lib/tirceClinicalOnboarding';
const btn='min-h-11 rounded-lg border border-slate-500 px-3 text-sm disabled:opacity-50';
export function SuperAdminTirceClinicalOnboarding({centreId}:{centreId:string}){
 const [state,setState]=useState<OnboardingStatus|null>(null),[email,setEmail]=useState(''),[consent,setConsent]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const c=useRef<AbortController|null>(null);
 async function run(op:'admin_read'|'assign'){
  if(busy)return;const ctrl=new AbortController();c.current?.abort();c.current=ctrl;setBusy(true);setNotice('');
  try{const s=await tirceClinicalOnboarding(supabase,centreId,op,op==='assign'?email:undefined,ctrl.signal);if(!ctrl.signal.aborted){setState(s);setEmail('');setConsent(false)}}catch(e){if(!ctrl.signal.aborted)setNotice((e as Error).message)}finally{if(!ctrl.signal.aborted)setBusy(false)}
 }
 useEffect(()=>()=>c.current?.abort(),[]);
 return <section className="rounded-lg border border-slate-600 p-3 space-y-2" aria-label="Validación de cuenta clínica Tirce">
 <h5 className="font-semibold">Cuenta clínica unipersonal · Tirce</h5><p className="text-xs text-slate-400">Solo se asigna una cuenta existente y verificada a la profesional. Permanece inactiva y sin acceso a pacientes hasta el lanzamiento autorizado.</p>
 <button type="button" className={btn} disabled={busy} onClick={()=>void run('admin_read')}>Verificar cuenta clínica</button>
 {notice&&<p role="alert" className="text-sm">{notice}</p>}
 {state&&<p role="status" className="text-sm">{state.assigned?(state.verified?'Cuenta asignada · doble factor verificado · bloqueada':'Cuenta asignada · pendiente doble factor · bloqueada'):'Sin cuenta clínica asignada'}</p>}
 {state&&!state.assigned&&state.locked&&<form className="space-y-2" onSubmit={e=>{e.preventDefault();void run('assign')}}><label className="block text-sm">Correo clínico autorizado<input type="email" className="block w-full min-h-11 rounded-lg border border-slate-600 bg-slate-900 px-2 text-white" required value={email} onChange={e=>setEmail(e.target.value)}/></label><label className="flex gap-2 text-xs"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>Confirmo autorización de la profesional y control exclusivo de su cuenta.</label><button className={btn} disabled={busy||!consent||!email.trim()}>Asignar cuenta clínica bloqueada</button></form>}
 </section>
}
