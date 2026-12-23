// Prueba aislada del SQL con PGlite (Postgres WASM). Nunca se conecta a Supabase.
// PGLITE_MODULE=/ruta/a/@electric-sql/pglite/dist/index.js node scripts/check-customer-profiles-sql.mjs
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {PGlite}=await import(process.env.PGLITE_MODULE||'@electric-sql/pglite');
const db=new PGlite();
const lab='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12';
const other='10000000-0000-4000-8000-000000000002';
const user=i=>'20000000-0000-4000-8000-'+String(i).padStart(12,'0');
await db.exec(`
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth; CREATE SCHEMA maxinego_internal;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.stores(id uuid PRIMARY KEY);
CREATE TABLE public.store_users(user_id uuid,tenant_id uuid,role text,is_active boolean);
INSERT INTO stores VALUES ('${lab}'),('${other}');
INSERT INTO store_users VALUES ('${user(1)}','${lab}','admin',true),('${user(2)}','${other}','admin',true),('${user(3)}','${lab}','staff',true),('${user(4)}','${lab}','admin',false),('${user(5)}','${other}','superadmin',true);
-- Reproduce las funciones existentes, verificadas en el esquema de producción, no datos reales.
CREATE FUNCTION maxinego_internal.is_superadmin() RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO pg_catalog AS $$ BEGIN RETURN EXISTS (SELECT 1 FROM public.store_users su WHERE su.user_id=auth.uid() AND su.role::text='superadmin' AND su.is_active IS TRUE); END $$;
CREATE FUNCTION maxinego_internal.is_tenant_admin(check_tenant_id uuid) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO pg_catalog AS $$ BEGIN RETURN (maxinego_internal.is_superadmin() OR EXISTS(SELECT 1 FROM public.store_users su WHERE su.tenant_id=check_tenant_id AND su.user_id=auth.uid() AND su.role IN ('admin','superadmin') AND su.is_active=TRUE)); END $$;
GRANT USAGE ON SCHEMA maxinego_internal TO authenticated;
GRANT EXECUTE ON FUNCTION maxinego_internal.is_tenant_admin(uuid) TO authenticated;
`);
const configSQL=readFileSync(new URL('../supabase/migrations/20261223044625_billiards_configuration_pilot.sql',import.meta.url),'utf8');
const migration=readFileSync(new URL('../supabase/migrations/20261223050415_billiards_reservations_pilot.sql',import.meta.url),'utf8');
await db.exec('BEGIN;'+configSQL+'COMMIT;');await db.exec('BEGIN;'+migration+'COMMIT;');
await db.exec('BEGIN;'+readFileSync(new URL('../supabase/migrations/20261223052950_billiards_sessions_pilot.sql',import.meta.url),'utf8')+'COMMIT;');
const query=(role,id,sql)=>db.transaction(async tx=>{await tx.exec(`SET LOCAL ROLE ${role}; SELECT set_config('request.jwt.claim.sub','${id}',true);`);return (await tx.query(sql)).rows;});
const fn=(name,i,action,input={},tenant=lab,role='authenticated')=>query(role,i?user(i):'',`SELECT public.${name}('${tenant}','${action}','${JSON.stringify(input).replaceAll("'","''")}'::jsonb) AS data`).then(rows=>rows[0].data);
const rpc=(i,a,p={},t=lab,role='authenticated')=>fn('billiards_reservation_pilot',i,a,p,t,role);
const cfg=(i,a,p={})=>fn('billiards_configuration_pilot',i,a,p);
const unauthorized=e=>e.code==='42501';let n=0;const check=async(name,fn)=>{await fn();console.log('OK',name);n++};
const room=(i,a,p={},t=lab,role='authenticated')=>fn('billiards_session_pilot',i,a,p,t,role);
const id=i=>'40000000-0000-4000-8000-'+String(i).padStart(12,'0');
let c=await cfg(1,'init',{confirmed:true});
const local=(await db.query("select extract(hour from clock_timestamp() at time zone 'America/La_Paz')::int h")).rows[0].h;
const opening=((local+20)%24)*60;
c=await cfg(1,'save_schedule',{revision:c.config.revision,schedule:c.config.schedule.map(d=>({...d,enabled:true,open:opening,close:opening+1440}))});
c=await cfg(1,'add_table',{revision:c.config.revision,name:'Mesa 01',rate_cents:3000,enabled:true});c=await cfg(1,'add_table',{revision:c.config.revision,name:'Mesa 02',rate_cents:2500,enabled:true});
const [t1,t2]=c.tables;
const start=(i,t=t1,mode='free',ref=null,rev=null,rate=t.rate_cents)=>({id:id(i),table_id:t.id,mode,reservation_id:ref,reservation_revision:rev,config_revision:c.config.revision,rate_cents:rate,confirmed:true});
const game=(s,i)=>s.sessions.find(r=>r.id===id(i));
const action=(s,i,extra={})=>({id:id(i),revision:game(s,i).revision,confirmed:true,...extra});
const rows=async(sql)=>(await db.query(sql)).rows;
const today=(await rpc(1,'read')).today;
const night=new Date(Date.parse(today+'T00:00:00Z')+86400000).toISOString().slice(0,10);
let v;
await check('tabla privada, sin partidas iniciales y autorización exacta',async()=>{
 assert.equal((await room(1,'read')).sessions.length,0);
 for(const [i,role] of [[0,'anon'],[1,'service_role'],[2,'authenticated'],[3,'authenticated'],[4,'authenticated'],[6,'authenticated'],[0,'authenticated']])await assert.rejects(()=>room(i,'read',{},lab,role),unauthorized);
 await assert.rejects(()=>room(5,'read',{},other),unauthorized);
 for(const role of ['anon','authenticated','service_role'])for(const table of ['billiards_sessions_pilot','billiards_consumptions_pilot'])await assert.rejects(()=>query(role,user(1),'select * from maxinego_internal.'+table),unauthorized);
 assert.equal((await rows("select count(*)::int n from pg_class where oid in ('maxinego_internal.billiards_sessions_pilot'::regclass,'maxinego_internal.billiards_consumptions_pilot'::regclass) and relrowsecurity"))[0].n,2);
});
await check('partida libre inicia por reloj del servidor y no duplica',async()=>{
 v=await room(1,'start',start(1));const g=game(v,1);assert.equal(g.mode,'free');assert.equal(g.advance_cents,0);assert.equal(g.closed_at,null);assert.equal(g.rate_cents,3000);assert.equal((await room(1,'start',start(1))).sessions.length,1);
 await assert.rejects(()=>room(1,'start',start(2)),e=>e.code==='40001');
 await assert.rejects(()=>room(1,'start',start(1,t2)));
 await assert.rejects(()=>room(1,'start',{...start(2,t2),rate_cents:1}));
});
await check('consumos con montos de catálogo del servidor, idempotencia y revisión',async()=>{
 const p=action(v,1,{sku:'soda',quantity:2,item_id:id(20),unit_cents:1});v=await room(1,'consume',p);
 assert.equal(game(v,1).items_cents,1600);assert.equal(game(v,1).items.length,1);
 v=await room(1,'consume',p);assert.equal(game(v,1).items.length,1);await assert.rejects(()=>room(1,'consume',{...p,quantity:3}));
 await assert.rejects(()=>room(1,'consume',{...p,item_id:id(21)},),e=>e.code==='40001');
 await assert.rejects(()=>room(1,'consume',action(v,1,{sku:'nonexistent',quantity:1,item_id:id(21)})));
 await assert.rejects(()=>room(1,'consume',action(v,1,{sku:'beer',quantity:21,item_id:id(21)})));
});
await check('guardas 4A impiden deshabilitar mesa y cambiar horario en partida',async()=>{
 await assert.rejects(()=>cfg(1,'save_schedule',{revision:c.config.revision,schedule:c.config.schedule.map(d=>({...d,enabled:false}))}));
 await assert.rejects(()=>cfg(1,'update_table',{revision:c.config.revision,id:t1.id,name:t1.name,rate_cents:3000,enabled:false}));
 c=await cfg(1,'update_table',{revision:c.config.revision,id:t1.id,name:t1.name,rate_cents:4000,enabled:true});assert.equal(game(await room(1,'read'),1).rate_cents,3000);
});
await check('disponibilidad 4B respeta partida y otras mesas',async()=>{
 // Horario sintético para demostrar bloqueo hasta 2 horas dentro del día siguiente.
 await db.exec(`update maxinego_internal.billiards_sessions_pilot set started_at=(('${night}'::date+make_interval(mins=>${opening+120})) at time zone 'America/La_Paz'),limit_at=(('${night}'::date+make_interval(mins=>${opening+240})) at time zone 'America/La_Paz') where id='${id(1)}'`);
 const criteria={table_id:t1.id,night,duration:60,source:'manual'};const a=await rpc(1,'slots',criteria);
 assert(!a.slots.find(x=>x.start_minute===opening+150).available);assert(a.slots.find(x=>x.start_minute===opening+240).available);
 assert((await rpc(1,'slots',{...criteria,table_id:t2.id})).slots.find(x=>x.start_minute===opening+150).available);
 await assert.rejects(()=>rpc(1,'create',{...criteria,id:id(10),start_minute:opening+150,config_revision:c.config.revision,rate_cents:4000,confirmed:true}),e=>e.code==='40001');
 // Volvemos exclusivamente en fixture a un comienzo realista de media hora.
 await db.exec(`update maxinego_internal.billiards_sessions_pilot set started_at=clock_timestamp()-interval '29 minutes 59 seconds',limit_at=clock_timestamp()+interval '1 hour' where id='${id(1)}'`);
 v=await room(1,'read');
});
await check('cierre por minuto iniciado, total congelado y saldo simulado separado',async()=>{
 v=await room(1,'close',action(v,1));let g=game(v,1);assert(g.closed_at);assert(g.play_cents>=1500&&g.play_cents<=1550);assert.equal(g.items_cents,1600);const total=g.play_cents+g.items_cents;
 assert.equal(g.settled_at,null);await assert.rejects(()=>room(1,'close',action(v,1)));
 v=await room(1,'settle',action(v,1));g=game(v,1);assert(g.settled_at);assert.equal(g.play_cents+g.items_cents,total);
 await assert.rejects(()=>room(1,'settle',action(v,1)));
 assert.equal((await room(1,'read')).sessions.filter(g=>!g.closed_at).length,0);
});
await check('reserva con llegada, una sola partida y anticipo congelado',async()=>{
 const criteria={table_id:t2.id,night,duration:90,source:'manual'};
 let a=await rpc(1,'create',{...criteria,id:id(30),start_minute:opening+120,config_revision:c.config.revision,rate_cents:2500,confirmed:true});
 await db.exec(`with t as (select clock_timestamp() n) update maxinego_internal.billiards_reservations_pilot set starts_at=t.n-interval '5 minutes',ends_at=t.n+interval '85 minutes',arrival_due_at=t.n+interval '25 minutes' from t where id='${id(30)}'`);
 // una sola marca de reloj para respetar CHECK ends_at.
 const row=a.reservations.find(r=>r.id===id(30));a=await rpc(1,'read');const r=a.reservations.find(r=>r.id===id(30));
 await assert.rejects(()=>room(1,'start',start(3,t2,'reserved',r.id,r.revision)));
 a=await rpc(1,'arrive',{id:r.id,revision:r.revision,confirmed:true});const arrived=a.reservations.find(r=>r.id===id(30));
 v=await room(1,'start',start(3,t2,'reserved',arrived.id,arrived.revision));assert.equal(game(v,3).advance_cents,2500);
 await assert.rejects(()=>room(1,'start',start(4,t2,'reserved',arrived.id,arrived.revision)));
});
await check('extensión segura y bloqueo de turno siguiente',async()=>{
 // fijamos límite y siguiente reserva en fixture; el límite no excede cierre.
 const g=game(v,3),limit=Date.parse(g.limit_at);const future=new Date(limit+10*60000).toISOString();
 await db.exec(`insert into maxinego_internal.billiards_reservations_pilot(tenant_id,id,table_id,table_name,night,start_minute,duration_minutes,starts_at,ends_at,rate_cents,quoted_cents,source,status,created_at,payment_due_at,arrival_due_at,receipt_at,deposit_verified_at,created_by,updated_by,updated_at)
 select tenant_id,'${id(31)}',table_id,table_name,night,start_minute,60,'${future}'::timestamptz,'${future}'::timestamptz+interval '60 minutes',rate_cents,rate_cents,'manual','confirmed',created_at,payment_due_at,'${future}'::timestamptz+interval '30 minutes',receipt_at,deposit_verified_at,created_by,updated_by,updated_at from maxinego_internal.billiards_reservations_pilot where id='${id(30)}'`);
 await assert.rejects(()=>room(1,'extend',action(v,3)),e=>e.code==='40001');
 await db.exec(`update maxinego_internal.billiards_reservations_pilot set status='cancelled' where id='${id(31)}'`);
 v=await room(1,'extend',action(v,3));assert.equal(Date.parse(game(v,3).limit_at),limit+900000);
});
await check('cálculo se detiene en límite; anticipo no se cobra dos veces; cierre libera',async()=>{
 await db.exec(`with t as (select clock_timestamp() n) update maxinego_internal.billiards_sessions_pilot set started_at=t.n-interval '90 minutes',limit_at=t.n-interval '30 minutes' from t where id='${id(3)}'`);
 v=await room(1,'read');assert.equal(game(v,3).play_cents,2500);
 await assert.rejects(()=>room(1,'consume',action(v,3,{sku:'water',quantity:1,item_id:id(22)})));
 v=await room(1,'close',action(v,3));const g=game(v,3);assert.equal(g.play_cents,2500);assert.equal(g.advance_cents,2500);assert.equal(g.ended_at,g.limit_at);assert.equal((await rpc(1,'read')).reservations.find(r=>r.id===id(30)).game_closed,true);
 await assert.rejects(()=>room(1,'settle',action(v,3)));
 assert.equal((await rows(`select maxinego_internal.billiards_reservation_closed('${lab}','${id(30)}') as closed`))[0].closed,true);
});
await check('horario de madrugada y cálculo determinista',async()=>{
 const schedule=c.config.schedule.map((d,i)=>({...d,enabled:i===0,open:1200,close:1560}));
 const result=(await rows(`select maxinego_internal.billiards_room_close('${JSON.stringify(schedule)}'::jsonb,'2030-01-08 05:00Z') close, maxinego_internal.billiards_play_cents(3000,'2030-01-08 01:00Z','2030-01-08 01:30Z') cents`))[0];
 assert.equal(new Date(result.close).toISOString(),'2030-01-08T06:00:00.000Z');assert.equal(result.cents,1500);
});
await check('borrado de tienda limpia partidas y consumos, sin huérfanos',async()=>{await db.exec(`DELETE FROM public.stores WHERE id='${lab}'`);for(const name of ['billiards_sessions_pilot','billiards_consumptions_pilot'])assert.equal((await rows('select count(*)::int n from maxinego_internal.'+name))[0].n,0)});
console.log(n+' verificaciones SQL aisladas Billar 4C correctas');await db.close();
