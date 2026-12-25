import { supabase } from './supabase';
import {requireStoreModule} from './storeModules';
import { readPages } from './readPages';
import { authorizeDirectory,fetchCustomerDirectory } from './customerDirectoryService';
import { isCustomerDirectoryPilot,type CustomerEntry } from './customerDirectory';
import { attachCustomerProfiles,fidelizaPreparation,profileKeyHash,validateManualContact,validateTags,type ManualCustomerInput,type CustomerProfile,type CustomerTag } from './customerProfiles';

const table='merchant_customer_profiles';
const fields='id,tenant_id,key_hash,manual,name,phone,email,tags,revision,created_at';
async function requireModule(client:typeof supabase,tenantId:string,signal?:AbortSignal) {
  if(!isCustomerDirectoryPilot(tenantId)){
    try {await requireStoreModule(client,tenantId,'clientes',signal)}
    catch {signal?.throwIfAborted();throw new Error('Clientes todavía no está habilitado para este comercio o no se pudo confirmar su acceso.')}
  }
}
export async function fetchCustomerDirectoryWithProfiles(tenantId:string,userId:string,signal?:AbortSignal,client:typeof supabase=supabase,scope:'all'|'orders_only'='all'){
  await requireModule(client,tenantId,signal);
  const entries=await fetchCustomerDirectory(tenantId,userId,signal,client,scope);
  const profiles:CustomerProfile[]=[];
  await readPages<CustomerProfile>(async (from,to)=>{
    let q=client.from(table).select(fields,{count:'exact'}).eq('tenant_id',tenantId).order('id').range(from,to);
    if(signal)q=q.abortSignal(signal);
    const r=await q;
    if((r.count??0)>5000)throw new Error('La cartera necesita paginación avanzada para este volumen.');
    return r as unknown as {data:CustomerProfile[]|null;count:number|null;error:unknown};
  },p=>profiles.push(p));
  await authorizeDirectory(client,userId,tenantId,signal);
  await requireModule(client,tenantId,signal);
  const merged=await attachCustomerProfiles(tenantId,entries,profiles);
  signal?.throwIfAborted();
  return merged;
}
export async function registerManualCustomer(tenantId:string,userId:string,input:ManualCustomerInput,signal?:AbortSignal,client:typeof supabase=supabase){
  await requireModule(client,tenantId,signal);
  const contact=validateManualContact(input);
  // Revalidación antes de registrar: una ficha de historial existente se etiqueta desde su ficha.
  const directory=await fetchCustomerDirectoryWithProfiles(tenantId,userId,signal,client);
  if(directory.some(c=>c.key===contact.key))throw new Error('Ya existe ese contacto. Abrí su ficha en la cartera para agregar etiquetas.');
  const hash=await profileKeyHash(tenantId,contact.key);
  await authorizeDirectory(client,userId,tenantId,signal);
  await requireModule(client,tenantId,signal);
  let q=client.from(table).insert({tenant_id:tenantId,key_hash:hash,manual:true,name:contact.name,phone:contact.phone,email:contact.email,tags:contact.tags}).select(fields);
  if(signal)q=q.abortSignal(signal);
  const {data,error}=await q.single();
  if(error?.code==='23505')throw new Error('Ese contacto ya fue registrado. Actualizá la cartera.');
  if(error||!data||data.tenant_id!==tenantId||data.key_hash!==hash)throw new Error('No se pudo confirmar el registro. Actualizá antes de volver a intentarlo.');
  await authorizeDirectory(client,userId,tenantId,signal);
  await requireModule(client,tenantId,signal);
}
export async function saveCustomerTags(tenantId:string,userId:string,entry:CustomerEntry,tags:CustomerTag[],signal?:AbortSignal,client:typeof supabase=supabase){
  await requireModule(client,tenantId,signal);
  const valid=validateTags(tags),hash=await profileKeyHash(tenantId,entry.key);
  const directory=await fetchCustomerDirectoryWithProfiles(tenantId,userId,signal,client);
  const current=directory.find(c=>c.key===entry.key);
  if(!current||current.profile?.revision!==entry.profile?.revision)throw new Error('La ficha cambió. Actualizá la cartera antes de guardar.');
  await authorizeDirectory(client,userId,tenantId,signal);
  await requireModule(client,tenantId,signal);
  if(current.profile){
    let q=client.from(table).update({tags:valid}).eq('tenant_id',tenantId).eq('id',current.profile.id).eq('revision',current.profile.revision).select(fields);
    if(signal)q=q.abortSignal(signal);
    const {data,error}=await q.maybeSingle();
    if(error||!data||data.tenant_id!==tenantId||!data.revision||data.revision===current.profile.revision)throw new Error('No se confirmó el cambio. Actualizá la ficha antes de intentarlo otra vez.');
  } else if(valid.length){
    let q=client.from(table).insert({tenant_id:tenantId,key_hash:hash,manual:false,name:null,phone:null,email:null,tags:valid}).select(fields);
    if(signal)q=q.abortSignal(signal);
    const {data,error}=await q.single();
    if(error||!data||data.tenant_id!==tenantId||data.key_hash!==hash)throw new Error('No se confirmó el cambio. Actualizá la ficha antes de intentarlo otra vez.');
  }
  await authorizeDirectory(client,userId,tenantId,signal);
  await requireModule(client,tenantId,signal);
}

// Ficha-base para un futuro programa de Fideliza. No registra una membresía;
// conserva las etiquetas y no duplica nombre, teléfono ni correo del historial.
export async function prepareFidelizaProfile(tenantId:string,userId:string,entry:Pick<CustomerEntry,'key'>,signal?:AbortSignal,client:typeof supabase=supabase){
  await requireModule(client,tenantId,signal);
  const directory=await fetchCustomerDirectoryWithProfiles(tenantId,userId,signal,client);
  const current=directory.find(c=>c.key===entry.key);
  if(!current||fidelizaPreparation(current)==='unidentified')throw new Error('No hay una ficha identificable. Revisá los datos del contacto.');
  if(current.profile)return; // idempotente; no modifica etiquetas o revisión
  const hash=await profileKeyHash(tenantId,current.key);
  await authorizeDirectory(client,userId,tenantId,signal);
  await requireModule(client,tenantId,signal);
  signal?.throwIfAborted();
  let q=client.from(table).insert({tenant_id:tenantId,key_hash:hash,manual:false,name:null,phone:null,email:null,tags:[]}).select(fields);
  if(signal)q=q.abortSignal(signal);
  const {data,error}=await q.single();
  if(error?.code==='23505'){
    // Otra sesión pudo preparar o etiquetar la misma ficha. Confirmar en vez
    // de sobrescribir o asumir que cualquier duplicado equivale a éxito.
    const latest=(await fetchCustomerDirectoryWithProfiles(tenantId,userId,signal,client)).find(c=>c.key===current.key);
    if(latest&&fidelizaPreparation(latest)==='prepared'&&latest.profile?.key_hash===hash)return;
  }
  if(error||!data||data.tenant_id!==tenantId||data.key_hash!==hash||data.manual!==false||
     data.name!==null||data.phone!==null||data.email!==null||!data.id||!data.revision||
     !Array.isArray(data.tags)||data.tags.length!==0)
    throw new Error('No se pudo confirmar la ficha base. Actualizá la cartera antes de volver a intentarlo.');
  await authorizeDirectory(client,userId,tenantId,signal);
  await requireModule(client,tenantId,signal);
  signal?.throwIfAborted();
}
