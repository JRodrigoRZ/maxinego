// Isolated database fixture, no network or production data.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {PGlite}=await import(process.env.PGLITE_MODULE||'@electric-sql/pglite');
const db=new PGlite();
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const lab='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12',other=id(1),admin=id(90),labAdmin=id(91),owner=id(92),staff=id(93),inactive=id(94);
const query=async(q)=> (await db.query(q)).rows;
const as=async(who,q,role='authenticated')=>db.transaction(async tx=>{await tx.exec("SET LOCAL ROLE "+role+"; SELECT set_config('fixture.actor','"+who+"',true)");return (await tx.query(q)).rows});
const op=async(who,t,action,input={},role='authenticated')=>(await as(who,`select public.salud_agenda_pilot('${t}','${action}','${JSON.stringify(input)}'::jsonb) result`,role))[0].result;
const act=(action,input={})=>op(admin,lab,action,input);
const rejected=(f,code)=>assert.rejects(f,e=>!code||e.code===code);
const sql=readFileSync(new URL('../supabase/migrations/20261223112746_salud_agenda_pilot.sql',import.meta.url),'utf8');
await db.exec(`
 create role anon; create role authenticated; create role service_role;
 create schema auth; create schema maxinego_internal;
 grant usage on schema auth,maxinego_internal to anon,authenticated,service_role;
 create function auth.uid() returns uuid stable language sql as $$select nullif(current_setting('fixture.actor',true),'')::uuid$$;
 create type public.store_type as enum ('general','restaurante','moda','servicios','billar');
 create table public.stores(id uuid primary key,store_type public.store_type,status text);
 create table public.store_users(tenant_id uuid,user_id uuid,role text,is_active boolean);
 create table public.appointments(id uuid primary key,tenant_id uuid references stores(id),status text);
 insert into public.stores values ('${lab}','servicios','inactivo'),('${other}','servicios','activo');
 insert into public.appointments values ('${id(800)}','${other}','confirmed');
 insert into public.store_users values ('${lab}','${admin}','superadmin',true),('${lab}','${labAdmin}','admin',true),('${lab}','${staff}','staff',true),('${lab}','${inactive}','admin',false),('${other}','${owner}','admin',true);
 create function maxinego_internal.is_tenant_admin(p_tenant uuid) returns boolean stable language sql security definer set search_path=pg_catalog as $$select exists(select 1 from public.store_users where user_id=auth.uid() and is_active and (role='superadmin' or (role='admin' and tenant_id=p_tenant)))$$;
 grant select,insert,update on public.stores to authenticated;
`);
const stores=await query('select * from public.stores order by id'),appointments=await query('select * from public.appointments');
await db.exec('BEGIN;'+sql+'COMMIT;');
await db.exec('BEGIN;'+readFileSync(new URL('../supabase/migrations/20261223113949_salud_confirmacion_profesional.sql',import.meta.url),'utf8')+'COMMIT;');
let passed=0;const check=async(name,f)=>{await f();console.log('OK',name);passed++};
let state=await act('read'),today=state.today;
const dateAt=n=>new Date(Date.parse(today+'T00:00:00Z')+86400000*n).toISOString().slice(0,10);
const day=Array.from({length:7},(_,n)=>dateAt(n)).find(d=>![0,6].includes(new Date(d+'T12:00:00Z').getUTCDay()));
const next=Array.from({length:7},(_,n)=>dateAt(n+1)).find(d=>![0,6].includes(new Date(d+'T12:00:00Z').getUTCDay())&&d>day);
const weekday=Array.from({length:7},(_,n)=>dateAt(n)).find(d=>[0,6].includes(new Date(d+'T12:00:00Z').getUTCDay()));
await check('enum reserved, no actual commercial store or appointment mutations; initially empty pilot',async()=>{
 assert.deepEqual((await query("select enumlabel from pg_enum where enumtypid='public.store_type'::regtype order by enumsortorder")).map(x=>x.enumlabel),['general','restaurante','moda','servicios','billar','salud']);
 assert.deepEqual(await query('select * from public.stores order by id'),stores);assert.deepEqual(await query('select * from public.appointments'),appointments);assert.equal(state.appointments.length,0);
 await rejected(as(admin,`insert into public.stores values ('${id(80)}','salud','inactivo')`),'42501');
 await rejected(as(owner,`update public.stores set store_type='salud' where id='${other}'`),'42501');
 await as(owner,`update public.stores set store_type='moda' where id='${other}'`);await as(owner,`update public.stores set store_type='servicios' where id='${other}'`);
});
await check('private lab scope, authorized account only and blocked when active',async()=>{
 for(const [actor,tenant,role] of [[admin,other,'authenticated'],[owner,lab,'authenticated'],[staff,lab,'authenticated'],[inactive,lab,'authenticated'],[admin,lab,'anon'],[admin,lab,'service_role'],['',lab,'authenticated']])await rejected(op(actor,tenant,'read',{},role),'42501');
 assert.equal((await op(labAdmin,lab,'read')).appointments.length,0);
 for(const role of ['anon','authenticated','service_role'])await rejected(as(admin,'select * from maxinego_internal.salud_appointments_pilot',role),'42501');
 await db.exec(`update stores set status='activo' where id='${lab}'`);await rejected(act('read'),'42501');await db.exec(`update stores set status='inactivo' where id='${lab}'`);
});
const draft={id:id(11),specialty:'nut',date:day,start_minute:540};
const row=(s,n)=>s.appointments.find(x=>x.id===id(n));
await check('synthetic creation only, rejects added personal and clinical fields, invalid times/dates',async()=>{
 for(const input of [{...draft,customer_name:'PII'},{...draft,notes:'arbitrary'},{...draft,specialty:'unknown'},{...draft,date:weekday},{...draft,date:dateAt(-1)},{...draft,date:dateAt(31)},{...draft,date:'2026-02-31'},{...draft,start_minute:555},{...draft,start_minute:690},{...draft,start_minute:720},{...draft,start_minute:1050}])await rejected(act('create',input));
 state=await act('create',draft);const r=row(state,11);assert.equal(r.status,'pending');assert.equal(r.duration_minutes,45);assert.equal(r.identity_verified,false);assert.equal(typeof r.patient_no,'number');assert.deepEqual(Object.keys(r).sort(),['id','revision','patient_no','specialty','date','start_minute','duration_minutes','status','identity_verified'].sort());
 assert.equal((await act('create',draft)).appointments.length,1);await rejected(act('create',{...draft,start_minute:600}),'22023');
});
await check('same professional overlaps rejected; simultaneous different professionals and adjacent slots allowed',async()=>{
 await rejected(act('create',{...draft,id:id(12),start_minute:570}),'22023');
 state=await act('create',{...draft,id:id(12),specialty:'den'});assert.equal(row(state,12).duration_minutes,30);
 state=await act('create',{...draft,id:id(13),specialty:'den',start_minute:570});assert.equal(state.appointments.length,3);
});
const transition=(a,target,mode='reception',identity_verified=false)=>act('transition',{id:a.id,revision:a.revision,target,mode,identity_verified});
await check('valid attendance states and simulated roles, requires identity, stale update blocked',async()=>{
 const initial=row(state,11);await rejected(transition(initial,'arrived','reception',true),'22023');await rejected(transition(initial,'rejected','professional'),'22023');
 state=await transition(initial,'confirmed','professional');const confirmed=row(state,11);assert.equal(confirmed.status,'confirmed');await rejected(transition(initial,'rejected'),'40001');
 await rejected(transition(confirmed,'arrived','reception',false),'22023');
 state=await transition(confirmed,'arrived','reception',true);const arrived=row(state,11);assert.equal(arrived.identity_verified,true);
 await rejected(transition(arrived,'attended','reception',true),'22023');await rejected(transition(arrived,'attended','professional',false),'22023');
 state=await transition(arrived,'attended','professional',true);assert.equal(row(state,11).status,'attended');
});
await check('rescheduling preserves ID, patient, status, duration; collision and stale payload rejected',async()=>{
 const r=row(state,12),payload={id:r.id,revision:r.revision,date:day,start_minute:570,mode:'reception'};
 await rejected(act('reschedule',payload),'22023');
 await rejected(act('reschedule',{...payload,start_minute:600,mode:'professional'}),'22023');
 state=await act('reschedule',{...payload,date:next,start_minute:600});const moved=row(state,12);
 assert.equal(moved.patient_no,r.patient_no);assert.equal(moved.status,r.status);assert.equal(moved.date,next);assert.equal(moved.start_minute,600);assert.equal(state.appointments.length,3);
 await rejected(act('reschedule',{...payload,date:next,start_minute:630}),'40001');
});
await check('rejection frees a slot, absence recorded, finished appointments immutable',async()=>{
 state=await transition(row(state,13),'rejected');state=await act('create',{...draft,id:id(14),specialty:'den',start_minute:570});assert.equal(state.appointments.length,4);
 state=await transition(row(state,14),'confirmed');state=await transition(row(state,14),'absent');assert.equal(row(state,14).status,'absent');
 await rejected(act('reschedule',{id:row(state,11).id,revision:row(state,11).revision,date:next,start_minute:600,mode:'reception'}),'22023');
});
await check('stores/appointments unchanged and no private table privileges',async()=>{
 assert.deepEqual(await query('select * from public.stores order by id'),stores);assert.deepEqual(await query('select * from public.appointments'),appointments);
 const r=(await query("select relrowsecurity as rls from pg_class where oid='maxinego_internal.salud_appointments_pilot'::regclass"))[0];assert.equal(r.rls,true);
 const privileges=await query("select has_table_privilege('authenticated','maxinego_internal.salud_appointments_pilot','INSERT') as insert_allowed,has_table_privilege('anon','maxinego_internal.salud_appointments_pilot','SELECT') as anon_read,has_function_privilege('anon','public.salud_agenda_pilot(uuid,text,jsonb)','EXECUTE') as anon_rpc");assert.deepEqual(privileges,[{insert_allowed:false,anon_read:false,anon_rpc:false}]);
});
console.log('PASS',passed,'groups');await db.close();
