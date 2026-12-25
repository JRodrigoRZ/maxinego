import { supabase } from './supabase';
import {requireStoreModule} from './storeModules';
import { readPages } from './readPages';
import { buildCustomerDirectory, membershipAllowsDirectory, isCustomerDirectoryPilot, type CustomerOperation } from './customerDirectory';

const MAX_OPERATIONS_PER_TYPE = 5000;
type Common = {id:string; tenant_id:string; customer_id:string|null; customer_name:string|null;
 customer_phone:string|null; customer_email:string|null; status:string; created_at:string};
type OrderRow = Common & {total:number|string;reference:string|null};
type AppointmentRow = Common & {date:string;start_time:string};
const common = 'id,tenant_id,customer_id,customer_name,customer_phone,customer_email,status,created_at';

// La autorización local solo habilita la UI. Las consultas usan la sesión real y
// las políticas RLS de orders/appointments ya instaladas. Nunca se usa service_role.
export async function authorizeDirectory(client:typeof supabase, userId:string, tenantId:string, signal?:AbortSignal) {
  signal?.throwIfAborted();
  const {data:auth,error:authError} = await client.auth.getUser();
  if (authError || auth.user?.id !== userId) throw new Error('Verificá tu sesión.');
  let query=client.from('store_users').select('user_id,tenant_id,role,is_active').eq('user_id',userId).eq('is_active',true);
  if(signal) query=query.abortSignal(signal);
  const {data,error}=await query;
  signal?.throwIfAborted();
  if(error || !Array.isArray(data) || !membershipAllowsDirectory(data,userId,tenantId)) throw new Error('No tenés acceso administrativo a esta cartera.');
}
export async function fetchCustomerDirectory(tenantId:string,userId:string,signal?:AbortSignal,client:typeof supabase=supabase,scope:'all'|'orders_only'='all') {
  if (!isCustomerDirectoryPilot(tenantId)) await requireStoreModule(client,tenantId,'clientes',signal);
  await authorizeDirectory(client,userId,tenantId,signal);
  const rows:CustomerOperation[]=[];
  await readPages<OrderRow>(async (from,to)=>{
    signal?.throwIfAborted();
    let query=client.from('orders').select(common+',total,reference:checkout_details->>orderNumber',{count:'exact'})
      .eq('tenant_id',tenantId).order('created_at',{ascending:false}).order('id').range(from,to);
    if(signal)query=query.abortSignal(signal);
    const result=await query;
    if((result.count??0)>MAX_OPERATIONS_PER_TYPE)throw new Error('La cartera necesita paginación avanzada para este volumen.');
    return result as unknown as {data:OrderRow[]|null;count:number|null;error:unknown};
  },row=>{
    if(typeof row.total!=='number' && (typeof row.total!=='string'||!row.total.trim()))throw new Error('Importe no válido.');
    rows.push({...row,kind:'order',total:Number(row.total)});
  });
  if(scope==='all') await readPages<AppointmentRow>(async (from,to)=>{
    signal?.throwIfAborted();
    let query=client.from('appointments').select(common+',date,start_time',{count:'exact'})
      .eq('tenant_id',tenantId).order('created_at',{ascending:false}).order('id').range(from,to);
    if(signal)query=query.abortSignal(signal);
    const result=await query;
    if((result.count??0)>MAX_OPERATIONS_PER_TYPE)throw new Error('La cartera necesita paginación avanzada para este volumen.');
    return result as unknown as {data:AppointmentRow[]|null;count:number|null;error:unknown};
  },row=>rows.push({...row,kind:'appointment'}));
  await authorizeDirectory(client,userId,tenantId,signal);
  signal?.throwIfAborted();
  if (!isCustomerDirectoryPilot(tenantId)) await requireStoreModule(client,tenantId,'clientes',signal);
  // Sin copia persistente o caché local de datos personales.
  return buildCustomerDirectory(tenantId,rows);
}
