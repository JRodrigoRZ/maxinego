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
for(const f of ['20261223031512_referral_invitation_pilot','20261223033402_referral_leads_pilot','20261223035104_referral_credits_pilot']){
 const sql=readFileSync(new URL('../supabase/migrations/'+f+'.sql',import.meta.url),'utf8');await db.exec('BEGIN;'+sql+'COMMIT;');
}
const query=(role,id,sql)=>db.transaction(async tx=>{await tx.exec(`SET LOCAL ROLE ${role}; SELECT set_config('request.jwt.claim.sub','${id}',true);`);return(await tx.query(sql)).rows});
const rpc=(i,a,p={},tenant=lab,role='authenticated')=>query(role,i?user(i):'',`SELECT public.referral_credit_pilot('${tenant}','${a}','${JSON.stringify(p).replaceAll("'","''")}'::jsonb) AS data`).then(rows=>rows[0].data);
const lead=(i,a,p={})=>query('authenticated',user(i),`SELECT public.referral_lead_pilot('${lab}','${a}','${JSON.stringify(p)}'::jsonb) AS data`).then(rows=>rows[0].data);
const unauthorized=e=>e.code==='42501';let n=0;
const check=async(name,fn)=>{await fn();console.log('OK',name);n++};
await check('sin créditos ni alta aun sin invitación',async()=>{assert.deepEqual(await rpc(1,'read'),{can_review:false,valid_count:0,unused_count:0,next_group:[],credits:[]});assert.equal((await rpc(5,'read')).can_review,true);await assert.rejects(()=>rpc(5,'issue',{sources:[],confirmed:true}))});
await check('roles excluidos, incluidos privilegios de servicio y otra tienda',async()=>{for(const [i,role] of [[0,'anon'],[1,'service_role'],[2,'authenticated'],[3,'authenticated'],[4,'authenticated'],[6,'authenticated'],[0,'authenticated']])for(const a of ['read','issue','apply'])await assert.rejects(()=>rpc(i,a,{},lab,role),unauthorized);await assert.rejects(()=>rpc(5,'read',{},other),unauthorized)});
await check('no acceso directo a las tablas privadas',async()=>{for(const role of ['anon','authenticated','service_role'])for(const table of ['referral_credits_pilot','referral_credit_sources_pilot'])for(const op of ['SELECT * FROM','DELETE FROM'])await assert.rejects(()=>query(role,user(1),op+' maxinego_internal.'+table),unauthorized)});
const code=(await query('authenticated',user(1),`SELECT public.referral_invitation_pilot('${lab}','issue') AS data`))[0].data.invitation.code;
async function register(i){const fixture_key='LAB-REF-'+String(i).padStart(2,'0');const result=await lead(1,'register',{code,fixture_key,plan:'basic',confirmed:true});return result.leads.find(l=>l.fixture_key===fixture_key)}
async function validate(i){const r=await register(i);await lead(5,'validate',{fixture_key:r.fixture_key,revision:r.revision,paid_simulated:true,activated_simulated:true,confirmed:true})}
await check('solo validadas, no pendientes ni rechazadas',async()=>{await validate(1);await validate(2);const r=await register(3);await lead(5,'reject',{fixture_key:r.fixture_key,revision:r.revision,reason:'no_pago',confirmed:true});await register(4);const s=await rpc(1,'read');assert.equal(s.valid_count,2);assert.equal(s.unused_count,2);assert.equal(s.credits.length,0);await assert.rejects(()=>rpc(5,'issue',{confirmed:true,sources:[...s.next_group,'LAB-REF-03']}))});
let group1,credit;
await check('tercera alta válida desbloquea exactamente un grupo',async()=>{const r=(await lead(1,'read')).leads.find(l=>l.fixture_key==='LAB-REF-04');await lead(5,'validate',{fixture_key:r.fixture_key,revision:r.revision,paid_simulated:true,activated_simulated:true,confirmed:true});const s=await rpc(1,'read');group1=s.next_group;assert.deepEqual(group1,['LAB-REF-01','LAB-REF-02','LAB-REF-04']);assert.equal(s.credits.length,0)});
await check('solo SuperAdmin puede emitir/aplicar y se exige confirmación',async()=>{await assert.rejects(()=>rpc(1,'issue',{confirmed:true,sources:group1}),unauthorized);await assert.rejects(()=>rpc(1,'apply',{confirmed:true,credit_id:other}),unauthorized);await assert.rejects(()=>rpc(5,'issue',{confirmed:false,sources:group1}));await assert.rejects(()=>rpc(5,'issue',{confirmed:true,sources:[...group1].reverse()}));await assert.rejects(()=>rpc(5,'issue',{confirmed:true,sources:[group1[0],group1[0],group1[1]]}))});
await check('emisión crea un mes y consume tres fuentes únicas, sin campos privados',async()=>{const s=await rpc(5,'issue',{confirmed:true,sources:group1});credit=s.credits[0];assert.equal(s.credits.length,1);assert.equal(credit.months,1);assert.deepEqual(credit.sources,group1);assert.equal(credit.applied_at,null);assert(!('created_by' in credit));assert.equal(s.unused_count,0);assert.equal((await db.query('SELECT count(*) AS n FROM maxinego_internal.referral_credit_sources_pilot')).rows[0].n,3)});
await check('reintento idéntico no duplica ni prepara un grupo siguiente',async()=>{assert.deepEqual((await rpc(5,'issue',{confirmed:true,sources:group1})).credits[0],credit);assert.equal((await rpc(5,'read')).credits.length,1)});
await check('aplicación exacta única y actor/fecha conservados',async()=>{await assert.rejects(()=>rpc(5,'apply',{confirmed:false,credit_id:credit.id}));await assert.rejects(()=>rpc(5,'apply',{confirmed:true,credit_id:other}));const a=(await rpc(5,'apply',{confirmed:true,credit_id:credit.id})).credits[0];assert(a.applied_at);assert.deepEqual((await rpc(5,'apply',{confirmed:true,credit_id:credit.id})).credits[0],a);assert.equal((await db.query('SELECT applied_by FROM maxinego_internal.referral_credits_pilot')).rows[0].applied_by,user(5))});
await check('segundo grupo usa únicamente nuevas altas, sin reuso tras canje',async()=>{for(let i=5;i<=7;i++)await validate(i);const s=await rpc(1,'read');assert.equal(s.unused_count,3);assert.deepEqual(s.next_group,['LAB-REF-05','LAB-REF-06','LAB-REF-07']);assert.equal((await rpc(5,'issue',{confirmed:true,sources:group1})).credits.length,1);const v=await rpc(5,'issue',{confirmed:true,sources:s.next_group});assert.equal(v.credits.length,2);assert.equal(new Set(v.credits.flatMap(c=>c.sources)).size,6);assert.equal(v.unused_count,0)});
await check('invitación y solicitudes permanecen intactas, RLS activo',async()=>{assert.equal((await query('authenticated',user(1),`SELECT public.referral_invitation_pilot('${lab}','read') AS data`))[0].data.invitation.code,code);assert.equal((await lead(1,'read')).leads.length,7);assert.equal((await lead(1,'read')).leads.filter(l=>l.status==='validated').length,6);for(const table of ['referral_credits_pilot','referral_credit_sources_pilot'])assert.equal((await db.query("SELECT relrowsecurity FROM pg_class WHERE oid='maxinego_internal."+table+"'::regclass")).rows[0].relrowsecurity,true)});
await check('baja elimina todos los datos del piloto',async()=>{await db.exec(`DELETE FROM stores WHERE id='${lab}'`);for(const table of ['referral_invitations','referral_leads_pilot','referral_credits_pilot','referral_credit_sources_pilot'])assert.equal((await db.query('SELECT count(*) AS n FROM maxinego_internal.'+table)).rows[0].n,0)});
console.log(n+' verificaciones SQL aisladas de Referidos 3C correctas');await db.close();
