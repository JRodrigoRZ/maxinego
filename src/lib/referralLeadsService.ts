import {supabase} from './supabase';
import {authorizeDirectory} from './customerDirectoryService';
import {isReferralPilot} from './referralInvitation';
import {verifyReferralLeads,parseReferralDraft,type ReferralLead,type RejectionReason} from './referralLeads';
type Client=typeof supabase;
async function rpc(tenantId:string,userId:string,action:string,input:Record<string,unknown>,signal:AbortSignal,client:Client=supabase){
 if(!isReferralPilot(tenantId))throw Error('Referidos aún no está habilitado para este comercio.');
 await authorizeDirectory(client,userId,tenantId,signal);
 signal.throwIfAborted();
 const {data,error}=await client.rpc('referral_lead_pilot',{p_tenant:tenantId,p_action:action,p_input:input}).abortSignal(signal);
 signal.throwIfAborted();
 if(error)throw Error('No se confirmó la operación. Actualizá el seguimiento y comprobá la referencia.');
 await authorizeDirectory(client,userId,tenantId,signal);
 signal.throwIfAborted();
 return verifyReferralLeads(data);
}
export const loadReferralLeads=(tenant:string,user:string,s:AbortSignal)=>rpc(tenant,user,'read',{},s);
export function registerReferralLead(tenant:string,user:string,reference:string,confirmed:boolean,s:AbortSignal){
 if(!confirmed)throw Error('Confirmá la solicitud ficticia.');
 return rpc(tenant,user,'register',{...parseReferralDraft(reference),confirmed},s);
}
export function reviewReferralLead(tenant:string,user:string,lead:ReferralLead,decision:'validate'|'reject',paid:boolean,active:boolean,reason:RejectionReason,confirmed:boolean,s:AbortSignal){
 if(!confirmed||lead.status!=='pending'||(decision==='validate'&&(!paid||!active)))throw Error('Confirmá las condiciones de revisión.');
 return rpc(tenant,user,decision,{fixture_key:lead.fixture_key,revision:lead.revision,paid_simulated:paid,activated_simulated:active,reason,confirmed},s);
}
