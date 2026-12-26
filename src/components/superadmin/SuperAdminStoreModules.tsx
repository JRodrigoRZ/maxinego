import React,{useEffect,useRef,useState} from 'react';
import {Layers,RefreshCw} from 'lucide-react';
import {fetchStoreModules,setStoreModule,STORE_MODULE_KEYS,MODULE_LABELS,MODULE_LAB_ID,type StoreModuleKey,type StoreModules} from '../../lib/storeModules';
import {SuperAdminInventoryControl} from './SuperAdminInventoryControl';
import type {SuperAdminStoreRecord} from '../../types';
const button='min-h-11 inline-flex items-center justify-center gap-1 rounded-lg border border-slate-700 px-3 py-2 text-xs font-semibold disabled:opacity-50';
const descriptions:Record<StoreModuleKey,string>={clientes:'Cartera, historial y etiquetas.',fideliza:'Tarjetas QR, sellos y canjes. Requiere Clientes.',referidos:'Invitaciones y altas verificadas por SuperAdmin.',billar:'Mesas, reservas internas, turnos y consumos.'};
export function SuperAdminStoreModules({store}:{store:SuperAdminStoreRecord;key?:string}){
 const [modules,setModules]=useState<StoreModules|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[confirmation,setConfirmation]=useState<{key:StoreModuleKey;enabled:boolean}|null>(null);
 const request=useRef<AbortController|null>(null);
 const lab=store.id===MODULE_LAB_ID,native=store.store_type==='billar',active=store.status==='activo'||store.status==='prueba';
 const refresh=()=>{request.current?.abort();const c=new AbortController();request.current=c;setBusy(true);setError('');setConfirmation(null);setModules(null);fetchStoreModules(store.id,c.signal).then(v=>{if(!c.signal.aborted)setModules(v)}).catch(e=>{if(!c.signal.aborted)setError(e.message)}).finally(()=>{if(!c.signal.aborted)setBusy(false)})};
 useEffect(()=>{refresh();return()=>request.current?.abort()},[store.id,store.status,store.store_type]);
 async function confirm(){
  if(!confirmation||!modules||busy||lab)return;
  const {key,enabled}=confirmation;setBusy(true);setError('');setConfirmation(null);
  request.current?.abort();const c=new AbortController();request.current=c;
  try{const next=await setStoreModule(store.id,key,enabled,c.signal);if(!c.signal.aborted)setModules(next)}catch(e){if(!c.signal.aborted){setModules(null);setError(e instanceof Error?e.message:'No se confirmó el cambio.')}}finally{if(!c.signal.aborted)setBusy(false)}
 }
 return <div className="space-y-4 border-t border-slate-800 pt-4">
  {store.store_type==='general'&&<SuperAdminInventoryControl store={store}/> }
  {native&&<section aria-label="Herramientas del rubro Billar" className="rounded-lg border border-slate-800 p-3"><h4 className="text-sm font-bold text-slate-100">Herramientas de Billar incluidas</h4><p className="text-xs text-slate-400">Mesas, reservas internas, partidas y consumos. Se habilitan al activar Basic o Pro para este rubro.</p><p className="text-xs mt-1 text-slate-400">{modules?(modules.billar?'Habilitadas por rubro':'Pendientes de activación comercial'):'Verificando disponibilidad…'}</p></section>}
  <section className="space-y-3">
  <div className="flex items-center justify-between gap-2"><h4 className="text-xs font-bold uppercase tracking-wider text-blue-400 flex items-center gap-1.5"><Layers className="w-4 h-4"/>Módulos del comercio</h4><button type="button" className={button} disabled={busy} onClick={refresh}><RefreshCw className="w-3.5 h-3.5"/>Actualizar</button></div>
  <p className="text-xs text-slate-400">{lab?'Laboratorio: las funciones de prueba quedan separadas de datos reales.':'Activación individual, no cambia el plan ni sus pagos. Los demás comercios conservan su configuración.'}</p>
  {!active&&!lab&&<p className="text-xs text-amber-300">Activá la tienda o su período de prueba antes de habilitar módulos.</p>}
  {busy&&<p role="status" className="text-xs text-slate-400">Verificando permisos…</p>}
  {error&&<p role="alert" className="text-xs text-rose-400">{error}</p>}
  {modules&&<div className="space-y-2">{STORE_MODULE_KEYS.filter(key=>key!=='billar'||(!native&&(lab||modules.billar))).map(key=>{
    const disabled=lab||busy||!active||(key==='clientes'&&modules.fideliza);
    return <div key={key} className="flex items-center justify-between gap-3 rounded-lg bg-slate-950/60 border border-slate-800 p-3"><div className="min-w-0"><p className="text-sm font-semibold text-slate-100">{MODULE_LABELS[key]}</p><p className="text-xs text-slate-400">{key==='billar'&&!lab?'Acceso anterior conservado; las nuevas altas usan el rubro Billar.':descriptions[key]}</p><p className={'text-xs mt-1 '+(modules[key]?'text-emerald-400':'text-slate-500')}>{lab?'Piloto':modules[key]?'Habilitado':'Deshabilitado'}</p></div><button type="button" className={button} disabled={disabled} onClick={()=>setConfirmation({key,enabled:!modules[key]})} aria-label={(modules[key]?'Deshabilitar ':'Habilitar ')+MODULE_LABELS[key]}>{modules[key]?'Deshabilitar':'Habilitar'}</button></div>;
  })}</div>}
  {confirmation&&<div role="group" aria-label="Confirmar cambio de módulo" className="rounded-lg border border-amber-500/40 p-3 bg-amber-500/5"><p className="text-sm text-slate-100">{confirmation.enabled?'¿Habilitar':'¿Deshabilitar'} {MODULE_LABELS[confirmation.key]} para {store.name}?</p><p className="text-xs text-slate-400 mt-2">{confirmation.enabled?(confirmation.key==='fideliza'?'También se habilitará Clientes. Las inscripciones son voluntarias y el comercio deberá configurar sus reglas.':'Solo cambia la disponibilidad de la herramienta para este comercio.'):'Los registros se conservan. Debés resolver operaciones y saldos pendientes antes de deshabilitar.'}</p><div className="flex gap-2 mt-3"><button className={button+' bg-blue-700 text-white'} onClick={confirm} disabled={busy}>Confirmar cambio</button><button className={button} onClick={()=>setConfirmation(null)} disabled={busy}>Cancelar</button></div></div>}
 </section></div>
}
