import {supabase} from './supabase';
import {authorizeDirectory} from './customerDirectoryService';
import {isBilliardsPilot,verifyBilliardsState,validateWeek,validateTable,type BilliardsDay,type BilliardsTableInput} from './billiardsConfiguration';
type Client=typeof supabase;
async function rpc(tenant:string,user:string,action:string,input:Record<string,unknown>,s:AbortSignal,client:Client=supabase){
 if(!isBilliardsPilot(tenant))throw Error('Billar aún no está habilitado para este comercio.');
 await authorizeDirectory(client,user,tenant,s);s.throwIfAborted();
 const {data,error}=await client.rpc('billiards_configuration_pilot',{p_tenant:tenant,p_action:action,p_input:input}).abortSignal(s);
 s.throwIfAborted();
 if(error)throw Error('No se confirmó el guardado. Actualizá la configuración antes de repetir.');
 await authorizeDirectory(client,user,tenant,s);s.throwIfAborted();
 const state=verifyBilliardsState(data);
 if(action!=='read'&&!state.config)throw Error('No se confirmó el guardado.');
 return state;
}
export const loadBilliards=(t:string,u:string,s:AbortSignal)=>rpc(t,u,'read',{},s);
export const initBilliards=(t:string,u:string,confirmed:boolean,s:AbortSignal)=>{
 if(!confirmed)throw Error('Confirmá la inicialización de prueba.');
 return rpc(t,u,'init',{confirmed},s);
};
export const saveBilliardsSchedule=(t:string,u:string,revision:string,schedule:BilliardsDay[],s:AbortSignal)=>rpc(t,u,'save_schedule',{revision,schedule:validateWeek(schedule)},s);
export const addBilliardsTable=(t:string,u:string,revision:string,input:BilliardsTableInput,s:AbortSignal)=>rpc(t,u,'add_table',{revision,...validateTable(input)},s);
export const updateBilliardsTable=(t:string,u:string,revision:string,id:string,input:BilliardsTableInput,s:AbortSignal)=>rpc(t,u,'update_table',{revision,id,...validateTable(input)},s);
