import {supabase} from './supabase';
import {authorizeDirectory} from './customerDirectoryService';
import {isReferralPilot} from './referralInvitation';
import {verifyReferralCredits,validateCreditGroup} from './referralCredits';
type Client=typeof supabase;
async function rpc(tenant:string,user:string,action:string,input:Record<string,unknown>,s:AbortSignal,client:Client=supabase){
 if(!isReferralPilot(tenant))throw Error('Referidos aún no está habilitado para este comercio.');
 await authorizeDirectory(client,user,tenant,s);s.throwIfAborted();
 const {data,error}=await client.rpc('referral_credit_pilot',{p_tenant:tenant,p_action:action,p_input:input}).abortSignal(s);
 s.throwIfAborted();
 if(error)throw Error('No se confirmó la operación. Actualizá el historial de créditos antes de repetir.');
 await authorizeDirectory(client,user,tenant,s);s.throwIfAborted();
 return verifyReferralCredits(data);
}
export const loadReferralCredits=(t:string,u:string,s:AbortSignal)=>rpc(t,u,'read',{},s);
export function issueReferralCredit(t:string,u:string,group:string[],confirmed:boolean,s:AbortSignal){
 if(!confirmed)throw Error('Confirmá la emisión simulada.');
 return rpc(t,u,'issue',{sources:validateCreditGroup(group),confirmed},s);
}
export function applyReferralCredit(t:string,u:string,id:string,confirmed:boolean,s:AbortSignal){
 if(!confirmed)throw Error('Confirmá la aplicación simulada.');
 return rpc(t,u,'apply',{credit_id:id,confirmed},s);
}
