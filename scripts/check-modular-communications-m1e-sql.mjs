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

await db.exec('BEGIN;'+readFileSync(new URL('../supabase/migrations/20261226200544_modular_communications_m1e.sql',import.meta.url),'utf8')+'COMMIT;');
let checks=0;async function test(name,fn){await fn();checks++;console.log('OK',name)}
let w=await create(a,'Piloto M1B CRM'),w2=await create(b,'Piloto M1B Connect'),w3=await create(id(12),'Piloto M1B Conversa');
for(const m of ['crm','conversa'])w=await mutation(w,'assign',{module:m,assigned:true});w=await mutation(w,'configure');
w2=await mutation(w2,'assign',{module:'connect',assigned:true});w2=await mutation(w2,'configure');
for(const m of ['conversa','connect'])w3=await mutation(w3,'assign',{module:m,assigned:true});w3=await mutation(w3,'configure');
await q(`INSERT INTO auth.users(id,email,email_confirmed_at,raw_app_meta_data) VALUES('${id(34)}','m1c-44444444444444444444444444444444@example.invalid',now(),'{"mx_modular_pilot_workspace":"${id(12)}"}')`);await q(`INSERT INTO auth.sessions VALUES('${id(134)}','${id(34)}',null)`);
await access(admin,a,'bind',id(30),w.revision);await access(admin,b,'bind',id(31),w2.revision);await access(admin,id(12),'bind',id(34),w3.revision);w=await call(admin,a,'read');w2=await call(admin,b,'read');w3=await call(admin,id(12),'read');
const fid=(op,p)=>as('authenticated',id(30),id(130),'aal1',`SELECT public.modular_fideliza_m1d(null,'${op}','${JSON.stringify({...p,confirmation:'M1D-DATOS-FICTICIOS'})}'::jsonb) value`).then(x=>x[0].value);
const comm=(actor,session,wid,op,p={},role='authenticated',aal='aal1')=>as(role,actor,session,aal,`SELECT public.modular_communications_m1e(${wid?"'"+wid+"'":'null'},'${op}','${JSON.stringify(op==='read'?p:{...p,confirmation:'M1E-SIMULACION-SIN-ENVIOS'}).replaceAll("'","''")}'::jsonb) value`).then(x=>x[0].value);
const A=(op,p={})=>comm(id(30),id(130),null,op,p);const B=(op,p={})=>comm(id(31),id(131),null,op,p);const C=(op,p={})=>comm(id(34),id(134),null,op,p);const SA=(op,p={})=>comm(admin,sid,a,op,p,'authenticated','aal2');
const connection={revision:null,meta_pending:true,simulation_only:true,no_credentials:true};
const p1=id(200),p2=id(201),p3=id(202),r1=id(210),r2=id(211),r3=id(212),c1=id(220),c2=id(221),rc=id(230),cc=id(231);
await test('independent rights, no seed or direct access, incorrect session and workspace denied',async()=>{
 assert.deepEqual((await A('read')).recipients,[]);assert.equal((await A('read')).ready,false);assert.equal((await B('read')).connect,true);assert.equal((await B('read')).conversa,false);assert.deepEqual((await B('read')).profiles,[]);
 await deny(comm(id(30),id(130),b,'read'));await deny(comm(id(30),id(131),null,'read'));await deny(comm(admin,sid,a,'read',{},'authenticated','aal1'));assert.deepEqual(await SA('read'),await A('read'));
 for(const role of ['anon','authenticated','service_role'])for(const name of ['modular_connect_demo','modular_comm_recipients','modular_comm_campaigns','modular_comm_queue','modular_comm_inbox','modular_comm_audit'])await deny(as(role,id(30),id(130),'aal1','SELECT * FROM maxinego_internal.'+name));
 await deny(comm(id(30),id(130),null,'read',{},'anon'));await deny(comm(id(30),id(130),null,'read',{},'service_role'));await deny(B('recipient',{recipient_id:rc,profile_id:null}));
});
await test('CRM uses shared M1D customers once, no personal fields and no queue without Connect',async()=>{
 for(const p of [p1,p2,p3])await fid('customer',{profile_id:p});
 await deny(A('recipient',{recipient_id:r1,profile_id:p1,phone:'+59100000000'}),'22023');await deny(A('recipient',{recipient_id:r1,profile_id:id(999)}));
 await A('recipient',{recipient_id:r1,profile_id:p1});await A('recipient',{recipient_id:r2,profile_id:p2});await A('recipient',{recipient_id:r3,profile_id:p3});
 await deny(A('recipient',{recipient_id:id(213),profile_id:p1}),'23505');await deny(A('recipient',{recipient_id:id(214),profile_id:null}));
 await A('segment',{recipient_id:r1,segment:'vip'});await A('permission',{recipient_id:r1,consent:true});await A('permission',{recipient_id:r2,consent:true});
 await A('draft',{campaign_id:c1,origin:'crm',template:'promo_demo',audience:'all'});assert.equal((await A('read')).campaigns[0].state,'draft');
 await deny(A('queue',{campaign_id:c1}));await deny(A('connect',connection));assert.equal((await A('read')).real_sends,0);
});
await test('Connect-only checklist, standalone Conversa, and exact entitlement gate',async()=>{
 await deny(B('connect',{...connection,no_credentials:false}),'22023');
 await deny(B('connect',{...connection,access_token:'fake'}),'22023');
 await B('connect',connection);assert.equal((await B('read')).connection.state,'simulated');assert.equal((await B('read')).ready,false);
 await C('recipient',{recipient_id:rc,profile_id:null});await C('permission',{recipient_id:rc,consent:true});await C('draft',{campaign_id:cc,origin:'conversa',template:'confirmacion_demo',audience:'all'});
 await C('connect',connection);await C('queue',{campaign_id:cc});assert.equal((await C('read')).queue.length,1);assert.equal((await C('read')).ready,true);
 await deny(A('permission',{recipient_id:rc,consent:true}));await deny(C('permission',{recipient_id:r1,consent:true}));assert.equal((await C('read')).profiles.length,0);
});
await test('consented queue, opt-out, pause/resume, duplicate protection; real sends remain zero',async()=>{
 w=await mutation(w,'assign',{module:'connect',assigned:true});await deny(A('read'));w=await mutation(w,'configure');
 await A('connect',connection);await A('queue',{campaign_id:c1});let d=await A('read');assert.equal(d.queue.length,3);assert.equal(d.queue.filter(q=>q.state==='pending').length,2);assert.equal(d.queue.filter(q=>q.state==='excluded').length,1);
 await deny(A('queue',{campaign_id:c1}),'22023');const q1=d.queue.find(q=>q.recipient_id===r1).id,q2=d.queue.find(q=>q.recipient_id===r2).id;
 await A('pause_campaign',{campaign_id:c1});await deny(A('simulate',{queue_id:q1,outcome:'delivered_demo'}),'22023');await A('resume_campaign',{campaign_id:c1});
 await A('inbound',{recipient_id:r2,kind:'optout_demo'});d=await A('read');assert.equal(d.recipients.find(r=>r.id===r2).consent,false);assert.equal(d.queue.find(q=>q.id===q2).state,'excluded');
 await deny(A('simulate',{queue_id:q2,outcome:'delivered_demo'}),'22023');
 await A('pause_connection',{revision:d.connection.revision});await deny(A('simulate',{queue_id:q1,outcome:'delivered_demo'}));
 await A('connect',{...connection,revision:(await A('read')).connection.revision});await A('simulate',{queue_id:q1,outcome:'delivered_demo'});await A('simulate',{queue_id:q1,outcome:'read_demo'});d=await A('read');
 assert.equal(d.campaigns.find(c=>c.id===c1).state,'completed');assert.equal(d.real_sends,0);await deny(A('simulate',{queue_id:q1,outcome:'read_demo'}),'22023');
 await A('draft',{campaign_id:c2,origin:'crm',template:'promo_demo',audience:'all'});await A('queue',{campaign_id:c2});d=await A('read');assert.equal(d.queue.filter(q=>q.campaign_id===c2&&q.state==='excluded').length,2);
});
await test('retiring CRM hides its records and queues rather than transferring permissions',async()=>{
 w=await mutation(w,'assign',{module:'crm',assigned:false});await deny(A('read'));w=await mutation(w,'configure');
 let d=await A('read');assert.equal(d.crm,false);assert.deepEqual(d.profiles,[]);assert.deepEqual(d.recipients,[]);assert.deepEqual(d.campaigns,[]);assert.deepEqual(d.queue,[]);assert.deepEqual(d.inbox,[]);
 await deny(A('permission',{recipient_id:r1,consent:true}));await deny(A('draft',{campaign_id:id(250),origin:'crm',template:'promo_demo',audience:'all'}));
 w=await mutation(w,'assign',{module:'crm',assigned:true});w=await mutation(w,'configure');d=await A('read');assert.equal(d.recipients.length,3);assert.equal(d.campaigns.length,2);
});
await test('inbox response window, consent, suspension, no historical store data mutation',async()=>{
 await A('inbound',{recipient_id:r1,kind:'reply_demo'});let i=(await A('read')).inbox.find(x=>x.recipient_id===r1&&x.kind==='reply_demo');await A('respond',{inbox_id:i.id});await deny(A('respond',{inbox_id:i.id}),'22023');
 await A('inbound',{recipient_id:r1,kind:'reply_demo'});i=(await A('read')).inbox.find(x=>x.recipient_id===r1&&!x.responded);await q(`UPDATE maxinego_internal.modular_comm_inbox SET happened_at=now()-interval '25 hours' WHERE id='${i.id}'`);await deny(A('respond',{inbox_id:i.id}),'22023');
 await A('inbound',{recipient_id:r2,kind:'reply_demo'});i=(await A('read')).inbox.find(x=>x.recipient_id===r2&&x.kind==='reply_demo');await deny(A('respond',{inbox_id:i.id}),'22023');
 await deny(q('DELETE FROM maxinego_internal.modular_comm_audit'));
 w=await mutation(w,'suspend');await deny(A('read'));await deny(SA('read'));w=await mutation(w,'resume');w=await mutation(w,'configure');
 await access(admin,a,'revoke',null,w.revision);await deny(A('read'));assert.equal((await SA('read')).real_sends,0);
 assert.deepEqual(await q('select * from stores'),before.stores);assert.deepEqual(await q('select * from store_users'),before.members);assert.deepEqual(await q('select * from public.products'),before.products);
});
console.log(checks+' M1E SQL groups passed');await db.close();
