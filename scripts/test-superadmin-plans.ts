import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {OFFER_PRICES} from '../src/lib/commercialInquiry';
import {expectedCyclePrice} from '../src/lib/subscriptionWorkspace';
process.env.VITE_SUPABASE_URL='https://plans-test.invalid';
process.env.VITE_SUPABASE_ANON_KEY='test';
test('Los seis importes coinciden con la oferta comercial y el control de pagos',async()=>{
 const {planPricing,PlanPrice}=await import('../src/components/superadmin/SuperAdminPlans');
 for(const plan of ['basic','pro'] as const){
  for(const [cycle,months,paid] of [['mensual',1,1],['semestral',6,5],['anual',12,10]] as const){
   const price=planPricing(plan,cycle);
   assert.equal(price.total,OFFER_PRICES[plan][months]);
   assert.equal(price.total,expectedCyclePrice(plan,cycle));
   assert.equal(price.total,OFFER_PRICES[plan][1]*paid);
   assert.equal(price.savings,OFFER_PRICES[plan][1]*(months-paid));
   const html=renderToStaticMarkup(createElement(PlanPrice,{plan,cycle}));
   assert.match(html,new RegExp('Bs '+price.total+'<'));
   assert.match(html,/Pago y renovación manual/);
   if(months>1)assert.match(html,new RegExp('recibís '+months+' meses y pagás '+paid));
  }
 }
});
test('La comparativa muestra montos oficiales y no los porcentajes antiguos',async()=>{
 const {SuperAdminPlans}=await import('../src/components/superadmin/SuperAdminPlans');
 const html=renderToStaticMarkup(createElement(SuperAdminPlans));
 for(const price of [49,99,245,495,490,990])assert.match(html,new RegExp('Bs '+price+'(?:\\s|<)'));
 assert.doesNotMatch(html,/10%|20%|264\.60|534\.60|470\.40|950\.40|facturados/);
 assert.match(html,/1 mes bonificado/);assert.match(html,/2 meses bonificados/);
});
