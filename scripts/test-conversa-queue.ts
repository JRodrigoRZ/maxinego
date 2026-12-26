import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {decodeQueue,fetchConversaQueue,type QueueSnapshot,type QueueRun} from '../src/lib/conversaQueue';
import {QueueView} from '../src/components/storeadmin/StoreAdminConversaQueue';
import type {ConversaSnapshot} from '../src/lib/conversaPilot';
import {MODULE_LAB_ID} from '../src/lib/storeModules';
const uid='00000000-0000-4000-8000-000000000001',id='00000000-0000-4000-8000-000000000002',rev='00000000-0000-4000-8000-000000000003',source='00000000-0000-4000-8000-000000000004',date='2026-12-26T03:30:00Z';
const results={runs:0,queued:0,accepted:0,delivered:0,read:0,failed:0,excluded:0};
const snapshot:QueueSnapshot={tenant_id:MODULE_LAB_ID,mode:'simulation',connected:true,real_messages:0,active_id:null,crm_available:true,sources:[{id:source,recorded_at:date,selected_count:2}],runs:[],crm_results:results};
const run:QueueRun={id,template:'recuperacion_cliente',linked_crm:false,state:'running',revision:rev,created_at:date,items:[{key:'demo_a',state:'queued',reason:null},{key:'demo_b',state:'excluded',reason:'missing_demo_permission'},{key:'demo_c',state:'excluded',reason:'revoked_demo_permission'}],events:[{id:source,test_key:'demo_a',kind:'queued',recorded_at:date}]};
const active:QueueSnapshot={...snapshot,active_id:id,runs:[run]};
const pilot:Pick<ConversaSnapshot,'templates'>={templates:[{key:'recuperacion_cliente',category:'MARKETING',status:'approved_demo',body:'Hola {{nombre}}.',examples:{nombre:'Demo'},meta_approved:false},{key:'pedido_listo',category:'UTILITY',status:'approved_demo',body:'Pedido {{ref}}.',examples:{ref:'DEMO-1'},meta_approved:false}]};
test('verifica contrato de cola sin números, mensajes reales o estados inconsistentes',()=>{
 assert.equal(decodeQueue(active).active_id,id);assert.equal(decodeQueue(snapshot).runs.length,0);
 for(const bad of [{...snapshot,tenant_id:'otro'},{...snapshot,mode:'real'},{...snapshot,real_messages:1},{...snapshot,crm_available:false},{...active,active_id:null},{...active,runs:[{...run,items:[run.items[0],run.items[0],run.items[2]]}]},{...active,runs:[{...run,revision:'000'}]},{...active,runs:[{...run,events:[{...run.events[0],kind:'sent_real'}]}]},null])assert.throws(()=>decodeQueue(bad));
});
test('no hace llamadas fuera de Lab y rechaza sesión no vinculada',async()=>{
 let called=0;const client={auth:{getUser:async()=>({data:{user:{id:uid}},error:null})},rpc:()=>{called++;return Promise.resolve({data:snapshot,error:null})}} as any;
 await assert.rejects(()=>fetchConversaQueue('otro',uid,undefined,client));await assert.rejects(()=>fetchConversaQueue(MODULE_LAB_ID,'otro',undefined,client));assert.equal(called,0);
});
test('acciones envían únicamente UUID, revisión y plantilla de prueba; respuesta confirmada',async()=>{
 let called:any[]=[];const client={auth:{getUser:async()=>({data:{user:{id:uid}},error:null})},from:()=>({select:()=>({eq:()=>({eq:()=>Promise.resolve({data:[{user_id:uid,tenant_id:MODULE_LAB_ID,role:'admin',is_active:true}],error:null})})})}),rpc:(name:string,args:any)=>{called.push({name,args});return Promise.resolve({data:active,error:null})}} as any;
 await fetchConversaQueue(MODULE_LAB_ID,uid,undefined,client,{kind:'create',id,template:'recuperacion_cliente',source});assert.deepEqual(called[0],{name:'conversa_7b_queue',args:{p_tenant:MODULE_LAB_ID,p_action:'create',p_run:id,p_expected:null,p_template:'recuperacion_cliente',p_crm_sim:source}});
 await fetchConversaQueue(MODULE_LAB_ID,uid,undefined,client,{kind:'advance',id,revision:rev});assert.equal(called[1].args.p_expected,rev);await assert.rejects(()=>fetchConversaQueue(MODULE_LAB_ID,uid,undefined,client,{kind:'pause',id,revision:'bad'}));assert.equal(called.length,2);
});
test('selector de prueba sólo marketing y consentimiento ficticio explícito',()=>{
 const html=renderToStaticMarkup(createElement(QueueView,{data:snapshot,pilot,busy:false,error:'',onRefresh:()=>{},onAction:()=>{}}));assert.match(html,/Crear cola simulada/);assert.match(html,/Simulación independiente/);assert.match(html,/recuperacion cliente/);assert.doesNotMatch(html,/pedido listo/);assert.match(html,/destinatarios sintéticos/);assert.match(html,/Mensajes reales enviados: 0/);
});
test('controles de pausa y avance, exclusiones y estados etiquetados como demo',()=>{
 const html=renderToStaticMarkup(createElement(QueueView,{data:active,pilot,busy:false,error:'',onRefresh:()=>{},onAction:()=>{}}));assert.match(html,/Pausar cola/);assert.match(html,/Simular siguiente evento/);assert.match(html,/Baja ficticia/);assert.match(html,/Excluido \(demo\)/);assert.doesNotMatch(html,/Crear cola simulada/);
 const blocked=renderToStaticMarkup(createElement(QueueView,{data:{...active,crm_available:false,crm_results:null,sources:[],runs:[{...run,linked_crm:true}]},pilot,busy:false,error:'',onRefresh:()=>{},onAction:()=>{}}));assert.match(blocked,/CRM pausado/);assert.match(blocked,/disabled=""[^>]*>Simular siguiente evento/);
});
