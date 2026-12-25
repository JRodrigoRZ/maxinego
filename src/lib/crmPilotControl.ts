import {supabase} from './supabase';
import {MODULE_LAB_ID} from './storeModules';
export type CrmPilotControl={tenant_id:string;enabled:boolean;revision:string;changed_at:string;real_sending_enabled:false;consent_events:number;drafts:number;simulations:number;selections:number;real_messages:0;events:{id:string;enabled:boolean;changed_at:string}[]};
const validId=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const validDate=(x:unknown):x is string=>typeof x==='string'&&Number.isFinite(Date.parse(x));
export function decodeCrmPilotControl(data:unknown):CrmPilotControl{
 if(!data||typeof data!=='object')throw Error('Sin estado confirmado.');
 const d=data as Record<string,unknown>;
 if(d.tenant_id!==MODULE_LAB_ID||typeof d.enabled!=='boolean'||!validId(d.revision)||!validDate(d.changed_at)||d.real_sending_enabled!==false||d.real_messages!==0||
 ['consent_events','drafts','simulations','selections'].some(k=>!Number.isSafeInteger(d[k])||Number(d[k])<0)||
 !Array.isArray(d.events)||d.events.length>20||d.events.some(e=>!e||!validId(e.id)||typeof e.enabled!=='boolean'||!validDate(e.changed_at)))throw Error('El estado del CRM no es verificable.');
 return d as unknown as CrmPilotControl;
}
export async function fetchCrmPilotAvailability(tenant:string,signal?:AbortSignal,client:typeof supabase=supabase){
 if(tenant!==MODULE_LAB_ID)return false;
 let q=client.rpc('crm_pilot_available',{p_tenant:tenant});if(signal)q=q.abortSignal(signal);
 const {data,error}=await q;signal?.throwIfAborted();
 if(error||typeof data!=='boolean')throw Error('No se pudo verificar el acceso al CRM.');
 return data;
}
export async function requireCrmPilot(client:typeof supabase,tenant:string,signal?:AbortSignal){
 if(!await fetchCrmPilotAvailability(tenant,signal,client))throw Error('El piloto de CRM está pausado o no autorizado.');
}
export async function fetchCrmPilotControl(signal?:AbortSignal,client:typeof supabase=supabase,newState?:{enabled:boolean;revision:string}){
 let q=client.rpc('crm_pilot_admin',{p_enabled:newState?.enabled??null,p_expected:newState?.revision??null});if(signal)q=q.abortSignal(signal);
 const {data,error}=await q;signal?.throwIfAborted();
 if(error)throw Error('No se confirmó el estado del piloto. Actualizá antes de repetir.');
 const result=decodeCrmPilotControl(data);
 if(newState&&result.enabled!==newState.enabled)throw Error('No se confirmó el cambio.');
 return result;
}
