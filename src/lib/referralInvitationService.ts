import {supabase} from './supabase';
import {authorizeDirectory} from './customerDirectoryService';
import {isReferralPilot,readReferralInvitation} from './referralInvitation';
type Client=typeof supabase;
export async function getReferralInvitation(tenantId:string,userId:string,action:'read'|'issue',signal?:AbortSignal,client:Client=supabase){
 if(!isReferralPilot(tenantId))throw Error('Referidos aún no está habilitado para este comercio.');
 await authorizeDirectory(client,userId,tenantId,signal);
 signal?.throwIfAborted();
 let req=client.rpc('referral_invitation_pilot',{p_tenant:tenantId,p_action:action});
 if(signal)req=req.abortSignal(signal);
 const {data,error}=await req;
 signal?.throwIfAborted();
 if(error)throw Error('No se pudo verificar la invitación.');
 await authorizeDirectory(client,userId,tenantId,signal);
 signal?.throwIfAborted();
 const invitation=readReferralInvitation(data);
 if(action==='issue'&&!invitation)throw Error('No se confirmó la emisión.');
 return invitation;
}
