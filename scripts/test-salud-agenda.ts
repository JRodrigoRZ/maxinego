import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {readFileSync} from 'node:fs';
import {SALUD_LAB_ID,canViewSalud,decodeSaludState,saludActions,saludBookable,saludCanReschedule,saludSlots,saludTimeline,saludTime,saludName,type SaludAppointment,type SaludState} from '../src/lib/saludAgenda';
import type {AuthenticatedUser} from '../src/types';
const id=(n:number)=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const today='2026-12-23',other=id(50);
const make=(n:number,patch:Partial<SaludAppointment>={})=>({id:id(n),revision:id(n+100),patient_no:n,specialty:'nut',date:today,start_minute:540,duration_minutes:45,status:'pending',identity_verified:false,...patch}) as SaludAppointment;
const rows=[make(1),make(2,{specialty:'den',duration_minutes:30,status:'confirmed'}),make(3,{start_minute:600,status:'attended',identity_verified:true}),make(4,{start_minute:660,status:'rejected'})];
const state:SaludState={today,appointments:rows};

test('Salud se muestra solo para el Laboratorio inactivo y administradores autorizados',()=>{
 const user={id:id(80),profile:'store_admin',tenantId:SALUD_LAB_ID,storeRole:'admin'} as AuthenticatedUser;
 assert.equal(canViewSalud(user,{id:SALUD_LAB_ID,status:'inactivo'}),true);
 for(const u of [null,{...user,storeRole:'staff'} as AuthenticatedUser,{...user,tenantId:other}])assert.equal(canViewSalud(u,{id:SALUD_LAB_ID,status:'inactivo'}),false);
 assert.equal(canViewSalud(user,{id:other,status:'inactivo'}),false);
 assert.equal(canViewSalud(user,{id:SALUD_LAB_ID,status:'activo'}),false);
 assert.equal(canViewSalud({...user,profile:'superadmin'},{id:other,status:'inactivo'}),false);
 assert.equal(canViewSalud({...user,profile:'superadmin'},{id:SALUD_LAB_ID,status:'inactivo'}),true);
});
test('valida fechas civiles, duración y solapamientos reales por cada profesional',()=>{
 assert.equal(saludBookable('2026-12-26',today),false);assert.equal(saludBookable('2026-12-22',today),false);assert.equal(saludBookable('2027-01-23',today),false);
 assert.equal(saludBookable('2026-12-24',today),true);
 const nut=saludSlots(state,'nut',today);
 for(const t of [540,570,600,630])assert.equal(nut.find(s=>s.minute===t)?.available,false);
 assert.equal(nut.find(s=>s.minute===660)?.available,true);
 assert.equal(nut.find(s=>s.minute===690),undefined);
 assert.equal(saludSlots(state,'den',today).find(s=>s.minute===570)?.available,true);
 assert.equal(saludSlots(state,'nut',today,rows[0].id).find(s=>s.minute===540)?.available,true);
});
test('la agenda por profesional conserva distintas columnas y duraciones, sin ocupar horario por rechazadas',()=>{
 const b=saludTimeline(rows,['nut','den','med','est'],540,720,'pending');
 assert.equal(b.length,3);
 assert.equal(b[0].row,b[1].row);assert.notEqual(b[0].column,b[1].column);assert.equal(b[0].span,3);assert.equal(b[1].span,2);
 assert.equal(b[0].dim,false);assert.equal(b[1].dim,true);
 assert.equal(saludTimeline(rows,['den'],540,720)[0].column,2);
});
test('estado confirmado no es atención; identidad y rol de demostración indispensables',()=>{
 assert.deepEqual(saludActions(rows[0],'reception'),['confirmed','rejected']);
 assert.deepEqual(saludActions(rows[0],'professional'),['confirmed']);
 assert.deepEqual(saludActions(rows[1],'reception'),['arrived','absent']);
 assert.deepEqual(saludActions(rows[1],'professional'),[]);
 assert.deepEqual(saludActions(make(5,{status:'arrived',identity_verified:true}),'professional'),['attended']);
 assert.deepEqual(saludActions(make(5,{status:'arrived',identity_verified:false}),'professional'),[]);
 assert.deepEqual(saludActions(rows[2],'professional'),[]);
 assert.equal(saludCanReschedule(rows[0],'reception'),true);assert.equal(saludCanReschedule(rows[0],'professional'),false);assert.equal(saludCanReschedule(rows[2],'reception'),false);
});
test('decodificador rechaza estados y fechas inválidas, identidades duplicadas y registros no verificables',()=>{
 assert.deepEqual(decodeSaludState(state),state);
 for(const bad of [[make(1),make(1)],[make(1),make(2,{patient_no:1})],[make(1,{identity_verified:true})],[make(1,{status:'attended'})],[make(1,{date:'2026-12-26'})],[make(1,{specialty:'nut',duration_minutes:30})],[make(1,{start_minute:690})]])assert.throws(()=>decodeSaludState({today,appointments:bad}));
 const r=decodeSaludState({today,appointments:[{...make(5),patient_name:'No debe escapar',notes:'tampoco'}]});
 assert.equal('patient_name' in r.appointments[0],false);assert.equal('notes' in r.appointments[0],false);
 assert.equal(saludTime(1050),'17:30');assert.equal(saludName(5),'Paciente Demo 005');
});
process.env.VITE_SUPABASE_URL='https://salud-fixture.invalid';
process.env.VITE_SUPABASE_ANON_KEY='fixture';
test('render comparativo real y filtro local sin exponer pacientes reales',async()=>{
 const {SaludTimelineView}=await import('../src/components/storeadmin/StoreAdminSalud');
 const html=renderToStaticMarkup(createElement(SaludTimelineView,{rows,keys:['nut','den'],status:'all',select(){},busy:false}));
 assert.match(html,/Dra\. Alba Demo/);assert.match(html,/Dr\. Bruno Demo/);assert.match(html,/grid-row:2 \/ span 3/);assert.match(html,/grid-row:2 \/ span 2/);assert.match(html,/Rechazadas \(no ocupan horario\)/);assert.match(html,/overflow-x-auto/);
 const single=renderToStaticMarkup(createElement(SaludTimelineView,{rows,keys:['den'],status:'all',select(){},busy:false}));
 assert.doesNotMatch(single,/Dra\. Alba Demo/);assert.match(single,/Dr\. Bruno Demo/);
});
test('alta de comercios incluye seis rubros; Salud privada y piloto clínico intacto',async()=>{
 const {CreateStoreWizard}=await import('../src/components/superadmin/CreateStoreWizard');
 const html=renderToStaticMarkup(createElement(CreateStoreWizard,{onClose(){},onCreated(){}}));
 assert.match(html,/value="salud"/);assert.match(html,/value="billar"/);
 const wizard=readFileSync(new URL('../src/components/superadmin/CreateStoreWizard.tsx',import.meta.url),'utf8');
 assert.match(wizard,/draft.store_type!=='salud'.*option value="prueba"/);
 const panel=readFileSync(new URL('../src/components/StoreAdminArea.tsx',import.meta.url),'utf8');
 assert.match(panel,/canViewHealth=canViewSalud\(user,currentStore\)/);assert.match(panel,/activeTab === 'salud' && canViewHealth && user/);
});

test('RPC de Salud valida sesión y membresía y nunca consulta otro comercio',async()=>{
 const {saludAgenda}=await import('../src/lib/saludAgendaService');
 const userId=id(70);let rpcCalls=0,getUserCalls=0;
 const members=[{user_id:userId,tenant_id:SALUD_LAB_ID,role:'admin',is_active:true}];
 const mockClient={
  auth:{getUser:async()=>{getUserCalls++;return {data:{user:{id:userId}},error:null}}},
  from(table:string){assert.equal(table,'store_users');const chain={select(){return chain},eq(){return chain},abortSignal(){return chain},then(resolve:(x:unknown)=>unknown){return Promise.resolve({data:members,error:null}).then(resolve)}};return chain},
  rpc(name:string,args:any){rpcCalls++;assert.equal(name,'salud_agenda_pilot');assert.equal(args.p_tenant,SALUD_LAB_ID);assert.equal(args.p_action,'read');return{abortSignal(){return Promise.resolve({data:state,error:null})}}},
 } as any;
 const signal=new AbortController().signal;
 await assert.rejects(saludAgenda(other,userId,{action:'read',input:{}},signal,mockClient));assert.equal(rpcCalls,0);assert.equal(getUserCalls,0);
 assert.deepEqual(await saludAgenda(SALUD_LAB_ID,userId,{action:'read',input:{}},signal,mockClient),state);assert.equal(rpcCalls,1);assert.equal(getUserCalls,2);
 members[0].role='staff';await assert.rejects(saludAgenda(SALUD_LAB_ID,userId,{action:'read',input:{}},signal,mockClient));assert.equal(rpcCalls,1);
});

test('WhatsApp bidireccional presenta la fecha y hora sin datos clínicos ni números reales',async()=>{
 const {saludWhatsAppDraft}=await import('../src/lib/saludWhatsApp');
 const request=make(7,{specialty:'nut',date:'2026-12-24',start_minute:840});
 const outgoing=saludWhatsAppDraft(request,'request')!;
 assert.equal(outgoing.recipient,'Dra. Alba Demo');
 assert.match(outgoing.message,/24\/12\/2026 a las 14:00/);
 assert.match(outgoing.message,/pendiente de tu confirmación/);
 assert.equal(saludWhatsAppDraft(request,'confirmation'),null);
 const confirmed={...request,status:'confirmed' as const};
 const reply=saludWhatsAppDraft(confirmed,'confirmation')!;
 assert.equal(reply.recipient,'Paciente Demo 007');
 assert.match(reply.message,/confirmada para el 24\/12\/2026 a las 14:00/);
 assert.equal(reply.reference,outgoing.reference);
 assert.equal(saludWhatsAppDraft(confirmed,'request'),null);
 const moved=saludWhatsAppDraft({...confirmed,date:'2026-12-28',start_minute:900},'confirmation')!;
 assert.match(moved.message,/28\/12\/2026 a las 15:00/);assert.doesNotMatch(moved.message,/24\/12\/2026|14:00/);
 for(const draft of [outgoing,reply,moved]){
  assert.doesNotMatch(draft.message,/nutricional|Dra\.|Paciente Demo|wa\.me|https?:|diagnóstico|\+591/i);
 }
 for(const status of ['rejected','absent','arrived','attended'] as const)assert.equal(saludWhatsAppDraft({...confirmed,status},'confirmation'),null);
});
test('aviso de WhatsApp es solo simulación y no contiene enlace a destinatario real',async()=>{
 const {SaludWhatsAppPreview}=await import('../src/components/storeadmin/StoreAdminSalud');
 const request=make(9);
 const first=renderToStaticMarkup(createElement(SaludWhatsAppPreview,{appointment:request,kind:'request'}));
 assert.match(first,/Avisar al profesional por WhatsApp/);assert.match(first,/Simular aviso por WhatsApp/);assert.match(first,/no se abre WhatsApp/);assert.doesNotMatch(first,/href=|wa\.me/);
 const second=renderToStaticMarkup(createElement(SaludWhatsAppPreview,{appointment:{...request,status:'confirmed'},kind:'confirmation'}));
 assert.match(second,/Confirmar al paciente por WhatsApp/);assert.match(second,/tu cita está confirmada/);assert.doesNotMatch(second,/href=|wa\.me/);
 const denied=renderToStaticMarkup(createElement(SaludWhatsAppPreview,{appointment:request,kind:'confirmation'}));assert.equal(denied,'');
});
