import {supabase} from './supabase';
import {MODULE_LAB_ID} from './storeModules';
import {authorizeDirectory} from './customerDirectoryService';
export const QUEUE_STATES=['queued','accepted','delivered','read','failed','excluded'] as const;
export type QueueState=typeof QUEUE_STATES[number];
export type QueueRun={id:string;template:string;linked_crm:boolean;state:'running'|'paused'|'completed';revision:string;created_at:string;items:{key:'demo_a'|'demo_b'|'demo_c';state:QueueState;reason:string|null}[];events:{id:string;test_key:string|null;kind:QueueState|'paused'|'resumed';recorded_at:string}[]};
export type QueueResults=Record<QueueState,number>&{runs:number};
export type QueueSnapshot={tenant_id:string;mode:'simulation';connected:boolean;real_messages:0;active_id:string|null;crm_available:boolean;sources:{id:string;recorded_at:string;selected_count:number}[];runs:QueueRun[];crm_results:QueueResults|null};
export type QueueAction={kind:'create';id:string;template:string;source:string|null}|{kind:'advance'|'fail'|'pause'|'resume';id:string;revision:string};
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
const date=(x:unknown)=>typeof x==='string'&&Number.isFinite(Date.parse(x));
const o=(x:unknown):x is Record<string,any>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const count=(x:unknown)=>Number.isSafeInteger(x)&&Number(x)>=0;
const key=(x:unknown)=>['demo_a','demo_b','demo_c'].includes(String(x));
const state=(x:unknown)=>QUEUE_STATES.includes(x as QueueState);
const status=(x:unknown)=>['running','paused','completed'].includes(String(x));
const reasons=['missing_demo_permission','revoked_demo_permission','template_unavailable','crm_reference_changed','simulated_failure'];
export function decodeQueue(value:unknown):QueueSnapshot{
 if(!o(value)||value.tenant_id!==MODULE_LAB_ID||value.mode!=='simulation'||value.real_messages!==0||typeof value.connected!=='boolean'||typeof value.crm_available!=='boolean'||!(value.active_id===null||uuid(value.active_id))||!Array.isArray(value.runs)||value.runs.length>10||!Array.isArray(value.sources)||value.sources.length>20||!value.sources.every((x:unknown)=>o(x)&&uuid(x.id)&&date(x.recorded_at)&&Number.isInteger(x.selected_count)&&x.selected_count>=1&&x.selected_count<=5000)||(!value.crm_available&&(value.sources.length!==0||value.crm_results!==null))||(value.crm_available&&(!o(value.crm_results)||!['runs',...QUEUE_STATES].every(k=>count(value.crm_results[k])))))throw Error('No se confirmó la cola ficticia.');
 for(const r of value.runs){if(!o(r)||!uuid(r.id)||!uuid(r.revision)||!date(r.created_at)||typeof r.template!=='string'||!/^[a-z][a-z0-9_]{1,59}$/.test(r.template)||typeof r.linked_crm!=='boolean'||!status(r.state)||!Array.isArray(r.items)||r.items.length!==3||!r.items.every((i:unknown)=>o(i)&&key(i.key)&&state(i.state)&&(i.reason===null||reasons.includes(i.reason)))||new Set(r.items.map((i:any)=>i.key)).size!==3||!Array.isArray(r.events)||r.events.length>30||!r.events.every((e:unknown)=>o(e)&&uuid(e.id)&&date(e.recorded_at)&&((key(e.test_key)&&state(e.kind))||(e.test_key===null&&['paused','resumed'].includes(e.kind)))))throw Error('Registro de prueba no verificable.');}
 const active=value.runs.filter((r:QueueRun)=>r.state!=='completed');if(active.length>1||(active[0]?.id??null)!==value.active_id||new Set(value.runs.map((r:QueueRun)=>r.id)).size!==value.runs.length)throw Error('Estado de cola no verificable.');
 return value as QueueSnapshot;
}
export async function fetchConversaQueue(tenant:string,userId:string,signal?:AbortSignal,client:typeof supabase=supabase,action?:QueueAction){
 if(tenant!==MODULE_LAB_ID||action&&(!uuid(action.id)||action.kind==='create'&&(!/^[a-z][a-z0-9_]{1,59}$/.test(action.template)||(action.source!==null&&!uuid(action.source)))||action.kind!=='create'&&!uuid(action.revision)))throw Error('Solicitud no autorizada.');
 await authorizeDirectory(client,userId,tenant,signal);signal?.throwIfAborted();
 const args={p_tenant:tenant,p_action:action?.kind??'read',p_run:action?.id??null,p_expected:action&&action.kind!=='create'?action.revision:null,p_template:action?.kind==='create'?action.template:null,p_crm_sim:action?.kind==='create'?action.source:null};
 let q=client.rpc('conversa_7b_queue',args);if(signal)q=q.abortSignal(signal);
 const {data,error}=await q;signal?.throwIfAborted();if(error?.code==='54000')throw Error('Se alcanzó el límite de prueba de la última hora. Esperá a que se libere el cupo.');if(error)throw Error('No se confirmó la operación. Actualizá la cola antes de repetir.');
 const snapshot=decodeQueue(data);if(action&&!snapshot.runs.some(r=>r.id===action.id))throw Error('No se confirmó la cola solicitada. Actualizá antes de repetir.');
 await authorizeDirectory(client,userId,tenant,signal);signal?.throwIfAborted();return snapshot;
}
