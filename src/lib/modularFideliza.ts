import {supabase} from './supabase';
export const MODULAR_REWARDS={producto_demo:'Producto de regalo (demo)',descuento_demo:'Descuento (demo)',visita_demo:'Visita de regalo (demo)'} as const;
export type Reward=keyof typeof MODULAR_REWARDS;
export type Program={goal:number;reward:Reward;enabled:boolean;revision:string};
export type Customer={id:string;alias:number};
export type Card={id:string;profile_id:string;goal:number;reward:Reward;revoked:boolean;balance:number};
export type Source={id:string;card_id:string;reference:string;kind:'venta_demo'|'servicio_demo';verified:boolean;cancelled:boolean;used:boolean;reversed:boolean};
export type Movement={id:string;card_id:string;kind:'stamp'|'redeem'|'reverse';delta:number;source_id:string|null;reversed:boolean;at:string};
export type FidelizaState={workspace_id:string;simulation:true;fideliza:boolean;program:Program|null;customers:Customer[];cards:Card[];sources:Source[];movements:Movement[]};
const obj=(x:unknown):x is Record<string,any>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const id=(x:unknown)=>typeof x==='string'&&/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
const num=(x:unknown,min:number,max:number)=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max;
const reward=(x:unknown)=>typeof x==='string'&&Object.hasOwn(MODULAR_REWARDS,x);
const list=(x:unknown,limit:number,check:(v:any)=>boolean)=>Array.isArray(x)&&x.length<=limit&&x.every(v=>obj(v)&&check(v));
export const isModularQr=(x:unknown):x is string=>typeof x==='string'&&/^MXF-M1D:[0-9a-f]{64}$/.test(x);
export function verifyFidelizaState(x:unknown,expected:string):FidelizaState{
 if(!obj(x)||x.workspace_id!==expected||x.simulation!==true||typeof x.fideliza!=='boolean'||x.program!==null&&(!obj(x.program)||!num(x.program.goal,2,10)||!reward(x.program.reward)||typeof x.program.enabled!=='boolean'||!id(x.program.revision))||
 !list(x.customers,200,c=>id(c.id)&&num(c.alias,1,200))||
 !list(x.cards,200,c=>id(c.id)&&id(c.profile_id)&&num(c.goal,2,10)&&reward(c.reward)&&typeof c.revoked==='boolean'&&num(c.balance,0,5000))||
 !list(x.sources,200,s=>id(s.id)&&id(s.card_id)&&/^LAB-M1D-[0-9]{6}$/.test(s.reference)&&['venta_demo','servicio_demo'].includes(s.kind)&&typeof s.verified==='boolean'&&typeof s.cancelled==='boolean'&&typeof s.used==='boolean'&&typeof s.reversed==='boolean')||
 !list(x.movements,200,m=>id(m.id)&&id(m.card_id)&&['stamp','redeem','reverse'].includes(m.kind)&&num(m.delta,-10,10)&&m.delta!==0&&(m.source_id===null||id(m.source_id))&&typeof m.reversed==='boolean'&&typeof m.at==='string'))throw Error('Datos del piloto no verificados.');
 if(!x.fideliza&&(x.program!==null||x.cards.length||x.sources.length||x.movements.length))throw Error('Permisos del piloto inconsistentes.');
 const unique=(a:any[])=>new Set(a.map(v=>v.id)).size===a.length;
 if(![x.customers,x.cards,x.sources,x.movements].every(unique)||x.cards.some((c:any)=>!x.customers.some((p:any)=>p.id===c.profile_id))||[...x.sources,...x.movements].some(v=>!x.cards.some((c:any)=>c.id===v.card_id)))throw Error('Aislamiento de registros no verificado.');
 return x as FidelizaState;
}
const errors:Record<string,string>={M1D_DENIED:'El espacio no tiene acceso vigente.',M1D_PAUSED:'El programa está pausado.',M1D_QR:'QR no válido, revocado o de otro espacio.',M1D_UNVERIFIED:'Verificá primero la operación ficticia.',M1D_DUPLICATE:'Esta operación ya recibió un sello.',M1D_BALANCE:'Saldo insuficiente para realizar el movimiento.',M1D_REVERSE_FIRST:'Primero revertí el sello asociado.',M1D_REVERSE:'El movimiento no puede revertirse otra vez.',M1D_ISSUE:'La tarjeta ya existe o falta el consentimiento simulado.',M1D_STALE:'Actualizá antes de guardar.'};
async function call(adminWorkspace:string|null,action:string,payload:Record<string,unknown>,signal?:AbortSignal){
 let q=supabase.rpc('modular_fideliza_m1d',{p_workspace:adminWorkspace,p_action:action,p_input:action==='read'?{}:{...payload,confirmation:'M1D-DATOS-FICTICIOS'}});if(signal)q=q.abortSignal(signal);
 const {data,error}=await q;signal?.throwIfAborted();if(error)throw Error(errors[error.message]||(error.code==='23505'?'Referencia duplicada o solicitud incompatible.':'No se confirmó la operación del piloto.'));
 return data;
}
export async function readModularFideliza(workspace:string,admin:boolean,signal?:AbortSignal){return verifyFidelizaState(await call(admin?workspace:null,'read',{},signal),workspace)}
export async function mutateModularFideliza(workspace:string,admin:boolean,op:string,payload:Record<string,unknown>,signal?:AbortSignal){
 const x=await call(admin?workspace:null,op,payload,signal);
 if(!obj(x)||x.ok!==true||((op==='issue'||op==='rotate')&&(!isModularQr(x.qr)||!id(x.card_id)))||(op==='lookup'&&!id(x.card_id)))throw Error('No se confirmó la operación.');
 return x as {ok:true;qr?:string;card_id?:string;replayed?:boolean};
}
