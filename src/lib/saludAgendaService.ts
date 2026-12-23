import {supabase} from './supabase';
import {authorizeDirectory} from './customerDirectoryService';
import {SALUD_LAB_ID,decodeSaludState,type SaludState,type SaludSpecialty,type SaludMode,type SaludStatus} from './saludAgenda';
export type SaludCommand=
 |{action:'read';input:Record<string,never>}
 |{action:'create';input:{id:string;specialty:SaludSpecialty;date:string;start_minute:number}}
 |{action:'transition';input:{id:string;revision:string;target:SaludStatus;mode:SaludMode;identity_verified:boolean}}
 |{action:'reschedule';input:{id:string;revision:string;date:string;start_minute:number;mode:'reception'}};
export async function saludAgenda(tenant:string,user:string,cmd:SaludCommand,signal:AbortSignal,client:typeof supabase=supabase):Promise<SaludState>{
 if(tenant!==SALUD_LAB_ID)throw Error('Salud solo está disponible en el Laboratorio.');
 await authorizeDirectory(client,user,tenant,signal);
 const {data,error}=await client.rpc('salud_agenda_pilot',{p_tenant:tenant,p_action:cmd.action,p_input:cmd.input}).abortSignal(signal);
 signal.throwIfAborted();
 if(error){
  if(['22023','40001'].includes(error.code))throw Error(error.message);
  throw Error('No se confirmó la operación. Verificá el acceso y actualizá la agenda antes de repetir.');
 }
 await authorizeDirectory(client,user,tenant,signal);
 signal.throwIfAborted();return decodeSaludState(data);
}
