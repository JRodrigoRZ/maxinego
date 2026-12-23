// Pruebas aisladas de habilitación de Billar por comercio. Nunca conecta a Supabase.
// BILLAR_RELEASE_SQL=/ruta/migracion.sql PGLITE_MODULE=/ruta/pglite/dist/index.js node scripts/check-billiards-release-sql.mjs
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
const {PGlite}=await import(process.env.PGLITE_MODULE||'@electric-sql/pglite');
const db=new PGlite();
const lab='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12',a='10000000-0000-4000-8000-000000000001',b='10000000-0000-4000-8000-000000000002',c='10000000-0000-4000-8000-000000000003';
const user=i=>'20000000-0000-4000-8000-'+String(i).padStart(12,'0');
const id=i=>'30000000-0000-4000-8000-'+String(i).padStart(12,'0');
await db.exec(`
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth; CREATE SCHEMA maxinego_internal;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.stores(id uuid PRIMARY KEY,store_type text NOT NULL,status text NOT NULL DEFAULT 'activo',plan_id text NOT NULL DEFAULT 'basic');
CREATE TABLE public.products(id uuid PRIMARY KEY,tenant_id uuid NOT NULL REFERENCES public.stores(id),name varchar(255) NOT NULL,price numeric(12,2) NOT NULL,is_available boolean NOT NULL DEFAULT true,status text NOT NULL DEFAULT 'activo',attributes jsonb NOT NULL DEFAULT '{}');
CREATE TABLE public.store_users(user_id uuid,tenant_id uuid,role text,is_active boolean);
INSERT INTO stores(id,store_type) VALUES ('${lab}','general'),('${a}','servicios'),('${b}','general'),('${c}','servicios');
INSERT INTO store_users VALUES ('${user(1)}','${lab}','admin',true),('${user(2)}','${a}','admin',true),('${user(3)}','${b}','admin',true),('${user(4)}','${c}','admin',true),('${user(5)}','${a}','staff',true),('${user(6)}','${a}','admin',false),('${user(7)}','${b}','superadmin',true);
CREATE FUNCTION maxinego_internal.is_superadmin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO pg_catalog AS $$ SELECT EXISTS(SELECT 1 FROM public.store_users su WHERE su.user_id=auth.uid() AND su.role='superadmin' AND su.is_active IS TRUE) $$;
CREATE FUNCTION maxinego_internal.is_tenant_admin(check_tenant_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO pg_catalog AS $$ SELECT maxinego_internal.is_superadmin() OR EXISTS(SELECT 1 FROM public.store_users su WHERE su.tenant_id=check_tenant_id AND su.user_id=auth.uid() AND su.role IN ('admin','superadmin') AND su.is_active=TRUE) $$;
GRANT USAGE ON SCHEMA maxinego_internal TO authenticated;
GRANT EXECUTE ON FUNCTION maxinego_internal.is_tenant_admin(uuid) TO authenticated;
`);
const migrations=new URL('../supabase/migrations/',import.meta.url);
for (const file of ['20261223044625_billiards_configuration_pilot.sql','20261223050415_billiards_reservations_pilot.sql','20261223052950_billiards_sessions_pilot.sql']) await db.exec('BEGIN;'+readFileSync(new URL(file,migrations),'utf8')+'COMMIT;');
let release,entitlements;
if(process.env.BILLAR_RELEASE_SQL) release=readFileSync(process.env.BILLAR_RELEASE_SQL,'utf8');
else {const found=readdirSync(migrations).map(f=>readFileSync(new URL(f,migrations),'utf8')).find(s=>s.includes('-- BEGIN BILLAR RELEASE'));if(!found)throw Error('Falta indicar BILLAR_RELEASE_SQL');release=found;}
if(process.env.BILLAR_ENTITLEMENTS_SQL) entitlements=readFileSync(process.env.BILLAR_ENTITLEMENTS_SQL,'utf8');
else {
 const begin=release.indexOf('CREATE TABLE maxinego_internal.store_module_entitlements (');
 const marker='GRANT EXECUTE ON FUNCTION public.get_store_modules(uuid),maxinego_internal.get_store_modules(uuid) TO authenticated;';
 const end=release.indexOf(marker);
 if(begin<0||end<0)throw Error('Falta BILLAR_ENTITLEMENTS_SQL o migración combinada.');
 entitlements=release.slice(begin,end+marker.length);
}
await db.exec('BEGIN;'+entitlements+'COMMIT;');
await db.query("INSERT INTO maxinego_internal.store_module_entitlements(tenant_id,module,enabled,updated_by) VALUES($1,'billar',true,$2),($3,'billar',true,$2),($4,'billar',false,$2)",[a,user(7),b,c]);
if(release.includes('-- BEGIN BILLAR RELEASE'))release=release.split('-- BEGIN BILLAR RELEASE')[1].split('-- END BILLAR RELEASE')[0];
await db.exec('BEGIN;'+release+'COMMIT;');
const call=(name,u,t,action,input={},role='authenticated')=>db.transaction(async tx=>{await tx.exec(`SET LOCAL ROLE ${role}; SELECT set_config('request.jwt.claim.sub','${u?user(u):''}',true);`);return (await tx.query(`SELECT public.${name}($1,$2,$3::jsonb) data`,[t,action,JSON.stringify(input)])).rows[0].data});
const config=(u,t,k,p={})=>call('billiards_configuration_pilot',u,t,k,p),agenda=(u,t,k,p={})=>call('billiards_reservation_pilot',u,t,k,p),room=(u,t,k,p={})=>call('billiards_session_pilot',u,t,k,p);
const checks=await db.query("select relname,relrowsecurity from pg_class where relnamespace='maxinego_internal'::regnamespace and relname like 'billiards%pilot' and relkind='r'");
assert.equal(checks.rows.length,5);assert(checks.rows.every(r=>r.relrowsecurity));
const deny=e=>e.code==='42501';let n=0;const test=async(s,fn)=>{await fn();console.log('OK',s);n++};
await test('gate bloquea comercios no habilitados y acceso cruzado incluso si se conoce UUID',async()=>{
 for(const fn of [config,agenda,room]){
  await assert.rejects(()=>fn(4,c,'read'),deny);await assert.rejects(()=>fn(7,c,'read'),deny);
  await assert.rejects(()=>fn(2,b,'read'),deny);await assert.rejects(()=>fn(3,a,'read'),deny);
  await assert.rejects(()=>fn(5,a,'read'),deny);await assert.rejects(()=>fn(6,a,'read'),deny);
 }
 await db.query("UPDATE maxinego_internal.store_module_entitlements SET enabled=true WHERE tenant_id=$1",[c]);
 for(const [field,value] of [['status','suspendido'],['plan_id','free'],['store_type','restaurante']]){
  await db.query("UPDATE public.stores SET "+field+"=$1 WHERE id=$2",[value,c]);
  await assert.rejects(()=>config(4,c,'read'),deny);
  await db.query("UPDATE public.stores SET "+field+"=$1 WHERE id=$2",[{status:'activo',plan_id:'basic',store_type:'servicios'}[field],c]);
 }
 await db.query("UPDATE maxinego_internal.store_module_entitlements SET enabled=false WHERE tenant_id=$1",[c]);
 for(const name of ['billiards_configuration_pilot','billiards_reservation_pilot','billiards_session_pilot']) {
  await assert.rejects(()=>call(name,0,a,'read',{},'anon'),deny);
  await assert.rejects(()=>call(name,2,a,'read',{},'service_role'),deny);
 }
});
let ca,cb,cl;const local=(await db.query("select extract(hour from clock_timestamp() at time zone 'America/La_Paz')::int h")).rows[0].h,opening=((local+20)%24)*60;
async function setup(u,t,name){let cfg=await config(u,t,'init',{confirmed:true});assert.equal(cfg.tables.length,0);assert(cfg.config.schedule.every(x=>!x.enabled));cfg=await config(u,t,'save_schedule',{revision:cfg.config.revision,schedule:cfg.config.schedule.map(x=>({...x,enabled:true,open:opening,close:opening+1440}))});return config(u,t,'add_table',{revision:cfg.config.revision,name,rate_cents:3000,enabled:true});}
await test('cada sala nacida vacía e independiente; el laboratorio sigue separado',async()=>{ca=await setup(2,a,'Mesa A');cb=await setup(3,b,'Mesa B');cl=await setup(1,lab,'Mesa Lab');assert.equal((await config(7,a,'read')).tables[0].name,'Mesa A');assert.equal((await config(3,b,'read')).tables[0].name,'Mesa B');assert.equal((await config(1,lab,'read')).tables[0].name,'Mesa Lab');assert.notEqual(ca.tables[0].id,cb.tables[0].id);await assert.rejects(()=>config(2,a,'update_table',{revision:ca.config.revision,id:cb.tables[0].id,name:'Ajena',rate_cents:3000,enabled:true}));});
await db.exec(`
INSERT INTO products VALUES
('${id(1)}','${a}','Agua real',6.50,true,'activo','{"is_service":false}'),
('${id(2)}','${b}','Gaseosa ajena',7,true,'activo','{}'),
('${id(3)}','${a}','Clase de billar',20,true,'activo','{}'),
('${id(4)}','${a}','Bebida no disponible',10,false,'activo','{"is_service":false}'),
('${id(5)}','${a}','Inactivo',10,true,'inactivo','{"is_service":false}'),
('${id(6)}','${a}','Producto oferta',15,true,'activo','{"is_service":false,"offer_active":true,"offer_price":9.25}'),
('${id(7)}','${a}','Combo extras',15,true,'activo','{"is_service":false,"modifiers":[{"name":"extra","price":2}]}'),
('${id(8)}','${a}','Cortesía',0,true,'activo','{"is_service":false}'),
('${id(9)}','${a}','Oferta no activa',10,true,'activo','{"is_service":false,"offer_active":false,"offer_price":2}'),
('${id(10)}','${a}','Variante',10,true,'activo','{"is_service":false,"sizes":["X"]}');
`);
let ra;
await test('catálogo real y precio vigente, sin fixtures ni productos de otra tienda',async()=>{
 ra=await room(2,a,'read');assert.deepEqual(ra.catalog.map(x=>[x.sku,x.unit_cents]),[[id(1),650],[id(6),925],[id(8),0],[id(9),1000]]);
 assert.deepEqual((await room(3,b,'read')).catalog.map(x=>x.sku),[id(2)]);assert.deepEqual((await room(1,lab,'read')).catalog.map(x=>x.sku),['beer','chalk','soda','water']);
});
const ta=ca.tables[0],tb=cb.tables[0],start={id:id(20),table_id:ta.id,mode:'free',reservation_id:null,reservation_revision:null,config_revision:ca.config.revision,rate_cents:ta.rate_cents,confirmed:true};
const game=()=>ra.sessions.find(x=>x.id===id(20)),act=(x={})=>({id:id(20),revision:game().revision,confirmed:true,...x});
await test('consumo del producto real, protección de precio y SKU, idempotencia',async()=>{
 await assert.rejects(()=>room(2,a,'start',{...start,table_id:tb.id}));ra=await room(2,a,'start',start);assert.equal(game().items_cents,0);
 for(const sku of ['soda',id(2),id(3),id(4),id(5),id(7),id(10)])await assert.rejects(()=>room(2,a,'consume',act({sku,unit_cents:650,item_id:id(21),quantity:1})));
 await assert.rejects(()=>room(2,a,'consume',act({sku:id(1),unit_cents:1,item_id:id(21),quantity:2})),e=>e.code==='40001');
 const req=act({sku:id(1),unit_cents:650,item_id:id(21),quantity:2});ra=await room(2,a,'consume',req);assert.equal(game().items_cents,1300);
 ra=await room(2,a,'consume',req);assert.equal(game().items_cents,1300);
 await db.query("UPDATE public.products SET price=7.00 WHERE id=$1",[id(1)]);
 await assert.rejects(()=>room(2,a,'consume',act({sku:id(1),unit_cents:650,item_id:id(22),quantity:1})),e=>e.code==='40001');
 ra=await room(2,a,'consume',act({sku:id(8),unit_cents:0,item_id:id(22),quantity:1}));assert.equal(game().items.length,2);assert.equal(game().items_cents,1300);assert.equal((await room(3,b,'read')).sessions.length,0);
});
await test('cierre y verificación de saldo independientes, sin cambios en productos',async()=>{
 const before=(await db.query('select * from products order by id')).rows;ra=await room(2,a,'close',act());assert(game().closed_at);assert.equal(game().settled_at,null);
 ra=await room(2,a,'settle',act());assert(game().settled_at);assert.deepEqual((await db.query('select * from products order by id')).rows,before);
});
await test('solo reservas manuales verificadas en comercios reales; online simulado permanece aislado',async()=>{
 const state=await agenda(2,a,'read'),night=new Date(Date.parse(state.today+'T00:00:00Z')+86400000).toISOString().slice(0,10);
 const criteria={table_id:ta.id,night,duration:60,source:'manual'};const slots=await agenda(2,a,'slots',criteria);const slot=slots.slots.find(x=>x.available);assert(slot);
 await assert.rejects(()=>agenda(2,a,'slots',{...criteria,source:'online'}),deny);
 const r={...criteria,id:id(31),start_minute:slot.start_minute,rate_cents:ta.rate_cents,config_revision:ca.config.revision,confirmed:true};
 await assert.rejects(()=>agenda(2,a,'create',r),e=>e.code==='22023');const res=await agenda(2,a,'create',{...r,deposit_verified:true});assert.equal(res.reservations[0].status,'confirmed');assert(res.reservations[0].deposit_verified_at);
 assert.equal((await agenda(3,b,'read')).reservations.length,0);
 const l=await agenda(1,lab,'slots',{...criteria,table_id:cl.tables[0].id,source:'online'});assert(l.slots.length);
});
await test('más de 250 partidas históricas no bloquean sala real ni saturan consulta reciente',async()=>{
 await db.query(`INSERT INTO maxinego_internal.billiards_sessions_pilot(tenant_id,id,table_id,table_name,mode,rate_cents,advance_cents,started_at,limit_at,ended_at,closed_at,play_cents,items_cents,settled_at,created_by,updated_by)
 SELECT $1::uuid,gen_random_uuid(),$2::uuid,'Mesa A','free',3000,0,now()-interval '40 days',now()-interval '40 days'+interval '1 hour',now()-interval '40 days'+interval '1 hour',now()-interval '40 days'+interval '1 hour',3000,0,now()-interval '40 days'+interval '2 hours',$3::uuid,$3::uuid FROM generate_series(1,251)`,[a,ta.id,user(2)]);
 assert.equal((await room(2,a,'read')).sessions.length,1);ra=await room(2,a,'start',{...start,id:id(23)});assert.equal(ra.sessions.length,2);
});
await test('revocar acceso impide toda llamada y la sala/datos ajenos se conservan',async()=>{await db.query("UPDATE maxinego_internal.store_module_entitlements SET enabled=false WHERE tenant_id=$1 AND module='billar'",[a]);for(const fn of [config,room,agenda])await assert.rejects(()=>fn(2,a,'read'),deny);assert((await room(3,b,'read')).tables.length);assert((await room(1,lab,'read')).tables.length);});
console.log(n+' verificaciones de habilitación Billar correctas');await db.close();
