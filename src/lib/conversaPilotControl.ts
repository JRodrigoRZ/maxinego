import {supabase} from './supabase';
import {MODULE_LAB_ID} from './storeModules';
export type ConversaPilotControl={
 tenant_id:string;enabled:boolean;revision:string;changed_at:string;simulated_connected:boolean;
 real_sending_enabled:false;provider_connected:false;real_messages:0;
 templates:number;recipients:number;authorized:number;runs:number;active_runs:number;queue_events:number;inbox_events:number;optouts:number;runs_hour:number;inbox_hour:number;run_limit:10;inbox_limit:60;
 events:{id:string;enabled:boolean;changed_at:string}[];
};
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
const date=(x:unknown):x is string=>typeof x==='string'&&Number.isFinite(Date.parse(x));
const count=(x:unknown):x is number=>Number.isSafeInteger(x)&&Number(x)>=0;
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
export function decodeConversaPilotControl(x:unknown):ConversaPilotControl{
 if(!object(x)||x.tenant_id!==MODULE_LAB_ID||typeof x.enabled!=='boolean'||!uuid(x.revision)||!date(x.changed_at)||typeof x.simulated_connected!=='boolean'||x.real_sending_enabled!==false||x.provider_connected!==false||x.real_messages!==0||
 !['templates','recipients','authorized','runs','active_runs','queue_events','inbox_events','optouts','runs_hour','inbox_hour'].every(k=>count(x[k]))||
 x.run_limit!==10||x.inbox_limit!==60||Number(x.active_runs)>1||Number(x.active_runs)>Number(x.runs)||Number(x.authorized)>Number(x.recipients)||Number(x.optouts)>Number(x.inbox_events)||Number(x.runs_hour)>Number(x.runs)||Number(x.inbox_hour)>Number(x.inbox_events)||
 !Array.isArray(x.events)||x.events.length>20||!x.events.every(e=>object(e)&&uuid(e.id)&&typeof e.enabled==='boolean'&&date(e.changed_at))||new Set(x.events.map(e=>e.id)).size!==x.events.length)throw Error('El estado de Conversa no es verificable.');
 return x as unknown as ConversaPilotControl;
}
export async function fetchConversaPilotControl(signal?:AbortSignal,client:typeof supabase=supabase,change?:{enabled:boolean;revision:string}){
 if(change&&(typeof change.enabled!=='boolean'||!uuid(change.revision)))throw Error('Solicitud inválida.');
 signal?.throwIfAborted();
 let q=client.rpc('conversa_7d_admin',{p_enabled:change?.enabled??null,p_expected:change?.revision??null});if(signal)q=q.abortSignal(signal);
 const {data,error}=await q;signal?.throwIfAborted();
 if(error)throw Error('No se confirmó el estado de Conversa. Actualizá antes de repetir.');
 const result=decodeConversaPilotControl(data);
 if(change&&result.enabled!==change.enabled)throw Error('No se confirmó el cambio.');
 return result;
}
