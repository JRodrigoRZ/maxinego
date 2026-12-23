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
CREATE TYPE public.store_type AS ENUM ('general','restaurante','moda','servicios');
CREATE TABLE public.stores(id uuid PRIMARY KEY,name text,status text,plan_id text,store_type public.store_type,created_at timestamptz DEFAULT now(),profile jsonb DEFAULT '{}');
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
const slug=(await db.query("select enumlabel from pg_enum where enumtypid='public.store_type'::regtype order by enumsortorder")).rows;
assert.equal(slug.length,4);
await call(admin,a,'billar',true);
await call(admin,a,'fideliza',true);
const before=(await db.query("select * from stores order by id")).rows;
const entBefore=(await db.query("select * from maxinego_internal.store_module_entitlements order by tenant_id,module")).rows;
await db.exec('BEGIN;'+sql('20261223101751_billar_store_type.sql')+'COMMIT;');
const d=id(4),e=id(5),f=id(6),g=id(7),h=id(8),dOwner=id(95),eOwner=id(96),fOwner=id(97);
await check('enum migration leaves existing rows and permissions intact',async()=>{
 assert.deepEqual((await db.query("select enumlabel from pg_enum where enumtypid='public.store_type'::regtype order by enumsortorder")).rows.map(r=>r.enumlabel),['general','restaurante','moda','servicios','billar']);
 assert.deepEqual((await db.query("select * from stores order by id")).rows,before);
 assert.deepEqual((await db.query("select * from maxinego_internal.store_module_entitlements order by tenant_id,module")).rows,entBefore);
 assert.deepEqual(await get(owner,a),{...nil,billar:true,clientes:true,fideliza:true});
 assert.deepEqual(await get(admin,lab),all);
});
await db.exec(`INSERT INTO stores(id,name,status,plan_id,store_type) VALUES
 ('${d}','Billar Basic','activo','basic','billar'),('${e}','Billar Pro','prueba','pro','billar'),
 ('${f}','Billar inactivo','inactivo','basic','billar'),('${g}','Billar Free','activo','free','billar'),
 ('${h}','Billar suspendido','suspendido','pro','billar');
 INSERT INTO store_users VALUES ('${d}','${dOwner}','admin',true),('${e}','${eOwner}','admin',true),('${f}','${fOwner}','admin',true),('${d}','${staff}','staff',true);
 GRANT SELECT,UPDATE ON public.stores TO authenticated;`);
await check('Basic and Pro automatically native, only active or trial; no entitlement seed or other modules',async()=>{
 for(const [who,tenant] of [[dOwner,d],[eOwner,e],[admin,d],[admin,e]])assert.deepEqual(await get(who,tenant),{...nil,billar:true});
 for(const tenant of [f,g,h])assert.deepEqual(await get(admin,tenant),nil);
 assert.deepEqual(await get(other,b),nil);
 assert.equal((await db.query("select count(*)::int n from maxinego_internal.store_module_entitlements where tenant_id in ('"+d+"','"+e+"')")).rows[0].n,0);
 await db.exec("UPDATE stores SET status='activo' WHERE id='"+f+"'");
 assert.deepEqual(await get(fOwner,f),{...nil,billar:true});
});
await check('deny spoofed type transitions and unauthorized access; other rubros unchanged',async()=>{
 for(const [who,tenant] of [[owner,a],[dOwner,d]])await assert.rejects(as(who,"UPDATE stores SET store_type='"+(tenant===a?'billar':'general')+"' WHERE id='"+tenant+"'"),e=>e.code==='42501');
 await assert.rejects(as(admin,"UPDATE stores SET store_type='billar' WHERE id='"+b+"'"),e=>e.code==='42501');
 await as(admin,"UPDATE stores SET store_type='general' WHERE id='"+b+"'");
 await as(admin,"UPDATE stores SET store_type='moda' WHERE id='"+b+"'");
 await assert.rejects(get(owner,d));await assert.rejects(get(staff,d));await assert.rejects(get(dOwner,d,'anon'));
 await assert.rejects(call(dOwner,d,'fideliza',true));await assert.rejects(call(admin,d,'billar',false));await assert.rejects(call(admin,d,'billar',true));
 await assert.rejects(call(admin,b,'billar',true));await assert.rejects(call(admin,lab,'billar',false));
 assert.deepEqual(await get(dOwner,d),{...nil,billar:true});
});
await check('legacy access retained but new legacy activation rejected, native remains independent',async()=>{
 assert.equal((await call(admin,a,'billar',true)).billar,true);
 assert.equal((await call(admin,a,'billar',false)).billar,false);
 await assert.rejects(call(admin,a,'billar',true));
 assert.deepEqual(await get(owner,a),{...nil,clientes:true,fideliza:true});
 assert.deepEqual(await get(dOwner,d),{...nil,billar:true});
});
const op=async(who,tenant,name,action,payload={})=>(await as(who,`select public.${name}('${tenant}','${action}','${JSON.stringify(payload)}'::jsonb) result`))[0].result;
const config=(who,tenant,action,payload={})=>op(who,tenant,'billiards_configuration_pilot',action,payload);
const room=(who,tenant,action,payload={})=>op(who,tenant,'billiards_session_pilot',action,payload);
const agenda=(who,tenant,action,payload={})=>op(who,tenant,'billiards_reservation_pilot',action,payload);
let cfg;
await check('native operation through real RPC, no data seeded or shared',async()=>{
 let state=await config(dOwner,d,'read');assert.equal(state.config,null);assert.deepEqual(state.tables,[]);
 assert.deepEqual((await config(eOwner,e,'read')).tables,[]);
 await assert.rejects(config(owner,d,'read'));await assert.rejects(config(staff,d,'read'));
 cfg=await config(dOwner,d,'init',{confirmed:true});assert.equal(cfg.tables.length,0);
 const local=(await db.query("select extract(hour from clock_timestamp() at time zone 'America/La_Paz')::int h")).rows[0].h,opening=((local+20)%24)*60;
 cfg=await config(dOwner,d,'save_schedule',{revision:cfg.config.revision,schedule:cfg.config.schedule.map(x=>({...x,enabled:true,open:opening,close:opening+1440}))});
 cfg=await config(dOwner,d,'add_table',{revision:cfg.config.revision,name:'Mesa real de prueba',rate_cents:2500,enabled:true});
 assert.equal(cfg.tables.length,1);assert.deepEqual((await config(eOwner,e,'read')).tables,[]);
});
await check('native catalog, free play and settlement use only the native tenant',async()=>{
 await db.exec(`INSERT INTO products VALUES ('${id(42)}','${d}','Agua ficticia',7,true,'activo','{}'),('${id(43)}','${e}','Bebida ajena',1,true,'activo','{}')`);
 await config(eOwner,e,'init',{confirmed:true});
 const state=await room(dOwner,d,'read');assert.deepEqual(state.catalog.map(x=>[x.sku,x.unit_cents]),[[id(42),700]]);
 assert.deepEqual((await room(eOwner,e,'read')).catalog.map(x=>x.sku),[id(43)]);
 const game=id(44),start={id:game,table_id:cfg.tables[0].id,mode:'free',reservation_id:null,reservation_revision:null,config_revision:cfg.config.revision,rate_cents:2500,confirmed:true};
 let r=await room(dOwner,d,'start',start);const act=()=>({id:game,revision:r.sessions.find(x=>x.id===game).revision,confirmed:true});
 await assert.rejects(room(dOwner,d,'consume',{...act(),sku:id(43),unit_cents:100,item_id:id(45),quantity:1}));
 r=await room(dOwner,d,'consume',{...act(),sku:id(42),unit_cents:700,item_id:id(46),quantity:2});
 assert.equal(r.sessions.find(x=>x.id===game).items_cents,1400);
 r=await room(dOwner,d,'close',act());r=await room(dOwner,d,'settle',act());assert.ok(r.sessions.find(x=>x.id===game).settled_at);
 assert.deepEqual((await room(eOwner,e,'read')).sessions,[]);
});
await check('native reception reservations only; no public online effect',async()=>{
 const state=await agenda(dOwner,d,'read'),night=new Date(Date.parse(state.today+'T00:00:00Z')+86400000).toISOString().slice(0,10);
 const criteria={table_id:cfg.tables[0].id,night,duration:60,source:'manual'};
 const slots=await agenda(dOwner,d,'slots',criteria);assert.ok(slots.slots.some(x=>x.available));
 await assert.rejects(agenda(dOwner,d,'slots',{...criteria,source:'online'}));
});
await check('transversal modules remain explicit and independent',async()=>{
 const enabled=await call(admin,d,'fideliza',true);assert.deepEqual(enabled,{...nil,billar:true,clientes:true,fideliza:true});
 assert.deepEqual(await get(eOwner,e),{...nil,billar:true});
 assert.equal((await call(admin,d,'referidos',true)).referidos,true);
 assert.equal((await get(dOwner,d)).billar,true);
});
await db.close();console.log('PASS',n,'checks');
