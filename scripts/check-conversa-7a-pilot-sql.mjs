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
await check('only authorized lab administrators can inspect the disconnected simulated channel',async()=>{
 for(const who of [1,5])assert.equal(await available(who),true);
 for(const who of [2,3,4,6]){assert.equal(await available(who),false);await assert.rejects(()=>snap(who),e=>e.code==='42501');}
 assert.equal(await available(5,other),false);await assert.rejects(()=>snap(5,'NULL','NULL',other),e=>e.code==='42501');
 before=await snap(1);assert.equal(before.simulated_connected,false);assert.equal(before.mode,'simulation');assert.equal(before.provider_connected,false);assert.equal(before.real_sending_enabled,false);assert.equal(before.real_messages,0);assert.equal(before.crm_available,true);assert.equal(before.crm_drafts,1);assert.equal(before.crm_simulations,1);
});
await check('immutable fictitious examples and test identities, no official approvals or contacts',async()=>{
 assert.equal(before.templates.length,5);assert.equal(before.recipients.length,3);assert.equal(before.templates.filter(x=>x.meta_approved===true).length,0);assert.equal(before.recipients.filter(x=>x.real_consent===true).length,0);
 assert.equal(before.templates.find(x=>x.key==='pedido_listo').examples.referencia,'DEMO-001');assert.equal(before.templates.find(x=>x.key==='cita_confirmada').status,'pending_demo');assert.equal(before.templates.find(x=>x.key==='codigo_verificacion').category,'AUTHENTICATION');
 assert.deepEqual(before.recipients.map(x=>x.marketing_permission),['granted_demo','absent_demo','revoked_demo']);assert.ok(before.recipients.every(x=>Object.keys(x).sort().join(',')==='key,marketing_permission,real_consent'));
});
await check('connection persists, compare-and-set prevents stale repeats, no actual provider state',async()=>{
 const rev="'"+before.revision+"'";
 await assert.rejects(()=>snap(1,'true','NULL'),e=>e.code==='40001');
 connected=await snap(1,'true',rev);assert.equal(connected.simulated_connected,true);assert.notEqual(connected.revision,before.revision);assert.equal(connected.provider_connected,false);assert.equal(connected.real_messages,0);assert.equal((await snap(1)).revision,connected.revision);
 await assert.rejects(()=>snap(1,'false',rev),e=>e.code==='40001');await assert.rejects(()=>snap(2,'false',"'"+connected.revision+"'"),e=>e.code==='42501');
 const same=await snap(1,'true',"'"+connected.revision+"'");assert.equal(same.revision,connected.revision);
 disconnected=await snap(5,'false',"'"+connected.revision+"'");assert.equal(disconnected.simulated_connected,false);
});
await check('CRM pause hides aggregate references but Conversa remains independent',async()=>{
 const initial=await admin(5);const paused=await admin(5,'false',"'"+initial.revision+"'");const s=await snap(1);assert.equal(s.crm_available,false);assert.equal(s.crm_drafts,null);assert.equal(s.crm_simulations,null);assert.equal(s.templates.length,5);assert.equal(await available(1),true);
 await admin(5,'true',"'"+paused.revision+"'");assert.equal((await snap(1)).crm_simulations,1);
});
await check('direct access and API execution by anonymous and service roles denied',async()=>{
 for(const role of ['anon','authenticated','service_role'])for(const table of ['conversa_7a_state','conversa_7a_templates','conversa_7a_test_recipients']){
  await assert.rejects(()=>q(role,u(1),`SELECT * FROM maxinego_internal.${table}`),e=>e.code==='42501');
  await assert.rejects(()=>q(role,u(1),`DELETE FROM maxinego_internal.${table}`),e=>e.code==='42501');
 }
 for(const role of ['anon','service_role']){await assert.rejects(()=>q(role,u(1),`SELECT public.conversa_7a_snapshot('${lab}')`),e=>e.code==='42501');await assert.rejects(()=>q(role,u(1),`SELECT public.conversa_7a_available('${lab}')`),e=>e.code==='42501');}
 await assert.rejects(()=>snap(2,'NULL','NULL',lab,'maxinego_internal.conversa_7a_snapshot'),e=>e.code==='42501');
});
await check('no other stores or CRM drafts/simulations modified',async()=>{
 assert.deepEqual((await db.query('SELECT count(*)::int AS n FROM public.stores')).rows,[{n:2}]);assert.deepEqual((await db.query('SELECT count(*)::int AS n FROM maxinego_internal.conversa_7a_state')).rows,[{n:1}]);
 assert.equal((await admin(5)).drafts,1);assert.equal((await admin(5)).simulations,1);assert.equal((await admin(5)).real_messages,0);
 await assert.rejects(()=>db.exec(`INSERT INTO maxinego_internal.conversa_7a_state(tenant_id) VALUES('${other}')`),e=>e.code==='23514');
 await assert.rejects(()=>db.exec(`UPDATE maxinego_internal.conversa_7a_state SET real_sending_enabled=true WHERE tenant_id='${lab}'`),e=>e.code==='23514');
});
await db.close();console.log(n+' pruebas SQL aisladas correctas');
