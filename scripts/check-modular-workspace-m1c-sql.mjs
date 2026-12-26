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
await db.exec('BEGIN;'+readFileSync(new URL('../supabase/migrations/20261226183600_modular_workspace_m1c.sql',import.meta.url),'utf8')+'COMMIT;');
const access=(actor,w,op,uid=null,revision=null,role='authenticated',aal='aal2',session=sid)=>as(role,actor,session,aal,`SELECT public.modular_workspace_access_admin('${w}','${op}',${uid?"'"+uid+"'":"null"},${revision?"'"+revision+"'":"null"},'M1C-PILOTO-SIN-TIENDA') AS value`).then(x=>x[0].value);
const mine=(actor,session,role='authenticated',aal='aal1')=>as(role,actor,session,aal,'SELECT public.modular_my_workspace() AS value').then(x=>x[0].value);
let checks=0;async function test(name,fn){await fn();checks++;console.log('OK',name)}
let w=await create(a,'Piloto M1B Fideliza'),w2=await create(b,'Piloto M1B Connect');
await test('private access starts empty, only admin with current MFA may manage',async()=>{
 assert.deepEqual(await access(admin,a,'status'),{linked:false,history_count:0});
 await deny(access(admin,a,'preflight',null,w.revision));
 for(const role of ['anon','service_role'])await deny(access(admin,a,'status',null,null,role));
 await deny(access(admin,a,'status',null,null,'authenticated','aal1'));
 await deny(access(shopUser,a,'status',null,null,'authenticated','aal2',id(91)));
 assert.equal(await mine(id(30),id(130)),null);
 await deny(mine(id(30),id(130),'anon'));
 await deny(mine(id(30),id(130),'service_role'));
 await deny(as('authenticated',id(30),id(130),'aal1','SELECT * FROM maxinego_internal.modular_workspace_members'));
});
await test('configured workspace and exact generated account required; stale version rejected',async()=>{
 w=await mutation(w,'assign',{module:'fideliza',assigned:true});w=await mutation(w,'configure');
 assert.deepEqual(await access(admin,a,'preflight',null,w.revision),{eligible:true});
 await deny(access(admin,a,'bind',shopUser,w.revision));
 await deny(access(admin,a,'bind',id(31),w.revision));
 await deny(access(admin,a,'bind',id(32),w.revision));
 await deny(access(admin,a,'bind',id(33),w.revision));
 await deny(access(admin,a,'bind',id(30),id(99)),'40001');
 assert.deepEqual(await access(admin,a,'bind',id(30),w.revision),{linked:true});
 w=await call(admin,a,'read');
 await deny(access(admin,a,'preflight',null,w.revision));
});
await test('independent account reads only own assigned modules, not another session or store',async()=>{
 const m=await mine(id(30),id(130));assert.equal(m.id,a);assert.deepEqual(m.assigned,['fideliza']);assert.equal(m.clientes_included,true);assert.equal(m.has_store,false);assert.equal(m.operational,false);assert.equal(m.billable,false);
 assert.equal(await mine(id(30),id(131)),null);assert.equal(await mine(id(30),id(135)),null);assert.equal(await mine(id(30),id(130),'authenticated',null),null);assert.equal(await mine(id(31),id(131)),null);assert.equal(await mine(shopUser,id(91)),null);
 await deny(call(id(30),null,'list',{},'authenticated','aal1',id(130)));
 await deny(q(`INSERT INTO stores VALUES('${a}','No tienda','activo','pro')`));
 await q(`INSERT INTO store_users VALUES('${existing}','${id(30)}',true)`);assert.equal(await mine(id(30),id(130)),null);await q(`DELETE FROM store_users WHERE user_id='${id(30)}'`);
});
await test('suspend, re-review, revocation, and unrelated stores remain intact',async()=>{
 w=await mutation(w,'suspend');assert.equal(await mine(id(30),id(130)),null);w=await mutation(w,'resume');assert.equal(await mine(id(30),id(130)),null);w=await mutation(w,'configure');assert.equal((await mine(id(30),id(130))).id,a);
 w=await mutation(w,'assign',{module:'crm',assigned:true});assert.equal(await mine(id(30),id(130)),null);w=await mutation(w,'configure');assert.deepEqual((await mine(id(30),id(130))).assigned,['crm','fideliza']);
 assert.deepEqual(await access(admin,a,'revoke',null,w.revision),{linked:false});assert.equal(await mine(id(30),id(130)),null);
 assert.deepEqual(await access(admin,a,'status'),{linked:false,history_count:1});
 assert.deepEqual(await q('select * from stores'),before.stores);assert.deepEqual(await q('select * from store_users'),before.members);assert.deepEqual(await q('select * from public.products'),before.products);
});
console.log(checks+' M1C SQL groups passed');await db.close();
