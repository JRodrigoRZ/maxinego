// Prueba aislada del SQL con PGlite (Postgres WASM). Nunca se conecta a Supabase.
// PGLITE_MODULE=/ruta/a/@electric-sql/pglite/dist/index.js node scripts/check-fideliza-visits-sql.mjs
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
const third=readFileSync(new URL('../supabase/migrations/20261222234309_fideliza_visits_pilot.sql',import.meta.url),'utf8');
await db.exec('BEGIN;'+third+'COMMIT;');
const createProfile=async(k,num)=>(await query('authenticated',user(1),`INSERT INTO public.merchant_customer_profiles(tenant_id,key_hash,manual,name,phone,tags) VALUES ('${lab}','${k.repeat(64)}',true,'Cliente ficticio','120255501${num}',ARRAY['VIP']) RETURNING id`))[0].id;
const rpc=(fn,i,action,input={},tenant=lab,role='authenticated')=>query(role,i?user(i):'',`SELECT public.${fn}('${tenant}','${action}','${JSON.stringify(input).replaceAll("'","''")}'::jsonb) AS data`).then(rows=>rows[0].data);
const enrollment=(action,input={})=>rpc('fideliza_pilot',1,action,input);
const visit=(action,input={},i=1,tenant=lab,role='authenticated')=>rpc('fideliza_visit_pilot',i,action,input,tenant,role);
const rule={goal:3,reward:'Premio ficticio',theme:'indigo',enabled:true,revision:null};
const op=n=>'30000000-0000-4000-8000-'+String(n).padStart(12,'0');
const p1=await createProfile('a','42'),p2=await createProfile('b','43');
let n=0, a,b,ca,cb,program;
const check=async(name,fn)=>{await fn();console.log('OK',name);n++};
const match=code=>e=>e.message.includes(code);
const attempt=(card,token,i,reference)=>({token,operation_id:op(i),card_revision:card.card_revision,last_id:card.last_id,reference,confirmed:true,identity_checked:true});
await check('migración aditiva sin movimientos',async()=>assert.deepEqual(await visit('read'),{enabled:false,issued_stamps:0,redeemed:0,available:0,recent:[]}));
await check('roles y comercios ajenos excluidos, incluidas llamadas directas',async()=>{
 for(const [i,role] of [[0,'anon'],[1,'service_role'],[2,'authenticated'],[3,'authenticated'],[4,'authenticated'],[6,'authenticated'],[0,'authenticated']])await assert.rejects(()=>visit('read',{},i,lab,role),e=>e.code==='42501');
 await assert.rejects(()=>visit('read',{},5,other),e=>e.code==='42501');assert.equal((await visit('read',{},5)).issued_stamps,0);
 for(const role of ['anon','authenticated','service_role']){await assert.rejects(()=>query(role,user(1),'SELECT * FROM maxinego_internal.fideliza_movements'),e=>e.code==='42501');await assert.rejects(()=>query(role,user(1),"SELECT nextval('maxinego_internal.fideliza_movements_id_seq')"),e=>e.code==='42501');}
});
await check('programa y tarjetas existentes siguen funcionando',async()=>{
 await enrollment('configure',rule);program=(await enrollment('read')).program;
 for(const p of [p1,p2]){const c=await enrollment('issue',{profile_id:p,revision:program.revision,consent:true,identity_checked:true});if(p===p1)a=c;else b=c;}
 ca=await visit('lookup',{token:a.token});cb=await visit('lookup',{token:b.token});assert.equal(ca.balance,0);assert.equal(ca.last_id,null);assert.equal(ca.profile_id,p1);assert.equal(cb.balance,0);assert(!('token' in ca));
});
await check('QR falso, UUID y referencia visibles no identifican',async()=>{for(const token of [a.id,'a'.repeat(64),'MXF1:'+a.token,undefined])await assert.rejects(()=>visit('lookup',{token}),match('FID_QR_INVALID'));});
await check('sin confirmación o titular no se acredita compra',async()=>{for(const extra of [{confirmed:false},{identity_checked:false},{reference:'REAL-1'},{reference:'LAB-'}])await assert.rejects(()=>visit('stamp',{...attempt(ca,a.token,1,'LAB-001'),...extra}));assert.equal((await visit('read')).issued_stamps,0)});
let first;
await check('primer sello, saldo exacto y replay idempotente',async()=>{first=attempt(ca,a.token,1,'lab-001');ca=await visit('stamp',first);assert.equal(ca.balance,1);assert.equal(ca.available,0);assert.equal(ca.replayed,false);const again=await visit('stamp',first);assert.equal(again.balance,1);assert.equal(again.last_id,ca.last_id);assert.equal(again.replayed,true);assert.equal((await visit('read')).issued_stamps,1)});
await check('mismo ID con otros datos o tarjeta se rechaza',async()=>{await assert.rejects(()=>visit('stamp',{...first,reference:'LAB-OTHER'}),match('FID_REQUEST_CONFLICT'));await assert.rejects(()=>visit('stamp',{...first,token:b.token}),match('FID_REQUEST_CONFLICT'))});
await check('referencia única global por comercio, incluso mayúsculas y espacios',async()=>{await assert.rejects(()=>visit('stamp',attempt(ca,a.token,2,' LAB-001 ')),match('FID_DUPLICATE_REF'));await assert.rejects(()=>visit('stamp',attempt(cb,b.token,3,'lab-001')),match('FID_DUPLICATE_REF'));});
await check('saldo/revisión obsoletos bloquean cambios simultáneos',async()=>{await assert.rejects(()=>visit('stamp',{...attempt(ca,a.token,4,'LAB-002'),last_id:null}),match('FID_STALE'));await assert.rejects(()=>visit('stamp',{...attempt(ca,a.token,5,'LAB-002'),card_revision:op(999)}),match('FID_STALE'));});
await check('sin puntos suficientes no hay canje ni saldo negativo',async()=>{await assert.rejects(()=>visit('redeem',attempt(ca,a.token,6,null)),match('FID_INSUFFICIENT'));assert.equal((await visit('lookup',{token:a.token})).balance,1);});
await check('tres sellos habilitan uno y se consumen exactamente',async()=>{ca=await visit('stamp',attempt(ca,a.token,7,'LAB-002'));ca=await visit('stamp',attempt(ca,a.token,8,'LAB-003'));assert.equal(ca.available,1);const pending=attempt(ca,a.token,9,null);ca=await visit('redeem',pending);assert.equal(ca.balance,0);assert.equal(ca.available,0);assert.equal((await visit('redeem',pending)).replayed,true);await assert.rejects(()=>visit('redeem',{...pending,operation_id:op(10)}),match('FID_STALE'));assert.equal((await visit('read')).redeemed,1);});
await check('saldo e historial individual siguen correctos tras reemisión',async()=>{ca=await visit('stamp',attempt(ca,a.token,11,'LAB-004'));const old=a.token;a=await enrollment('rotate',{id:a.id,revision:a.revision,identity_checked:true});await assert.rejects(()=>visit('lookup',{token:old}),match('FID_QR_INVALID'));ca=await visit('lookup',{token:a.token});assert.equal(ca.balance,1);assert.equal(ca.card_id,a.id);});
await check('pausa bloquea identificación y movimientos',async()=>{await enrollment('configure',{...rule,revision:program.revision,enabled:false});program=(await enrollment('read')).program;await assert.rejects(()=>visit('lookup',{token:a.token}),match('FID_PAUSED'));await assert.rejects(()=>visit('stamp',attempt(ca,a.token,12,'LAB-005')),match('FID_PAUSED'));await enrollment('configure',{...rule,revision:program.revision});});
await check('revocación invalida QR, conserva saldo histórico e impide operar',async()=>{await enrollment('revoke',{id:a.id,revision:a.revision});await assert.rejects(()=>visit('lookup',{token:a.token}),match('FID_QR_INVALID'));const s=await visit('read');assert.equal(s.issued_stamps,4);assert.equal(s.redeemed,1);assert.equal(s.recent.length,5);assert.equal(s.available,0);assert(!JSON.stringify(s).includes(a.token));});
await check('movimientos son privados e inmutables para los roles API',async()=>{await assert.rejects(()=>query('authenticated',user(1),'DELETE FROM maxinego_internal.fideliza_movements'),e=>e.code==='42501');await assert.rejects(()=>query('authenticated',user(1),'UPDATE maxinego_internal.fideliza_movements SET delta=100'),e=>e.code==='42501');});
await check('eliminación de tienda elimina completamente las filas de prueba',async()=>{await db.exec(`DELETE FROM stores WHERE id='${lab}'`);assert.equal((await db.query('SELECT count(*)::int n FROM maxinego_internal.fideliza_movements')).rows[0].n,0);});
console.log(`${n} verificaciones SQL aisladas de sellos y canjes correctas`);
await db.close();
