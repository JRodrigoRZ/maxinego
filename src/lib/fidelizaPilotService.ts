import {requireStoreModule} from './storeModules';
import {supabase} from './supabase';
import {authorizeDirectory} from './customerDirectoryService';
import {isCustomerDirectoryPilot} from './customerDirectory';
import {fetchCustomerDirectoryWithProfiles} from './customerProfilesService';
import {canIssueFor,validateProgram,verifyIssuedCard,verifyPilotState,type ProgramInput,type FidelizaProgram,type FidelizaCard} from './fidelizaPilot';
type Client=typeof supabase;
async function requireFideliza(client:Client,tenantId:string,signal?:AbortSignal){
  if(!isCustomerDirectoryPilot(tenantId)){
    await requireStoreModule(client,tenantId,'fideliza',signal);
    await requireStoreModule(client,tenantId,'clientes',signal);
  }
}
async function rpc(tenantId:string,userId:string,action:string,input:Record<string,unknown>,signal?:AbortSignal,client:Client=supabase){
  await requireFideliza(client,tenantId,signal);
  await authorizeDirectory(client,userId,tenantId,signal);
  signal?.throwIfAborted();
  let req=client.rpc('fideliza_pilot',{p_tenant:tenantId,p_action:action,p_input:input});
  if(signal)req=req.abortSignal(signal);
  const {data,error}=await req;
  signal?.throwIfAborted();
  if(error)throw Error('No se confirmó la operación. Actualizá Fideliza y revisá el estado antes de repetirla.');
  await authorizeDirectory(client,userId,tenantId,signal);
  await requireFideliza(client,tenantId,signal);
  signal?.throwIfAborted();
  return data;
}
export async function loadFidelizaPilot(tenantId:string,userId:string,signal?:AbortSignal,client:Client=supabase){
  await requireFideliza(client,tenantId,signal);
  const [data,customers]=await Promise.all([
    rpc(tenantId,userId,'read',{},signal,client),
    fetchCustomerDirectoryWithProfiles(tenantId,userId,signal,client),
  ]);
  signal?.throwIfAborted();
  return {...verifyPilotState(data),customers};
}
export async function configureFidelizaPilot(tenantId:string,userId:string,program:ProgramInput,revision:string|null,signal?:AbortSignal,client:Client=supabase){
  const payload=validateProgram(program);
  const data=await rpc(tenantId,userId,'configure',{...payload,revision},signal,client);
  if(data?.ok!==true)throw Error('No se confirmó la configuración.');
}
async function currentProfile(tenantId:string,userId:string,profileId:string,signal?:AbortSignal,client:Client=supabase){
  await requireFideliza(client,tenantId,signal);
  const customers=await fetchCustomerDirectoryWithProfiles(tenantId,userId,signal,client);
  if(!canIssueFor(customers.find(c=>c.profile?.id===profileId)))throw Error('La ficha no está disponible. Revisala desde Clientes.');
}
export async function issueFidelizaCard(tenantId:string,userId:string,profileId:string,program:FidelizaProgram,consent:boolean,identityChecked:boolean,signal?:AbortSignal,client:Client=supabase){
  if(!program.enabled||!consent||!identityChecked)throw Error('Confirmá ambas condiciones y habilitá el programa.');
  await currentProfile(tenantId,userId,profileId,signal,client);
  return verifyIssuedCard(await rpc(tenantId,userId,'issue',{profile_id:profileId,revision:program.revision,consent,identity_checked:identityChecked},signal,client));
}
export async function rotateFidelizaCard(tenantId:string,userId:string,card:FidelizaCard,identityChecked:boolean,signal?:AbortSignal,client:Client=supabase){
  if(card.revoked_at||!identityChecked)throw Error('Verificá presencialmente al titular.');
  await currentProfile(tenantId,userId,card.profile_id,signal,client);
  const data=verifyIssuedCard(await rpc(tenantId,userId,'rotate',{id:card.id,revision:card.revision,identity_checked:identityChecked},signal,client));
  if(data.id!==card.id||data.revision===card.revision)throw Error('No se confirmó la reemisión.');
  return data;
}
export async function revokeFidelizaCard(tenantId:string,userId:string,card:FidelizaCard,signal?:AbortSignal,client:Client=supabase){
  const data=await rpc(tenantId,userId,'revoke',{id:card.id,revision:card.revision},signal,client);
  if(data?.ok!==true)throw Error('No se confirmó la revocación.');
}
