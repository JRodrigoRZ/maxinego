import {supabase} from './supabase';
export async function saludAgendaRelease(tenantId:string,action:'read'|'set'='read',enabled?:boolean,signal?:AbortSignal){
 let q=supabase.rpc('salud_agenda_control',{p_tenant:tenantId,p_action:action,p_enabled:enabled??null});
 if(signal)q=q.abortSignal(signal);
 const {data,error}=await q;signal?.throwIfAborted();
 if(error)throw Error(['42501','22023'].includes(error.code)?error.message:'No se pudo consultar la autorización de Salud.');
 if(typeof data?.enabled!=='boolean')throw Error('Autorización no verificada.');
 return data.enabled as boolean;
}
