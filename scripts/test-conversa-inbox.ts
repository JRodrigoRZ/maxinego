import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {decodeInbox,fetchConversaInbox,inboxWindowRemaining,type InboxSnapshot} from '../src/lib/conversaInbox';
import {InboxView} from '../src/components/storeadmin/StoreAdminConversaInbox';
import {MODULE_LAB_ID} from '../src/lib/storeModules';
const uid='00000000-0000-4000-8000-000000000001',id='00000000-0000-4000-8000-000000000002',id2='00000000-0000-4000-8000-000000000003';
const server='2026-12-26T04:00:00Z',last='2026-12-26T02:00:00Z',expiry='2026-12-27T02:00:00Z';
const snapshot:InboxSnapshot={tenant_id:MODULE_LAB_ID,mode:'simulation',connected:true,real_messages:0,server_now:server,last_request:null,threads:[{key:'demo_a',permission:'granted_demo',last_incoming:last,expires_at:expiry,window_open:true,message_count:1,messages:[{id,kind:'incoming',body:'Hola, consulta ficticia.',recorded_at:last}]},{key:'demo_b',permission:'absent_demo',last_incoming:'2026-12-24T20:00:00Z',expires_at:'2026-12-25T20:00:00Z',window_open:false,message_count:1,messages:[{id:id2,kind:'incoming',body:'Hola, consulta ficticia anterior.',recorded_at:'2026-12-24T20:00:00Z'}]},{key:'demo_c',permission:'revoked_demo',last_incoming:null,expires_at:null,window_open:false,message_count:0,messages:[]}]};
test('contrato de bandeja verifica tenant, modo, ventana y ninguna actividad real',()=>{
 assert.equal(decodeInbox(snapshot).threads.length,3);for(const bad of [{...snapshot,tenant_id:'otro'},{...snapshot,mode:'real'},{...snapshot,real_messages:1},{...snapshot,threads:[{...snapshot.threads[0],window_open:false},...snapshot.threads.slice(1)]},{...snapshot,threads:[{...snapshot.threads[0],expires_at:null},...snapshot.threads.slice(1)]},{...snapshot,threads:[snapshot.threads[0],snapshot.threads[0],snapshot.threads[2]]},{...snapshot,threads:[{...snapshot.threads[0],messages:[{...snapshot.threads[0].messages[0],kind:'real'}]},...snapshot.threads.slice(1)]},null])assert.throws(()=>decodeInbox(bad));
});
test('ventana se calcula desde hora servidor y se bloquea exactamente al vencer',()=>{
 const open=snapshot.threads[0];assert.equal(inboxWindowRemaining(open,server,0),22*3600000);assert.equal(inboxWindowRemaining(open,server,22*3600000),0);assert.equal(inboxWindowRemaining(snapshot.threads[1],server,0),0);assert.equal(inboxWindowRemaining(snapshot.threads[2],server,0),0);
});
test('servicio exige sesión del tenant y sólo transmite acciones ficticias',async()=>{
 let calls:any[]=[];const client={auth:{getUser:async()=>({data:{user:{id:uid}},error:null})},from:()=>({select:()=>({eq:()=>({eq:()=>Promise.resolve({data:[{user_id:uid,tenant_id:MODULE_LAB_ID,role:'admin',is_active:true}],error:null})})})}),rpc:(name:string,args:any)=>{calls.push({name,args});return Promise.resolve({data:{...snapshot,last_request:id},error:null})}} as any;
 await assert.rejects(()=>fetchConversaInbox('otro',uid,undefined,client));await assert.rejects(()=>fetchConversaInbox(MODULE_LAB_ID,'otro',undefined,client));await assert.rejects(()=>fetchConversaInbox(MODULE_LAB_ID,uid,undefined,client,{kind:'incoming',id,key:'demo_a',body:'no'}));assert.equal(calls.length,0);
 await fetchConversaInbox(MODULE_LAB_ID,uid,undefined,client,{kind:'reply',id,key:'demo_a',body:'  Respuesta de prueba.  '});assert.deepEqual(calls[0],{name:'conversa_7c_inbox',args:{p_tenant:MODULE_LAB_ID,p_action:'reply',p_request:id,p_test_key:'demo_a',p_body:'Respuesta de prueba.'}});
 await fetchConversaInbox(MODULE_LAB_ID,uid,undefined,client,{kind:'optout',id,key:'demo_a'});assert.equal(calls[1].args.p_body,null);
});
test('bandeja responsive muestra conversación y consentimiento explícito sin botón de envío real',()=>{
 const html=renderToStaticMarkup(createElement(InboxView,{data:snapshot,receivedAt:Date.now(),busy:false,error:'',onRefresh:()=>{},onAction:()=>{}}));assert.match(html,/Elegí una conversación/);assert.match(html,/lg:grid/);assert.match(html,/Ventana abierta/);assert.match(html,/Respuesta de prueba/);assert.match(html,/Simular respuesta/);assert.match(html,/Simular BAJA de promociones/);assert.match(html,/No incluyas teléfonos/);assert.match(html,/Mensajes reales enviados: 0/);assert.doesNotMatch(html,/Enviar mensaje/);
 const disconnected=renderToStaticMarkup(createElement(InboxView,{data:{...snapshot,connected:false},receivedAt:Date.now(),busy:false,error:'',onRefresh:()=>{},onAction:()=>{}}));assert.match(disconnected,/Activá la conexión ficticia/);assert.doesNotMatch(disconnected,/placeholder="Escribí una respuesta/);
});
