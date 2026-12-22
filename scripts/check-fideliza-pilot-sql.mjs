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
const second=readFileSync(new URL('../supabase/migrations/20261222225634_fideliza_enrollment_pilot.sql',import.meta.url),'utf8');
await db.exec('BEGIN;'+second+'COMMIT;');
const [profile]=(await query('authenticated',user(1),`INSERT INTO public.merchant_customer_profiles(tenant_id,key_hash,manual,name,phone,tags) VALUES ('${lab}','${'a'.repeat(64)}',true,'Cliente ficticio','12025550142',ARRAY['VIP']) RETURNING id`));
const rpc=(i,action,input={},tenant=lab,role='authenticated')=> query(role,i?user(i):'',`SELECT public.fideliza_pilot('${tenant}','${action}','${JSON.stringify(input).replaceAll("'","''")}'::jsonb) AS data`).then(rows=>rows[0].data);
const unauthorized=e=>e.code==='42501';
const rule={goal:5,reward:'Beneficio de prueba',theme:'indigo',enabled:true,revision:null};
let n=0,program,issued,rotated;
const check=async(name,fn)=>{await fn();console.log('OK',name);n++};
await check('sin datos iniciales',async()=>assert.deepEqual(await rpc(1,'read'),{program:null,cards:[]}));
await check('roles excluidos: anon, service_role, staff, inactivo, otra tienda, sin sesión',async()=>{
  for(const [i,role] of [[0,'anon'],[1,'service_role'],[2,'authenticated'],[3,'authenticated'],[4,'authenticated'],[6,'authenticated'],[0,'authenticated']])await assert.rejects(()=>rpc(i,'read',{},lab,role),unauthorized)
});
await check('SuperAdmin limitado al Lab',async()=>{assert.deepEqual(await rpc(5,'read'),{program:null,cards:[]});await assert.rejects(()=>rpc(5,'configure',rule,other),unauthorized)});
await check('sin acceso directo a tablas ni digest para ningún rol API',async()=>{for(const role of ['anon','authenticated','service_role'])for(const t of ['fideliza_programs','fideliza_cards','fideliza_card_events'])await assert.rejects(()=>query(role,user(1),`SELECT * FROM maxinego_internal.${t}`),unauthorized)});
await check('programa exige valores válidos',async()=>{for(const bad of [{goal:1},{goal:3.3},{reward:''},{theme:'custom'},{enabled:'true'}])await assert.rejects(()=>rpc(1,'configure',{...rule,...bad}));});
await check('configuración y revisión',async()=>{assert.deepEqual(await rpc(1,'configure',rule),{ok:true});program=(await rpc(1,'read')).program;assert.equal(program.reward,rule.reward);assert.equal(program.enabled,true);await assert.rejects(()=>rpc(1,'configure',rule));});
await check('no emite sin consentimiento, verificación o ficha válida',async()=>{
 for(const input of [{consent:false},{identity_checked:false},{profile_id:other},{revision:other}])await assert.rejects(()=>rpc(1,'issue',{profile_id:profile.id,revision:program.revision,consent:true,identity_checked:true,...input}));
});
await check('emite QR único, solo guarda hash y no expone datos privados',async()=>{
 issued=await rpc(1,'issue',{profile_id:profile.id,revision:program.revision,consent:true,identity_checked:true});
 assert.match(issued.token,/^[0-9a-f]{64}$/); const [row]=(await db.query(`SELECT token_hash, goal,reward,attested_by FROM maxinego_internal.fideliza_cards WHERE id='${issued.id}'`)).rows;
 assert.equal(row.goal,5);assert.equal(row.attested_by,user(1));assert.equal(row.token_hash,(await db.query('SELECT encode(sha256(convert_to($1,\'UTF8\')),\'hex\') AS hash',[issued.token])).rows[0].hash);
 const r=await rpc(1,'read');assert.equal(r.cards.length,1);assert.equal(r.cards[0].profile_id,profile.id);assert(!JSON.stringify(r).includes(issued.token));assert(!JSON.stringify(r).includes(row.token_hash));assert(!JSON.stringify(r).includes('Cliente ficticio'));assert(!('token_hash' in r.cards[0]));
});
await check('doble inscripción rechazada y código original conservado',async()=>{await assert.rejects(()=>rpc(1,'issue',{profile_id:profile.id,revision:program.revision,consent:true,identity_checked:true}));assert.equal((await rpc(1,'read')).cards.length,1);});
await check('congelar recompensa tras emisión; pausar sí',async()=>{await assert.rejects(()=>rpc(1,'configure',{...rule,revision:program.revision,goal:7}));await rpc(1,'configure',{...rule,revision:program.revision,enabled:false});program=(await rpc(1,'read')).program;assert.equal(program.enabled,false);await assert.rejects(()=>rpc(1,'rotate',{id:issued.id,revision:issued.revision,identity_checked:true}));});
await check('reemisión invalida anterior y exige titular y revisión',async()=>{
 await rpc(1,'configure',{...rule,revision:program.revision,enabled:true});program=(await rpc(1,'read')).program;
 await assert.rejects(()=>rpc(1,'rotate',{id:issued.id,revision:issued.revision,identity_checked:false}));rotated=await rpc(1,'rotate',{id:issued.id,revision:issued.revision,identity_checked:true});assert.notEqual(rotated.token,issued.token);assert.notEqual(rotated.revision,issued.revision);assert.equal(rotated.id,issued.id);await assert.rejects(()=>rpc(1,'rotate',{id:issued.id,revision:issued.revision,identity_checked:true}));
});
await check('otra tienda y no admin no pueden revocar',async()=>{await assert.rejects(()=>rpc(2,'revoke',{id:issued.id,revision:rotated.revision}),unauthorized);await assert.rejects(()=>rpc(3,'revoke',{id:issued.id,revision:rotated.revision}),unauthorized);});
await check('revocación permitida incluso pausado; elimina digest y conserva auditoría',async()=>{
 await rpc(1,'configure',{...rule,revision:program.revision,enabled:false});
 await rpc(1,'revoke',{id:issued.id,revision:rotated.revision});
 const r=await rpc(1,'read');assert(r.cards[0].revoked_at);
 assert.equal((await db.query(`SELECT token_hash FROM maxinego_internal.fideliza_cards WHERE id='${issued.id}'`)).rows[0].token_hash,null);
 assert.deepEqual((await db.query('SELECT kind FROM maxinego_internal.fideliza_card_events ORDER BY occurred_at')).rows.map(x=>x.kind),['issued','rotated','revoked']);
 await assert.rejects(()=>rpc(1,'issue',{profile_id:profile.id,revision:program.revision,consent:true,identity_checked:true}));
});
await check('sin mutación de sellos ni canjes',async()=>{await assert.rejects(()=>rpc(1,'stamp',{id:issued.id}));await assert.rejects(()=>rpc(1,'redeem',{id:issued.id}));});
await check('borrado de tienda elimina las tres tablas dependientes',async()=>{await db.exec(`DELETE FROM stores WHERE id='${lab}'`);for(const t of ['fideliza_cards','fideliza_programs','fideliza_card_events'])assert.equal((await db.query(`SELECT * FROM maxinego_internal.${t}`)).rows.length,0);});
console.log(`${n} verificaciones SQL aisladas de Fideliza correctas`);
await db.close();
