import {supabase} from './supabase';
export const SEGMENTS={new:'Nuevo',frequent:'Frecuente',vip:'VIP',inactive:'Inactivo'} as const;
export const TEMPLATES={
 promo_demo:{label:'Promoción · marketing',body:'Hola, cliente ficticio. Tenemos una promoción de ejemplo.'},
 confirmacion_demo:{label:'Confirmación · utilidad',body:'Tu solicitud de ejemplo fue confirmada.'},
 codigo_demo:{label:'Código · autenticación',body:'Código ficticio de ejemplo: 000000.'},
} as const;
export type Segment=keyof typeof SEGMENTS;
export type Template=keyof typeof TEMPLATES;
export type Recipient={id:string;alias:number;profile_id:string|null;segment:Segment;consent:boolean};
export type Campaign={id:string;origin:'crm'|'conversa';template:Template;audience:'all'|Segment;state:'draft'|'queued'|'paused'|'completed';pending:number;delivered:number;excluded:number};
export type Queue={id:string;campaign_id:string;recipient_id:string;state:'pending'|'delivered_demo'|'read_demo'|'failed_demo'|'excluded'};
export type Inbox={id:string;recipient_id:string;kind:'reply_demo'|'optout_demo';responded:boolean;window_open:boolean};
export type Communications={workspace_id:string;simulation:true;real_sends:0;crm:boolean;conversa:boolean;connect:boolean;ready:boolean;connection:{state:'simulated'|'paused';revision:string}|null;profiles:{id:string;alias:number}[];recipients:Recipient[];campaigns:Campaign[];queue:Queue[];inbox:Inbox[];audit_count:number};
const obj=(x:unknown):x is Record<string,any>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const id=(x:unknown)=>typeof x==='string'&&/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
const n=(x:unknown,max=Number.MAX_SAFE_INTEGER)=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0&&x<=max;
const list=(x:unknown,limit:number,check:(v:any)=>boolean)=>Array.isArray(x)&&x.length<=limit&&x.every(v=>obj(v)&&check(v))&&new Set(x.map(v=>v.id)).size===x.length;
const segment=(x:unknown)=>typeof x==='string'&&Object.hasOwn(SEGMENTS,x);
const template=(x:unknown)=>typeof x==='string'&&Object.hasOwn(TEMPLATES,x);
export function verifyCommunications(x:unknown,wid:string):Communications{
 if(!obj(x)||x.workspace_id!==wid||x.simulation!==true||x.real_sends!==0||[x.crm,x.conversa,x.connect,x.ready].some(v=>typeof v!=='boolean')||
 (x.connection!==null&&(!obj(x.connection)||!['simulated','paused'].includes(x.connection.state)||!id(x.connection.revision)))||
 x.ready!==Boolean(x.conversa&&x.connect&&x.connection?.state==='simulated')||
 !list(x.profiles,200,v=>id(v.id)&&n(v.alias,200)&&v.alias>0)||
 !list(x.recipients,200,v=>id(v.id)&&n(v.alias,200)&&v.alias>0&&(v.profile_id===null||id(v.profile_id))&&segment(v.segment)&&typeof v.consent==='boolean')||
 !list(x.campaigns,100,v=>id(v.id)&&['crm','conversa'].includes(v.origin)&&template(v.template)&&(v.audience==='all'||segment(v.audience))&&['draft','queued','paused','completed'].includes(v.state)&&n(v.pending,200)&&n(v.delivered,200)&&n(v.excluded,200))||
 !list(x.queue,200,v=>id(v.id)&&id(v.campaign_id)&&id(v.recipient_id)&&['pending','delivered_demo','read_demo','failed_demo','excluded'].includes(v.state))||
 !list(x.inbox,100,v=>id(v.id)&&id(v.recipient_id)&&['reply_demo','optout_demo'].includes(v.kind)&&typeof v.responded==='boolean'&&typeof v.window_open==='boolean')||!n(x.audit_count))throw Error('No se pudo comprobar la simulación.');
 if(!x.crm&&(x.profiles.length||x.recipients.some((r:any)=>r.profile_id!==null)||x.campaigns.some((c:any)=>c.origin==='crm'))||!x.conversa&&(x.queue.length||x.inbox.length||x.recipients.some((r:any)=>r.profile_id===null)||x.campaigns.some((c:any)=>c.origin==='conversa'))||!x.connect&&x.connection!==null||x.recipients.some((r:any)=>r.profile_id!==null&&!x.profiles.some((p:any)=>p.id===r.profile_id))||x.queue.some((q:any)=>!x.campaigns.some((c:any)=>c.id===q.campaign_id)||!x.recipients.some((r:any)=>r.id===q.recipient_id))||x.inbox.some((i:any)=>!x.recipients.some((r:any)=>r.id===i.recipient_id)))throw Error('Aislamiento de permisos no verificado.');
 return x as Communications;
}
const errors:Record<string,string>={M1E_DENIED:'No está autorizado en este espacio.',M1E_CONNECT_REQUIRED:'Necesitás Conversa y Connect simulados, con conexión activa.',M1E_STATE:'El estado de la campaña o el consentimiento no permite esta acción.',M1E_EMPTY:'No hay destinatarios ficticios para el segmento.',M1E_WINDOW:'No corresponde responder fuera de la ventana de prueba o sin consentimiento.'};
async function call(wid:string,admin:boolean,op:string,payload:Record<string,unknown>,signal?:AbortSignal){
 let q=supabase.rpc('modular_communications_m1e',{p_workspace:admin?wid:null,p_action:op,p_input:op==='read'?{}:{...payload,confirmation:'M1E-SIMULACION-SIN-ENVIOS'}});if(signal)q=q.abortSignal(signal);
 const {data,error}=await q;signal?.throwIfAborted();if(error)throw Error(errors[error.message]||(error.code==='23505'?'El registro ficticio ya existe.':'No se confirmó la operación simulada.'));return data;
}
export async function readModularCommunications(wid:string,admin:boolean,signal?:AbortSignal){return verifyCommunications(await call(wid,admin,'read',{},signal),wid)}
export async function mutateModularCommunications(wid:string,admin:boolean,op:string,payload:Record<string,unknown>,signal?:AbortSignal){const x=await call(wid,admin,op,payload,signal);if(!obj(x)||x.ok!==true||(!x.replayed&&(x.simulation!==true||x.real_sends!==0)))throw Error('No se confirmó la simulación.');return x}
