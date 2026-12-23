import {requireStoreModule} from './storeModules';
import {supabase} from './supabase';
import {authorizeDirectory} from './customerDirectoryService';
import {isCustomerDirectoryPilot} from './customerDirectory';
import {loadFidelizaPilot} from './fidelizaPilotService';
import {verifyVisitCard,verifyVisitSummary,visitError,type VisitAttempt} from './fidelizaVisits';
type Client=typeof supabase;
async function rpc(tenantId:string,userId:string,action:string,input:Record<string,unknown>,signal?:AbortSignal,client:Client=supabase){
 if(!isCustomerDirectoryPilot(tenantId)){
  await requireStoreModule(client,tenantId,'fideliza',signal);
  await requireStoreModule(client,tenantId,'clientes',signal);
  if(action==='stamp')throw Error('Las referencias ficticias no están disponibles en comercios reales.');
 }
 await authorizeDirectory(client,userId,tenantId,signal);
 signal?.throwIfAborted();
 let q=client.rpc('fideliza_visit_pilot',{p_tenant:tenantId,p_action:action,p_input:input});
 if(signal)q=q.abortSignal(signal);
 const {data,error}=await q;
 signal?.throwIfAborted();
 if(error)throw visitError(error);
 await authorizeDirectory(client,userId,tenantId,signal);
 if(!isCustomerDirectoryPilot(tenantId))await requireStoreModule(client,tenantId,'fideliza',signal);
 signal?.throwIfAborted();
 return data;
}
export async function loadFidelizaVisits(tenantId:string,userId:string,signal?:AbortSignal,client:Client=supabase){
 const [summary,pilot]=await Promise.all([rpc(tenantId,userId,'read',{},signal,client),loadFidelizaPilot(tenantId,userId,signal,client)]);
 return {...pilot,summary:verifyVisitSummary(summary)};
}
export async function readFidelizaVisits(tenantId:string,userId:string,signal?:AbortSignal,client:Client=supabase){
 return verifyVisitSummary(await rpc(tenantId,userId,'read',{},signal,client));
}
function assertToken(token:string){if(!/^[0-9a-f]{64}$/.test(token))throw Error('QR no válido.');}
export async function identifyFidelizaVisit(tenantId:string,userId:string,token:string,signal?:AbortSignal,client:Client=supabase){
 assertToken(token);
 return verifyVisitCard(await rpc(tenantId,userId,'lookup',{token},signal,client));
}
export async function recordFidelizaVisit(tenantId:string,userId:string,token:string,attempt:VisitAttempt,signal?:AbortSignal,client:Client=supabase){
 assertToken(token);
 return verifyVisitCard(await rpc(tenantId,userId,attempt.action,{...attempt,token},signal,client));
}
