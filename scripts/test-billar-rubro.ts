import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import type {Store,StoreProfileSettings,SuperAdminStoreRecord} from '../src/types';
import {catalogCopy} from '../src/lib/adminMobileLists';
import {getTenantCart,saveTenantCart} from '../src/components/publicStore/cartStorage';
const native: Store={id:'10000000-0000-4000-8000-000000000005',name:'Salón ficticio',slug:'salon-ficticio',store_type:'billar',status:'activo',plan_id:'basic',logo_url:null,created_at:'2026-12-23T00:00:00Z',updated_at:'2026-12-23T00:00:00Z'};
process.env.VITE_SUPABASE_URL='https://billar-fixture.invalid';
process.env.VITE_SUPABASE_ANON_KEY='fixture';
test('Billar se reconoce como rubro sin inferirlo del nombre y usa plantillas propias',async()=>{
 const {getIndustryFromStore,getIndustryTemplates,resolveStoreTemplate}=await import('../src/components/publicStore/storeTemplateSystem');
 assert.equal(getIndustryFromStore(native),'billar');
 assert.equal(getIndustryTemplates('billar').length,4);
 const {isTemplateAllowedForPlan}=await import('../src/components/publicStore/storeTemplateSystem');
 const allowed=getIndustryTemplates('billar').find(t=>isTemplateAllowedForPlan(t.id,'basic','billar'));
 assert.ok(allowed);
 assert.equal(resolveStoreTemplate(native,{templateId:allowed.id} as any),allowed.id);
 assert.notEqual(getIndustryFromStore({...native,store_type:'servicios'}),'billar');
 assert.match(catalogCopy('billar').title,/Bebidas/);
 const {getDefaultStoreCategories}=await import('../src/lib/storeAdminService');
 assert.deepEqual(getDefaultStoreCategories(native.id,'billar'),[]);
});
test('Alta visible y panel de SuperAdmin reconoce herramientas nativas sin interruptor',async()=>{
 const {CreateStoreWizard}=await import('../src/components/superadmin/CreateStoreWizard');
 const {SuperAdminStoreModules}=await import('../src/components/superadmin/SuperAdminStoreModules');
 const wizard=renderToStaticMarkup(createElement(CreateStoreWizard,{onClose(){},onCreated(){}}));
 for(const type of ['general','restaurante','moda','servicios','billar']) assert.match(wizard,new RegExp('value="'+type+'"'));
 const record=native as SuperAdminStoreRecord;
 assert.match(renderToStaticMarkup(createElement(SuperAdminStoreModules,{store:record})),/Herramientas de Billar incluidas/);
 assert.doesNotMatch(renderToStaticMarkup(createElement(SuperAdminStoreModules,{store:{...record,store_type:'servicios'}})),/Herramientas de Billar incluidas/);
});
test('Vitrina y carrito conservan el rubro propio sin generar reservas públicas',async()=>{
 const {PublicStoreHeader}=await import('../src/components/publicStore/PublicStoreHeader');
 const profile={name:native.name} as StoreProfileSettings;
 const html=renderToStaticMarkup(createElement(PublicStoreHeader,{store:native,profile,schedule:[]}));
 assert.match(html,/Billar/);
 assert.doesNotMatch(html,/Solicitar cita/);
 const map=new Map<string,string>();
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:(k:string)=>map.get(k)??null,setItem:(k:string,v:string)=>map.set(k,v),removeItem:(k:string)=>map.delete(k)}});
 try{
  saveTenantCart(native.id,[{id:'item',productId:'p',name:'Agua',price:6,basePrice:6,quantity:1,imageUrl:null,storeType:'billar'}]);
  assert.equal(getTenantCart(native.id)[0].storeType,'billar');
  assert.deepEqual(getTenantCart('some-other-store'),[]);
 }finally{delete (globalThis as any).localStorage}
});
