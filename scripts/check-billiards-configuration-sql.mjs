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
const migration=readFileSync(new URL('../supabase/migrations/20261223044625_billiards_configuration_pilot.sql',import.meta.url),'utf8');
await db.exec('BEGIN;'+migration+'COMMIT;');
const query=(role,id,sql)=>db.transaction(async tx=>{await tx.exec(`SET LOCAL ROLE ${role}; SELECT set_config('request.jwt.claim.sub','${id}',true);`);return (await tx.query(sql)).rows;});
const rpc=(i,action,input={},tenant=lab,role='authenticated')=>query(role,i?user(i):'',`SELECT public.billiards_configuration_pilot('${tenant}',${action===null?'NULL':"'"+action+"'"},'${JSON.stringify(input).replaceAll("'","''")}'::jsonb) AS data`).then(rows=>rows[0].data);
const unauthorized=e=>e.code==='42501';
let n=0;const check=async(name,fn)=>{await fn();console.log('OK',name);n++};
const empty={config:null,tables:[]};let current;
const rev=()=>current.config.revision;
const counts=async()=> (await db.query('SELECT (SELECT count(*) FROM maxinego_internal.billiards_config_pilot) cfg,(SELECT count(*) FROM maxinego_internal.billiards_tables_pilot) tables')).rows[0];
await check('sin precarga y read no muta',async()=>{assert.deepEqual(await rpc(1,'read'),empty);assert.deepEqual(await rpc(5,'read'),empty);assert.deepEqual(await counts(),{cfg:0,tables:0})});
await check('anon, service, staff, otra tienda, inactivo y sin sesión bloqueados',async()=>{for(const [i,role] of [[0,'anon'],[1,'service_role'],[2,'authenticated'],[3,'authenticated'],[4,'authenticated'],[6,'authenticated'],[0,'authenticated']])for(const a of ['read','init','save_schedule','add_table','update_table'])await assert.rejects(()=>rpc(i,a,{confirmed:true},lab,role),unauthorized);await assert.rejects(()=>rpc(5,'init',{confirmed:true},other),unauthorized)});
await check('roles API no pueden leer ni mutar directamente',async()=>{for(const role of ['anon','authenticated','service_role'])for(const name of ['billiards_config_pilot','billiards_tables_pilot'])for(const verb of ['SELECT * FROM ','DELETE FROM '])await assert.rejects(()=>query(role,user(1),verb+'maxinego_internal.'+name),unauthorized)});
await check('inicialización explícita, idempotente, días cerrados y 0 mesas',async()=>{await assert.rejects(()=>rpc(1,'init',{}));current=await rpc(1,'init',{confirmed:true});assert.equal(current.tables.length,0);assert.equal(current.config.schedule.length,7);assert(current.config.schedule.every(d=>!d.enabled));assert.deepEqual(await rpc(5,'init',{confirmed:true}),current);assert.deepEqual(await counts(),{cfg:1,tables:0})});
await check('horario 15:00–03:00 en siete noches, con domingo-lunes',async()=>{const schedule=current.config.schedule.map(d=>({...d,enabled:true}));current=await rpc(1,'save_schedule',{revision:rev(),schedule});assert.deepEqual(current.config.schedule,schedule);assert.deepEqual(await rpc(5,'read'),current)});
await check('solapamiento entre domingo y lunes, valores inválidos, tipos y campos extra',async()=>{const base=current.config.schedule;const attempts=[base.slice(0,6),base.map((d,i)=>i===0?{...d,open:120}:d),base.map((d,i)=>i===0?{...d,open:1560}:d),base.map((d,i)=>i===0?{...d,close:900}:d),base.map((d,i)=>i===0?{...d,close:1621}:d),base.map((d,i)=>i===0?{...d,enabled:'true'}:d),base.map((d,i)=>i===0?{...d,foo:'private'}:d),base.map((d,i)=>i===0?{...d,close:1620.5}:d)];for(const schedule of attempts)await assert.rejects(()=>rpc(1,'save_schedule',{revision:rev(),schedule}));assert.deepEqual(await rpc(1,'read'),current)});
const input=(name='Mesa 01',rate_cents=2500,enabled=false)=>({name,rate_cents,enabled});
await check('mesas por tenant, tarifa exacta en centavos y sin actor',async()=>{current=await rpc(1,'add_table',{revision:rev(),...input()});assert.equal(current.tables.length,1);assert.equal(current.tables[0].rate_cents,2500);assert.equal(current.tables[0].enabled,false);assert.deepEqual(Object.keys(current.tables[0]).sort(),['enabled','id','name','rate_cents','table_no']);assert.deepEqual(Object.keys(current.config).sort(),['revision','schedule','updated_at'])});
await check('revisión optimista impide guardados obsoletos y duplicados',async()=>{const stale=rev();current=await rpc(1,'add_table',{revision:stale,...input('Mesa 02',3000,true)});await assert.rejects(()=>rpc(1,'add_table',{revision:stale,...input('Mesa 02',3000,true)}),e=>e.code==='40001');await assert.rejects(()=>rpc(1,'add_table',{revision:rev(),...input('mesa 02')}));assert.equal((await rpc(1,'read')).tables.length,2)});
await check('validación de tarifa, nombre, booleanos y mesa inexistente',async()=>{for(const x of [input('x'),input('Mesa 03',0),input('Mesa 03',100001),input('Mesa 03',2500.5),{...input('Mesa 03'),enabled:'true'}])await assert.rejects(()=>rpc(1,'add_table',{revision:rev(),...x}));await assert.rejects(()=>rpc(1,'update_table',{revision:rev(),id:other,...input('No existe')}));assert.deepEqual(await rpc(1,'read'),current)});
await check('editar nombre y tarifa, deshabilitar conservando identificador y número',async()=>{const t=current.tables[1];current=await rpc(5,'update_table',{revision:rev(),id:t.id,...input('Mesa VIP',3250,false)});assert.deepEqual(current.tables[1],{id:t.id,table_no:2,name:'Mesa VIP',rate_cents:3250,enabled:false});assert.deepEqual(await rpc(1,'read'),current)});
await check('máximo doce, sin operación de borrar ni crear reserva',async()=>{for(let i=3;i<=12;i++)current=await rpc(1,'add_table',{revision:rev(),...input('Mesa '+i)});assert.equal(current.tables.length,12);await assert.rejects(()=>rpc(1,'add_table',{revision:rev(),...input('Mesa 13')}));for(const a of ['delete','reserve','pay',null])await assert.rejects(()=>rpc(1,a,{}));assert.deepEqual(await rpc(1,'read'),current)});
await check('RLS activo, invoker público y definer privado con search_path fijo',async()=>{const r=(await db.query("SELECT relrowsecurity FROM pg_class WHERE oid IN ('maxinego_internal.billiards_config_pilot'::regclass,'maxinego_internal.billiards_tables_pilot'::regclass)")).rows;assert.equal(r.length,2);assert(r.every(x=>x.relrowsecurity));const f=(await db.query("SELECT n.nspname,p.prosecdef,p.proconfig FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE p.proname='billiards_configuration_pilot' ORDER BY n.nspname")).rows;assert.deepEqual(f.map(x=>[x.nspname,x.prosecdef,x.proconfig]),[['maxinego_internal',true,['search_path=pg_catalog']],['public',false,['search_path=pg_catalog']]])});
await check('baja de tienda elimina configuración y mesas',async()=>{await db.exec(`DELETE FROM public.stores WHERE id='${lab}'`);assert.deepEqual(await counts(),{cfg:0,tables:0})});
console.log(n+' verificaciones SQL aisladas de Billar 4A correctas');await db.close();
