// Isolated PostgreSQL fixture, never executes against Supabase.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {PGlite}=await import(process.env.PGLITE_MODULE||'@electric-sql/pglite');
const db=new PGlite(),root=new URL('../supabase/migrations/',import.meta.url);
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'), lab='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12', a=id(1),b=id(2),c=id(3),admin=id(91),owner=id(92),other=id(93),staff=id(94);
const sql=f=>readFileSync(new URL(f,root),'utf8');
const as=async(who,query,role='authenticated')=>db.transaction(async tx=>{await tx.exec("SET LOCAL ROLE "+role+"; SELECT set_config('fixture.actor','"+who+"',true)");return (await tx.query(query)).rows});
const call=(who,tenant,key,enabled,role='authenticated')=>as(who,`select public.set_store_module('${tenant}','${key}',${enabled}) result`,role).then(v=>v[0].result);
const get=(who,tenant,role='authenticated')=>as(who,`select public.get_store_modules('${tenant}') result`,role).then(v=>v[0].result);
const nil={clientes:false,fideliza:false,referidos:false,billar:false},all={clientes:true,fideliza:true,referidos:true,billar:true};
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; CREATE SCHEMA maxinego_internal;
GRANT USAGE ON SCHEMA auth,maxinego_internal TO authenticated;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('fixture.actor',true),'')::uuid$$;
CREATE TABLE public.stores(id uuid PRIMARY KEY,name text,status text,plan_id text,store_type text,created_at timestamptz DEFAULT now(),profile jsonb DEFAULT '{}');
CREATE TABLE public.store_users(tenant_id uuid,user_id uuid,role text,is_active boolean);
CREATE TABLE public.subscription_payments(id uuid PRIMARY KEY,tenant_id uuid,plan_id text,status text,bank_confirmed boolean,amount numeric,reviewed_at timestamptz,paid_on date);
CREATE TABLE public.products(id uuid PRIMARY KEY,tenant_id uuid,name text,price numeric,is_available boolean,status text,attributes jsonb DEFAULT '{}');
CREATE TABLE public.orders(id uuid PRIMARY KEY,tenant_id uuid,customer_id uuid,customer_name text,customer_phone text,customer_email text,status text,created_at timestamptz);
CREATE TABLE public.appointments(id uuid PRIMARY KEY,tenant_id uuid,customer_id uuid,customer_name text,customer_phone text,customer_email text,status text,created_at timestamptz,date date,start_time text,duration_minutes int);
INSERT INTO public.stores(id,name,status,plan_id,store_type) VALUES ('${lab}','Lab','inactivo','free','servicios'),('${a}','A','activo','basic','servicios'),('${b}','B','activo','pro','moda'),('${c}','C','suspendido','pro','general');
INSERT INTO public.store_users VALUES ('${a}','${owner}','admin',true),('${b}','${other}','admin',true),('${a}','${staff}','staff',true),('${lab}','${admin}','superadmin',true);
CREATE FUNCTION maxinego_internal.is_superadmin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$ SELECT EXISTS(SELECT 1 FROM public.store_users WHERE user_id=auth.uid() AND role='superadmin' AND is_active) $$;
CREATE FUNCTION maxinego_internal.is_tenant_admin(p_tenant uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$ SELECT maxinego_internal.is_superadmin() OR EXISTS(SELECT 1 FROM public.store_users WHERE tenant_id=p_tenant AND user_id=auth.uid() AND role='admin' AND is_active) $$;
GRANT EXECUTE ON FUNCTION maxinego_internal.is_tenant_admin(uuid) TO authenticated;
`);
for(const f of [
'20261222195523_merchant_customer_profiles_pilot.sql',
'20261222225634_fideliza_enrollment_pilot.sql','20261222234309_fideliza_visits_pilot.sql','20261223002617_fideliza_operations_pilot.sql','20261223010223_fideliza_reports_reconciliation_pilot.sql',
'20261223031512_referral_invitation_pilot.sql','20261223033402_referral_leads_pilot.sql','20261223035104_referral_credits_pilot.sql',
'20261223044625_billiards_configuration_pilot.sql','20261223050415_billiards_reservations_pilot.sql','20261223052950_billiards_sessions_pilot.sql',
'20261223094421_store_module_release.sql'])await db.exec('BEGIN;\n'+sql(f)+'\nCOMMIT;');
let n=0;
const check=async(name,f)=>{await f();console.log('OK',name);n++};
await check('pilot retained, no real shop enabled by migration',async()=>{assert.deepEqual(await get(admin,lab),all);assert.deepEqual(await get(admin,a),nil);assert.deepEqual(await get(owner,a),nil);assert.deepEqual(await get(admin,b),nil);assert.equal((await db.query("select count(*)::int n from maxinego_internal.store_module_entitlements")).rows[0].n,0)});
await check('no anonymous, staff, other tenant or store-admin entitlement write',async()=>{for(const p of [get(owner,b),get(staff,a),get(owner,a,'anon'),call(owner,a,'billar',true),call(staff,a,'fideliza',true),call(admin,a,'billar',true,'anon'),as(admin,"select * from maxinego_internal.store_module_entitlements")])await assert.rejects(p)});
await check('eligibility restricted: only active/trial Basic or Pro, Billar only general/services; Lab never adjustable',async()=>{await assert.rejects(call(admin,b,'billar',true));await assert.rejects(call(admin,c,'fideliza',true));await assert.rejects(call(admin,lab,'billar',false));await assert.rejects(call(admin,a,'invalid',true))});
await check('Fideliza activates Clientes only for requested tenant and refuses invalid dependency removal',async()=>{assert.deepEqual(await call(admin,a,'fideliza',true),{...nil,clientes:true,fideliza:true});assert.deepEqual(await get(owner,a),{...nil,clientes:true,fideliza:true});assert.deepEqual(await get(other,b),nil);await assert.rejects(call(admin,a,'clientes',false))});
await check('Fideliza pause condition and safe disablement',async()=>{
 let program=(await as(owner,`select public.fideliza_pilot('${a}','configure','{"goal":2,"reward":"Premio prueba","theme":"indigo","enabled":true,"revision":null}'::jsonb) result`))[0].result;
 assert.equal(program.ok,true);
 await assert.rejects(call(admin,a,'fideliza',false));
 let state=(await as(owner,`select public.fideliza_pilot('${a}','read','{}'::jsonb) result`))[0].result;
 await as(owner,`select public.fideliza_pilot('${a}','configure','${JSON.stringify({goal:2,reward:'Premio prueba',theme:'indigo',enabled:false,revision:state.program.revision})}'::jsonb)`);
 assert.equal((await call(admin,a,'fideliza',false)).fideliza,false);
 assert.deepEqual(await call(admin,a,'clientes',false),nil);
});
await check('Billar actual entitlement only, no config copied',async()=>{
 assert.equal((await call(admin,a,'billar',true)).billar,true);
 const state=(await as(owner,`select public.billiards_configuration_pilot('${a}','read','{}'::jsonb) result`))[0].result;
 assert.equal(state.config,null);assert.deepEqual(state.tables,[]);
 await assert.rejects(as(other,`select public.billiards_configuration_pilot('${a}','read','{}'::jsonb) result`));
 assert.deepEqual(await call(admin,a,'billar',false),nil);
 await assert.rejects(as(owner,`select public.billiards_configuration_pilot('${a}','read','{}'::jsonb) result`));
});
await check('Referidos real code, merchant report scoped, simulation never leaks',async()=>{
 assert.equal((await call(admin,a,'referidos',true)).referidos,true);
 let r=(await as(owner,`select public.referral_live('${a}','issue') result`))[0].result;
 assert.match(r.invitation.code,/^MXN-[0-9a-f]{32}$/);
 assert.equal(r.verified_count,0);
 await assert.rejects(as(owner,`select public.referral_invitation_pilot('${a}','read')`));
 await assert.rejects(as(other,`select public.referral_live('${a}','read')`));
 assert.deepEqual(await call(admin,a,'referidos',false),nil);
 await assert.rejects(as(owner,`select public.referral_live('${a}','read')`));
});
await check('store plans, status and profile remained unchanged; every transition audited',async()=>{
 assert.deepEqual((await db.query("select status,plan_id,profile from stores where id='"+a+"'")).rows,[{status:'activo',plan_id:'basic',profile:{}}]);
 assert.equal((await db.query("select count(*)::int n from maxinego_internal.store_module_changes where tenant_id='"+a+"'")).rows[0].n,8);
});
await db.close();console.log('PASS',n,'checks');
