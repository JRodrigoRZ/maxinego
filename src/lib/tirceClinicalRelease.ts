import {TIRCE_CLINICAL_CENTRE} from './tirceClinicalOnboarding';
import type {RealClinicalClient} from './saludClinicalReal';
export const TIRCE_PRIVACY_VERSION='TIRCE-SALUD-PRIV-1';
export type ReleaseStatus={locked:boolean;clinical_reviewed:boolean;recovery_reviewed:boolean;privacy_reviewed:boolean};
export type ReleaseAction='admin_read'|'clinical_read'|'clinical_review'|'recovery_review'|'open'|'lock';
export async function tirceClinicalRelease(client:RealClinicalClient,centre:string,action:ReleaseAction,evidence?:string,signal?:AbortSignal):Promise<ReleaseStatus>{
 if(centre!==TIRCE_CLINICAL_CENTRE)throw Error('Centro no autorizado.');
 if(action==='recovery_review'&&!/^[a-f0-9]{64}$/.test(evidence||''))throw Error('Verificá el SHA-256 del respaldo restaurado.');
 const confirmation={clinical_review:TIRCE_PRIVACY_VERSION,recovery_review:'TIRCE-RECUPERACION-VERIFICADA',open:'TIRCE-APERTURA-EXCLUSIVA',lock:'TIRCE-BLOQUEAR'} as Partial<Record<ReleaseAction,string>>;
 let q=client.rpc('tirce_clinical_release',{p_centre:centre,p_action:action,p_confirmation:confirmation[action]??null,p_evidence:action==='recovery_review'?evidence:null});
 if(signal)q=q.abortSignal(signal);
 const {data,error}=await q;signal?.throwIfAborted();
 if(error||!data||!['locked','clinical_reviewed','recovery_reviewed','privacy_reviewed'].every(k=>typeof data[k]==='boolean'))throw Error('No se confirmó la operación. Revisá los permisos, el doble factor y las revisiones pendientes.');
 return data as ReleaseStatus;
}
