import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
process.env.VITE_SUPABASE_URL='https://superadmin-dashboard.invalid';
process.env.VITE_SUPABASE_ANON_KEY='test';
const today='2026-12-22';
const stores:any[]=['A','B','C','D'].map((name,i)=>({id:name,name,slug:name,status:i===3?'inactivo':'activo',plan_id:'basic',created_at:today,owner:{name:'Ficticio',email:'test@example.invalid'},subscription:{status:i===3?'inactiva':'activa',planName:'Basic',billingCycle:'mensual',paymentHistory:[]}}));
const rows:any[]=[{id:'r1',tenant_id:'A',status:'pending',reported_at:'2026-12-21T12:00:00Z'},{id:'r2',tenant_id:'B',status:'verified',renewal_on:today},{id:'r3',tenant_id:'C',status:'verified',renewal_on:'2026-12-20'}];
const renewals=new Map([['B',{renewal_on:today}],['C',{renewal_on:'2026-12-20'}]]);
const noop=()=>{};
const ledger={rows,renewals,loading:false,error:false,refresh:async()=>{},accept:noop};
const directory:any={owner:'admin-test',loading:false,data:{summary:{all:10,withActiveRole:3,admin:2,superadmin:1,staff:0,public_client:7}},retry:noop};
const metrics:any={stores:{total:4,activos:3,prueba:0,inactivos:1,suspendidos:0},plans:{total:2},activity:{storesSynced:true,totalVisitas:12,totalPedidos:4,totalProductos:30,totalVentasBs:15,ultimaActividadGeneral:'Hoy'}};
test('Resumen: muestra todas las fuentes y separa actividad de ingresos propios',async()=>{
 const {DashboardOverview}=await import('../src/components/superadmin/SuperAdminDashboard');
 const render=(loading=false,failed=false)=>renderToStaticMarkup(createElement(DashboardOverview,{activity:{stores,metrics:{...metrics,activity:{...metrics.activity,storesSynced:!failed}},isLoading:loading,warning:failed?'Información no disponible':'',retry:noop},directory:failed?{...directory,data:null}:directory,ledger:{...ledger,loading,error:failed},today,onNavigateSection:noop}));
 const ok=render();
 assert.match(ok,/Pagos por revisar/);assert.match(ok,/Vencen pronto/);assert.match(ok,/Períodos vencidos/);assert.match(ok,/Los importes son de pedidos de comercios, no ingresos de MaxiNego/);
 assert.doesNotMatch(ok,/Estado general:|Monitoreo en tiempo real/);
 assert.match(ok,/Bs 49/);assert.match(ok,/Bs 99/);
 for(const html of [render(true),render(false,true)]){
   assert.match(html,/—/);
   assert.doesNotMatch(html,/1 comercios|Hoy \(Comercio|>15,00</);
 }
});
test('Navegación ofrece las doce secciones y marca la sección actual',async()=>{
 const {SuperAdminNavigation}=await import('../src/components/SuperAdminArea');
 const html=renderToStaticMarkup(createElement(SuperAdminNavigation,{activeSection:'suscripciones',onSelect:noop}));
 assert.equal((html.match(/<option /g)||[]).length,12);
 assert.equal((html.match(/aria-current="page"/g)||[]).length,1);
 assert.match(html,/value="suscripciones" selected=""/);
 assert.match(html,/Referidos \(piloto\)/);
 assert.match(html,/CRM \(piloto\)/);
 assert.match(html,/Conversa \(piloto\)/);
 assert.match(html,/Connect \(piloto\)/);assert.match(html,/Espacios de módulos/);
});
test('Acceso directo a colas inicializa filtros sin crear, verificar ni rechazar pagos',async()=>{
 const {SubscriptionList}=await import('../src/components/superadmin/SuperAdminSubscriptions');
 for(const queue of ['pending','proximo','vencido'] as const){
  const html=renderToStaticMarkup(createElement(SubscriptionList,{stores,ledger:ledger as any,initialQueue:queue}));
  if(queue==='pending')assert.match(html,/type="checkbox"[^>]*checked=""/);
  else assert.match(html,new RegExp('value="'+queue+'" selected=""'));
 }
});
