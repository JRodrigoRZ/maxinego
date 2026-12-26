import {supabase} from './supabase';
export const WORKSPACE_MODULES=[
 {id:'fideliza',label:'MaxiNego Fideliza',detail:'Tarjetas, sellos y recompensas. Incluye Clientes.'},
 {id:'referidos',label:'MaxiNego Referidos',detail:'Invitaciones y beneficios por comercios referidos.'},
 {id:'crm',label:'MaxiNego CRM y Marketing',detail:'Segmentación y gestión de clientes. Incluye Clientes.'},
 {id:'conversa',label:'MaxiNego Conversa',detail:'Mensajería y campañas; envío real sujeto a autorización.'},
 {id:'connect',label:'MaxiNego Connect',detail:'Integraciones Meta; verificación empresarial pendiente.'},
] as const;
export type WorkspaceModule=typeof WORKSPACE_MODULES[number]['id'];
export type WorkspaceStatus='draft'|'configured'|'suspended';
export type Workspace={id:string;name:string;mode:'modules_only';status:WorkspaceStatus;pilot_only:true;revision:string;created_at:string;has_store:false;operational:false;billable:false;assigned:WorkspaceModule[];clientes_included:boolean};
export type WorkspacePage={total:number;items:Workspace[]};
export type WorkspaceEvent={id:string;action:'create'|'assign'|'revoke'|'configure'|'suspend'|'resume';module:WorkspaceModule|null;at:string};
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const moduleId=(x:unknown):x is WorkspaceModule=>WORKSPACE_MODULES.some(m=>m.id===x);
export function decodeWorkspace(x:unknown):Workspace{
 if(!obj(x)||!uuid(x.id)||!uuid(x.revision)||typeof x.name!=='string'||x.mode!=='modules_only'||!['draft','configured','suspended'].includes(String(x.status))||x.pilot_only!==true||x.has_store!==false||x.operational!==false||x.billable!==false||typeof x.created_at!=='string'||!Array.isArray(x.assigned)||!x.assigned.every(moduleId)||new Set(x.assigned).size!==x.assigned.length||x.clientes_included!==x.assigned.some(m=>m==='fideliza'||m==='crm'))throw Error('Espacio privado no verificado.');
 return x as Workspace;
}
export function decodeWorkspacePage(x:unknown):WorkspacePage{
 if(!obj(x)||typeof x.total!=='number'||!Number.isSafeInteger(x.total)||x.total<0||!Array.isArray(x.items)||x.items.length>20)throw Error('Listado de espacios no verificado.');
 return {total:x.total,items:x.items.map(decodeWorkspace)};
}
async function call(id:string|null,action:string,payload:Record<string,unknown>,signal?:AbortSignal){
 if(id!==null&&!uuid(id))throw Error('Identificador inválido.');
 signal?.throwIfAborted();let q=supabase.rpc('modular_workspace_admin',{p_workspace:id,p_action:action,p_payload:payload});if(signal)q=q.abortSignal(signal);
 const {data,error}=await q;signal?.throwIfAborted();
 if(error)throw Error(error.code==='40001'?'El espacio cambió. Actualizá antes de confirmar.':['42501','22023'].includes(error.code)?error.message:'No se confirmó la operación. Actualizá y revisá el doble factor.');
 return data;
}
export const listWorkspaces=async(page:number,query:string,signal?:AbortSignal)=>decodeWorkspacePage(await call(null,'list',{page,query},signal));
export async function createWorkspace(id:string,name:string,signal?:AbortSignal){const full='Piloto M1B '+name.trim();if(full.length<14||full.length>100||!name.trim())throw Error('Ingresá un nombre de ejemplo de 3 a 89 caracteres.');return decodeWorkspace(await call(id,'create',{name:full,pilot_only:true,confirmation:'M1B-PILOTO-PRIVADO'},signal))}
export async function assignWorkspaceModule(w:Workspace,module:WorkspaceModule,assigned:boolean,signal?:AbortSignal){return decodeWorkspace(await call(w.id,'assign',{module,assigned,revision:w.revision,confirmation:'M1B-SIN-ACTIVACION'},signal))}
export async function changeWorkspaceStatus(w:Workspace,action:'configure'|'suspend'|'resume',signal?:AbortSignal){return decodeWorkspace(await call(w.id,action,{revision:w.revision,confirmation:'M1B-SIN-ACTIVACION'},signal))}
export async function workspaceAudit(id:string,signal?:AbortSignal):Promise<WorkspaceEvent[]>{const x=await call(id,'audit',{},signal);if(!obj(x)||!Array.isArray(x.events)||x.events.length>30||x.events.some(e=>!obj(e)||typeof e.id!=='string'||!['create','assign','revoke','configure','suspend','resume'].includes(String(e.action))||(e.module!==null&&!moduleId(e.module))||typeof e.at!=='string'))throw Error('Auditoría no verificada.');return x.events as WorkspaceEvent[];}
