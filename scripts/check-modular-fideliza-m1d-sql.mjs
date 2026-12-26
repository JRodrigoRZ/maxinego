import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {PGlite}=await import(process.env.PGLITE_MODULE||'@electric-sql/pglite');
const db=new PGlite(),id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const admin=id(1),shopUser=id(2),org=id(3),existing=id(4),a=id(10),b=id(11),sid=id(90);
const q=async s=>(await db.query(s)).rows;
const as=(role,actor,sid,aal,sql)=>db.transaction(async t=>{await t.exec(`set local role ${role};select set_config('fixture.actor','${actor??''}',true),set_config('fixture.jwt','${JSON.stringify({session_id:sid,aal})}',true)`);return (await t.query(sql)).rows});
const deny=(p,code='42501')=>assert.rejects(p,e=>e.code===code);
const call=(actor,w,op,body={},role='authenticated',aal='aal2',session=sid)=>as(role,actor,session,aal,`SELECT public.modular_workspace_admin(${w?"'"+w+"'":'null'},'${op}','${JSON.stringify(body).replaceAll("'","''")}'::jsonb) value`).then(x=>x[0].value);
const create=(w,name)=>call(admin,w,'create',{name,pilot_only:true,confirmation:'M1B-PILOTO-PRIVADO'});
const mutation=(w,op,data={})=>call(admin,w.id,op,{revision:w.revision,confirmation:'M1B-SIN-ACTIVACION',...data});
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; CREATE SCHEMA maxinego_internal;
GRANT USAGE ON SCHEMA auth,maxinego_internal TO anon,authenticated,service_role;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('fixture.actor',true),'')::uuid$$;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql AS $$SELECT current_setting('fixture.jwt',true)::jsonb$$;
CREATE TABLE auth.users(id uuid primary key,is_anonymous boolean not null default false,banned_until timestamptz);
CREATE SCHEMA salud_private; CREATE SCHEMA salud_real_private; CREATE TABLE salud_private.members(user_id uuid); CREATE TABLE salud_real_private.staff(user_id uuid);
CREATE TABLE auth.sessions(id uuid primary key,user_id uuid references auth.users,not_after timestamptz);
CREATE TABLE auth.mfa_factors(user_id uuid,status text,factor_type text);
CREATE TABLE public.stores(id uuid primary key,name text,status text,plan_id text);
CREATE TABLE public.store_users(tenant_id uuid,user_id uuid,is_active boolean);
CREATE TABLE public.products(id uuid primary key,tenant_id uuid);
CREATE TABLE maxinego_internal.store_module_entitlements(tenant_id uuid,module text,enabled boolean);
CREATE FUNCTION maxinego_internal.is_superadmin() RETURNS boolean LANGUAGE sql AS $$SELECT auth.uid()='${admin}'::uuid$$;
INSERT INTO auth.users VALUES('${admin}',false,null),('${shopUser}',false,null),('${org}',false,null);
INSERT INTO auth.sessions VALUES('${sid}','${admin}',null),('${id(91)}','${shopUser}',null),('${id(92)}','${admin}',now()-interval '1h');
INSERT INTO auth.mfa_factors VALUES('${admin}','verified','totp'),('${shopUser}','verified','totp');
INSERT INTO public.stores VALUES('${existing}','Tienda ficticia preexistente','activo','pro');
INSERT INTO public.store_users VALUES('${existing}','${shopUser}',true);
INSERT INTO public.products VALUES('${id(20)}','${existing}');
INSERT INTO maxinego_internal.store_module_entitlements VALUES('${existing}','fideliza',true);
`);
const before={stores:await q('select * from stores'),members:await q('select * from store_users'),products:await q('select * from products'),entitlements:await q('select * from maxinego_internal.store_module_entitlements')};
await db.exec('BEGIN;'+readFileSync(new URL('../supabase/migrations/20261226175117_modular_workspace_m1b.sql',import.meta.url),'utf8')+'COMMIT;');

await db.exec(`ALTER TABLE auth.users ADD COLUMN email text, ADD COLUMN email_confirmed_at timestamptz, ADD COLUMN raw_app_meta_data jsonb;
INSERT INTO auth.users(id,email,email_confirmed_at,raw_app_meta_data) VALUES
('${id(30)}','m1c-11111111111111111111111111111111@example.invalid',now(),'{"mx_modular_pilot_workspace":"${a}"}'),
('${id(31)}','m1c-22222222222222222222222222222222@example.invalid',now(),'{"mx_modular_pilot_workspace":"${b}"}'),
('${id(32)}','ordinary@example.invalid',now(),'{}'),
('${id(33)}','m1c-33333333333333333333333333333333@example.invalid',now(),'{"mx_modular_pilot_workspace":"${a}"}');
INSERT INTO auth.sessions VALUES('${id(130)}','${id(30)}',null),('${id(131)}','${id(31)}',null),('${id(132)}','${id(32)}',null),('${id(133)}','${id(33)}',null),('${id(135)}','${id(30)}',now()-interval '1 hour');
INSERT INTO salud_real_private.staff VALUES('${id(33)}');`);
await db.exec('BEGIN;'+readFileSync(new URL('../supabase/migrations/20261226191359_modular_workspace_m1c.sql',import.meta.url),'utf8')+'COMMIT;');
const access=(actor,w,op,uid=null,revision=null,role='authenticated',aal='aal2',session=sid)=>as(role,actor,session,aal,`SELECT public.modular_workspace_access_admin('${w}','${op}',${uid?"'"+uid+"'":"null"},${revision?"'"+revision+"'":"null"},'M1C-PILOTO-SIN-TIENDA') AS value`).then(x=>x[0].value);
const mine=(actor,session,role='authenticated',aal='aal1')=>as(role,actor,session,aal,'SELECT public.modular_my_workspace() AS value').then(x=>x[0].value);

await db.exec('BEGIN;'+readFileSync(new URL('../supabase/migrations/20261226193510_modular_fideliza_m1d.sql',import.meta.url),'utf8')+'COMMIT;');
let checks=0;async function test(name,fn){await fn();checks++;console.log('OK',name)}
let w=await create(a,'Piloto M1B Fideliza'),w2=await create(b,'Piloto M1B CRM');
w=await mutation(w,'assign',{module:'fideliza',assigned:true});w=await mutation(w,'configure');
w2=await mutation(w2,'assign',{module:'crm',assigned:true});w2=await mutation(w2,'configure');
await access(admin,a,'bind',id(30),w.revision);await access(admin,b,'bind',id(31),w2.revision);w=await call(admin,a,'read');w2=await call(admin,b,'read');
const fid=(actor,session,wid,op,p={},role='authenticated',aal='aal1')=>as(role,actor,session,aal,`SELECT public.modular_fideliza_m1d(${wid?"'"+wid+"'":'null'},'${op}','${JSON.stringify(op==='read'?p:{...p,confirmation:'M1D-DATOS-FICTICIOS'}).replaceAll("'","''")}'::jsonb) value`).then(x=>x[0].value);
const A=(op,p={})=>fid(id(30),id(130),null,op,p);
const B=(op,p={})=>fid(id(31),id(131),null,op,p);
const SA=(op,p={})=>fid(admin,sid,a,op,p,'authenticated','aal2');
const customer=id(200);let qr,card,source1,source2,stamp1,redeem;
await test('no seeds, private RLS and member/admin isolation; CRM-only clients',async()=>{
 const d=await A('read');assert.equal(d.workspace_id,a);assert.equal(d.fideliza,true);assert.deepEqual(d.customers,[]);
 assert.equal((await B('read')).workspace_id,b);assert.equal((await B('read')).fideliza,false);
 await deny(fid(id(30),id(130),b,'read'));await deny(fid(id(30),id(131),null,'read'));
 await deny(fid(admin,sid,a,'read',{},'authenticated','aal1'));
 await deny(fid(id(30),id(130),null,'read',{},'anon'));await deny(fid(id(30),id(130),null,'read',{},'service_role'));
 assert.deepEqual(await SA('read'),d);await deny(B('configure',{goal:2,reward:'producto_demo',enabled:true}));
 await B('customer',{profile_id:customer});assert.equal((await B('read')).customers.length,1);assert.equal((await A('read')).customers.length,0);
 for(const tab of ['modular_fideliza_programs','modular_customer_profiles','modular_fideliza_cards','modular_fideliza_sources','modular_fideliza_movements'])for(const role of ['anon','authenticated','service_role'])await deny(as(role,id(30),id(130),'aal1','SELECT * FROM maxinego_internal.'+tab));
 assert.equal((await q("select count(*)::int n from pg_class where relnamespace='maxinego_internal'::regnamespace and relname in('modular_fideliza_programs','modular_customer_profiles','modular_fideliza_cards','modular_fideliza_sources','modular_fideliza_movements') and relrowsecurity"))[0].n,5);
});
await test('only synthetic clients and consented cards; stale configuration and QR isolation',async()=>{
 await deny(A('customer',{profile_id:customer,name:'Not permitted'}),'22023');await A('customer',{profile_id:customer});await A('customer',{profile_id:customer});assert.equal((await A('read')).customers.length,1);
 await deny(A('configure',{goal:1,reward:'producto_demo',enabled:true}),'22023');
 await A('configure',{goal:2,reward:'producto_demo',enabled:true,revision:null});const p=(await A('read')).program;
 await deny(A('configure',{goal:3,reward:'producto_demo',enabled:true,revision:id(99)}),'40001');
 await deny(A('issue',{profile_id:customer,consent:false}),'22023');await deny(A('issue',{profile_id:id(201),consent:true}),'22023');
 const issued=await A('issue',{profile_id:customer,consent:true});qr=issued.qr;card=issued.card_id;assert.match(qr,/^MXF-M1D:[0-9a-f]{64}$/);
 assert.equal((await A('lookup',{qr})).card_id,card);await deny(B('lookup',{qr}));assert.ok(!JSON.stringify(await A('read')).includes(qr));await deny(A('issue',{profile_id:customer,consent:true}),'22023');
});
await test('second Fideliza space cannot use another workspace QR or card',async()=>{
 w2=await mutation(w2,'assign',{module:'fideliza',assigned:true});w2=await mutation(w2,'configure');
 await B('configure',{goal:2,reward:'producto_demo',enabled:true,revision:null});
 const other=(await B('issue',{profile_id:customer,consent:true}));assert.notEqual(other.card_id,card);
 await deny(B('lookup',{qr}));await deny(A('lookup',{qr:other.qr}));await deny(B('rotate',{card_id:card}));await deny(A('rotate',{card_id:other.card_id}));
 await B('register_source',{qr:other.qr,kind:'venta_demo',reference:'LAB-M1D-000001'});
 assert.equal((await A('read')).sources.length,0);assert.equal((await B('read')).sources.length,1);
});
await test('sources require separate verification; one credit only, replay idempotent; no real reference',async()=>{
 await deny(A('register_source',{qr,kind:'venta_demo',reference:'REAL-123'}),'22023');
 await A('register_source',{qr,kind:'venta_demo',reference:'LAB-M1D-000001'});source1=(await A('read')).sources[0].id;
 await deny(A('stamp',{qr,source_id:source1,operation_id:id(300),identity_checked:true}),'22023');
 await deny(A('verify_source',{qr,source_id:source1,verified_demo:false}),'22023');await A('verify_source',{qr,source_id:source1,verified_demo:true});
 await deny(A('stamp',{qr,source_id:source1,operation_id:id(300),identity_checked:false}),'22023');
 const p={qr,source_id:source1,operation_id:id(300),identity_checked:true};assert.equal((await A('stamp',p)).replayed,false);assert.equal((await A('stamp',p)).replayed,true);
 await deny(A('stamp',{...p,operation_id:id(301)}),'23505');await deny(A('redeem',{qr,operation_id:id(300),identity_checked:true}),'23505');
 assert.equal((await A('read')).cards[0].balance,1);stamp1=(await A('read')).movements[0].id;
 await deny(A('cancel_source',{qr,source_id:source1}),'22023');
});
await test('canje protects balance; compensated reversals cannot duplicate or go negative',async()=>{
 await deny(A('redeem',{qr,operation_id:id(302),identity_checked:true}),'22023');
 await A('register_source',{qr,kind:'servicio_demo',reference:'LAB-M1D-000002'});source2=(await A('read')).sources.find(x=>x.reference==='LAB-M1D-000002').id;
 await A('verify_source',{qr,source_id:source2,verified_demo:true});await A('stamp',{qr,source_id:source2,operation_id:id(303),identity_checked:true});
 await A('redeem',{qr,operation_id:id(304),identity_checked:true});let d=await A('read');assert.equal(d.cards[0].balance,0);redeem=d.movements.find(m=>m.kind==='redeem').id;
 await deny(A('reverse',{qr,movement_id:stamp1,operation_id:id(305),identity_checked:true}),'22023');
 await A('reverse',{qr,movement_id:redeem,operation_id:id(306),identity_checked:true});assert.equal((await A('read')).cards[0].balance,2);
 await A('reverse',{qr,movement_id:stamp1,operation_id:id(307),identity_checked:true});assert.equal((await A('read')).cards[0].balance,1);await deny(A('reverse',{qr,movement_id:stamp1,operation_id:id(308),identity_checked:true}),'22023');
 await A('cancel_source',{qr,source_id:source1});assert.equal((await A('read')).sources.find(s=>s.id===source1).reversed,true);
 await deny(A('stamp',{qr,source_id:source1,operation_id:id(309),identity_checked:true}));await deny(q('DELETE FROM maxinego_internal.modular_fideliza_movements'));
});
await test('rotated and revoked QR stop operations, pause and suspension block activity',async()=>{
 const old=qr;qr=(await A('rotate',{card_id:card})).qr;await deny(A('lookup',{qr:old}));assert.equal((await A('lookup',{qr})).card_id,card);
 let p=(await A('read')).program;await A('configure',{...p,enabled:false});await deny(A('lookup',{qr}));await A('revoke',{card_id:card});p=(await A('read')).program;await A('configure',{...p,enabled:true});await deny(A('lookup',{qr}));
 w=await mutation(w,'suspend');await deny(A('read'));await deny(SA('read'));w=await mutation(w,'resume');await deny(A('read'));w=await mutation(w,'configure');assert.equal((await A('read')).cards[0].revoked,true);
 await access(admin,a,'revoke',null,w.revision);await deny(A('read'));assert.equal((await SA('read')).cards[0].balance,1);
 assert.deepEqual(await q('select * from stores'),before.stores);assert.deepEqual(await q('select * from store_users'),before.members);assert.deepEqual(await q('select * from public.products'),before.products);
});
console.log(checks+' M1D SQL groups passed');await db.close();
