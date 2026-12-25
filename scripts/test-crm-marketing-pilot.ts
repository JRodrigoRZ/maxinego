import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCrmAudience,crmContactHash,matchesCrmSegment,type CrmConsentEvent} from '../src/lib/crmMarketingPilot';
import {buildCustomerDirectory,CUSTOMER_DIRECTORY_PILOT_ID as lab,type CustomerEntry,type CustomerOperation} from '../src/lib/customerDirectory';
import type {CustomerProfile} from '../src/lib/customerProfiles';
const other=crypto.randomUUID(),now=Date.parse('2026-12-25T18:00:00Z');
const order=(days:number,status='completado',phone='70000001',name='Prueba Ficticia'):CustomerOperation=>({id:crypto.randomUUID(),tenant_id:lab,customer_id:null,customer_name:name,customer_phone:phone,customer_email:null,created_at:new Date(now-days*86400000).toISOString(),status,kind:'order',reference:null,total:30});
const withProfile=(c:CustomerEntry,tags:CustomerProfile['tags']=[]):CustomerEntry=>({...c,profile:{id:crypto.randomUUID(),tenant_id:lab,key_hash:'a'.repeat(64),manual:false,name:null,phone:null,email:null,tags,revision:crypto.randomUUID(),created_at:new Date(now).toISOString()}});
const event=async(c:CustomerEntry,position:number,decision:CrmConsentEvent['decision'],overrides:Partial<CrmConsentEvent>={}):Promise<CrmConsentEvent>=>({id:crypto.randomUUID(),position,tenant_id:lab,profile_id:c.profile!.id,contact_hash:await crmContactHash(lab,c.phone),channel:'whatsapp',purpose:'marketing',evidence:'pilot_simulation_v1',decision,recorded_at:new Date(now).toISOString(),...overrides});
test('recuperación ignora solicitud pendiente posterior, exige pedido completado',async()=>{
 const [c]=buildCustomerDirectory(lab,[order(40),order(1,'pendiente')],now);
 assert.equal(c.inactive,false);
 const [r]=await buildCrmAudience(lab,[c],[],now);
 assert.equal(r.daysSinceCompletedRequest,40);assert.equal(matchesCrmSegment(r,'winback'),true);
 const [pending]=await buildCrmAudience(lab,buildCustomerDirectory(lab,[order(45,'pendiente')],now),[],now);
 assert.equal(matchesCrmSegment(pending,'winback'),false);
});
test('30 días inclusivo, reciente excluido, dos compras válidas recurrentes',async()=>{
 const [c]=await buildCrmAudience(lab,buildCustomerDirectory(lab,[order(30),order(40)],now),[],now);
 assert.equal(matchesCrmSegment(c,'winback'),true);assert.equal(matchesCrmSegment(c,'repeated'),true);
 const [r]=await buildCrmAudience(lab,buildCustomerDirectory(lab,[order(29)],now),[],now);assert.equal(matchesCrmSegment(r,'winback'),false);assert.equal(matchesCrmSegment(r,'repeated'),false);
});
test('VIP no implica permiso ni elegibilidad',async()=>{
 const c=withProfile(buildCustomerDirectory(lab,[order(45)],now)[0],['VIP']);
 const [r]=await buildCrmAudience(lab,[c],[],now);assert.equal(matchesCrmSegment(r,'vip'),true);assert.equal(r.state,'pending');assert.equal(matchesCrmSegment(r,'eligible'),false);
});
test('revocación reciente excluye aunque otra autorización aparezca luego en respuesta',async()=>{
 const c=withProfile(buildCustomerDirectory(lab,[order(45)],now)[0]);let granted=await event(c,1,'granted'),revoked=await event(c,2,'revoked');
 assert.equal((await buildCrmAudience(lab,[c],[granted],now))[0].state,'simulated_granted');
 assert.equal((await buildCrmAudience(lab,[c],[revoked,granted],now))[0].state,'simulated_revoked');
});
test('cambio del teléfono o ficha no hereda autorización',async()=>{
 const c=withProfile(buildCustomerDirectory(lab,[order(45)],now)[0]),e=await event(c,1,'granted');
 assert.equal((await buildCrmAudience(lab,[{...c,phone:'70000002'}],[e],now))[0].state,'pending');
 assert.equal((await buildCrmAudience(lab,[{...c,profile:undefined}],[e],now))[0].state,'no_profile');
});
test('teléfonos compartidos jamás habilitan selección ambigua',async()=>{
 const [a,b]=buildCustomerDirectory(lab,[order(40,'completado','70000001','Ficticio A'),order(40,'completado','70000001','Ficticio B')],now).map(c=>withProfile(c));
 const rows=await buildCrmAudience(lab,[a,b],[await event(a,1,'granted'),await event(b,2,'granted')],now);
 assert.ok(rows.every(r=>r.state==='shared_phone'));
});
test('no usa citas; rechaza otro tenant, eventos ambiguos y fuente clínica',async()=>{
 const c=withProfile(buildCustomerDirectory(lab,[order(40)],now)[0]),e=await event(c,1,'granted');
 await assert.rejects(buildCrmAudience(other,[c],[],now));await assert.rejects(buildCrmAudience(lab,[c],[{...e,tenant_id:other}],now));await assert.rejects(buildCrmAudience(lab,[c],[e,e],now));
 const appointment={...order(40),kind:'appointment',status:'confirmed',date:'2026-11-15',start_time:'08:00'} as CustomerOperation;
 const [withAppointment]=buildCustomerDirectory(lab,[appointment],now);await assert.rejects(buildCrmAudience(lab,[withAppointment],[],now));
 assert.notEqual(await crmContactHash(lab,c.phone),await crmContactHash(other,c.phone));
});
test('sin teléfono o identificación se excluye',async()=>{
 const c=withProfile(buildCustomerDirectory(lab,[order(40)],now)[0]);
 assert.equal((await buildCrmAudience(lab,[{...c,phone:'123'}],[],now))[0].state,'invalid_phone');
 assert.equal((await buildCrmAudience(lab,[{...c,identity:'unmatched'}],[],now))[0].state,'no_profile');
});
