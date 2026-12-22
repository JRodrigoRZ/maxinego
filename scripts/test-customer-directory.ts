import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCustomerDirectory,matchesCustomer,membershipAllowsDirectory,isCustomerDirectoryPilot,canViewCustomerDirectory,CUSTOMER_DIRECTORY_PILOT_ID,type CustomerOperation} from '../src/lib/customerDirectory';
const tenant='10000000-0000-4000-8000-000000000001';
const other='10000000-0000-4000-8000-000000000002';
const buyer='20000000-0000-4000-8000-000000000001';
const today=Date.parse('2026-12-22T12:00:00Z');
const make=(i:number,overrides:Partial<CustomerOperation>={}):CustomerOperation=>({
 id:'30000000-0000-4000-8000-'+String(i).padStart(12,'0'),
 tenant_id:tenant,customer_id:null,customer_name:'Cliente ficticio',customer_phone:'70000001',customer_email:'',
 kind:'order',total:35,status:'completado',created_at:'2026-12-21T22:00:00Z',reference:null,...overrides
} as CustomerOperation);
test('normaliza teléfono boliviano y agrupa contacto declarado conservador',()=>{
 const rows=[make(1),make(2,{customer_phone:'+591 70000001',total:45}),make(3,{customer_phone:'00591-70000001',status:'cancelado',total:100})];
 const [c]=buildCustomerDirectory(tenant,rows,today);
 assert.equal(c.identity,'declared');assert.equal(c.operations.length,3);assert.equal(c.completedOrders,2);assert.equal(c.orderAmount,80);assert.equal(c.repeated,true);
});
test('un teléfono compartido o un correo diferente no fusiona personas',()=>{
 const entries=buildCustomerDirectory(tenant,[make(1),make(2,{customer_name:'Otra persona'}),make(3,{customer_email:'demo@example.invalid'})],today);
 assert.equal(entries.length,3);
});
test('cuenta y invitado no se fusionan ni se mezclan cuentas distintas',()=>{
 const entries=buildCustomerDirectory(tenant,[make(1,{customer_id:buyer}),make(2,{customer_id:buyer,customer_phone:'70000002'}),make(3),make(4,{customer_id:'20000000-0000-4000-8000-000000000002'})],today);
 assert.equal(entries.length,3);assert.equal(entries.find(c=>c.identity==='account'&&c.operations.length===2)?.completedOrders,2);
});
test('sin contacto válido, cada operación queda separada',()=>{
 assert.equal(buildCustomerDirectory(tenant,[make(1,{customer_phone:null}),make(2,{customer_phone:null})],today).length,2);
});
test('lectura ajena, fila duplicada o estado desconocido falla sin exponer resultado parcial',()=>{
 assert.throws(()=>buildCustomerDirectory(tenant,[make(1,{tenant_id:other})],today));
 assert.throws(()=>buildCustomerDirectory(tenant,[make(1),make(1)],today));
 assert.throws(()=>buildCustomerDirectory(tenant,[make(1,{status:'inventado'})],today));
});
test('cita confirmada no implica atención ni importe de venta, solicitud futura no adelanta actividad',()=>{
 const rows:CustomerOperation[]=[make(1),{...make(2),kind:'appointment',date:'2026-12-27',start_time:'15:00',status:'confirmed'},{...make(3),kind:'appointment',date:'2026-12-28',start_time:'16:00',status:'pending'}];
 const c=buildCustomerDirectory(tenant,rows,today)[0];
 assert.equal(c.completedOrders,1);assert.equal(c.orderAmount,35);assert.equal(c.confirmedAppointments,1);assert.equal(c.lastDay,'2026-12-21');assert.equal(c.repeated,false);
});
test('fecha civil Bolivia, búsqueda por nombre y teléfono, inactividad',()=>{
 const c=buildCustomerDirectory(tenant,[make(1,{customer_name:'María Demo',created_at:'2026-11-22T02:00:00Z'})],today)[0];
 assert.equal(c.firstDay,'2026-11-21');assert.equal(c.inactive,true);assert.equal(matchesCustomer(c,'all','maria',today),true);assert.equal(matchesCustomer(c,'all','+70000001',today),true);assert.equal(matchesCustomer(c,'new','',today),false);
});
test('roles: solo admin del comercio o superadmin activo del propio usuario',()=>{
 const row={user_id:buyer,tenant_id:tenant,role:'admin',is_active:true};
 assert.equal(membershipAllowsDirectory([row],buyer,tenant),true);assert.equal(membershipAllowsDirectory([row],buyer,other),false);
 assert.equal(membershipAllowsDirectory([{...row,role:'staff'}],buyer,tenant),false);
 assert.equal(membershipAllowsDirectory([{...row,is_active:false}],buyer,tenant),false);
 assert.equal(membershipAllowsDirectory([{...row,role:'superadmin'}],buyer,other),true);
 assert.equal(membershipAllowsDirectory([{...row,role:'superadmin'}],other,other),false);
});

test('servicio consulta solo columnas necesarias, aplica tenant y revalida sesión al terminar',async()=>{
 process.env.VITE_SUPABASE_URL='http://127.0.0.1:54321';process.env.VITE_SUPABASE_ANON_KEY='dummy-fixture-only';
 const {fetchCustomerDirectory}=await import('../src/lib/customerDirectoryService');
 const order=make(10,{tenant_id:CUSTOMER_DIRECTORY_PILOT_ID});
 const calls:Array<{table:string;columns:string;eq:Record<string,unknown>}>=[];
 let authorizations=0;
 const fake:any={auth:{getUser:async()=>({data:{user:{id:buyer}},error:null})},from:(table:string)=>{
   const event={table,columns:'',eq:{} as Record<string,unknown>};calls.push(event);
   const q:any={select:(columns:string)=>{event.columns=columns;return q},eq:(k:string,v:unknown)=>{event.eq[k]=v;return q},order:()=>q,range:()=>q,abortSignal:()=>q,
     then:(resolve:any)=>{if(table==='store_users'){authorizations++;return Promise.resolve({data:[{tenant_id:CUSTOMER_DIRECTORY_PILOT_ID,user_id:buyer,role:'admin',is_active:true}],error:null}).then(resolve)}
       return Promise.resolve({data:table==='orders'?[order]:[],count:table==='orders'?1:0,error:null}).then(resolve)}};
   return q;
 }};
 await assert.rejects(()=>fetchCustomerDirectory(tenant,buyer,undefined,fake));assert.equal(calls.length,0);assert.equal(authorizations,0);
 const entries=await fetchCustomerDirectory(CUSTOMER_DIRECTORY_PILOT_ID,buyer,undefined,fake);
 assert.equal(entries[0].completedOrders,1);assert.equal(authorizations,2);
 for(const e of calls.filter(c=>c.table!=='store_users')){assert.equal(e.eq.tenant_id,CUSTOMER_DIRECTORY_PILOT_ID);assert.ok(!/(notes|professional_name|service_name|address|\*)/.test(e.columns))}
 assert.equal(calls.filter(c=>c.table==='orders').length,1);
 fake.auth.getUser=async()=>({data:{user:{id:other}},error:null});
 const before=calls.length;await assert.rejects(()=>fetchCustomerDirectory(CUSTOMER_DIRECTORY_PILOT_ID,buyer,undefined,fake));assert.equal(calls.length,before);
});

test('el piloto se limita al UUID del Laboratorio incluso para SuperAdmin',()=>{
  const admin={id:buyer,email:'demo@example.invalid',fullName:'Admin Demo',profile:'store_admin' as const,tenantId:CUSTOMER_DIRECTORY_PILOT_ID,store:null,storeRole:'admin' as const};
  assert.equal(isCustomerDirectoryPilot(CUSTOMER_DIRECTORY_PILOT_ID),true);
  assert.equal(isCustomerDirectoryPilot('laboratorio-push-dic26'),false);
  assert.equal(canViewCustomerDirectory(admin,CUSTOMER_DIRECTORY_PILOT_ID),true);
  assert.equal(canViewCustomerDirectory(admin,other),false);
  assert.equal(canViewCustomerDirectory({...admin,storeRole:'staff'},CUSTOMER_DIRECTORY_PILOT_ID),false);
  assert.equal(canViewCustomerDirectory({...admin,profile:'superadmin',storeRole:'superadmin'},other),false);
  assert.equal(canViewCustomerDirectory({...admin,profile:'superadmin',storeRole:'superadmin'},CUSTOMER_DIRECTORY_PILOT_ID),true);
});

const slot=(i:number,date:string,start_time:string,status='confirmed',created_at='2026-12-21T22:00:00Z'):CustomerOperation=>({
  ...make(i,{created_at}),kind:'appointment',date,start_time,status
});
test('recurrencia usa ventana de 90 días civiles y no cuenta pedidos pendientes o cancelados',()=>{
  const [c]=buildCustomerDirectory(tenant,[
    make(1,{created_at:'2026-09-24T04:00:00Z'}), // 89 días: inclusive
    make(2,{created_at:'2026-09-23T23:00:00Z'}), // 90 días: excluido
    make(3,{status:'pendiente'}),make(4,{status:'cancelado'}),
  ],today);
  assert.equal(c.completedOrders,2);assert.equal(c.activity.recentCompletedOrders,1);
  assert.equal(c.repeated,false);
  const [repeat]=buildCustomerDirectory(tenant,[make(1),make(2)],today);
  assert.equal(repeat.repeated,true);assert.equal(repeat.activity.recentCompletedOrders,2);
});
test('cita futura no cuenta como recurrencia, no acredita asistencia, venta ni cobro',()=>{
  const [c]=buildCustomerDirectory(tenant,[slot(1,'2026-12-20','10:00'),slot(2,'2026-12-27','11:00'),slot(3,'2026-12-23','09:00'),slot(4,'2026-12-24','10:00','pending')],today);
  assert.equal(c.confirmedAppointments,3);
  assert.equal(c.activity.recentPastConfirmedAppointments,1);
  assert.equal(c.activity.upcomingConfirmedAppointments,2);
  assert.deepEqual(c.activity.nextAppointment,{date:'2026-12-23',time:'09:00'});
  assert.equal(c.repeated,false);assert.equal(c.orderAmount,0);
  assert.equal(matchesCustomer(c,'upcoming','',today),true);
  assert.equal(matchesCustomer(c,'no_operations','',today),false);
});
test('dos citas confirmadas pasadas cuentan como recurrencia de agenda aunque no se acredite asistencia',()=>{
  const [c]=buildCustomerDirectory(tenant,[slot(1,'2026-12-20','10:00'),slot(2,'2026-12-21','09:00'),slot(3,'2026-12-19','10:00','rejected')],today);
  assert.equal(c.activity.recentPastConfirmedAppointments,2);
  assert.equal(c.repeated,true);assert.equal(c.orderAmount,0);
});
test('inactividad excluye próxima cita confirmada aun cuando la solicitud tenga más de 30 días',()=>{
  const rows=[slot(1,'2026-12-27','11:00','confirmed','2026-11-22T04:00:00Z')];
  const [c]=buildCustomerDirectory(tenant,rows,today);
  assert.equal(c.activity.daysSinceLastRequest,30);assert.equal(c.inactive,false);
  const [pending]=buildCustomerDirectory(tenant,[{...rows[0],status:'pending'}],today);
  assert.equal(pending.inactive,true);
  const [recent]=buildCustomerDirectory(tenant,[make(2,{created_at:'2026-11-23T04:00:00Z'})],today);
  assert.equal(recent.activity.daysSinceLastRequest,29);assert.equal(recent.inactive,false);
});
test('el corte de cita de hoy usa la hora Bolivia, no UTC (8:00 local)',()=>{
  const [c]=buildCustomerDirectory(tenant,[slot(1,'2026-12-22','07:59'),slot(2,'2026-12-22','08:00'),slot(3,'2026-12-22','08:01')],today);
  assert.equal(c.activity.recentPastConfirmedAppointments,1);
  assert.equal(c.activity.upcomingConfirmedAppointments,2);
  assert.deepEqual(c.activity.nextAppointment,{date:'2026-12-22',time:'08:00'});
});
test('fecha u hora imposible de agenda no genera métricas parciales',()=>{
  assert.throws(()=>buildCustomerDirectory(tenant,[slot(1,'2026-02-30','10:00')],today));
  assert.throws(()=>buildCustomerDirectory(tenant,[slot(1,'2026-12-22','25:00')],today));
});
