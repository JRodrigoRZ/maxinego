import {supabase} from './supabase';
import {MODULE_LAB_ID} from './storeModules';
import {authorizeDirectory} from './customerDirectoryService';
export type ConversaTemplate={key:string;category:'MARKETING'|'UTILITY'|'AUTHENTICATION';status:'approved_demo'|'pending_demo'|'rejected_demo'|'paused_demo';body:string;examples:Record<string,string>;meta_approved:false};
export type ConversaRecipient={key:'demo_a'|'demo_b'|'demo_c';marketing_permission:'granted_demo'|'absent_demo'|'revoked_demo';real_consent:false};
export type ConversaSnapshot={tenant_id:string;mode:'simulation';simulated_connected:boolean;revision:string;changed_at:string;real_sending_enabled:false;real_messages:0;provider_connected:false;templates:ConversaTemplate[];recipients:ConversaRecipient[];crm_available:boolean;crm_drafts:number|null;crm_simulations:number|null};
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
const asObject=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const count=(x:unknown)=>Number.isSafeInteger(x)&&Number(x)>=0;
const validTemplate=(t:unknown):t is ConversaTemplate=>{
 if(!asObject(t)||typeof t.key!=='string'||!/^[a-z][a-z0-9_]{1,59}$/.test(t.key)||!['MARKETING','UTILITY','AUTHENTICATION'].includes(String(t.category))||!['approved_demo','pending_demo','rejected_demo','paused_demo'].includes(String(t.status))||t.meta_approved!==false||typeof t.body!=='string'||!t.body.trim()||t.body.length>1024||!asObject(t.examples))return false;
 const keys=Array.from(t.body.matchAll(/\{\{([a-z_]+)\}\}/g),m=>m[1]);
 return keys.length>0&&keys.every(k=>typeof (t.examples as Record<string,unknown>)[k]==='string')&&Object.keys(t.examples).every(k=>keys.includes(k)&&typeof (t.examples as Record<string,unknown>)[k]==='string'&&String((t.examples as Record<string,unknown>)[k]).length<=100);
};
const validRecipient=(r:unknown):r is ConversaRecipient=>asObject(r)&&['demo_a','demo_b','demo_c'].includes(String(r.key))&&['granted_demo','absent_demo','revoked_demo'].includes(String(r.marketing_permission))&&r.real_consent===false;
export function decodeConversaSnapshot(value:unknown):ConversaSnapshot{
 if(!asObject(value)||value.tenant_id!==MODULE_LAB_ID||value.mode!=='simulation'||typeof value.simulated_connected!=='boolean'||!uuid(value.revision)||typeof value.changed_at!=='string'||!Number.isFinite(Date.parse(value.changed_at))||value.real_sending_enabled!==false||value.real_messages!==0||value.provider_connected!==false||typeof value.crm_available!=='boolean'||(value.crm_available?(!count(value.crm_drafts)||!count(value.crm_simulations)):(value.crm_drafts!==null||value.crm_simulations!==null))||!Array.isArray(value.templates)||value.templates.length!==5||!value.templates.every(validTemplate)||new Set(value.templates.map(t=>t.key)).size!==5||!Array.isArray(value.recipients)||value.recipients.length!==3||!value.recipients.every(validRecipient)||new Set(value.recipients.map(r=>r.key)).size!==3)throw Error('Estado del piloto no verificable.');
 return value as unknown as ConversaSnapshot;
}
export const previewConversaTemplate=(t:ConversaTemplate)=>t.body.replace(/\{\{([a-z_]+)\}\}/g,(_,key)=>t.examples[key]??'');
export async function fetchConversaAvailability(tenant:string,signal?:AbortSignal,client:typeof supabase=supabase){
 if(tenant!==MODULE_LAB_ID)return false;
 signal?.throwIfAborted();let q=client.rpc('conversa_7a_available',{p_tenant:tenant});if(signal)q=q.abortSignal(signal);
 const {data,error}=await q;signal?.throwIfAborted();if(error||typeof data!=='boolean')throw Error('No se pudo verificar Conversa.');return data;
}
export async function fetchConversaSnapshot(tenant:string,userId:string,signal?:AbortSignal,client:typeof supabase=supabase,change?:{connected:boolean;expected:string}){
 if(tenant!==MODULE_LAB_ID||change&&(!uuid(change.expected)||typeof change.connected!=='boolean'))throw Error('Solicitud no autorizada.');
 await authorizeDirectory(client,userId,tenant,signal);signal?.throwIfAborted();
 let q=client.rpc('conversa_7a_snapshot',{p_tenant:tenant,p_connected:change?.connected??null,p_expected:change?.expected??null});if(signal)q=q.abortSignal(signal);
 const {data,error}=await q;signal?.throwIfAborted();if(error)throw Error('No se confirmó el estado. Actualizá antes de repetir.');
 const state=decodeConversaSnapshot(data);if(change&&state.simulated_connected!==change.connected)throw Error('No se confirmó el cambio.');
 await authorizeDirectory(client,userId,tenant,signal);signal?.throwIfAborted();return state;
}
