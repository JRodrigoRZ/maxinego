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
await db.exec('BEGIN;'+readFileSync(new URL('../supabase/migrations/20261226034844_conversa_7b_queue.sql',import.meta.url),'utf8')+'COMMIT;');
const queue=async(i,action='read',id=null,rev=null,tmpl=null,crm=null,t=lab,fn='public.conversa_7b_queue')=>{const sqlval=x=>x===null?'NULL':"'"+x+"'";return (await q('authenticated',u(i),`SELECT ${fn}('${t}',${sqlval(action)},${sqlval(id)},${sqlval(rev)},${sqlval(tmpl)},${sqlval(crm)}) AS result`))[0].result};
let run,chosen,standalone,paused,done,linked;
const current=x=>x.runs.find(r=>r.id===x.active_id);const ids=()=>crypto.randomUUID();
await check('installed queue empty, scoped and denies all unauthorized users',async()=>{
 const s=await queue(1);assert.equal(s.runs.length,0);assert.equal(s.real_messages,0);assert.equal(s.connected,false);assert.equal(s.sources.length,1);assert.equal(s.sources[0].id,firstReq);assert.equal(s.crm_results.runs,0);
 for(const who of [2,3,4,6])await assert.rejects(()=>queue(who),e=>e.code==='42501');await assert.rejects(()=>queue(5,'read',null,null,null,null,other),e=>e.code==='42501');
 await assert.rejects(()=>queue(1,'create',ids(),null,'recuperacion_cliente'),e=>e.code==='42501');
});
await check('connection, marketing category and current template enforced; CRM reference optional',async()=>{
 before=await snap(1);connected=await snap(1,'true',"'"+before.revision+"'");
 for(const key of ['nueva_promocion','pedido_listo','codigo_verificacion','no_existe'])await assert.rejects(()=>queue(1,'create',ids(),null,key),e=>e.code==='42501');
 await assert.rejects(()=>queue(1,'create',ids(),null,'recuperacion_cliente',ids()),e=>e.code==='40001');
 standalone=ids();const s=await queue(1,'create',standalone,null,'recuperacion_cliente');run=current(s);assert.equal(run.id,standalone);assert.equal(run.items.length,3);assert.deepEqual(run.items.map(x=>x.state),['queued','excluded','excluded']);assert.equal(run.events.length,3);assert.equal(run.linked_crm,false);assert.equal(s.real_messages,0);
});
await check('same request idempotent, different request rejected until terminal; pause blocks advancement',async()=>{
 const idempotent=await queue(1,'create',standalone,null,'recuperacion_cliente');assert.equal(current(idempotent).revision,run.revision);assert.equal(current(idempotent).events.length,3);
 await assert.rejects(()=>queue(5,'create',standalone,null,'recuperacion_cliente'),e=>e.code==='42501');await assert.rejects(()=>queue(1,'create',ids(),null,'recuperacion_cliente'),e=>e.code==='40001');
 paused=current(await queue(1,'pause',standalone,run.revision));assert.equal(paused.state,'paused');await assert.rejects(()=>queue(1,'advance',standalone,paused.revision),e=>e.code==='40001');await assert.rejects(()=>queue(1,'resume',standalone,run.revision),e=>e.code==='40001');
 run=current(await queue(1,'resume',standalone,paused.revision));assert.equal(run.state,'running');
});
await check('delivery lifecycle, stale revision rejection, no repeat after completed',async()=>{
 let before=run.revision;run=current(await queue(1,'advance',standalone,before));assert.equal(run.items[0].state,'accepted');await assert.rejects(()=>queue(1,'advance',standalone,before),e=>e.code==='40001');
 run=current(await queue(1,'advance',standalone,run.revision));assert.equal(run.items[0].state,'delivered');const terminal=await queue(1,'advance',standalone,run.revision);done=terminal.runs.find(x=>x.id===standalone);assert.equal(done.state,'completed');assert.equal(done.items[0].state,'read');assert.equal(terminal.active_id,null);assert.equal(terminal.crm_results.runs,0);await assert.rejects(()=>queue(1,'advance',standalone,done.revision),e=>e.code==='40001');
 assert.equal(done.events.filter(x=>x.test_key==='demo_a').length,4);
});
await check('CRM link uses existing simulation once, pauses guard and reports separate counts',async()=>{
 linked=ids();let s=await queue(1,'create',linked,null,'recuperacion_cliente',firstReq);run=current(s);assert.equal(run.linked_crm,true);assert.equal(s.sources.length,0);assert.equal(s.crm_results.runs,1);assert.equal(s.crm_results.queued,1);assert.equal(s.crm_results.excluded,2);
 const ctrl=await admin(5);const off=await admin(5,'false',"'"+ctrl.revision+"'");const hidden=await queue(1);assert.equal(hidden.crm_results,null);assert.deepEqual(hidden.sources,[]);await assert.rejects(()=>queue(1,'advance',linked,run.revision),e=>e.code==='42501');
 await admin(5,'true',"'"+off.revision+"'");s=await queue(1,'fail',linked,run.revision);assert.equal(s.active_id,null);assert.equal(s.crm_results.failed,1);assert.equal(s.crm_results.runs,1);await assert.rejects(()=>queue(1,'create',ids(),null,'recuperacion_cliente',firstReq),e=>e.code==='40001');
});
await check('revalidate revoked fictitious permission and disconnected state before advancing',async()=>{
 const id=ids();run=current(await queue(1,'create',id,null,'recuperacion_cliente'));const c=await snap(1);const off=await snap(1,'false',"'"+c.revision+"'");await assert.rejects(()=>queue(1,'advance',id,run.revision),e=>e.code==='42501');await snap(1,'true',"'"+off.revision+"'");
 await db.exec(`UPDATE maxinego_internal.conversa_7a_test_recipients SET marketing_permission='revoked_demo' WHERE tenant_id='${lab}' AND test_key='demo_a'`);
 const s=await queue(1,'advance',id,run.revision);const end=s.runs.find(x=>x.id===id);assert.equal(end.items[0].state,'excluded');assert.equal(end.items[0].reason,'revoked_demo_permission');assert.equal(s.active_id,null);
 await db.exec(`UPDATE maxinego_internal.conversa_7a_test_recipients SET marketing_permission='granted_demo' WHERE tenant_id='${lab}' AND test_key='demo_a'`);
});
await check('changed CRM revision excludes queued example rather than attributing real recipients',async()=>{
 const d2=(await q('authenticated',u(1),make()))[0];const req2=req();await q('authenticated',u(1),`SELECT public.crm_campaign_simulate_pilot('${lab}','${d2.id}','${d2.revision}',ARRAY[${consent.position}]::bigint[],'${req2}')`);const id=ids();run=current(await queue(1,'create',id,null,'recuperacion_cliente',req2));
 await q('authenticated',u(1),`UPDATE ${drafts} SET name='Modificado' WHERE id='${d2.id}'`);
 const s=await queue(1,'advance',id,run.revision);const end=s.runs.find(x=>x.id===id);assert.equal(end.items[0].state,'excluded');assert.equal(end.items[0].reason,'crm_reference_changed');assert.equal(s.active_id,null);assert.equal(s.real_messages,0);
});
await check('template status rechecked before acceptance; pending template cannot be used',async()=>{
 const id=ids();run=current(await queue(1,'create',id,null,'recuperacion_cliente'));
 await db.exec(`UPDATE maxinego_internal.conversa_7a_templates SET simulated_status='paused_demo' WHERE tenant_id='${lab}' AND template_key='recuperacion_cliente'`);
 const s=await queue(1,'advance',id,run.revision);const end=s.runs.find(x=>x.id===id);assert.equal(end.items[0].state,'excluded');assert.equal(end.items[0].reason,'template_unavailable');assert.equal(s.active_id,null);
 await db.exec(`UPDATE maxinego_internal.conversa_7a_templates SET simulated_status='approved_demo' WHERE tenant_id='${lab}' AND template_key='recuperacion_cliente'`);
});
await check('tables not directly accessible, no provider or real message count',async()=>{
 for(const role of ['anon','authenticated','service_role'])for(const table of ['conversa_7b_runs','conversa_7b_items','conversa_7b_events'])await assert.rejects(()=>q(role,u(1),`SELECT * FROM maxinego_internal.${table}`),e=>e.code==='42501');
 for(const role of ['anon','service_role'])await assert.rejects(()=>q(role,u(1),`SELECT public.conversa_7b_queue('${lab}')`),e=>e.code==='42501');await assert.rejects(()=>queue(2,'read',null,null,null,null,lab,'maxinego_internal.conversa_7b_queue'),e=>e.code==='42501');
 assert.equal((await db.query('SELECT sum(real_messages)::int AS n FROM maxinego_internal.conversa_7b_runs')).rows[0].n,0);assert.equal((await db.query('SELECT count(*)::int AS n FROM public.stores')).rows[0].n,2);
});
await db.close();console.log(n+' pruebas SQL aisladas correctas');
