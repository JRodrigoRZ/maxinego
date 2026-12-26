import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {decodeConversaPilotControl,fetchConversaPilotControl} from '../src/lib/conversaPilotControl';
import {MODULE_LAB_ID} from '../src/lib/storeModules';
const sample={tenant_id:MODULE_LAB_ID,enabled:true,revision:'00000000-0000-4000-8000-000000000001',changed_at:'2026-12-26T04:20:00Z',simulated_connected:true,real_sending_enabled:false,provider_connected:false,real_messages:0,templates:5,recipients:3,authorized:1,runs:1,active_runs:0,queue_events:8,inbox_events:4,optouts:0,runs_hour:1,inbox_hour:2,run_limit:10,inbox_limit:60,events:[]};
test('7D: sólo datos confirmados, simulación y ámbito exclusivo',()=>{
 assert.equal(decodeConversaPilotControl(sample).enabled,true);
 for(const x of [null,{...sample,tenant_id:'otro'},{...sample,enabled:'true'},{...sample,provider_connected:true},{...sample,real_sending_enabled:true},{...sample,real_messages:1},{...sample,inbox_hour:-1},{...sample,active_runs:2},{...sample,run_limit:99},{...sample,authorized:4},{...sample,revision:'bad'},{...sample,events:[null]}])assert.throws(()=>decodeConversaPilotControl(x));
});
test('7D: confirma revisión y estado por RPC, rechaza respuesta incongruente',async()=>{
 let args:any;let fn:string|undefined;let calls=0;
 const client={rpc:(name:string,a:any)=>{calls++;fn=name;args=a;return Promise.resolve({data:{...sample,enabled:false},error:null})}} as any;
 assert.equal((await fetchConversaPilotControl(undefined,client,{enabled:false,revision:sample.revision})).enabled,false);assert.equal(fn,'conversa_7d_admin');assert.deepEqual(args,{p_enabled:false,p_expected:sample.revision});
 await assert.rejects(()=>fetchConversaPilotControl(undefined,client,{enabled:true,revision:sample.revision}));
 await assert.rejects(()=>fetchConversaPilotControl(undefined,client,{enabled:false,revision:'bad'}));assert.equal(calls,2);
 await assert.rejects(()=>fetchConversaPilotControl(undefined,{rpc:()=>Promise.resolve({data:null,error:{}})} as any));
});
test('7D: controles responsables, límites, pausa, contadores y confirmación inicial',async()=>{
 const {ConversaControlView}=await import('../src/components/superadmin/SuperAdminConversaControl');
 const noop=()=>{};
 const html=(data:ReturnType<typeof decodeConversaPilotControl>)=>renderToStaticMarkup(createElement(ConversaControlView,{data,busy:false,error:'',onRefresh:noop,onToggle:noop,onLab:noop}));
 assert.match(html(decodeConversaPilotControl(sample)),/Piloto activo/);assert.match(html(decodeConversaPilotControl(sample)),/disabled[^>]*>.*Pausar Conversa/);
 const paused=html(decodeConversaPilotControl({...sample,enabled:false}));
 assert.match(paused,/Piloto pausado/);assert.match(paused,/Reactivar Conversa/);assert.match(paused,/Mensajes reales enviados: 0/);assert.match(paused,/1\/10/);assert.match(paused,/2\/60/);
 assert.match(html(decodeConversaPilotControl({...sample,runs:10,runs_hour:10,inbox_events:60,inbox_hour:60})),/Límite alcanzado/);
});
test('7D: sección SuperAdmin navegable en móvil y escritorio',async()=>{
 const {SuperAdminNavigation}=await import('../src/components/SuperAdminArea');
 const html=renderToStaticMarkup(createElement(SuperAdminNavigation,{activeSection:'conversa',onSelect:()=>{}}));
 assert.match(html,/<option value="conversa" selected="">Conversa \(piloto\)<\/option>/);assert.match(html,/aria-current="page"[^>]*>.*Conversa \(piloto\)/);
});
