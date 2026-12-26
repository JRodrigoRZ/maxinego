import {supabase} from './supabase';
import {MODULE_LAB_ID} from './storeModules';
import {authorizeDirectory} from './customerDirectoryService';
export type TestContact='demo_a'|'demo_b'|'demo_c';
export type InboxKind='incoming'|'reply'|'optout'|'optin';
export type InboxMessage={id:string;kind:InboxKind;body:string;recorded_at:string};
export type InboxThread={key:TestContact;permission:'granted_demo'|'absent_demo'|'revoked_demo';last_incoming:string|null;expires_at:string|null;window_open:boolean;message_count:number;messages:InboxMessage[]};
export type InboxSnapshot={tenant_id:string;mode:'simulation';connected:boolean;real_messages:0;server_now:string;last_request:string|null;threads:InboxThread[]};
export type InboxAction={kind:InboxKind;id:string;key:TestContact;body?:string};
const o=(x:unknown):x is Record<string,any>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
const date=(x:unknown):x is string=>typeof x==='string'&&Number.isFinite(Date.parse(x));
const key=(x:unknown):x is TestContact=>['demo_a','demo_b','demo_c'].includes(String(x));
const kind=(x:unknown):x is InboxKind=>['incoming','reply','optout','optin'].includes(String(x));
export function decodeInbox(x:unknown):InboxSnapshot{
 if(!o(x)||x.tenant_id!==MODULE_LAB_ID||x.mode!=='simulation'||x.real_messages!==0||typeof x.connected!=='boolean'||!date(x.server_now)||!(x.last_request===null||uuid(x.last_request))||!Array.isArray(x.threads)||x.threads.length!==3)throw Error('No se confirmó la bandeja ficticia.');
 for(const t of x.threads){if(!o(t)||!key(t.key)||!['granted_demo','absent_demo','revoked_demo'].includes(t.permission)||!(t.last_incoming===null||date(t.last_incoming))||!(t.expires_at===null||date(t.expires_at))||typeof t.window_open!=='boolean'||!Number.isSafeInteger(t.message_count)||t.message_count<0||!Array.isArray(t.messages)||t.messages.length>20||t.messages.length!==Math.min(t.message_count,20)||!t.messages.every((m:unknown)=>o(m)&&uuid(m.id)&&kind(m.kind)&&typeof m.body==='string'&&m.body.trim().length>0&&m.body.length<=500&&date(m.recorded_at))||new Set(t.messages.map((m:InboxMessage)=>m.id)).size!==t.messages.length)throw Error('Conversación ficticia no verificable.');
  const now=Date.parse(x.server_now),last=t.last_incoming?Date.parse(t.last_incoming):null,expiry=t.expires_at?Date.parse(t.expires_at):null;
  if(last===null?expiry!==null||t.window_open:expiry!==last+86400000||t.window_open!==(last<=now&&expiry>now))throw Error('Ventana de atención inconsistente.');
 }
 if(new Set(x.threads.map((t:InboxThread)=>t.key)).size!==3)throw Error('Destinatarios duplicados.');
 return x as InboxSnapshot;
}
export function inboxWindowRemaining(thread:InboxThread,serverNow:string,elapsedMs:number){return thread.window_open&&thread.expires_at?Math.max(0,Date.parse(thread.expires_at)-Date.parse(serverNow)-Math.max(0,elapsedMs)):0;}
export async function fetchConversaInbox(tenant:string,userId:string,signal?:AbortSignal,client:typeof supabase=supabase,action?:InboxAction){
 if(tenant!==MODULE_LAB_ID||action&&(!uuid(action.id)||!key(action.key)||!kind(action.kind)||(action.kind==='reply'?typeof action.body!=='string'||!action.body.trim()||action.body.trim().length>500:action.body!==undefined)))throw Error('Solicitud no autorizada.');
 await authorizeDirectory(client,userId,tenant,signal);signal?.throwIfAborted();
 let q=client.rpc('conversa_7c_inbox',{p_tenant:tenant,p_action:action?.kind??'read',p_request:action?.id??null,p_test_key:action?.key??null,p_body:action?.kind==='reply'?action.body!.trim():null});if(signal)q=q.abortSignal(signal);
 const {data,error}=await q;signal?.throwIfAborted();if(error?.code==='54000')throw Error('Se alcanzó el límite de prueba de la última hora. Esperá a que se libere el cupo.');if(error)throw Error('No se confirmó la operación. Actualizá la bandeja antes de repetir.');
 const snap=decodeInbox(data);if(action&&snap.last_request!==action.id)throw Error('No se confirmó el evento.');
 await authorizeDirectory(client,userId,tenant,signal);signal?.throwIfAborted();return snap;
}
