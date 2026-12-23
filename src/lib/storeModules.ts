import {supabase} from './supabase';
export const STORE_MODULE_KEYS=['clientes','fideliza','referidos','billar'] as const;
export type StoreModuleKey=typeof STORE_MODULE_KEYS[number];
export type StoreModules=Record<StoreModuleKey,boolean>;
export const NO_STORE_MODULES:StoreModules={clientes:false,fideliza:false,referidos:false,billar:false};
export const MODULE_LABELS:Record<StoreModuleKey,string>={clientes:'Clientes',fideliza:'Fideliza',referidos:'Referidos',billar:'Billar'};
export const MODULE_LAB_ID='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12';
export function decodeStoreModules(value:unknown):StoreModules{
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('El servidor no confirmó los módulos.');
 const record=value as Record<string,unknown>;
 if(STORE_MODULE_KEYS.some(key=>typeof record[key]!=='boolean')||(record.fideliza===true&&record.clientes!==true))throw Error('Configuración de módulos inválida.');
 return Object.fromEntries(STORE_MODULE_KEYS.map(key=>[key,record[key]])) as StoreModules;
}
export async function fetchStoreModules(tenantId:string,signal?:AbortSignal,client:typeof supabase=supabase):Promise<StoreModules>{
 signal?.throwIfAborted();let request=client.rpc('get_store_modules',{p_tenant:tenantId});
 if(signal)request=request.abortSignal(signal);
 const {data,error}=await request;
 signal?.throwIfAborted();
 if(error)throw Error('No se pudo verificar los módulos de este comercio.');
 return decodeStoreModules(data);
}
export async function requireStoreModule(client:typeof supabase,tenantId:string,key:StoreModuleKey,signal?:AbortSignal){
 const modules=await fetchStoreModules(tenantId,signal,client);
 if(!modules[key])throw Error(MODULE_LABELS[key]+' no está habilitado para este comercio.');
}
export async function setStoreModule(tenantId:string,key:StoreModuleKey,enabled:boolean,signal?:AbortSignal,client:typeof supabase=supabase):Promise<StoreModules>{
 signal?.throwIfAborted();let request=client.rpc('set_store_module',{p_tenant:tenantId,p_module:key,p_enabled:enabled});
 if(signal)request=request.abortSignal(signal);
 const {data,error}=await request;
 signal?.throwIfAborted();
 if(error){const specific=['22023','42501'].includes(error.code);throw Error(specific?error.message:'No se confirmó el cambio. Actualizá antes de repetir.');}
 const modules=decodeStoreModules(data);
 if(modules[key]!==enabled)throw Error('La disponibilidad cambió. Actualizá antes de repetir.');
 return modules;
}
