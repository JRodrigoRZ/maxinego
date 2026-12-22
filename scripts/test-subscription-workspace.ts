import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { SuperAdminStoreRecord } from '../src/types';
import type { SubscriptionPayment } from '../src/lib/subscriptionPayments';
import { civilDateFromTimestamp, daysUntil, expectedCyclePrice, matchesRenewal, renewalStatus, subscriptionWorkspace } from '../src/lib/subscriptionWorkspace';
process.env.VITE_SUPABASE_URL='https://subscription-workspace.invalid';
process.env.VITE_SUPABASE_ANON_KEY='test';
const today='2026-12-22';
const store=(id:string,status='activo'):SuperAdminStoreRecord=>({
 id,name:id,slug:id,store_type:'general',status,plan_id:'basic',created_at:'2026-12-01T02:00:00Z',updated_at:'2026-12-01T02:00:00Z',logo_url:null,
 owner:{name:'Persona ficticia',email:'example@example.invalid',phone:'',userId:null},
 subscription:{planId:'basic',planName:'Basic',status:status==='activo'?'activa':'inactiva',startDate:'2026-11-30',renewalDate:null,billingCycle:'mensual',paymentHistory:[]},
 activity:{visitas:0,pedidos:0,productos:0,ventas:0,ultimaActividad:'—'},
} as SuperAdminStoreRecord);
const payment=(id:string,tenant_id:string,status:SubscriptionPayment['status'],renewal_on:string|null=null,extra:Partial<SubscriptionPayment>={}):SubscriptionPayment=>({
 id,tenant_id,status,plan_id:'basic',cycle:'mensual',amount:49,paid_on:'2026-12-01',reference:'FAKE-REF-'+id,
 reported_at:'2026-12-01T02:00:00Z',reviewed_at:status==='verified'?'2026-12-02T10:00:00Z':null,period_started_on:status==='verified'?'2026-12-02':null,renewal_on,rejection_reason:null,...extra,
});
test('Fechas civiles de Bolivia y vencimientos inclusivos, incluido cambio de mes/año',()=>{
 assert.equal(civilDateFromTimestamp('2026-12-01T02:00:00Z'),'2026-11-30');
 assert.equal(civilDateFromTimestamp('no-date'),null);
 for(const [date,days,term,upcoming] of [
 ['2026-12-21',-1,'vencido',false],['2026-12-22',0,'vigente',true],['2026-12-23',1,'vigente',true],
 ['2026-12-29',7,'vigente',true],['2026-12-30',8,'vigente',false],['2027-01-01',10,'vigente',false]
 ] as const){
   assert.equal(daysUntil(date,today),days); const result=renewalStatus(date,today);
   assert.deepEqual([result.days,result.term,result.upcoming],[days,term,upcoming]);
 }
 assert.equal(renewalStatus(undefined,today).term,'sin_pago');
 assert.equal(renewalStatus(today,today).label,'Vence hoy');
 assert.equal(renewalStatus('2026-12-21',today).label,'Venció ayer');
 assert.throws(()=>daysUntil('2026-02-30',today));
});
test('La cola separa reportes de comercios y no infiere vencimientos a partir de pagos pendientes/rechazados',async()=>{
 const {renewalByStore}=await import('../src/lib/subscriptionPayments');
 const stores=[store('Vigente'),store('Vence hoy','inactivo'),store('Vencido'),store('Sin pago'),store('Pendiente'),store('Pendiente antiguo')];
 const rows=[payment('1','Vigente','verified','2027-01-01'),payment('2','Vence hoy','verified',today),payment('3','Vencido','verified','2026-12-20'),
 payment('4','Pendiente','pending',null,{reported_at:'2026-12-21T10:00:00Z'}),payment('5','Pendiente','pending',null,{reported_at:'2026-12-21T11:00:00Z'}),
 payment('6','Pendiente antiguo','pending',null,{reported_at:'2026-12-20T10:00:00Z'}),payment('7','Sin pago','rejected'),
 payment('8','Otro tenant','pending'),payment('9','Otro tenant','verified','2027-01-01')];
 const original=JSON.stringify(stores);
 const summary=subscriptionWorkspace(stores,rows,renewalByStore(rows),today);
 assert.deepEqual(summary.counts,{pendingReports:3,pendingStores:2,proximo:1,vigente:2,vencido:1,sin_pago:3});
 assert.deepEqual(summary.ordered.map(x=>x.store.id),['Pendiente antiguo','Pendiente','Vencido','Vence hoy','Sin pago','Vigente']);
 assert.equal(summary.ordered.find(x=>x.store.id==='Vence hoy')?.store.status,'inactivo');
 assert.equal(summary.ordered.filter(x=>matchesRenewal(x,'proximo')).length,1);
 assert.equal(summary.ordered.filter(x=>matchesRenewal(x,'vigente')).length,2);
 assert.equal(JSON.stringify(stores),original);
});
test('Importes de referencia se ajustan al precio vigente sin acreditar un cobro',()=>{
 assert.deepEqual(['mensual','semestral','anual'].map(c=>expectedCyclePrice('basic',c as any)),[49,245,490]);
 assert.deepEqual(['mensual','semestral','anual'].map(c=>expectedCyclePrice('pro',c as any)),[99,495,990]);
 assert.equal(expectedCyclePrice('free','mensual'),null);
});
test('Vista de suscripciones: alta distinta de período pagado, datos anteriores no aparecen como verificados',async()=>{
 const {SubscriptionList}=await import('../src/components/superadmin/SuperAdminSubscriptions');
 const {renewalByStore}=await import('../src/lib/subscriptionPayments');
 const stores=[store('Ejemplo A'),store('Ejemplo B')];
 const rows=[payment('1','Ejemplo A','verified','2027-01-02',{period_started_on:'2026-12-02'}),payment('2','Ejemplo B','pending')];
 const render=(error=false,loading=false)=>renderToStaticMarkup(createElement(SubscriptionList,{stores,ledger:{rows,renewals:renewalByStore(rows),error,loading,refresh:async()=>{},accept:()=>{}}}));
 const ok=render();
 assert.match(ok,/Alta del comercio/);assert.match(ok,/Inicio del período pagado/);
 assert.match(ok,/dateTime="2026-11-30"/);assert.match(ok,/dateTime="2026-12-02"/);assert.match(ok,/dateTime="2027-01-02"/);
 assert.match(ok,/Por revisar: <!-- -->1|Por revisar: 1/);
 assert.doesNotMatch(ok,/FAKE-REF/);
 for(const html of [render(true),render(false,true)]){
   assert.doesNotMatch(html,/dateTime="2027-01-02"|dateTime="2026-12-02"|Por revisar: 1/);
   assert.match(html,/Pago no disponible|Consultando pagos/);
 }
});
