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

const inbox=async(i,action='read',id=null,k=null,body=null,t=lab,fn='public.conversa_7c_inbox')=>{const sqlval=x=>x===null?'NULL':"'"+String(x).replaceAll("'","''")+"'";return (await q('authenticated',u(i),`SELECT ${fn}('${t}',${sqlval(action)},${sqlval(id)},${sqlval(k)},${sqlval(body)}) AS result`))[0].result};
const thread=(s,k)=>s.threads.find(t=>t.key===k);
await check('initial three synthetic threads, windows open/expired/absent, no provider',async()=>{
 const s=await inbox(1);assert.equal(s.threads.length,3);assert.equal(s.real_messages,0);assert.equal(s.connected,false);
 assert.equal(thread(s,'demo_a').window_open,true);assert.equal(thread(s,'demo_b').window_open,false);assert.equal(thread(s,'demo_c').last_incoming,null);
 assert.equal(thread(s,'demo_a').message_count,1);assert.equal(thread(s,'demo_b').message_count,1);assert.equal(thread(s,'demo_c').message_count,0);
 for(const who of [2,3,4,6])await assert.rejects(()=>inbox(who),e=>e.code==='42501');await assert.rejects(()=>inbox(5,'read',null,null,null,other),e=>e.code==='42501');
});
await check('server rejects reply when disconnected, expired or absent; incoming opens window',async()=>{
 await assert.rejects(()=>inbox(1,'reply',req(),'demo_a','Prueba'),e=>e.code==='42501');before=await snap(1);connected=await snap(1,'true',"'"+before.revision+"'");
 for(const k of ['demo_b','demo_c'])await assert.rejects(()=>inbox(1,'reply',req(),k,'Prueba'),e=>e.code==='42501');
 await assert.rejects(()=>inbox(1,'incoming',req(),'demo_b','Texto no permitido'),e=>e.code==='22023');await assert.rejects(()=>inbox(1,'reply',req(),'demo_a',' '),e=>e.code==='22023');
 const open=await inbox(1,'incoming',req(),'demo_b');assert.equal(thread(open,'demo_b').window_open,true);assert.equal(thread(open,'demo_b').message_count,2);assert.equal(open.real_messages,0);
});
await check('manual reply persists and does not reopen window, duplicate idempotent',async()=>{
 const previous=thread(await inbox(1),'demo_b');const id=req();const s=await inbox(1,'reply',id,'demo_b','Gracias por tu consulta ficticia.');const t=thread(s,'demo_b');assert.equal(t.message_count,3);assert.equal(t.last_incoming,previous.last_incoming);assert.equal(t.expires_at,previous.expires_at);assert.equal(s.last_request,id);assert.equal(t.messages.at(-1).kind,'reply');
 const again=await inbox(1,'reply',id,'demo_b','Gracias por tu consulta ficticia.');assert.equal(thread(again,'demo_b').message_count,3);
 await assert.rejects(()=>inbox(1,'reply',id,'demo_b','Otro texto'),e=>e.code==='42501');await assert.rejects(()=>inbox(1,'reply',id,'demo_c','Gracias por tu consulta ficticia.'),e=>e.code==='42501');
 assert.equal(thread(await inbox(1),'demo_b').message_count,3);
});
await check('window exactly 24h boundary is closed on server',async()=>{
 await db.exec(`UPDATE maxinego_internal.conversa_7c_messages SET recorded_at=clock_timestamp()-interval '24 hours' WHERE tenant_id='${lab}' AND test_key='demo_b' AND kind='incoming'`);
 assert.equal(thread(await inbox(1),'demo_b').window_open,false);await assert.rejects(()=>inbox(1,'reply',req(),'demo_b','Vencida'),e=>e.code==='42501');
});
await check('opt-out immediately excludes pending recipient and invalidates queue revision, preserves history',async()=>{
 const id=ids();let s=await queue(1,'create',id,null,'recuperacion_cliente');const run=current(s);assert.equal(run.items[0].state,'queued');const rid=req();const x=await inbox(1,'optout',rid,'demo_a');assert.equal(thread(x,'demo_a').permission,'revoked_demo');assert.equal(thread(x,'demo_a').messages.at(-1).body,'BAJA');assert.equal(thread(x,'demo_a').window_open,true);
 s=await queue(1);const end=s.runs.find(r=>r.id===id);assert.equal(end.state,'completed');assert.equal(end.items[0].state,'excluded');assert.equal(end.items[0].reason,'revoked_demo_permission');assert.equal(end.events.filter(e=>e.test_key==='demo_a'&&e.kind==='excluded').length,1);assert.notEqual(end.revision,run.revision);
 await assert.rejects(()=>queue(1,'advance',id,run.revision),e=>e.code==='40001');await assert.rejects(()=>queue(1,'create',ids(),null,'recuperacion_cliente'),e=>e.code==='22023');
 assert.equal(thread(await inbox(1,'optout',rid,'demo_a'),'demo_a').message_count,thread(x,'demo_a').message_count);
 // Consent can be renewed in synthetic tests only; an excluded item stays excluded.
 const renew=await inbox(1,'optin',req(),'demo_a');assert.equal(thread(renew,'demo_a').permission,'granted_demo');assert.equal((await queue(1)).runs.find(r=>r.id===id).items[0].state,'excluded');
});
await check('already accepted result not erased; optout blocked future campaigns, service reply still allowed',async()=>{
 const id=ids();let run=current(await queue(1,'create',id,null,'recuperacion_cliente'));run=current(await queue(1,'advance',id,run.revision));assert.equal(run.items[0].state,'accepted');const s=await inbox(1,'optout',req(),'demo_a');assert.equal(thread(s,'demo_a').permission,'revoked_demo');assert.equal(current(await queue(1)).items[0].state,'accepted');
 const reply=await inbox(1,'reply',req(),'demo_a','Confirmamos tu baja de prueba.');assert.equal(thread(reply,'demo_a').permission,'revoked_demo');
 let currentRun=current(await queue(1));currentRun=current(await queue(1,'advance',id,currentRun.revision));await queue(1,'advance',id,currentRun.revision);
});
await check('optout possible while disconnected, new authority requires connection; no action outside Lab',async()=>{
 const c=await snap(1);await snap(1,'false',"'"+c.revision+"'");const s=await inbox(1,'optout',req(),'demo_b');assert.equal(thread(s,'demo_b').permission,'revoked_demo');
 await assert.rejects(()=>inbox(1,'incoming',req(),'demo_b'),e=>e.code==='42501');await assert.rejects(()=>inbox(1,'optin',req(),'demo_a'),e=>e.code==='42501');await assert.rejects(()=>inbox(2,'optout',req(),'demo_a'),e=>e.code==='42501');
 for(const role of ['anon','authenticated','service_role'])await assert.rejects(()=>q(role,u(1),'SELECT * FROM maxinego_internal.conversa_7c_messages'),e=>e.code==='42501');
 for(const role of ['anon','service_role'])await assert.rejects(()=>q(role,u(1),`SELECT public.conversa_7c_inbox('${lab}')`),e=>e.code==='42501');
 assert.equal((await db.query('SELECT sum(real_messages)::int AS n FROM maxinego_internal.conversa_7c_messages')).rows[0].n,0);assert.equal((await db.query('SELECT count(*)::int AS n FROM public.stores')).rows[0].n,2);
 assert.equal((await admin(5)).drafts,1);assert.equal((await admin(5)).simulations,1);assert.equal((await admin(5)).real_messages,0);
});

const pre=await snap(1),preQueue=await queue(1),preInbox=await inbox(1);
await db.exec('BEGIN;'+readFileSync(new URL('../supabase/migrations/20261226042202_conversa_7d_pilot_control.sql',import.meta.url),'utf8')+'COMMIT;');
const control=async(i,enabled='NULL',rev='NULL',fn='public.conversa_7d_admin')=>(await q('authenticated',u(i),`SELECT ${fn}(${enabled},${rev}) AS result`))[0].result;
const ref=x=>"'"+x.revision+"'";
let ctl;
await check('7D preserves existing histories and is exclusively SuperAdmin',async()=>{
 ctl=await control(5);assert.equal(ctl.enabled,true);assert.equal(ctl.simulated_connected,pre.simulated_connected);assert.equal(ctl.runs,preQueue.runs.length);assert.equal(ctl.inbox_events,preInbox.threads.reduce((n,t)=>n+t.message_count,0));assert.equal(ctl.real_messages,0);assert.equal(ctl.run_limit,10);assert.equal(ctl.inbox_limit,60);assert.deepEqual(ctl.events,[]);
 for(const who of [1,2,3,4,6]){await assert.rejects(()=>control(who),e=>e.code==='42501');await assert.rejects(()=>control(who,'false',ref(ctl)),e=>e.code==='42501');await assert.rejects(()=>control(who,'NULL','NULL','maxinego_internal.conversa_7d_admin'),e=>e.code==='42501');}
 for(const role of ['anon','service_role'])await assert.rejects(()=>q(role,u(5),'SELECT public.conversa_7d_admin()'),e=>e.code==='42501');
 for(const role of ['anon','authenticated','service_role'])await assert.rejects(()=>q(role,u(5),'SELECT * FROM maxinego_internal.conversa_7d_control_events'),e=>e.code==='42501');
 await assert.rejects(()=>control(5,'false','NULL'),e=>e.code==='40001');
 const c=await snap(1);assert.equal(c.revision,pre.revision);assert.deepEqual(c.recipients,pre.recipients);
});
await check('pause blocks every public and private RPC, without changing CRM or connection',async()=>{
 let previous=await snap(1);await snap(1,'true',ref(previous));await inbox(1,'optin',req(),'demo_a');const id=req();const active=current(await queue(1,'create',id,null,'recuperacion_cliente'));const beforePause=await control(5);
 ctl=await control(5,'false',ref(beforePause));assert.equal(ctl.enabled,false);assert.equal(ctl.simulated_connected,true);assert.equal(ctl.active_runs,1);assert.equal(ctl.events.length,1);
 assert.equal(await available(1),false);assert.equal(await available(5),false);assert.equal(await available(5,other),false);
 for(const who of [1,5]){
  await assert.rejects(()=>snap(who),e=>e.code==='42501');await assert.rejects(()=>snap(who,'false',ref(previous)),e=>e.code==='42501');
  await assert.rejects(()=>snap(who,'NULL','NULL',lab,'maxinego_internal.conversa_7a_snapshot'),e=>e.code==='42501');
  await assert.rejects(()=>queue(who),e=>e.code==='42501');await assert.rejects(()=>queue(who,'advance',id,active.revision),e=>e.code==='42501');
  await assert.rejects(()=>queue(who,'read',null,null,null,null,lab,'maxinego_internal.conversa_7b_queue'),e=>e.code==='42501');
  await assert.rejects(()=>inbox(who),e=>e.code==='42501');await assert.rejects(()=>inbox(who,'optout',req(),'demo_a'),e=>e.code==='42501');
  await assert.rejects(()=>inbox(who,'read',null,null,null,lab,'maxinego_internal.conversa_7c_inbox'),e=>e.code==='42501');
 }
 assert.equal((await admin(5)).enabled,true);assert.equal((await admin(5)).drafts,1);
 await assert.rejects(()=>control(5,'true',ref(beforePause)),e=>e.code==='40001');
 const unchanged=await control(5,'false',ref(ctl));assert.equal(unchanged.events.length,1);assert.equal(unchanged.revision,ctl.revision);
 ctl=await control(5,'true',ref(ctl));assert.equal(ctl.enabled,true);assert.equal(ctl.events.length,2);assert.equal(await available(1),true);
 const restored=current(await queue(1));assert.equal(restored.id,id);assert.equal(restored.revision,active.revision);assert.equal(restored.items[0].state,'queued');
 assert.equal((await snap(1)).simulated_connected,true);await queue(1,'fail',id,active.revision);
});
await check('campaign quota enforced on new run, idempotent retries and expiry preserved',async()=>{
 let latest, lastid;
 while((await control(5)).runs_hour<10){lastid=req();latest=current(await queue(1,'create',lastid,null,'recuperacion_cliente'));await queue(1,'fail',lastid,latest.revision);}
 assert.equal((await control(5)).runs_hour,10);
 const retry=await queue(1,'create',lastid,null,'recuperacion_cliente');assert.equal(retry.runs.find(r=>r.id===lastid).state,'completed');
 await assert.rejects(()=>queue(1,'create',req(),null,'recuperacion_cliente'),e=>e.code==='54000');
 await db.exec("UPDATE maxinego_internal.conversa_7b_runs SET created_at=clock_timestamp()-interval '61 minutes'");
 const id=req(),r=current(await queue(1,'create',id,null,'recuperacion_cliente'));assert.equal((await control(5)).runs_hour,1);await queue(1,'fail',id,r.revision);
});
await check('inbox quota counts new fictitious events, not seeded messages; optout still honored',async()=>{
 let lastid;
 while((await control(5)).inbox_hour<60){lastid=req();await inbox(1,'incoming',lastid,'demo_a');}
 const before=await control(5);assert.equal(before.inbox_hour,60);assert.equal(before.inbox_limit,60);
 await inbox(1,'incoming',lastid,'demo_a');assert.equal((await control(5)).inbox_events,before.inbox_events);
 await assert.rejects(()=>inbox(1,'incoming',req(),'demo_a'),e=>e.code==='54000');await assert.rejects(()=>inbox(1,'optin',req(),'demo_b'),e=>e.code==='54000');
 const active=current(await queue(1,'create',req(),null,'recuperacion_cliente'));
 const id=req(),x=await inbox(1,'optout',id,'demo_a');assert.equal(thread(x,'demo_a').permission,'revoked_demo');assert.equal((await control(5)).inbox_hour,60);
 assert.equal((await queue(1)).runs.find(r=>r.id===active.id).state,'completed');
 await inbox(1,'optout',id,'demo_a');await assert.rejects(()=>inbox(1,'optout',req(),'demo_a'),e=>e.code==='22023');
 await db.exec("UPDATE maxinego_internal.conversa_7c_messages SET recorded_at=clock_timestamp()-interval '61 minutes' WHERE actor IS NOT NULL AND kind<>'optout'");
 await inbox(1,'incoming',req(),'demo_a');assert.equal((await control(5)).inbox_hour,1);
 assert.equal((await control(5)).real_messages,0);assert.equal((await control(5)).provider_connected,false);
 assert.equal((await db.query('SELECT count(*)::int n FROM public.stores')).rows[0].n,2);
 assert.equal((await admin(5)).simulations,1);
});
await db.close();console.log(n+' pruebas SQL aisladas correctas (7 anteriores + 4 nuevas)');
