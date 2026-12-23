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
const query=(role,id,sql)=>db.transaction(async tx=>{await tx.exec(`SET LOCAL ROLE ${role}; SELECT set_config('request.jwt.claim.sub','${id}',true);`);return (await tx.query(sql)).rows;});
const fn=(name,i,action,input={},tenant=lab,role='authenticated')=>query(role,i?user(i):'',`SELECT public.${name}('${tenant}','${action}','${JSON.stringify(input).replaceAll("'","''")}'::jsonb) AS data`).then(rows=>rows[0].data);
const rpc=(i,a,p={},t=lab,role='authenticated')=>fn('billiards_reservation_pilot',i,a,p,t,role);
const cfg=(i,a,p={})=>fn('billiards_configuration_pilot',i,a,p);
const unauthorized=e=>e.code==='42501';let n=0;const check=async(name,fn)=>{await fn();console.log('OK',name);n++};
let c=await cfg(1,'init',{confirmed:true});
c=await cfg(1,'save_schedule',{revision:c.config.revision,schedule:c.config.schedule.map(d=>({...d,enabled:true}))});
c=await cfg(1,'add_table',{revision:c.config.revision,name:'Mesa 01',rate_cents:2500,enabled:true});c=await cfg(1,'add_table',{revision:c.config.revision,name:'Mesa 02',rate_cents:3000,enabled:true});
const [t1,t2]=c.tables;const state=await rpc(1,'read');const night=new Date(Date.parse(state.today+'T00:00:00Z')+86400000).toISOString().slice(0,10);
const criteria=(table=t1,source='online',duration=60)=>({table_id:table.id,night,duration,source});
const id=i=>'30000000-0000-4000-8000-'+String(i).padStart(12,'0');
const request=(i,table=t1,minute=1410,source='online',duration=60)=>({...criteria(table,source,duration),id:id(i),start_minute:minute,config_revision:c.config.revision,rate_cents:table.rate_cents,confirmed:true});
const row=(s,i)=>s.reservations.find(r=>r.id===id(i));
const update=(s,i)=>({id:id(i),revision:row(s,i).revision,confirmed:true});
let v;
await check('sin reservas precargadas; roles y otro tenant bloqueados',async()=>{assert.equal(state.reservations.length,0);for(const [i,role] of [[0,'anon'],[1,'service_role'],[2,'authenticated'],[3,'authenticated'],[4,'authenticated'],[6,'authenticated'],[0,'authenticated']])await assert.rejects(()=>rpc(i,'read',{},lab,role),unauthorized);await assert.rejects(()=>rpc(5,'read',{},other),unauthorized)});
await check('slots canonicales UTC para noche que cruza medianoche',async()=>{const s=await rpc(1,'slots',criteria());const x=s.slots.find(x=>x.start_minute===1410);assert(x.available);assert.equal(new Date(x.ends_at).getTime()-new Date(x.starts_at).getTime(),3600000);assert.equal(new Date(x.starts_at).toISOString().slice(11,16),'03:30');assert.equal(new Date(x.ends_at).toISOString().slice(11,16),'04:30')});
await check('solicitud exacta idempotente, anticipo de una hora, plazos 30 minutos',async()=>{v=await rpc(1,'create',request(1));const r=row(v,1);assert.equal(r.status,'pending');assert.equal(r.rate_cents,2500);assert.equal(Date.parse(r.payment_due_at)-Date.parse(r.created_at),1800000);assert.equal(Date.parse(r.arrival_due_at)-Date.parse(r.starts_at),1800000);assert.equal((await rpc(1,'create',request(1))).reservations.length,1);await assert.rejects(()=>rpc(1,'create',request(1,t1,1425)));assert(!('created_by' in r))});
await check('rechaza solapamiento de mañana siguiente, permite adyacencia y otra mesa',async()=>{assert(!(await rpc(1,'slots',criteria())).slots.find(x=>x.start_minute===1440).available);await assert.rejects(()=>rpc(1,'create',request(2,t1,1440)),e=>e.code==='40001');assert((await rpc(1,'slots',criteria())).slots.find(x=>x.start_minute===1470).available);assert((await rpc(1,'slots',criteria(t2))).slots.find(x=>x.start_minute===1440).available);v=await rpc(1,'create',request(2,t2,1440,'manual',90));assert.equal(row(v,2).quoted_cents,4500);assert.equal(row(v,2).status,'confirmed');});
await check('comprobante ficticio no confirma; verificación atómica, revisión obsoleta y llegada anticipada bloqueadas',async()=>{await assert.rejects(()=>rpc(1,'verify',update(v,1)));v=await rpc(1,'receipt',update(v,1));const stale=update(v,1);assert(row(v,1).receipt_at);assert(!row(v,1).deposit_verified_at);v=await rpc(1,'verify',stale);assert.equal(row(v,1).status,'confirmed');await assert.rejects(()=>rpc(1,'verify',stale),e=>e.code==='40001');await assert.rejects(()=>rpc(1,'arrive',update(v,1)))});
await check('4A no deshabilita mesa ni altera semana con reserva vigente; edición de tarifa no reescribe histórico',async()=>{await assert.rejects(()=>cfg(1,'save_schedule',{revision:c.config.revision,schedule:c.config.schedule.map(d=>({...d,enabled:false}))}));await assert.rejects(()=>cfg(1,'update_table',{revision:c.config.revision,id:t1.id,name:t1.name,rate_cents:2500,enabled:false}));c=await cfg(1,'update_table',{revision:c.config.revision,id:t1.id,name:t1.name,rate_cents:3500,enabled:true});assert.equal(row(await rpc(1,'read'),1).rate_cents,2500)});
await check('cancelación libera; anticipo verificado queda registrado para revisión',async()=>{v=await rpc(1,'cancel',update(v,1));assert.equal(row(v,1).status,'cancelled');assert(row(v,1).deposit_verified_at);assert((await rpc(1,'slots',criteria())).slots.find(x=>x.start_minute===1410).available)});
await check('vencimientos exactamente a 30 min, sin alterar fila ni necesidad de cron',async()=>{const results=(await db.query("select maxinego_internal.billiards_reservation_effective('pending','2030-01-01 12:30Z','2030-01-01 20:30Z','2030-01-01 12:29:59Z') a,maxinego_internal.billiards_reservation_effective('pending','2030-01-01 12:30Z','2030-01-01 20:30Z','2030-01-01 12:30Z') b,maxinego_internal.billiards_reservation_effective('confirmed','2030-01-01 12:30Z','2030-01-01 20:30Z','2030-01-01 20:30Z') c")).rows[0];assert.deepEqual(results,{a:'pending',b:'expired',c:'no_show'});const p=request(3,{...t1,rate_cents:3500},1410);v=await rpc(1,'create',p);await db.exec(`UPDATE maxinego_internal.billiards_reservations_pilot SET created_at=now()-interval '31 minutes',payment_due_at=now()-interval '1 minute' WHERE id='${id(3)}'`);v=await rpc(1,'read');assert.equal(row(v,3).status,'expired');assert((await rpc(1,'slots',criteria())).slots.find(x=>x.start_minute===1410).available);await assert.rejects(()=>rpc(1,'receipt',update(v,3)))});
await check('llegada dentro de tolerancia, sin iniciar partida ni mutar anticipo',async()=>{
 await db.exec(`UPDATE maxinego_internal.billiards_reservations_pilot SET starts_at=now()-interval '5 minutes',ends_at=now()+interval '85 minutes',arrival_due_at=now()+interval '25 minutes' WHERE id='${id(2)}'`);
 v=await rpc(1,'read');v=await rpc(1,'arrive',update(v,2));assert.equal(row(v,2).status,'arrived');assert(row(v,2).arrived_at);assert(row(v,2).deposit_verified_at);await assert.rejects(()=>rpc(1,'arrive',update(v,2)));await assert.rejects(()=>rpc(1,'cancel',update(v,2)));
});
await check('rechaza fechas fuera de horizonte, turno fuera de horario y tarifa o revisión cambiada',async()=>{for(const p of [{...request(4),night:'2000-01-01'},request(4,t1,600),request(4,t1,1410),{...request(4),duration:30},{...request(4),confirmed:false}])await assert.rejects(()=>rpc(1,'create',p));});
await check('sin acceso directo a tabla y RLS activo',async()=>{for(const role of ['anon','authenticated','service_role'])await assert.rejects(()=>query(role,user(1),'select * from maxinego_internal.billiards_reservations_pilot'),unauthorized);assert.equal((await db.query("SELECT relrowsecurity FROM pg_class WHERE oid='maxinego_internal.billiards_reservations_pilot'::regclass")).rows[0].relrowsecurity,true)});
await check('eliminar tienda elimina sus reservas sin dejar huérfanos',async()=>{await db.exec(`DELETE FROM public.stores WHERE id='${lab}'`);assert.equal((await db.query('SELECT count(*) n FROM maxinego_internal.billiards_reservations_pilot')).rows[0].n,0)});
console.log(n+' verificaciones SQL aisladas Billar 4B correctas');await db.close();
