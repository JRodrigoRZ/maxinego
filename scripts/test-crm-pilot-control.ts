import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {decodeCrmPilotControl,fetchCrmPilotAvailability,fetchCrmPilotControl} from '../src/lib/crmPilotControl';
import {MODULE_LAB_ID} from '../src/lib/storeModules';
const control={tenant_id:MODULE_LAB_ID,enabled:true,revision:'00000000-0000-4000-8000-000000000001',changed_at:'2026-12-25T23:00:00Z',real_sending_enabled:false,consent_events:5,drafts:1,simulations:1,selections:1,real_messages:0,events:[]};
test('valida respuesta del servidor sin valores inventados',()=>{
 assert.equal(decodeCrmPilotControl(control).enabled,true);
 for(const d of [{...control,tenant_id:'otro'},{...control,enabled:'true'},{...control,real_sending_enabled:true},{...control,real_messages:1},{...control,simulations:-1},{...control,revision:'bad'},null])assert.throws(()=>decodeCrmPilotControl(d));
});
test('disponibilidad excluye otros comercios antes de la llamada API y rechaza fallos',async()=>{
 let calls=0;const client={rpc:()=>{calls++;return Promise.resolve({data:true,error:null})}} as any;
 assert.equal(await fetchCrmPilotAvailability('otro',undefined,client),false);assert.equal(calls,0);assert.equal(await fetchCrmPilotAvailability(MODULE_LAB_ID,undefined,client),true);assert.equal(calls,1);
 await assert.rejects(()=>fetchCrmPilotAvailability(MODULE_LAB_ID,undefined,{rpc:()=>Promise.resolve({data:null,error:{}})} as any));
});
test('escritura exige revisión y confirmación de estado devuelto',async()=>{
 let args:any;const client={rpc:(_fn:string,a:any)=>{args=a;return Promise.resolve({data:{...control,enabled:false},error:null})}} as any;
 const r=await fetchCrmPilotControl(undefined,client,{enabled:false,revision:control.revision});
 assert.equal(r.enabled,false);assert.deepEqual(args,{p_enabled:false,p_expected:control.revision});
 await assert.rejects(()=>fetchCrmPilotControl(undefined,client,{enabled:true,revision:control.revision}));
});
test('SuperAdmin muestra solo piloto, controles confirmados y no contactos',async()=>{
 const {CrmControlView}=await import('../src/components/superadmin/SuperAdminCrmControl');
 function html(enabled:boolean){return renderToStaticMarkup(createElement(CrmControlView,{data:decodeCrmPilotControl({...control,enabled}),busy:false,error:'',onRefresh:()=>{},onToggle:()=>{},onLab:()=>{}}))}
 assert.match(html(true),/Piloto activo/);assert.match(html(true),/Pausar CRM/);assert.match(html(false),/Piloto pausado/);assert.match(html(false),/Reactivar CRM/);assert.match(html(false),/Mensajes reales enviados: 0/);
});
