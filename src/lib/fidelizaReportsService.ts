import {requireStoreModule} from './storeModules';
import {supabase} from './supabase';
import {authorizeDirectory} from './customerDirectoryService';
import {isCustomerDirectoryPilot} from './customerDirectory';
import {loadFidelizaPilot} from './fidelizaPilotService';
import {verifyFidelizaReport,verifyReconciliation,type ReconcileAttempt} from './fidelizaReports';
import {visitError} from './fidelizaVisits';
async function rpc(tenant:string,user:string,action:string,input:Record<string,unknown>,s:AbortSignal){
 if(!isCustomerDirectoryPilot(tenant)){await requireStoreModule(supabase,tenant,'fideliza',s);await requireStoreModule(supabase,tenant,'clientes',s);}
 await authorizeDirectory(supabase,user,tenant,s);s.throwIfAborted();
 const {data,error}=await supabase.rpc('fideliza_report_pilot',{p_tenant:tenant,p_action:action,p_input:input}).abortSignal(s);
 s.throwIfAborted();if(error)throw visitError(error);
 await authorizeDirectory(supabase,user,tenant,s);if(!isCustomerDirectoryPilot(tenant))await requireStoreModule(supabase,tenant,'fideliza',s);s.throwIfAborted();return data;
}
export async function loadFidelizaReport(tenant:string,user:string,s:AbortSignal){
 const [data,pilot]=await Promise.all([rpc(tenant,user,'report',{},s),loadFidelizaPilot(tenant,user,s)]);
 return {report:verifyFidelizaReport(data),customers:pilot.customers};
}
export async function reconcileFideliza(tenant:string,user:string,attempt:ReconcileAttempt,s:AbortSignal){
 return verifyReconciliation(await rpc(tenant,user,'reconcile',attempt,s),attempt);
}
