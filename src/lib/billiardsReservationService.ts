import {supabase} from './supabase';
import {authorizeDirectory} from './customerDirectoryService';
import {isBilliardsPilot} from './billiardsConfiguration';
import {verifyBillarAgenda,validateCriteria,validateRequest,type BillarCriteria,type BillarRequest,type BillarAction,type BillarReservation} from './billiardsReservations';
async function rpc(tenant:string,user:string,action:string,input:Record<string,unknown>,s:AbortSignal){
 if(!isBilliardsPilot(tenant))throw Error('Billar no habilitado.');
 await authorizeDirectory(supabase,user,tenant,s);s.throwIfAborted();
 const {data,error}=await supabase.rpc('billiards_reservation_pilot',{p_tenant:tenant,p_action:action,p_input:input}).abortSignal(s);
 s.throwIfAborted();if(error)throw Error('No se confirmó la operación. Actualizá antes de repetir.');
 await authorizeDirectory(supabase,user,tenant,s);s.throwIfAborted();return verifyBillarAgenda(data);
}
export const loadBillarAgenda=(t:string,u:string,s:AbortSignal)=>rpc(t,u,'read',{},s);
export const loadBillarSlots=(t:string,u:string,c:BillarCriteria,s:AbortSignal)=>rpc(t,u,'slots',validateCriteria(c),s);
export const createBillarReservation=(t:string,u:string,c:BillarRequest,s:AbortSignal)=>rpc(t,u,'create',validateRequest(c),s);
export const actBillarReservation=(t:string,u:string,action:BillarAction,r:BillarReservation,s:AbortSignal)=>rpc(t,u,action,{id:r.id,revision:r.revision,confirmed:true},s);
