import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {PGlite}=await import(process.env.PGLITE_MODULE||'@electric-sql/pglite');
const release=readFileSync(new URL('../supabase/migrations/20261223094421_store_module_release.sql',import.meta.url),'utf8');
const part=name=>release.split('-- BEGIN '+name+' RELEASE')[1].split('-- END '+name+' RELEASE')[0];
const db=new PGlite();
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const lab='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12', admin=id(91), a=id(92), b=id(93), outsider=id(94), ref1=id(1), ref2=id(2);

async function read(sql,params=[]){return (await db.query(sql,params)).rows}
async function actor(who,role='authenticated'){await db.exec('RESET ROLE');await db.query('SELECT set_config(\'test.actor\',$1,false)',[who]);await db.exec('SET ROLE '+role)}
async function state(t,action='read'){return (await read('SELECT public.referral_live($1,$2) AS state',[t,action]))[0].state}
async function review(code,action='read',input={}){return (await read('SELECT public.referral_live_admin($1,$2,$3::jsonb) AS state',[code,action,JSON.stringify(input)]))[0].state}
async function restore(){await db.exec('RESET ROLE')}
async function store(t,created='now()',status='activo',plan='basic'){
 await db.query('INSERT INTO public.stores(id,name,created_at,status,plan_id) VALUES($1,$2,'+created+',$3,$4)',[t,'Tienda '+t.slice(-4),status,plan]);
}
async function paid(t,payment,status='verified',confirmed=true){
 await db.query('INSERT INTO public.subscription_payments(id,tenant_id,plan_id,status,bank_confirmed,amount,reviewed_at,paid_on) VALUES($1,$2,\'basic\',$3,$4,49,clock_timestamp(),(now() at time zone \'America/La_Paz\')::date)',[payment,t,status,confirmed]);
}
try{
 await db.exec(`
 CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
 CREATE SCHEMA auth; CREATE SCHEMA maxinego_internal;
 CREATE TABLE public.stores(id uuid PRIMARY KEY,name text,status text,plan_id text,created_at timestamptz,store_type text DEFAULT 'general');
 CREATE TABLE public.store_users(tenant_id uuid,user_id uuid,role text,is_active boolean);
 CREATE TABLE public.subscription_payments(id uuid PRIMARY KEY,tenant_id uuid,plan_id text,status text,bank_confirmed boolean,amount numeric,reviewed_at timestamptz,paid_on date);
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('test.actor',true),'')::uuid$$;
 CREATE FUNCTION maxinego_internal.is_superadmin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT auth.uid()='10000000-0000-4000-8000-000000000091'::uuid$$;
 CREATE FUNCTION maxinego_internal.is_tenant_admin(uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT maxinego_internal.is_superadmin() OR EXISTS(SELECT 1 FROM public.store_users s WHERE s.user_id=auth.uid() AND s.tenant_id=$1 AND s.role='admin' AND s.is_active)$$;
 GRANT USAGE ON SCHEMA auth,maxinego_internal TO authenticated,anon;
 `);
 await db.exec(part('ENTITLEMENT'));
 await db.exec(part('REFERRAL'));
 await store(ref1);await store(ref2);await store(lab);await store(id(3),'now()-interval \'1 day\'');
 await db.query('INSERT INTO public.store_users VALUES($1,$2,\'admin\',true),($3,$4,\'admin\',true)',[ref1,a,ref2,b]);
 await db.query("INSERT INTO maxinego_internal.store_module_entitlements(tenant_id,module,enabled,updated_by) VALUES($1,'referidos',true,$2),($3,'referidos',true,$2)",[ref1,admin,ref2]);
 await actor(a);
 assert.equal((await state(ref1)).invitation,null);
 await assert.rejects(state(ref2));await assert.rejects(state(lab));await assert.rejects(read('SELECT * FROM maxinego_internal.referral_live_invitations'));
 const invite=(await state(ref1,'issue')).invitation;assert.match(invite.code,/^MXN-[0-9a-f]{32}$/);assert.deepEqual((await state(ref1,'issue')).invitation,invite);
 await assert.rejects(review(invite.code));
 await actor(b);const invite2=(await state(ref2,'issue')).invitation;assert.notEqual(invite2.code,invite.code);
 await actor(outsider);await assert.rejects(state(ref1));
 await actor(a,'anon');await assert.rejects(state(ref1));await assert.rejects(review(invite.code));
 await restore();
 for(let n=10;n<=15;n++){await store(id(n),'clock_timestamp()');await paid(id(n),id(n+200),n===13?'pending':'verified',n!==13)}
 await paid(id(3),id(203));await db.query("INSERT INTO public.store_users VALUES($1,$2,'admin',true)",[id(14),a]);
 await actor(admin);
 const attr=(t,code=invite.code)=>review(code,'attribute',{referred_tenant:t,confirmed:true});
 for(const t of [ref1,lab,id(3),id(13),id(14)])await assert.rejects(attr(t));
 await assert.rejects(review(invite.code,'attribute',{referred_tenant:id(10),confirmed:false}));
 const r1=await attr(id(10));assert.equal(r1.verified_count,1);assert.equal((await attr(id(10))).verified_count,1);
 await assert.rejects(attr(id(10),invite2.code));
 await attr(id(11));let r=await attr(id(12));assert.equal(r.verified_count,3);assert.equal(r.next_group.length,3);
 await assert.rejects(review(invite.code,'reconcile',{sources:r.next_group.slice(0,2),confirmed:true}));
 const group=r.next_group;
 r=await review(invite.code,'reconcile',{sources:group,confirmed:true});
 assert.equal(r.reconciled_groups,1);assert.equal(r.unused_count,0);
 await assert.rejects(review(invite.code,'reconcile',{sources:group,confirmed:true}));
 await actor(a);const m=await state(ref1);assert.equal(m.verified_count,3);assert.equal(m.reconciled_groups,1);assert.equal('recent' in m,false);assert.equal('payment_id' in m,false);
 await restore();await db.query("UPDATE maxinego_internal.store_module_entitlements SET enabled=false WHERE tenant_id=$1 AND module='referidos'",[ref1]);
 await actor(a);await assert.rejects(state(ref1));await assert.rejects(state(ref1,'issue'));await actor(admin);
 assert.equal((await review(invite.code)).enabled,false);await assert.rejects(attr(id(15)));
 await restore();
 assert.equal((await read("SELECT count(*) FROM public.subscription_payments WHERE status='verified'"))[0].count,6);
 assert.equal((await read("SELECT count(*) FROM maxinego_internal.referral_live_attributions"))[0].count,3);
 console.log('Real Referidos SQL: access, isolation, Lab, idempotency, self-referral, first-payment, new-store, global uniqueness, three exact sources, toggle, payments preserved: PASS');
}finally{await db.close()}
