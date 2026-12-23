import {supabase} from './supabase';
import {requireStoreModule} from './storeModules';
import {authorizeDirectory} from './customerDirectoryService';
import {parseLiveReferral,parseLiveReferralAdmin,validLiveReferralCode,isRefUuid,REFERRAL_LAB} from './referralLive';
type Client=typeof supabase;
export async function getLiveReferral(tenantId:string,userId:string,action:'read'|'issue',signal?:AbortSignal,client:Client=supabase){
 if(tenantId===REFERRAL_LAB||!isRefUuid(tenantId)) throw Error('Comercio comercial no válido.');
 await authorizeDirectory(client,userId,tenantId,signal);
 await requireStoreModule(client,tenantId,'referidos',signal);
 signal?.throwIfAborted();
 let q=client.rpc('referral_live',{p_tenant:tenantId,p_action:action});
 if(signal) q=q.abortSignal(signal);
 const {data,error}=await q;
 signal?.throwIfAborted();
 if(error)throw Error(error.message?.includes('no autorizado')?'Referidos no está habilitado.':'No se pudo confirmar la operación de referidos. Actualizá antes de repetir.');
 const state=parseLiveReferral(data);
 if(action==='issue'&&!state.invitation)throw Error('No se confirmó la emisión.');
 return state;
}
type Operation={action:'read'} | {action:'attribute';referredTenant:string;confirmed:true} | {action:'reconcile';sources:string[];confirmed:true};
export async function manageLiveReferral(code:string,operation:Operation,signal?:AbortSignal,client:Client=supabase){
 if(!validLiveReferralCode(code))throw Error('Código comercial no válido.');
 if(operation.action==='attribute'&&(!isRefUuid(operation.referredTenant)||operation.referredTenant===REFERRAL_LAB))throw Error('ID del comercio real no válido.');
 if(operation.action==='reconcile'&&(operation.sources.length!==3||new Set(operation.sources).size!==3||!operation.sources.every(isRefUuid)))throw Error('Se requieren tres fuentes verificadas.');
 const input=operation.action==='read'?{}:operation.action==='attribute'?{referred_tenant:operation.referredTenant,confirmed:operation.confirmed}:{sources:operation.sources,confirmed:operation.confirmed};
 signal?.throwIfAborted();
 let q=client.rpc('referral_live_admin',{p_code:code,p_action:operation.action,p_input:input});
 if(signal) q=q.abortSignal(signal);
 const {data,error}=await q;
 signal?.throwIfAborted();
 // Supabase may return operational information. Never trust detail/hint or echo
 // unvalidated database text; use only expected domain-level codes and messages.
 if(error){
  if(error.code==='42501')throw Error('Acceso no autorizado o módulo deshabilitado.');
  if(error.code==='23505')throw Error('El alta ya fue atribuida.');
  if(error.code==='40001')throw Error('El grupo cambió. Actualizá antes de repetir.');
  const safeMessages=['Invitación comercial inexistente','Alta nueva, real y activa requerida','No se admite autorreferido','No existe un primer pago real verificado para el alta'];
  if(safeMessages.includes(error.message))throw Error(error.message);
  throw Error('No se confirmó la operación. Actualizá antes de repetirla.');
 }
 const state=parseLiveReferralAdmin(data);
 if(state.code!==code)throw Error('El reporte no corresponde al código consultado.');
 return state;
}
