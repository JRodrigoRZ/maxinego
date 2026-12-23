import {supabase} from './supabase';
import {authorizeDirectory} from './customerDirectoryService';
import {isBilliardsPilot} from './billiardsConfiguration';
import {verifyRoom,type RoomAction} from './billiardsSessions';
export async function billarSession(t:string,u:string,action:RoomAction,input:Record<string,unknown>,s:AbortSignal){
 if(!isBilliardsPilot(t))throw Error('Billar no habilitado.');
 await authorizeDirectory(supabase,u,t,s);s.throwIfAborted();
 const {data,error}=await supabase.rpc('billiards_session_pilot',{p_tenant:t,p_action:action,p_input:input}).abortSignal(s);
 s.throwIfAborted();if(error)throw Error('No se confirmó la operación. Actualizá la sala antes de repetir.');
 await authorizeDirectory(supabase,u,t,s);s.throwIfAborted();return verifyRoom(data);
}
