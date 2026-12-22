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
const migration=readFileSync(new URL('../supabase/migrations/20261222195523_merchant_customer_profiles_pilot.sql',import.meta.url),'utf8');
await db.exec('BEGIN;'+migration+'COMMIT;');
const query=(role,id,sql)=>db.transaction(async tx=>{await tx.exec(`SET LOCAL ROLE ${role}; SELECT set_config('request.jwt.claim.sub','${id}',true);`);return (await tx.query(sql)).rows;});
const tbl='public.merchant_customer_profiles';
const insert=(tenant,k,tags="ARRAY['VIP']::text[]")=>`INSERT INTO ${tbl}(tenant_id,key_hash,manual,name,phone,tags) VALUES ('${tenant}','${k.repeat(64)}',true,'Cliente ficticio','59170000001',${tags}) RETURNING *`;
let n=0;
const check=async(name,fn)=>{await fn();console.log('OK',name);n++};
let revision,id;
await check('admin Lab registra y consulta',async()=>{const [r]=await query('authenticated',user(1),insert(lab,'a'));revision=r.revision;id=r.id;assert.equal(r.tenant_id,lab);assert.deepEqual(r.tags,['VIP']);});
await check('persistencia tras nueva transacción',async()=>assert.equal((await query('authenticated',user(1),`SELECT * FROM ${tbl}`)).length,1));
await check('duplicado concurrente protegido por unique',async()=>await assert.rejects(()=>query('authenticated',user(1),insert(lab,'a')),e=>e.code==='23505'));
await check('admin de otra tienda no ve ni crea',async()=>{assert.equal((await query('authenticated',user(2),`SELECT * FROM ${tbl}`)).length,0);await assert.rejects(()=>query('authenticated',user(2),insert(lab,'b')),e=>e.code==='42501')});
await check('staff, inactivo, desconocido excluidos',async()=>{for(const i of [3,4,6]){assert.equal((await query('authenticated',user(i),`SELECT * FROM ${tbl}`)).length,0);await assert.rejects(()=>query('authenticated',user(i),insert(lab,'b')),e=>e.code==='42501')}});
await check('anon sin SELECT ni INSERT',async()=>{await assert.rejects(()=>query('anon','',`SELECT * FROM ${tbl}`),e=>e.code==='42501');await assert.rejects(()=>query('anon','',insert(lab,'b')),e=>e.code==='42501')});
await check('SuperAdmin limitado al Laboratorio',async()=>{assert.equal((await query('authenticated',user(5),`SELECT * FROM ${tbl}`)).length,1);await assert.rejects(()=>query('authenticated',user(5),insert(other,'c')),e=>['42501','23514'].includes(e.code))});
await check('edición de etiquetas y revisión automática',async()=>{const [r]=await query('authenticated',user(1),`UPDATE ${tbl} SET tags=ARRAY['Nuevo'] WHERE id='${id}' AND revision='${revision}' RETURNING *`);assert.deepEqual(r.tags,['Nuevo']);assert.notEqual(r.revision,revision);assert.equal((await query('authenticated',user(1),`UPDATE ${tbl} SET tags=ARRAY['VIP'] WHERE id='${id}' AND revision='${revision}' RETURNING *`)).length,0)});
await check('otro admin no puede modificar',async()=>assert.equal((await query('authenticated',user(2),`UPDATE ${tbl} SET tags=ARRAY['VIP'] WHERE id='${id}' RETURNING *`)).length,0));
await check('identidad, tenant y revisión inmutables desde API',async()=>{for(const set of ["name='Otro'","tenant_id='"+other+"'","revision=gen_random_uuid()","key_hash='"+'c'.repeat(64)+"'"]){await assert.rejects(()=>query('authenticated',user(1),`UPDATE ${tbl} SET ${set} WHERE id='${id}'`),e=>e.code==='42501')}});
await check('etiquetas inválidas, repetidas o nulas rechazadas',async()=>{for(const tags of ["ARRAY['Salud']","ARRAY['VIP','VIP']","ARRAY[NULL]::text[]"])await assert.rejects(()=>query('authenticated',user(1),insert(lab,'d',tags)),e=>e.code==='23514')});
await check('eliminar todas las etiquetas permitido',async()=>assert.deepEqual((await query('authenticated',user(1),`UPDATE ${tbl} SET tags='{}' WHERE id='${id}' RETURNING tags`))[0].tags,[]));
await check('sin permisos de borrado directo',async()=>await assert.rejects(()=>query('authenticated',user(1),`DELETE FROM ${tbl}`),e=>e.code==='42501'));
await check('ficha-base no manual: UUID persistente y ningún dato duplicado',async()=>{
 const sql=`INSERT INTO ${tbl}(tenant_id,key_hash,manual,name,phone,email,tags) VALUES ('${lab}','${'f'.repeat(64)}',false,NULL,NULL,NULL,'{}') RETURNING *`;
 await assert.rejects(()=>query('authenticated',user(2),sql),e=>e.code==='42501');
 const [r]=await query('authenticated',user(1),sql);
 assert.equal(r.manual,false);assert.deepEqual(r.tags,[]);assert.equal(r.name,null);assert.equal(r.phone,null);assert.equal(r.email,null);
 assert.equal((await query('authenticated',user(1),`SELECT id FROM ${tbl} WHERE id='${r.id}'`))[0].id,r.id);
 await assert.rejects(()=>query('authenticated',user(1),sql),e=>e.code==='23505');
});
await check('baja definitiva del comercio elimina fichas en cascada',async()=>{await db.exec(`DELETE FROM stores WHERE id='${lab}'`);assert.equal((await db.query(`SELECT * FROM ${tbl}`)).rows.length,0)});
console.log(`${n} pruebas de SQL aisladas correctas`);
await db.close();
