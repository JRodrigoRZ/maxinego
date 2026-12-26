import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {decodeConversaSnapshot,fetchConversaAvailability,fetchConversaSnapshot,previewConversaTemplate,type ConversaSnapshot} from '../src/lib/conversaPilot';
import {MODULE_LAB_ID} from '../src/lib/storeModules';
import {ConversaView} from '../src/components/storeadmin/StoreAdminConversa';
const uid='00000000-0000-4000-8000-000000000001',rev='00000000-0000-4000-8000-000000000002';
const s:ConversaSnapshot={tenant_id:MODULE_LAB_ID,mode:'simulation',simulated_connected:false,revision:rev,changed_at:'2026-12-26T03:30:00Z',real_sending_enabled:false,real_messages:0,provider_connected:false,crm_available:true,crm_drafts:2,crm_simulations:1,templates:['recuperacion_cliente','pedido_listo','cita_confirmada','nueva_promocion','codigo_verificacion'].map((key,i)=>({key,category:i===4?'AUTHENTICATION':i===1||i===2?'UTILITY':'MARKETING',status:i<2?'approved_demo':'pending_demo',body:'Hola, {{nombre}}.',examples:{nombre:'Cliente ficticio'},meta_approved:false})),recipients:[{key:'demo_a',marketing_permission:'granted_demo',real_consent:false},{key:'demo_b',marketing_permission:'absent_demo',real_consent:false},{key:'demo_c',marketing_permission:'revoked_demo',real_consent:false}]};
test('snapshot solo Laboratorio, sin autorizaciones ni conexiones reales',()=>{
 assert.deepEqual(decodeConversaSnapshot(s),s);
 for(const bad of [{...s,tenant_id:'otro'},{...s,mode:'real'},{...s,provider_connected:true},{...s,real_messages:1},{...s,real_sending_enabled:true},{...s,templates:s.templates.map(t=>({...t,meta_approved:true}))},{...s,recipients:s.recipients.map(r=>({...r,real_consent:true}))},{...s,crm_available:false},{...s,crm_drafts:-1},{...s,templates:s.templates.map(t=>({...t,examples:{invalido:'x'}}))},null])assert.throws(()=>decodeConversaSnapshot(bad));
 assert.equal(decodeConversaSnapshot({...s,crm_available:false,crm_drafts:null,crm_simulations:null}).crm_available,false);assert.equal(previewConversaTemplate(s.templates[0]),'Hola, Cliente ficticio.');
});
test('disponibilidad evita llamada para otros comercios y es fail closed',async()=>{
 let calls=0;const client={rpc:()=>{calls++;return Promise.resolve({data:true,error:null})}} as any;
 assert.equal(await fetchConversaAvailability('otro',undefined,client),false);assert.equal(calls,0);assert.equal(await fetchConversaAvailability(MODULE_LAB_ID,undefined,client),true);assert.equal(calls,1);
 await assert.rejects(()=>fetchConversaAvailability(MODULE_LAB_ID,undefined,{rpc:()=>Promise.resolve({data:null,error:{}})} as any));
});
test('guardado exige sesión actual, revisión; no toca CRM ni acepta otro tenant',async()=>{
 let calls:any[]=[];const membership={data:[{user_id:uid,tenant_id:MODULE_LAB_ID,role:'admin',is_active:true}],error:null};
 const client={auth:{getUser:async()=>({data:{user:{id:uid}},error:null})},from:()=>({select:()=>({eq:()=>({eq:()=>Promise.resolve(membership)})})}),rpc:(name:string,args:any)=>{calls.push({name,args});return Promise.resolve({data:{...s,simulated_connected:true},error:null})}} as any;
 await assert.rejects(()=>fetchConversaSnapshot('otro',uid,undefined,client));assert.equal(calls.length,0);
 await assert.rejects(()=>fetchConversaSnapshot(MODULE_LAB_ID,'otro',undefined,client));assert.equal(calls.length,0);
 const result=await fetchConversaSnapshot(MODULE_LAB_ID,uid,undefined,client,{connected:true,expected:rev});assert.equal(result.simulated_connected,true);assert.deepEqual(calls,[{name:'conversa_7a_snapshot',args:{p_tenant:MODULE_LAB_ID,p_connected:true,p_expected:rev}}]);
 await assert.rejects(()=>fetchConversaSnapshot(MODULE_LAB_ID,uid,undefined,client,{connected:false,expected:rev}));
});
test('panel responsive muestra estado y no incluye botones de envío real',()=>{
 const html=renderToStaticMarkup(createElement(ConversaView,{data:s,busy:false,error:'',onRefresh:()=>{},onToggle:()=>{}}));
 assert.match(html,/MaxiNego Conversa/);assert.match(html,/API oficial: desconectada/);assert.match(html,/Mensajes reales/);assert.match(html,/Activar simulación/);assert.match(html,/grid-cols-2 sm:grid-cols-3/);assert.match(html,/Destinatarios/);assert.doesNotMatch(html,/Enviar (campaña|mensaje)/);
 const noCRM=renderToStaticMarkup(createElement(ConversaView,{data:{...s,crm_available:false,crm_drafts:null,crm_simulations:null},busy:false,error:'',onRefresh:()=>{},onToggle:()=>{}}));assert.match(noCRM,/CRM no disponible/);
});
