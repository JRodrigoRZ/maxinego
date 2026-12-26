import React,{useEffect,useState} from 'react';
import {Layers,LockKeyhole,LogOut,RefreshCw} from 'lucide-react';
import {useAuth} from '../context/AuthContext';
import {useRouter} from '../context/RouterContext';
import {readMyWorkspace,WORKSPACE_MODULES,type Workspace} from '../lib/modularWorkspace';
import {ModularCommunicationsPanel} from './ModularCommunicationsPanel';
import {ModularFidelizaPanel} from './ModularFidelizaPanel';
import {MaxiNegoLogo} from './common/MaxiNegoLogo';
export function ModularPilotContent({workspace:w}:{workspace:Workspace}){
 return <section className="space-y-5">
  <header className="rounded-2xl border border-blue-400/50 bg-white p-5 dark:bg-slate-900"><p className="text-xs font-bold text-blue-600 dark:text-blue-300">MIS MÓDULOS · PILOTO PRIVADO</p><h1 className="mt-2 text-2xl font-extrabold break-words">{w.name}</h1><p className="mt-2 text-sm">Tu espacio independiente, sin tienda digital ni plan comercial.</p><p className="mt-2 rounded-lg bg-amber-100 p-3 text-sm text-amber-950">Configuración de prueba. No se ejecutan operaciones, cobros ni mensajes reales. Las herramientas de simulación se identifican en su panel.</p></header>
  <div className="grid gap-3 sm:grid-cols-2">{WORKSPACE_MODULES.filter(m=>w.assigned.includes(m.id)).map(m=><article className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900" key={m.id}><Layers className="size-6 text-blue-600"/><h2 className="mt-2 font-bold">{m.label}</h2><p className="text-sm mt-1">{m.detail}</p><p className="mt-3 text-xs font-semibold text-blue-600 dark:text-blue-300">Asignado · pendiente de activación operativa</p></article>)}
  {w.clientes_included&&<article className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900"><h2 className="font-bold">Clientes</h2><p className="text-sm">Incluido con Fideliza o CRM, sin duplicar el registro.</p><p className="mt-3 text-xs">Pendiente de operación</p></article>}</div>
 </section>;
}
export function ModularWorkspacePanel(){
 const {user,isLoading,signOut}=useAuth(),{navigate}=useRouter(),[result,setResult]=useState<{owner:string;workspace:Workspace|null;error:boolean}|null>(null),[refresh,setRefresh]=useState(0);
 useEffect(()=>{
  if(!user||isLoading)return;let controller:AbortController|null=null;let alive=true;
  const load=async()=>{controller?.abort();const c=new AbortController();controller=c;try{const w=await readMyWorkspace(c.signal);if(alive&&!c.signal.aborted)setResult({owner:user.id,workspace:w,error:false})}catch{if(alive&&!c.signal.aborted)setResult({owner:user.id,workspace:null,error:true})}};
  void load();const timer=window.setInterval(load,30000);window.addEventListener('focus',load);
  return()=>{alive=false;controller?.abort();clearInterval(timer);window.removeEventListener('focus',load)};
 },[user?.id,isLoading,refresh]);
 const verified=result?.owner===user?.id?result:null;
 return <div className="mx-auto max-w-5xl space-y-5">
  <nav className="flex items-center justify-between gap-2"><MaxiNegoLogo className="h-8 w-auto"/><div className="flex gap-2"><button className="min-h-11 rounded-lg border px-3" onClick={()=>setRefresh(x=>x+1)} aria-label="Actualizar acceso"><RefreshCw className="size-4"/></button><button className="min-h-11 rounded-lg border px-3 inline-flex items-center gap-1" onClick={async()=>{await signOut();navigate('/login?redirect=/mis-modulos')}}><LogOut className="size-4"/>Salir</button></div></nav>
  {verified?.workspace?<><ModularPilotContent workspace={verified.workspace}/>{verified.workspace.clientes_included&&<ModularFidelizaPanel key={verified.workspace.id+':'+verified.workspace.revision} workspace={verified.workspace.id}/>}
  {verified.workspace.assigned.some(m=>['crm','conversa','connect'].includes(m))&&<ModularCommunicationsPanel key={verified.workspace.id+':comm:'+verified.workspace.revision} workspace={verified.workspace.id}/>}</>:<div className="rounded-2xl border bg-white dark:bg-slate-900 p-6"><LockKeyhole className="size-7 text-blue-600"/><h1 className="mt-3 font-bold text-xl">{!verified?'Verificando acceso privado…':verified.error?'No se pudo verificar el acceso':'No tenés un espacio disponible'}</h1><p className="mt-2 text-sm">{!verified?'Consultando permisos actuales.':'Si tu espacio fue suspendido o modificado, el acceso requiere nueva revisión de SuperAdmin.'}</p></div>}
 </div>;
}
