import {requireCrmPilot} from './crmPilotControl';
import {supabase} from './supabase';
import {authorizeDirectory} from './customerDirectoryService';
import {fetchCrmAudience} from './crmMarketingPilotService';
import {isCustomerDirectoryPilot} from './customerDirectory';
import {requireStoreModule} from './storeModules';
import {readPages} from './readPages';
import {campaignAudience,cleanCrmDraft,type CrmDraft,type CrmDraftInput,type CrmSimulation} from './crmCampaignsPilot';
const drafts='crm_campaign_drafts_pilot', simulations='crm_campaign_simulations_pilot';
const draftFields='id,tenant_id,name,template,segment,channel,evidence,revision,created_at,updated_at';
const simFields='id,tenant_id,campaign_id,campaign_revision,selected_count,real_messages,evidence,recorded_at';
async function authorize(tenant:string,user:string,signal?:AbortSignal,client:typeof supabase=supabase){
 if(!isCustomerDirectoryPilot(tenant))throw Error('CRM disponible solo en Laboratorio.');
 await authorizeDirectory(client,user,tenant,signal);await requireStoreModule(client,tenant,'clientes',signal);await requireCrmPilot(client,tenant,signal);signal?.throwIfAborted();
}
export async function fetchCrmCampaigns(tenant:string,user:string,signal?:AbortSignal,client:typeof supabase=supabase){
 await authorize(tenant,user,signal,client);
 const list:CrmDraft[]=[],history:CrmSimulation[]=[];
 async function read<T extends {id:string}>(table:string,fields:string,order:string,out:T[]){
  await readPages<T>(async(from,to)=>{let q=client.from(table).select(fields,{count:'exact'}).eq('tenant_id',tenant).order(order,{ascending:false}).order('id').range(from,to);if(signal)q=q.abortSignal(signal);const r=await q;if((r.count??0)>5000)throw Error('Se necesita paginación avanzada.');return r as unknown as {data:T[]|null;count:number|null;error:unknown}},r=>out.push(r));
 }
 await Promise.all([read(drafts,draftFields,'updated_at',list),read(simulations,simFields,'recorded_at',history)]);
 await authorize(tenant,user,signal,client);
 if(list.some(x=>x.tenant_id!==tenant||x.channel!=='whatsapp'||x.evidence!=='pilot_simulation_v1')||history.some(x=>x.tenant_id!==tenant||x.evidence!=='pilot_simulation_v1'||x.real_messages!==0||!Number.isSafeInteger(x.selected_count)||x.selected_count<1))throw Error('Campañas no verificables.');
 list.forEach(cleanCrmDraft);return {drafts:list,history};
}
export async function saveCrmDraft(tenant:string,user:string,input:CrmDraftInput,current?:Pick<CrmDraft,'id'|'revision'>,signal?:AbortSignal,client:typeof supabase=supabase){
 await authorize(tenant,user,signal,client);const clean=cleanCrmDraft(input);
 let q=current?client.from(drafts).update(clean).eq('tenant_id',tenant).eq('id',current.id).eq('revision',current.revision).select(draftFields):client.from(drafts).insert({...clean,tenant_id:tenant}).select(draftFields);
 if(signal)q=q.abortSignal(signal);const {data,error}=await q.maybeSingle();
 if(error||!data||data.tenant_id!==tenant||data.channel!=='whatsapp'||data.evidence!=='pilot_simulation_v1'||current&&data.revision===current.revision)throw Error('No se confirmó el guardado. Actualizá antes de repetir.');
 await authorize(tenant,user,signal,client);return data as CrmDraft;
}
export async function simulateCrmCampaign(tenant:string,user:string,draft:CrmDraft,expectedPositions:readonly number[],requestId:string,signal?:AbortSignal,client:typeof supabase=supabase){
 await authorize(tenant,user,signal,client);
 if(draft.tenant_id!==tenant||draft.evidence!=='pilot_simulation_v1')throw Error('Borrador no válido.');
 // Volver a leer la cartera completa: nunca usar una audiencia cacheada para simular.
 const rows=await fetchCrmAudience(tenant,user,signal,client);
 const a=campaignAudience(rows,draft.segment);
 if(!a.positions.length||JSON.stringify(a.positions)!==JSON.stringify(expectedPositions))throw Error('La audiencia cambió. Actualizá antes de simular.');
 let q=client.rpc('crm_campaign_simulate_pilot',{p_tenant:tenant,p_campaign:draft.id,p_revision:draft.revision,p_positions:a.positions,p_request:requestId});
 if(signal)q=q.abortSignal(signal);const {data,error}=await q;
 if(error||!data||data.id!==requestId||data.selected_count!==a.positions.length||data.real_messages!==0||data.evidence!=='pilot_simulation_v1')throw Error('No se confirmó la simulación. Actualizá la audiencia y el historial antes de repetir.');
 await authorize(tenant,user,signal,client);return {count:a.positions.length,excluded:a.excluded};
}
