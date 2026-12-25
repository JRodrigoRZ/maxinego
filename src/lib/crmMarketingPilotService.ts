import {requireCrmPilot} from './crmPilotControl';
import { supabase } from './supabase';
import { authorizeDirectory } from './customerDirectoryService';
import { fetchCustomerDirectoryWithProfiles } from './customerProfilesService';
import {isCustomerDirectoryPilot} from './customerDirectory';
import {requireStoreModule} from './storeModules';
import {readPages} from './readPages';
import {buildCrmAudience,type CrmConsentEvent,type CrmDecision} from './crmMarketingPilot';
const table='crm_marketing_consent_pilot';
const fields='id,position,tenant_id,profile_id,contact_hash,channel,purpose,evidence,decision,recorded_at';
async function authorize(tenant:string,user:string,signal?:AbortSignal,client:typeof supabase=supabase){
 if(!isCustomerDirectoryPilot(tenant))throw Error('CRM disponible solo en el Laboratorio.');
 await authorizeDirectory(client,user,tenant,signal);
 await requireStoreModule(client,tenant,'clientes',signal);await requireCrmPilot(client,tenant,signal);
}
export async function fetchCrmAudience(tenant:string,user:string,signal?:AbortSignal,client:typeof supabase=supabase){
 await authorize(tenant,user,signal,client);
 const entries=await fetchCustomerDirectoryWithProfiles(tenant,user,signal,client,'orders_only');
 const events:CrmConsentEvent[]=[];
 await readPages<CrmConsentEvent>(async(from,to)=>{
  let q=client.from(table).select(fields,{count:'exact'}).eq('tenant_id',tenant).order('position',{ascending:false}).range(from,to);
  if(signal)q=q.abortSignal(signal);
  const r=await q;if((r.count??0)>5000)throw Error('El historial de consentimiento requiere paginación avanzada.');
  return r as unknown as {data:CrmConsentEvent[]|null;count:number|null;error:unknown};
 },e=>events.push(e));
 await authorize(tenant,user,signal,client);
 const rows=await buildCrmAudience(tenant,entries,events);
 signal?.throwIfAborted();return rows;
}
export async function recordCrmSimulation(tenant:string,user:string,profileId:string,contactHash:string,decision:CrmDecision,expectedPosition:number|null,signal?:AbortSignal,client:typeof supabase=supabase){
 if(decision!=='granted'&&decision!=='revoked')throw Error('Decisión inválida.');
 const rows=await fetchCrmAudience(tenant,user,signal,client);
 const row=rows.find(r=>r.entry.profile?.id===profileId);
 if(!row||row.contactHash!==contactHash||['no_profile','invalid_phone','shared_phone'].includes(row.state)|| (row.latest?.position??null)!==expectedPosition)throw Error('La ficha o permiso cambió. Actualizá antes de continuar.');
 if((decision==='granted'&&row.state==='simulated_granted')||(decision==='revoked'&&row.state==='simulated_revoked'))return;
 await authorize(tenant,user,signal,client);signal?.throwIfAborted();
 let request=client.from(table).insert({tenant_id:tenant,profile_id:profileId,contact_hash:contactHash,decision,prior_position:expectedPosition}).select(fields);
 if(signal)request=request.abortSignal(signal);
 const {data,error}=await request.single();
 if(error||!data||data.tenant_id!==tenant||data.profile_id!==profileId||data.contact_hash!==contactHash||data.decision!==decision||data.evidence!=='pilot_simulation_v1')throw Error('No se confirmó la simulación. Actualizá antes de repetir.');
 await authorize(tenant,user,signal,client);
}
