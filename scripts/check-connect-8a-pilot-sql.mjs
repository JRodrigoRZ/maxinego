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
await db.exec('BEGIN;'+readFileSync(new URL('../supabase/migrations/20261225231250_crm_marketing_6d_pilot_control.sql',import.meta.url),'utf8')+'COMMIT;');
const admin=async(i,enabled='NULL',rev='NULL')=>(await q('authenticated',u(i),`SELECT public.crm_pilot_admin(${enabled},${rev}) AS result`))[0].result;

await db.exec('BEGIN;'+readFileSync(new URL('../supabase/migrations/20261226034125_conversa_7a_pilot.sql',import.meta.url),'utf8')+'COMMIT;');
const available=async(i,t=lab)=>(await q('authenticated',u(i),`SELECT public.conversa_7a_available('${t}') AS allowed`))[0].allowed;
const snap=async(i,c='NULL',v='NULL',t=lab,fn='public.conversa_7a_snapshot')=>(await q('authenticated',u(i),`SELECT ${fn}('${t}',${c},${v}) AS result`))[0].result;
let before,connected,disconnected;
await db.exec('BEGIN;'+readFileSync(new URL('../supabase/migrations/20261226035753_conversa_7b_queue.sql',import.meta.url),'utf8')+'COMMIT;');
const queue=async(i,action='read',id=null,rev=null,tmpl=null,crm=null,t=lab,fn='public.conversa_7b_queue')=>{const sqlval=x=>x===null?'NULL':"'"+x+"'";return (await q('authenticated',u(i),`SELECT ${fn}('${t}',${sqlval(action)},${sqlval(id)},${sqlval(rev)},${sqlval(tmpl)},${sqlval(crm)}) AS result`))[0].result};
let run,chosen,standalone,paused,done,linked;
const current=x=>x.runs.find(r=>r.id===x.active_id);const ids=()=>crypto.randomUUID();
await db.exec('BEGIN;'+readFileSync(new URL('../supabase/migrations/20261226041001_conversa_7c_inbox.sql',import.meta.url),'utf8')+'COMMIT;');


await db.exec('BEGIN;'+readFileSync(new URL('../supabase/migrations/20261226042202_conversa_7d_pilot_control.sql',import.meta.url),'utf8')+'COMMIT;');
const original=await snap(1);await snap(1,'true',"'"+original.revision+"'");
await db.exec('BEGIN;'+readFileSync(new URL('../supabase/migrations/20261226045948_connect_8a_pilot.sql',import.meta.url),'utf8')+'COMMIT;');
const val=x=>x===null?'NULL':"'"+x+"'";
const connAvail=async(i,t=lab)=>(await q('authenticated',u(i),`SELECT public.connect_8a_available('${t}') AS x`))[0].x;
const conn=async(i,t=lab,fn='public.connect_8a_snapshot')=>(await q('authenticated',u(i),`SELECT ${fn}('${t}') AS x`))[0].x;
const ctl=async(i,action='read',task=null,rev=null,fn='public.connect_8a_admin')=>(await q('authenticated',u(i),`SELECT ${fn}(${val(action)},${val(task)},${val(rev)}) AS x`))[0].x;
let state;
await check('only laboratory tenant admins and SuperAdmin can read; no actual provider',async()=>{
 assert.equal(await connAvail(1),true);assert.equal(await connAvail(5),true);assert.equal(await connAvail(5,other),false);
 const x=await conn(1);assert.deepEqual(x.channels,['whatsapp','messenger','instagram']);assert.equal(x.provider_connected,false);assert.equal(x.meta_approved,false);assert.equal(x.real_sending_enabled,false);assert.equal(x.real_messages,0);assert.equal(x.prepared_count,0);assert.equal(x.conversa_pilot_available,true);assert.equal(x.crm_pilot_available,true);
 for(const i of [2,3,4,6]){assert.equal(await connAvail(i),false);await assert.rejects(()=>conn(i),e=>e.code==='42501');}
 await assert.rejects(()=>conn(5,other),e=>e.code==='42501');await assert.rejects(()=>conn(2,lab,'maxinego_internal.connect_8a_snapshot'),e=>e.code==='42501');
});
await check('read/write control strictly SuperAdmin; anonymous and direct roles blocked',async()=>{
 state=await ctl(5);assert.deepEqual(state.prepared_keys,[]);assert.equal(state.events.length,0);
 for(const i of [1,2,3,4,6]){await assert.rejects(()=>ctl(i),e=>e.code==='42501');await assert.rejects(()=>ctl(i,'prepare','portfolio',state.revision),e=>e.code==='42501');await assert.rejects(()=>ctl(i,'read',null,null,'maxinego_internal.connect_8a_admin'),e=>e.code==='42501');}
 for(const role of ['anon','service_role'])await assert.rejects(()=>q(role,u(5),'SELECT public.connect_8a_admin()'),e=>e.code==='42501');
 for(const role of ['anon','authenticated','service_role'])for(const table of ['connect_8a_state','connect_8a_events'])await assert.rejects(()=>q(role,u(5),'SELECT * FROM maxinego_internal.'+table),e=>e.code==='42501');
});
await check('internal checklist revision guarded, duplicate-safe and never counts as approval',async()=>{
 const original=state.revision;await assert.rejects(()=>ctl(5,'prepare','portfolio'),e=>e.code==='40001');await assert.rejects(()=>ctl(5,'prepare','invalid',original),e=>e.code==='22023');
 await assert.rejects(()=>ctl(5,'provider_connected',null,original),e=>e.code==='22023');
 state=await ctl(5,'prepare','portfolio',original);assert.deepEqual(state.prepared_keys,['portfolio']);assert.equal(state.events.length,1);
 await assert.rejects(()=>ctl(5,'prepare','business',original),e=>e.code==='40001');
 const repeated=await ctl(5,'prepare','portfolio',state.revision);assert.equal(repeated.revision,state.revision);assert.equal(repeated.events.length,1);
 for(const k of ['business','privacy','videos','review_package'])state=await ctl(5,'prepare',k,state.revision);
 assert.equal(state.prepared_keys.length,5);assert.equal(state.meta_approved,false);assert.equal(state.provider_connected,false);assert.equal((await conn(1)).prepared_count,5);
 state=await ctl(5,'unprepare','portfolio',state.revision);assert.equal(state.prepared_keys.length,4);assert.equal(state.events.length,6);
});
await check('pause/resume preserves preparation, CRM and Conversa independent',async()=>{
 state=await ctl(5,'pause',null,state.revision);assert.equal(state.enabled,false);assert.equal(state.prepared_keys.length,4);assert.equal(await connAvail(1),false);assert.equal(await connAvail(5),false);
 await assert.rejects(()=>conn(5),e=>e.code==='42501');await assert.rejects(()=>ctl(5,'prepare','portfolio',state.revision),e=>e.code==='42501');
 assert.equal((await snap(1)).simulated_connected,true);assert.equal((await admin(5)).enabled,true);assert.equal((await admin(5)).drafts,1);assert.equal((await admin(5)).simulations,1);
 state=await ctl(5,'resume',null,state.revision);assert.equal(await connAvail(1),true);assert.equal(state.events.length,8);assert.equal((await conn(1)).prepared_count,4);assert.equal(state.real_messages,0);assert.equal((await db.query('SELECT count(*)::int AS n FROM public.stores')).rows[0].n,2);
});
await db.close();console.log(n+' pruebas SQL aisladas de Connect correctas');
