import {supabase} from './supabase';

export type InventoryItem={id:string;name:string;status:string;manual_available:boolean;tracked:boolean;sku:string|null;available:number|null;low_threshold:number|null;revision:string|null};
export type InventoryPage={enabled:true;total:number;items:InventoryItem[]};
export type InventoryMovement={kind:string;delta:number;available_after:number;reason:string;created_at:string};
export type InventoryOperation='init'|'adjust'|'disable';
export type InventoryDraft={units:string;delta:string;sku:string;threshold:string;reason:string};
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(x);
const int=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0&&x<=1000000000;
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export function decodeInventoryPage(value:unknown):InventoryPage{
 if(!obj(value)||value.enabled!==true||!int(value.total)||!Array.isArray(value.items)||value.items.length>20)throw Error('No se confirmó la página de inventario.');
 const items=value.items.map(v=>{
  if(!obj(v)||!uuid(v.id)||typeof v.name!=='string'||typeof v.status!=='string'||typeof v.tracked!=='boolean'||typeof v.manual_available!=='boolean'||(v.sku!==null&&typeof v.sku!=='string')|| (v.revision!==null&&!uuid(v.revision)) || (v.available!==null&&!int(v.available)) || (v.low_threshold!==null&&!int(v.low_threshold)) || (v.tracked&&(!uuid(v.revision)||!int(v.available)||!int(v.low_threshold))))throw Error('Existencias sin verificar.');
  return v as InventoryItem;
 });
 return {enabled:true,total:value.total,items};
}
export function inventoryCommand(item:InventoryItem,operation:InventoryOperation,draft:InventoryDraft,operationId:string){
 if(!uuid(item.id)||!uuid(operationId)||typeof draft.reason!=='string'||draft.reason.trim().length<1||draft.reason.trim().length>120)throw Error('Ingresá un motivo de hasta 120 caracteres.');
 if((operation==='init'&&item.tracked)||(operation!=='init'&&!item.tracked))throw Error('Verificá el estado del producto.');
 const base={product_id:item.id,revision:item.revision,operation_id:operationId,reason:draft.reason.trim()};
 if(operation==='disable')return base;
 const threshold=Number(draft.threshold), amount=Number(operation==='init'?draft.units:draft.delta),sku=draft.sku.trim();
 if(!draft.threshold.trim()||!int(threshold)||!draft[operation==='init'?'units':'delta'].trim()||!Number.isSafeInteger(amount)||Math.abs(amount)>1000000000||sku.length>100)throw Error('Cantidad, SKU o mínimo inválidos.');
 const next=operation==='init'?amount:(item.available??0)+amount;
 if(!int(next))throw Error('Existencias insuficientes o cantidad inválida.');
 return {...base,sku,low_threshold:threshold,...(operation==='init'?{units:amount}:{delta:amount})};
}
export function inventoryLabel(item:InventoryItem){return !item.tracked?'Sin seguimiento':item.available===0?'Sin existencias':(item.available??0)<=(item.low_threshold??0)?'Stock bajo':'Disponible';}
async function invoke(tenant:string,action:string,payload:Record<string,unknown>={},signal?:AbortSignal,client:typeof supabase=supabase){
 if(!uuid(tenant))throw Error('Comercio no válido.');
 signal?.throwIfAborted();let q=client.rpc('general_inventory',{p_tenant:tenant,p_action:action,p_payload:payload});if(signal)q=q.abortSignal(signal);
 const {data,error}=await q;signal?.throwIfAborted();
 if(error)throw Error(['22023','42501','40001','23505'].includes(error.code)?error.message:'No se pudo confirmar el inventario. Actualizá antes de repetir.');
 return data;
}
export async function inventoryAvailability(tenant:string,signal?:AbortSignal){const v=await invoke(tenant,'status',{},signal);if(!obj(v)||typeof v.enabled!=='boolean')throw Error('Inventario sin verificar.');return v.enabled;}
export async function inventoryControl(tenant:string,enabled:boolean,signal?:AbortSignal){const v=await invoke(tenant,'control',{enabled},signal);if(!obj(v)||v.enabled!==enabled)throw Error('Cambio sin verificar.');return enabled;}
export async function inventoryPage(tenant:string,page:number,query:string,signal?:AbortSignal){return decodeInventoryPage(await invoke(tenant,'list',{page,query},signal));}
export async function inventoryHistory(tenant:string,id:string,signal?:AbortSignal){const v=await invoke(tenant,'history',{product_id:id},signal);if(!obj(v)||!Array.isArray(v.events)||v.events.length>30||v.events.some(e=>!obj(e)||typeof e.kind!=='string'||!Number.isSafeInteger(e.delta)||!int(e.available_after)||typeof e.reason!=='string'||typeof e.created_at!=='string'))throw Error('Historial sin verificar.');return v.events as InventoryMovement[];}
export async function inventoryMove(tenant:string,op:InventoryOperation,command:Record<string,unknown>,signal?:AbortSignal){const v=await invoke(tenant,op,command,signal);if(!obj(v)||v.ok!==true)throw Error('Movimiento sin verificar.');}
export function decodeSoldOut(input:unknown):string[]{
 if(!Array.isArray(input)||input.some(x=>!uuid(x)))throw Error('No se pudo verificar disponibilidad.');
 return [...new Set(input as string[])];
}
export async function fetchPublicSoldOut(tenantId:string,signal?:AbortSignal){
 let q=supabase.rpc('general_inventory_sold_out',{p_tenant:tenantId});if(signal)q=q.abortSignal(signal);
 const {data,error}=await q;signal?.throwIfAborted();if(error)throw Error('Disponibilidad sin verificar.');return decodeSoldOut(data);
}
