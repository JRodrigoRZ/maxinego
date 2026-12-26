import {supabase} from './supabase';
import {MODULE_LAB_ID} from './storeModules';
import {authorizeDirectory} from './customerDirectoryService';
export const CONNECT_TASKS=['portfolio','business','privacy','videos','review_package'] as const;
export type ConnectTask=typeof CONNECT_TASKS[number];
export const CONNECT_CHANNELS=['whatsapp','messenger','instagram'] as const;
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
const date=(x:unknown):x is string=>typeof x==='string'&&Number.isFinite(Date.parse(x));
const task=(x:unknown):x is ConnectTask=>CONNECT_TASKS.includes(x as ConnectTask);
const count=(x:unknown)=>Number.isInteger(x)&&Number(x)>=0&&Number(x)<=5;
type Base={tenant_id:string;mode:'preparation';provider_connected:false;real_sending_enabled:false;real_messages:0;meta_approved:false};
export type ConnectSnapshot=Base&{channels:typeof CONNECT_CHANNELS;prepared_count:number;conversa_pilot_available:boolean;crm_pilot_available:boolean};
export type ConnectControl=Base&{enabled:boolean;revision:string;changed_at:string;prepared_keys:ConnectTask[];events:{id:string;kind:'pause'|'resume'|'prepare'|'unprepare';task_key:ConnectTask|null;recorded_at:string}[]};
export type ConnectAction={kind:'pause'|'resume';revision:string}|{kind:'prepare'|'unprepare';task:ConnectTask;revision:string};
function base(x:unknown):x is Base&Record<string,unknown>{return obj(x)&&x.tenant_id===MODULE_LAB_ID&&x.mode==='preparation'&&x.provider_connected===false&&x.real_sending_enabled===false&&x.real_messages===0&&x.meta_approved===false;}
export function decodeConnectSnapshot(x:unknown):ConnectSnapshot{
 if(!base(x)||!Array.isArray(x.channels)||x.channels.length!==3||x.channels.some((k,i)=>k!==CONNECT_CHANNELS[i])||!count(x.prepared_count)||typeof x.conversa_pilot_available!=='boolean'||typeof x.crm_pilot_available!=='boolean')throw Error('Estado de Connect no verificable.');
 return x as unknown as ConnectSnapshot;
}
export function decodeConnectControl(x:unknown):ConnectControl{
 if(!base(x)||typeof x.enabled!=='boolean'||!uuid(x.revision)||!date(x.changed_at)||!Array.isArray(x.prepared_keys)||x.prepared_keys.length>5||!x.prepared_keys.every(task)||new Set(x.prepared_keys).size!==x.prepared_keys.length||!Array.isArray(x.events)||x.events.length>20||!x.events.every(e=>obj(e)&&uuid(e.id)&&date(e.recorded_at)&&((['pause','resume'].includes(String(e.kind))&&e.task_key===null)||(['prepare','unprepare'].includes(String(e.kind))&&task(e.task_key))))||new Set(x.events.map(e=>e.id)).size!==x.events.length)throw Error('Control de Connect no verificable.');
 return x as unknown as ConnectControl;
}
export async function fetchConnectAvailability(tenant:string,signal?:AbortSignal,client:typeof supabase=supabase){
 if(tenant!==MODULE_LAB_ID)return false;signal?.throwIfAborted();
 let q=client.rpc('connect_8a_available',{p_tenant:tenant});if(signal)q=q.abortSignal(signal);
 const {data,error}=await q;signal?.throwIfAborted();if(error||typeof data!=='boolean')throw Error('No se pudo verificar Connect.');return data;
}
export async function fetchConnectSnapshot(tenant:string,userId:string,signal?:AbortSignal,client:typeof supabase=supabase){
 if(tenant!==MODULE_LAB_ID)throw Error('Connect no autorizado.');
 await authorizeDirectory(client,userId,tenant,signal);signal?.throwIfAborted();
 let q=client.rpc('connect_8a_snapshot',{p_tenant:tenant});if(signal)q=q.abortSignal(signal);
 const {data,error}=await q;signal?.throwIfAborted();if(error)throw Error('Connect no disponible. Actualizá.');
 const result=decodeConnectSnapshot(data);await authorizeDirectory(client,userId,tenant,signal);return result;
}
export async function fetchConnectControl(signal?:AbortSignal,client:typeof supabase=supabase,change?:ConnectAction){
 if(change&&(!uuid(change.revision)||!['prepare','unprepare','pause','resume'].includes(change.kind)||(('task' in change)!==['prepare','unprepare'].includes(change.kind))||('task'in change&&!task(change.task))))throw Error('Solicitud inválida.');
 signal?.throwIfAborted();let q=client.rpc('connect_8a_admin',{p_action:change?.kind??'read',p_task:change&&'task'in change?change.task:null,p_expected:change?.revision??null});if(signal)q=q.abortSignal(signal);
 const {data,error}=await q;signal?.throwIfAborted();if(error)throw Error('No se confirmó el estado de Connect. Actualizá antes de repetir.');
 const result=decodeConnectControl(data);
 if(change){const verified='task'in change?result.prepared_keys.includes(change.task)===(change.kind==='prepare'):result.enabled===(change.kind==='resume');if(!verified)throw Error('No se confirmó el cambio.');}
 return result;
}
