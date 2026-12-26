import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {CONNECT_CHANNELS,decodeConnectControl,decodeConnectSnapshot,fetchConnectAvailability,fetchConnectControl,fetchConnectSnapshot,type ConnectSnapshot,type ConnectControl} from '../src/lib/connectPilot';
import {ConnectPilotView} from '../src/components/storeadmin/StoreAdminConnect';
import {ConnectControlView} from '../src/components/superadmin/SuperAdminConnectControl';
import {MODULE_LAB_ID} from '../src/lib/storeModules';
const uid='00000000-0000-4000-8000-000000000001',rev='00000000-0000-4000-8000-000000000002';
const base={tenant_id:MODULE_LAB_ID,mode:'preparation',provider_connected:false,real_sending_enabled:false,real_messages:0,meta_approved:false} as const;
const snapshot:ConnectSnapshot={...base,channels:CONNECT_CHANNELS,prepared_count:0,conversa_pilot_available:true,crm_pilot_available:true};
const control:ConnectControl={...base,enabled:true,revision:rev,changed_at:'2026-12-26T04:50:00Z',prepared_keys:[],events:[]};
test('8A snapshot/control: fail closed, no real provider nor official approval',()=>{
 assert.deepEqual(decodeConnectSnapshot(snapshot),snapshot);assert.deepEqual(decodeConnectControl(control),control);
 for(const d of [null,{...snapshot,tenant_id:'other'},{...snapshot,provider_connected:true},{...snapshot,meta_approved:true},{...snapshot,real_messages:1},{...snapshot,channels:['whatsapp','google','instagram']},{...snapshot,prepared_count:6}])assert.throws(()=>decodeConnectSnapshot(d));
 for(const d of [null,{...control,enabled:'yes'},{...control,meta_approved:true},{...control,prepared_keys:['portfolio','portfolio']},{...control,prepared_keys:['bad']},{...control,events:[{id:rev,kind:'prepare',task_key:null,recorded_at:control.changed_at}]}])assert.throws(()=>decodeConnectControl(d));
});
test('8A availability only laboratory; reject malformed server result',async()=>{
 let calls=0;const client={rpc:()=>{calls++;return Promise.resolve({data:true,error:null})}} as any;
 assert.equal(await fetchConnectAvailability('other',undefined,client),false);assert.equal(calls,0);assert.equal(await fetchConnectAvailability(MODULE_LAB_ID,undefined,client),true);assert.equal(calls,1);
 await assert.rejects(()=>fetchConnectAvailability(MODULE_LAB_ID,undefined,{rpc:()=>Promise.resolve({data:null,error:{}})} as any));
});
test('8A snapshot needs authenticated tenant admin and validates RPC',async()=>{
 let calls:any[]=[];const membership={data:[{user_id:uid,tenant_id:MODULE_LAB_ID,role:'admin',is_active:true}],error:null};
 const client={auth:{getUser:async()=>({data:{user:{id:uid}},error:null})},from:()=>({select:()=>({eq:()=>({eq:()=>Promise.resolve(membership)})})}),rpc:(name:string,args:any)=>{calls.push({name,args});return Promise.resolve({data:snapshot,error:null})}} as any;
 await assert.rejects(()=>fetchConnectSnapshot('other',uid,undefined,client));await assert.rejects(()=>fetchConnectSnapshot(MODULE_LAB_ID,'other',undefined,client));assert.equal(calls.length,0);
 assert.deepEqual(await fetchConnectSnapshot(MODULE_LAB_ID,uid,undefined,client),snapshot);assert.deepEqual(calls,[{name:'connect_8a_snapshot',args:{p_tenant:MODULE_LAB_ID}}]);
});
test('8A controls require revision and confirmed result',async()=>{
 let args:any;const client={rpc:(_name:string,a:any)=>{args=a;return Promise.resolve({data:{...control,prepared_keys:['portfolio']},error:null})}} as any;
 assert.deepEqual((await fetchConnectControl(undefined,client,{kind:'prepare',task:'portfolio',revision:rev})).prepared_keys,['portfolio']);
 assert.deepEqual(args,{p_action:'prepare',p_task:'portfolio',p_expected:rev});
 await assert.rejects(()=>fetchConnectControl(undefined,client,{kind:'unprepare',task:'portfolio',revision:rev}));await assert.rejects(()=>fetchConnectControl(undefined,client,{kind:'pause',revision:'bad'}));
});
test('8A UI shows Meta only, no real provider and no sensitive entry',()=>{
 const html=renderToStaticMarkup(createElement(ConnectPilotView,{data:snapshot,busy:false,onRefresh:()=>{}}));
 for(const t of ['WhatsApp Business','Messenger','Instagram','Laboratorio exclusivo','Conexión pendiente','0/3'])assert.match(html,new RegExp(t));
 assert.doesNotMatch(html,/Google|Enviar mensaje|type="password"/);
 const admin=renderToStaticMarkup(createElement(ConnectControlView,{data:control,busy:false,error:'',onRefresh:()=>{},onAction:()=>{},onLab:()=>{}}));
 assert.match(admin,/No acreditada/);assert.match(admin,/Marcar preparado/);assert.match(admin,/Pausar Connect/);assert.match(admin,/Mensajes reales: 0/);
 const paused=renderToStaticMarkup(createElement(ConnectControlView,{data:{...control,enabled:false,prepared_keys:['portfolio']},busy:false,error:'',onRefresh:()=>{},onAction:()=>{},onLab:()=>{}}));
 assert.match(paused,/Piloto pausado/);assert.match(paused,/Reactivar Connect/);assert.match(paused,/Preparado internamente/);
});
