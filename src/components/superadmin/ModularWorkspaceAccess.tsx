import React,{useEffect,useState,useRef} from 'react';
import {modularAccessStatus,createModularPilotAccount,revokeModularAccess,type Workspace,type ModularAccessStatus} from '../../lib/modularWorkspace';
export function ModularWorkspaceAccess({w,onRefresh,parentBusy}:{w:Workspace;onRefresh:()=>void;parentBusy:boolean}){
 const [open,setOpen]=useState(false),[status,setStatus]=useState<ModularAccessStatus|null>(null),[busy,setBusy]=useState(false),[confirm,setConfirm]=useState(false),[error,setError]=useState(''),[credential,setCredential]=useState<{email:string;password:string}|null>(null);
 const inFlight=useRef(false);
 useEffect(()=>{if(!open)return;const c=new AbortController();setStatus(null);modularAccessStatus(w,c.signal).then(x=>{if(!c.signal.aborted)setStatus(x)}).catch(e=>{if(!c.signal.aborted)setError(e.message)});return()=>c.abort()},[open,w.revision]);
 async function action(){if(inFlight.current||!confirm||!status||parentBusy)return;inFlight.current=true;setBusy(true);setError('');setCredential(null);try{
 if(status.linked){await revokeModularAccess(w);setStatus({...status,linked:false})}
 else{const next=await createModularPilotAccount(w);setCredential(next);setStatus({linked:true,history_count:status.history_count+1})}
 onRefresh();
 }catch(e){setError((e as Error).message);setStatus(null);onRefresh()}finally{inFlight.current=false;setBusy(false);setConfirm(false)}}
 const button='min-h-11 rounded-lg border px-3 py-2 text-xs font-semibold disabled:opacity-40';
 return <div className="border rounded-xl p-3 space-y-2 dark:border-slate-700">
  <button className={button} disabled={parentBusy||busy} onClick={()=>{setOpen(x=>!x);setCredential(null);setConfirm(false);setError('')}}>{open?'Cerrar acceso piloto':'Gestionar cuenta piloto M1C'}</button>
  {open&&<><p className="text-xs">Cuenta ficticia exclusiva. No crea tienda, no envía correos y no habilita operaciones. No reutilices cuentas de comercios o Salud.</p>
  {status?<p className="text-sm font-semibold">{status.linked?'Cuenta vinculada':'Sin cuenta vinculada'} · {status.history_count} vínculo(s) histórico(s).</p>:!error?<p role="status">Verificando cuenta…</p>:null}
  {error&&<p role="alert" className="text-sm text-rose-600">{error}</p>}
  {status&&(status.linked||w.status==='configured')&&<><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={confirm} disabled={busy||parentBusy} onChange={e=>setConfirm(e.target.checked)}/>{status.linked?'Confirmo retirar el acceso de la cuenta ficticia.':'Confirmo crear una cuenta ficticia sin tienda ni cobro.'}</label><button className={button} disabled={!confirm||busy||parentBusy} onClick={action}>{status.linked?'Revocar acceso piloto':'Crear credenciales piloto'}</button></>}
  {credential&&<div className="rounded-lg bg-amber-100 text-amber-950 p-3 text-sm break-all"><p className="font-bold">Credenciales de prueba, visibles una sola vez</p><p>Correo: {credential.email}</p><p>Contraseña: {credential.password}</p><p className="mt-2">Guardalas de forma privada. La contraseña no se vuelve a mostrar.</p><button className={button+' mt-2'} onClick={()=>setCredential(null)}>Ocultar credenciales</button></div>}
  <a className="block text-blue-600 text-sm underline" href="/mis-modulos" target="_blank" rel="noreferrer">Abrir panel Mis módulos</a></>}
 </div>
}
