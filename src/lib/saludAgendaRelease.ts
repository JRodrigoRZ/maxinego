import {supabase} from './supabase';
export async function saludAgendaRelease(tenantId:string,action:'read'|'set'='read',enabled?:boolean,signal?:AbortSignal){
 let q=supabase.rpc('salud_agenda_control',{p_tenant:tenantId,p_action:action,p_enabled:enabled??null});
 if(signal)q=q.abortSignal(signal);
 const {data,error}=await q;signal?.throwIfAborted();
 if(error)throw Error(['42501','22023'].includes(error.code)?error.message:'No se pudo consultar la autorización de Salud.');
 if(typeof data?.enabled!=='boolean')throw Error('Autorización no verificada.');
 return data.enabled as boolean;
}
export type ClinicalPreparation={prepared:boolean;locked:boolean;clinical_reviewed:boolean;recovery_reviewed:boolean;privacy_reviewed:boolean};
export async function saludClinicalPreparation(centreId:string,operation:'read'|'prepare'|'lock',signal?:AbortSignal):Promise<ClinicalPreparation>{
 let q=supabase.rpc('salud_clinical_control',{p_centre:centreId,p_operation:operation});
 if(signal)q=q.abortSignal(signal);
 const {data,error}=await q;signal?.throwIfAborted();
 if(error||!data||!['prepared','locked','clinical_reviewed','recovery_reviewed','privacy_reviewed'].every(k=>typeof data[k]==='boolean'))throw Error('No se confirmó la preparación. Se requiere SuperAdmin con verificación en dos pasos.');
 return data as ClinicalPreparation;
}
