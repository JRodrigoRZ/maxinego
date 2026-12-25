import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {PGlite}=await import(process.env.PGLITE_MODULE||'@electric-sql/pglite');
const db=new PGlite();
const lab='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12',other='10000000-0000-4000-8000-000000000002';
const u=i=>'20000000-0000-4000-8000-'+String(i).padStart(12,'0');
const profile=i=>'30000000-0000-4000-8000-'+String(i).padStart(12,'0');
await db.exec(`
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth; CREATE SCHEMA maxinego_internal;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.stores(id uuid PRIMARY KEY);
CREATE TABLE public.store_users(user_id uuid,tenant_id uuid,role text,is_active boolean);
INSERT INTO stores VALUES ('${lab}'),('${other}');
INSERT INTO store_users VALUES ('${u(1)}','${lab}','admin',true),('${u(2)}','${other}','admin',true),('${u(3)}','${lab}','staff',true),('${u(4)}','${lab}','admin',false),('${u(5)}','${other}','superadmin',true);
CREATE FUNCTION maxinego_internal.is_tenant_admin(check_tenant_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$ SELECT EXISTS(SELECT 1 FROM public.store_users su WHERE su.user_id=auth.uid() AND su.is_active AND (su.role='superadmin' OR (su.tenant_id=check_tenant_id AND su.role='admin'))) $$;
CREATE FUNCTION maxinego_internal.is_superadmin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$ SELECT EXISTS(SELECT 1 FROM public.store_users su WHERE su.user_id=auth.uid() AND su.is_active AND su.role='superadmin') $$;
CREATE FUNCTION maxinego_internal.module_enabled(t uuid,m text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$ SELECT maxinego_internal.is_tenant_admin(t) AND m='clientes' $$;
GRANT USAGE ON SCHEMA auth,maxinego_internal TO authenticated;
GRANT EXECUTE ON FUNCTION maxinego_internal.is_tenant_admin(uuid),maxinego_internal.module_enabled(uuid,text) TO authenticated;
CREATE TABLE public.merchant_customer_profiles(tenant_id uuid REFERENCES public.stores(id) ON DELETE CASCADE,id uuid PRIMARY KEY,tags text[],UNIQUE(tenant_id,id));
ALTER TABLE public.merchant_customer_profiles ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.merchant_customer_profiles TO authenticated;
GRANT UPDATE(tags) ON public.merchant_customer_profiles TO authenticated;
CREATE POLICY mcp_select ON public.merchant_customer_profiles FOR SELECT TO authenticated USING (maxinego_internal.is_tenant_admin(tenant_id) AND maxinego_internal.module_enabled(tenant_id,'clientes'));
CREATE POLICY mcp_update ON public.merchant_customer_profiles FOR UPDATE TO authenticated USING (maxinego_internal.is_tenant_admin(tenant_id) AND maxinego_internal.module_enabled(tenant_id,'clientes')) WITH CHECK (maxinego_internal.is_tenant_admin(tenant_id) AND maxinego_internal.module_enabled(tenant_id,'clientes'));
INSERT INTO public.merchant_customer_profiles VALUES ('${lab}','${profile(1)}','{}'),('${other}','${profile(2)}','{}');
`);
const migration=readFileSync(new URL('../supabase/migrations/20261225220516_crm_marketing_6a_pilot.sql',import.meta.url),'utf8');
await db.exec('BEGIN;'+migration+'COMMIT;');
const q=(role,uid,sql)=>db.transaction(async tx=>{await tx.exec(`SET LOCAL ROLE ${role}; SELECT set_config('request.jwt.claim.sub','${uid}',true);`);return (await tx.query(sql)).rows});
const table='public.crm_marketing_consent_pilot';
const insert=(tenant=lab,prof=profile(1),decision='granted',prior='NULL')=>`INSERT INTO ${table}(tenant_id,profile_id,contact_hash,decision,prior_position) VALUES ('${tenant}','${prof}','${'a'.repeat(64)}','${decision}',${prior}) RETURNING *`;
await db.exec('BEGIN;'+readFileSync(new URL('../supabase/migrations/20261225224329_crm_marketing_6b_pilot.sql',import.meta.url),'utf8')+'COMMIT;');
const drafts='public.crm_campaign_drafts_pilot', sims='public.crm_campaign_simulations_pilot';
const make=(tenant=lab)=>`INSERT INTO ${drafts}(tenant_id,name,template,segment) VALUES ('${tenant}','Campaña ficticia','Hola {nombre}','winback') RETURNING *`;
let d,consent,revoked,n=0;
const check=async(name,fn)=>{await fn();n++;console.log('OK',name)};
const req=()=>crypto.randomUUID();
const sim=(positions,id=req(),revision=d.revision,tenant=lab)=>`SELECT public.crm_campaign_simulate_pilot('${tenant}','${d.id}','${revision}',ARRAY[${positions.join(',')}]::bigint[],'${id}') AS result`;
// Existing history is deliberately seeded before migration, then checked intact.
[d]=await q('authenticated',u(1),make());
[consent]=await q('authenticated',u(1),insert());
const firstReq=req();
await q('authenticated',u(1),sim([consent.position],firstReq));
await db.exec('BEGIN;'+readFileSync(new URL('../supabase/migrations/20261225230819_crm_marketing_6d_pilot_control.sql',import.meta.url),'utf8')+'COMMIT;');
const admin=async(i,enabled='NULL',rev='NULL')=>(await q('authenticated',u(i),`SELECT public.crm_pilot_admin(${enabled},${rev}) AS result`))[0].result;
const available=async(i,t=lab)=>(await q('authenticated',u(i),`SELECT public.crm_pilot_available('${t}') AS enabled`))[0].enabled;
let initial,paused,resumed;
await check('migrating preserves enabled pilot, existing counts and no sending',async()=>{
 initial=await admin(5);assert.equal(initial.enabled,true);assert.equal(initial.drafts,1);assert.equal(initial.simulations,1);assert.equal(initial.consent_events,1);assert.equal(initial.real_messages,0);assert.equal(initial.real_sending_enabled,false);assert.deepEqual(initial.events,[]);
 assert.equal(await available(1),true);assert.equal(await available(5),true);assert.equal(await available(5,other),false);
});
await check('only SuperAdmin may see counts or change state; staff and other tenants excluded',async()=>{
 for(const i of [1,2,3,4,6]){await assert.rejects(()=>admin(i),e=>e.code==='42501');await assert.rejects(()=>admin(i,'false',"'"+initial.revision+"'"),e=>e.code==='42501')}
 for(const i of [2,3,4,6])assert.equal(await available(i),false);
 for(const role of ['anon','service_role'])await assert.rejects(()=>q(role,'','SELECT public.crm_pilot_admin(NULL,NULL)'),e=>e.code==='42501');
});
await check('pause updates only pilot, records one event and locks stale changes',async()=>{
 paused=await admin(5,'false',"'"+initial.revision+"'");assert.equal(paused.enabled,false);assert.notEqual(paused.revision,initial.revision);assert.equal(paused.events.length,1);assert.equal(paused.events[0].enabled,false);
 await assert.rejects(()=>admin(5,'true',"'"+initial.revision+"'"),e=>e.code==='40001');
 const same=await admin(5,'false',"'"+paused.revision+"'");assert.equal(same.revision,paused.revision);assert.equal(same.events.length,1);
});
await check('paused pilot blocks both merchant and SuperAdmin ordinary reads and writes',async()=>{
 for(const i of [1,5]){
  assert.equal(await available(i),false);
  for(const t of [table,drafts,sims])assert.equal((await q('authenticated',u(i),`SELECT * FROM ${t}`)).length,0);
  await assert.rejects(()=>q('authenticated',u(i),make()),e=>e.code==='42501');
  await assert.rejects(()=>q('authenticated',u(i),insert(lab,profile(1),'revoked',consent.position)),e=>e.code==='42501');
  assert.equal((await q('authenticated',u(i),`UPDATE ${drafts} SET name='No' WHERE id='${d.id}' RETURNING *`)).length,0);
  await assert.rejects(()=>q('authenticated',u(i),sim([consent.position],firstReq)),e=>e.code==='42501');
  await assert.rejects(()=>q('authenticated',u(i),sim([consent.position])),e=>e.code==='42501');
  await assert.rejects(()=>q('authenticated',u(i),sim([consent.position]).replace('public.crm_campaign_simulate_pilot','maxinego_internal.crm_campaign_simulate_pilot')),e=>e.code==='42501');
 }
 const stats=await admin(5);assert.equal(stats.drafts,1);assert.equal(stats.simulations,1);assert.equal(stats.consent_events,1);
 assert.equal((await q('authenticated',u(1),'SELECT * FROM merchant_customer_profiles')).length,1);
});
await check('reactivation restores existing records; no new real access or messages',async()=>{
 resumed=await admin(5,'true',"'"+paused.revision+"'");assert.equal(resumed.enabled,true);assert.equal(resumed.events.length,2);assert.equal(await available(1),true);assert.equal(await available(2),false);assert.equal(resumed.simulations,1);
 assert.equal((await q('authenticated',u(1),`SELECT * FROM ${drafts}`)).length,1);
 const [next]=await q('authenticated',u(1),sim([consent.position]));assert.equal(next.result.real_messages,0);
 assert.equal((await admin(5)).simulations,2);
});
await check('control and audit tables have no direct privileges, including service_role',async()=>{
 for(const role of ['anon','authenticated','service_role'])for(const t of ['maxinego_internal.crm_pilot_control','maxinego_internal.crm_pilot_control_events'])await assert.rejects(()=>q(role,u(5),`SELECT * FROM ${t}`),e=>e.code==='42501');
 assert.equal((await db.query('SELECT count(*)::int AS n FROM public.stores')).rows[0].n,2);
});
await db.close();console.log(n+' pruebas SQL aisladas correctas');
