import React,{useEffect,useRef,useState} from 'react';
import {SuperAdminTirceClinicalRelease} from './SuperAdminTirceClinicalRelease';
import {SuperAdminTirceClinicalOnboarding} from './SuperAdminTirceClinicalOnboarding';
import {TIRCE_CLINICAL_CENTRE} from '../../lib/tirceClinicalOnboarding';
import {saludClinicalPreparation,type ClinicalPreparation} from '../../lib/saludAgendaRelease';
export function SuperAdminClinicalPreparation({centreId,agendaEnabled}:{key?:string;centreId:string;agendaEnabled:boolean}){
 const [status,setStatus]=useState<ClinicalPreparation|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[confirm,setConfirm]=useState(false),controller=useRef<AbortController|null>(null);
 const run=async(op:'read'|'prepare'|'lock')=>{const c=new AbortController();controller.current?.abort();controller.current=c;setBusy(true);setError('');try{const v=await saludClinicalPreparation(centreId,op,c.signal);if(!c.signal.aborted){setStatus(v);setConfirm(false)}}catch(e){if(!c.signal.aborted)setError((e as Error).message)}finally{if(!c.signal.aborted)setBusy(false)}};
 useEffect(()=>{setStatus(null);setConfirm(false);void run('read');return()=>controller.current?.abort()},[centreId]);
 return <section className="rounded-xl border border-slate-700 p-3 space-y-2" aria-label="Preparación clínica Salud"><h4 className="font-bold">Salud · expedientes clínicos</h4><p className="text-xs text-slate-400">Los registros clínicos están separados de agenda, comercios y SuperAdmin. Preparar no habilita expedientes reales ni cambia el plan.</p>
 <p className="text-sm" role="status">{status?.prepared?(status.locked?'Centro preparado · bloqueado':'Centro preparado · habilitado'):status?'Sin preparar':'Sin verificar'}</p>{error&&<p role="alert" className="text-rose-300 text-sm">{error}</p>}
 <div className="flex flex-wrap gap-2"><button className="min-h-11 rounded-lg border border-slate-600 px-3 text-sm" disabled={busy} onClick={()=>void run('read')}>Verificar preparación</button>{status&&!status.prepared&&agendaEnabled&&<button className="min-h-11 rounded-lg bg-indigo-700 px-3 text-sm" disabled={busy} onClick={()=>setConfirm(true)}>Preparar clínica</button>}{status?.prepared&&<button className="min-h-11 rounded-lg border border-rose-500 px-3 text-sm" disabled={busy} onClick={()=>void run('lock')}>{status.locked?'Mantener bloqueo':'Bloquear expedientes'}</button>}</div>
 {confirm&&<div className="rounded-lg border border-amber-400 p-3 text-sm"><p>Se creará únicamente el control privado de este centro, sin usuarios ni datos de pacientes.</p><button className="min-h-11 rounded-lg bg-indigo-700 px-3" disabled={busy} onClick={()=>void run('prepare')}>Confirmar</button><button className="min-h-11 px-3" onClick={()=>setConfirm(false)}>Cancelar</button></div>}
 {status?.prepared&&status.locked&&centreId===TIRCE_CLINICAL_CENTRE&&<SuperAdminTirceClinicalOnboarding centreId={centreId}/>}
 {status?.prepared&&centreId===TIRCE_CLINICAL_CENTRE&&<SuperAdminTirceClinicalRelease centreId={centreId} onChanged={()=>void run('read')}/>}
 {status?.prepared&&<div className="space-y-1 text-xs text-slate-400"><p>Revisión clínica: {status.clinical_reviewed?'registrada':'pendiente'} · Privacidad: {status.privacy_reviewed?'registrada':'pendiente'} · Recuperación: {status.recovery_reviewed?'registrada':'pendiente'}</p><a href={'/#/salud/clinica/'+centreId} className="inline-flex min-h-11 items-center rounded-lg border border-slate-600 px-3 text-sm">Acceso clínico independiente</a></div>}
 </section>;
}
