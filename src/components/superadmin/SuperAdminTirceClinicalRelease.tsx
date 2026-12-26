import React,{useEffect,useRef,useState} from 'react';
import {supabase} from '../../lib/supabase';
import {tirceClinicalRelease,type ReleaseStatus,type ReleaseAction} from '../../lib/tirceClinicalRelease';
const btn='min-h-11 rounded-lg border border-slate-500 px-3 text-sm disabled:opacity-50';
export function SuperAdminTirceClinicalRelease({centreId,onChanged}:{centreId:string;onChanged:()=>void}){
 const [status,setStatus]=useState<ReleaseStatus|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[digest,setDigest]=useState(''),[review,setReview]=useState(false),[open,setOpen]=useState(false);
 const pending=useRef<AbortController|null>(null);
 const run=async(action:ReleaseAction)=>{if(busy)return;const c=new AbortController();pending.current?.abort();pending.current=c;setBusy(true);setNotice('');try{const r=await tirceClinicalRelease(supabase,centreId,action,digest.trim().toLowerCase(),c.signal);if(!c.signal.aborted){setStatus(r);setReview(false);setOpen(false);setDigest('');if(action==='open'||action==='lock')onChanged()}}catch(e){if(!c.signal.aborted)setNotice((e as Error).message)}finally{if(!c.signal.aborted)setBusy(false)}};
 useEffect(()=>()=>pending.current?.abort(),[]);
 return <div className="rounded-lg border border-slate-600 p-3 space-y-3" aria-label="Apertura clínica exclusiva Tirce">
 <h5 className="font-semibold">Apertura clínica exclusiva · Tirce</h5><p className="text-xs text-slate-400">No se habilita otra tienda. Solo la profesional individual validada puede consultar expedientes.</p>
 <button className={btn} disabled={busy} onClick={()=>void run('admin_read')}>Revisar habilitación</button>
 {notice&&<p role="alert" className="text-sm text-rose-300">{notice}</p>}
 {status&&<><p role="status">{status.locked?'Expedientes bloqueados':'Expedientes habilitados'}</p><p className="text-sm">Revisión profesional: {status.clinical_reviewed&&status.privacy_reviewed?'confirmada':'pendiente'} · Recuperación: {status.recovery_reviewed?'vigente':'pendiente'}</p>
 {status.locked?<><form className="space-y-2" onSubmit={e=>{e.preventDefault();void run('recovery_review')}}><label className="block text-sm">SHA-256 de la evidencia de recuperación actualizada<input className="block w-full min-h-11 rounded-lg border border-slate-600 bg-slate-900 px-2" value={digest} onChange={e=>setDigest(e.target.value)} maxLength={64} autoComplete="off" required/></label><label className="flex gap-2 text-xs"><input type="checkbox" checked={review} onChange={e=>setReview(e.target.checked)}/>Confirmo que el respaldo actualizado fue descargado, descifrado y restaurado en un entorno aislado, que sus controles y archivos fueron verificados y que existe custodia segura de la clave.</label><button className={btn} disabled={busy||!review||!/^[a-f0-9]{64}$/i.test(digest.trim())}>Registrar revisión de recuperación</button></form>
 <label className="flex gap-2 text-xs"><input type="checkbox" checked={open} onChange={e=>setOpen(e.target.checked)}/>Autorizo la apertura solo para Tirce y su profesional, con las revisiones verificadas y el procedimiento clínico aprobado.</label><button className={btn+' bg-indigo-700'} disabled={busy||!open||!status.clinical_reviewed||!status.privacy_reviewed||!status.recovery_reviewed} onClick={()=>void run('open')}>Habilitar expedientes Tirce</button></>:<button className={btn+' border-rose-500'} disabled={busy} onClick={()=>{if(window.confirm('Bloquear expedientes de Tirce y cerrar el acceso clínico. ¿Confirmás?'))void run('lock')}}>Bloquear expedientes inmediatamente</button>}</>}
 </div>
}
