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
const version=readFileSync(new URL('../supabase/migrations/20261223033402_referral_leads_pilot.sql',import.meta.url),'utf8');
await db.exec('BEGIN;'+version+'COMMIT;');
const query=(role,id,sql)=>db.transaction(async tx=>{await tx.exec(`SET LOCAL ROLE ${role}; SELECT set_config('request.jwt.claim.sub','${id}',true);`);return(await tx.query(sql)).rows});
const rpc=(i,a,p={},tenant=lab,role='authenticated')=>query(role,i?user(i):'',`SELECT public.referral_lead_pilot('${tenant}','${a}','${JSON.stringify(p).replaceAll("'","''")}'::jsonb) AS data`).then(rows=>rows[0].data);
const unauthorized=e=>e.code==='42501';let n=0;
const check=async(name,fn)=>{await fn();console.log('OK',name);n++};
await check('sin filas, sin invitación, no hay datos reales',async()=>{assert.deepEqual(await rpc(1,'read'),{invitation_issued:false,can_review:false,leads:[]});assert.equal((await rpc(5,'read')).can_review,true);await assert.rejects(()=>rpc(1,'register',{fixture_key:'LAB-REF-01'}))});
await check('roles excluidos de lectura y registro',async()=>{for(const [i,role] of [[0,'anon'],[1,'service_role'],[2,'authenticated'],[3,'authenticated'],[4,'authenticated'],[6,'authenticated'],[0,'authenticated']])for(const a of ['read','register','validate','reject'])await assert.rejects(()=>rpc(i,a,{},lab,role),unauthorized);await assert.rejects(()=>rpc(5,'read',{},other),unauthorized)});
await check('sin acceso directo a la tabla',async()=>{for(const role of ['anon','authenticated','service_role'])for(const q of ['SELECT * FROM maxinego_internal.referral_leads_pilot','DELETE FROM maxinego_internal.referral_leads_pilot'])await assert.rejects(()=>query(role,user(1),q),unauthorized)});
const code=(await query('authenticated',user(1),`SELECT public.referral_invitation_pilot('${lab}','issue') AS data`))[0].data.invitation.code;
const payload={fixture_key:'LAB-REF-01',plan:'basic',code,confirmed:true};
await check('registro exige código existente, confirmación, fixture y plan admitidos',async()=>{for(const bad of [{code:'MXR-'+'0'.repeat(32)},{confirmed:false},{fixture_key:'real-store'},{fixture_key:'LAB-REF-13'},{plan:'enterprise'}])await assert.rejects(()=>rpc(1,'register',{...payload,...bad}));assert.equal((await rpc(1,'read')).leads.length,0)});
let row;
await check('solicitud registrada con estado pendiente y sin datos del actor',async()=>{const v=await rpc(1,'register',payload);row=v.leads[0];assert.equal(v.invitation_issued,true);assert.equal(row.status,'pending');assert(!('invitation_code' in row));assert(!('requested_by' in row));assert.equal(row.plan,'basic')});
await check('reintento no duplica, cambio de plan no sobreescribe',async()=>{assert.deepEqual((await rpc(1,'register',payload)).leads[0],row);await assert.rejects(()=>rpc(1,'register',{...payload,plan:'pro'}));assert.equal((await rpc(1,'read')).leads.length,1)});
const review={fixture_key:row.fixture_key,revision:row.revision,paid_simulated:true,activated_simulated:true,confirmed:true};
await check('administrador comercio no puede validar ni rechazar',async()=>{await assert.rejects(()=>rpc(1,'validate',review),unauthorized);await assert.rejects(()=>rpc(1,'reject',{...review,reason:'no_pago'}),unauthorized)});
await check('SuperAdmin exige revisión vigente, doble confirmación y pago/alta',async()=>{for(const bad of [{revision:other},{paid_simulated:false},{activated_simulated:false},{confirmed:false}])await assert.rejects(()=>rpc(5,'validate',{...review,...bad}));assert.equal((await rpc(1,'read')).leads[0].status,'pending')});
await check('validación ficticia única, sin revalidar ni emitir créditos',async()=>{const r=(await rpc(5,'validate',review)).leads[0];assert.equal(r.status,'validated');assert.notEqual(r.revision,row.revision);assert(r.reviewed_at);await assert.rejects(()=>rpc(5,'validate',{...review,revision:r.revision}));await assert.rejects(()=>rpc(5,'reject',{...review,revision:r.revision,reason:'otro'}));assert.equal((await rpc(1,'register',payload)).leads[0].status,'validated');await assert.rejects(()=>rpc(5,'redeem',{}))});
await check('solicitud rechazada conserva motivo sin generar alta',async()=>{const r=(await rpc(1,'register',{...payload,fixture_key:'LAB-REF-02',plan:'pro'})).leads.find(l=>l.fixture_key==='LAB-REF-02');const input={fixture_key:r.fixture_key,revision:r.revision,confirmed:true,reason:'no_pago'};await assert.rejects(()=>rpc(5,'reject',{...input,reason:'texto libre'}));const v=await rpc(5,'reject',input);assert.equal(v.leads.find(l=>l.fixture_key===r.fixture_key).status,'rejected');assert.equal(v.leads.find(l=>l.fixture_key===r.fixture_key).rejection_reason,'no_pago');await assert.rejects(()=>rpc(5,'validate',{...input,paid_simulated:true,activated_simulated:true}))});
await check('invitación original intacta y RLS activo',async()=>{assert.equal((await query('authenticated',user(1),`SELECT public.referral_invitation_pilot('${lab}','read') AS data`))[0].data.invitation.code,code);assert.equal((await db.query("SELECT relrowsecurity FROM pg_class WHERE oid='maxinego_internal.referral_leads_pilot'::regclass")).rows[0].relrowsecurity,true)});
await check('baja de tienda elimina invitación y solicitudes ficticias',async()=>{await db.exec(`DELETE FROM stores WHERE id='${lab}'`);assert.equal((await db.query('SELECT count(*) AS n FROM maxinego_internal.referral_leads_pilot')).rows[0].n,0);assert.equal((await db.query('SELECT count(*) AS n FROM maxinego_internal.referral_invitations')).rows[0].n,0)});
console.log(n+' verificaciones SQL aisladas de Referidos 3B correctas');await db.close();
