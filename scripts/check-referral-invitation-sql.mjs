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
const migration=readFileSync(new URL('../supabase/migrations/20261223031512_referral_invitation_pilot.sql',import.meta.url),'utf8');
await db.exec('BEGIN;'+migration+'COMMIT;');
const query=(role,id,sql)=>db.transaction(async tx=>{await tx.exec(`SET LOCAL ROLE ${role}; SELECT set_config('request.jwt.claim.sub','${id}',true);`);return (await tx.query(sql)).rows;});
const rpc=(i,action,tenant=lab,role='authenticated')=>query(role,i?user(i):'',`SELECT public.referral_invitation_pilot('${tenant}',${action===null?'NULL':"'"+action+"'"}) AS data`).then(rows=>rows[0].data);
const unauthorized=e=>e.code==='42501';
let n=0;const check=async(name,fn)=>{await fn();console.log('OK',name);n++};
await check('sin datos iniciales ni escritura al leer',async()=>{assert.deepEqual(await rpc(1,'read'),{invitation:null});assert.deepEqual(await rpc(5,'read'),{invitation:null});assert.equal((await db.query('SELECT * FROM maxinego_internal.referral_invitations')).rows.length,0)});
await check('anon, service role, staff, inactivo, otra tienda, sin sesión bloqueados',async()=>{for(const [i,role] of [[0,'anon'],[1,'service_role'],[2,'authenticated'],[3,'authenticated'],[4,'authenticated'],[6,'authenticated'],[0,'authenticated']])for(const a of ['read','issue'])await assert.rejects(()=>rpc(i,a,lab,role),unauthorized)});
await check('SuperAdmin limitado al Laboratorio',async()=>{await assert.rejects(()=>rpc(5,'issue',other),unauthorized);await assert.rejects(()=>rpc(5,'read',other),unauthorized)});
await check('no acceso directo a tabla o mutación',async()=>{for(const role of ['anon','authenticated','service_role'])for(const sql of ['SELECT * FROM maxinego_internal.referral_invitations','DELETE FROM maxinego_internal.referral_invitations'])await assert.rejects(()=>query(role,user(1),sql),unauthorized)});
await check('operaciones no autorizadas no generan efectos',async()=>{for(const a of ['credit','redeem','revoke','submit','',null])await assert.rejects(()=>rpc(1,a),e=>e.code==='22023')});
let issued;
await check('emisión explícita del único código compartible',async()=>{issued=(await rpc(1,'issue')).invitation;assert.match(issued.code,/^MXR-[0-9a-f]{32}$/);assert.ok(Number.isFinite(Date.parse(issued.issued_at)));assert.deepEqual(Object.keys(issued).sort(),['code','issued_at']);assert.equal((await db.query('SELECT issued_by FROM maxinego_internal.referral_invitations')).rows[0].issued_by,user(1))});
await check('reintentos idempotentes y persistencia',async()=>{assert.deepEqual((await rpc(1,'issue')).invitation,issued);assert.deepEqual((await rpc(5,'issue')).invitation,issued);assert.deepEqual((await rpc(1,'read')).invitation,issued);assert.equal((await db.query('SELECT count(*) AS n FROM maxinego_internal.referral_invitations')).rows[0].n,1)});
await check('RLS activo, función pública invoker, privada definer con search_path fijo',async()=>{const [r]=(await db.query("SELECT relrowsecurity FROM pg_class WHERE oid='maxinego_internal.referral_invitations'::regclass")).rows;assert.equal(r.relrowsecurity,true);const f=(await db.query("SELECT n.nspname,p.prosecdef,p.proconfig FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE p.proname='referral_invitation_pilot' ORDER BY n.nspname")).rows;assert.deepEqual(f.map(x=>[x.nspname,x.prosecdef,x.proconfig]),[['maxinego_internal',true,['search_path=pg_catalog']],['public',false,['search_path=pg_catalog']]])});
await check('eliminar tienda elimina invitación dependiente',async()=>{await db.exec(`DELETE FROM public.stores WHERE id='${lab}'`);assert.equal((await db.query('SELECT count(*) AS n FROM maxinego_internal.referral_invitations')).rows[0].n,0)});
console.log(n+' verificaciones SQL aisladas de Referidos correctas');await db.close();
