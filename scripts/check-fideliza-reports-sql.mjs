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
await db.exec(`
CREATE TABLE public.orders(id uuid PRIMARY KEY,tenant_id uuid,customer_id uuid,customer_name text,customer_phone text,customer_email text,status text,created_at timestamptz);
CREATE TABLE public.appointments(id uuid PRIMARY KEY,tenant_id uuid,customer_id uuid,customer_name text,customer_phone text,customer_email text,status text,created_at timestamptz,date date,start_time text,duration_minutes int);
`);
const fourth=readFileSync(new URL('../supabase/migrations/20261223002617_fideliza_operations_pilot.sql',import.meta.url),'utf8');
await db.exec('BEGIN;'+fourth+'COMMIT;');
const rpc=(fn,i,action,input={},tenant=lab,role='authenticated')=>query(role,i?user(i):'',`SELECT public.${fn}('${tenant}','${action}','${JSON.stringify(input).replaceAll("'","''")}'::jsonb) AS data`).then(rows=>rows[0].data);
const enrollment=(action,input={})=>rpc('fideliza_pilot',1,action,input);
const visit=(action,input={},i=1,tenant=lab,role='authenticated')=>rpc('fideliza_visit_pilot',i,action,input,tenant,role);
const op=n=>'30000000-0000-4000-8000-'+String(n).padStart(12,'0');
const {createHash}=await import('node:crypto');
const key='declared:'+JSON.stringify(['59170000001','josé prueba','test@example.invalid']);
const hash=k=>createHash('sha256').update(lab+'\n'+k).digest('hex');
const profile=async(k)=>(await query('authenticated',user(1),`INSERT INTO merchant_customer_profiles(tenant_id,key_hash,manual,tags) VALUES ('${lab}','${hash(k)}',false,ARRAY['VIP']) RETURNING id`))[0].id;
const p1=await profile(key),p2=await profile('account:'+user(10)),p3=await profile('account:'+user(11));
await enrollment('configure',{goal:2,reward:'Premio ficticio',theme:'indigo',enabled:true,revision:null});
const program=(await enrollment('read')).program;
const issue=profile_id=>enrollment('issue',{profile_id,revision:program.revision,consent:true,identity_checked:true});
const a=await issue(p1),b=await issue(p2),c=await issue(p3);
let ca=await visit('lookup',{token:a.token}),cb=await visit('lookup',{token:b.token}),cc=await visit('lookup',{token:c.token});
const order=async(n,status,tenant=lab,account=null,name='José   Prueba')=>db.exec(`INSERT INTO orders VALUES ('${op(n)}','${tenant}',${account?"'"+account+"'":"NULL"},'${name}','+591 70000001','test@example.invalid','${status}',now()-interval '1 day')`);
const apt=async(n,status,date='current_date-2',account=null)=>db.exec(`INSERT INTO appointments VALUES ('${op(n)}','${lab}',${account?"'"+account+"'":"NULL"},'José Prueba','70000001','test@example.invalid','${status}',now()-interval '1 day',${date},'10:00',45)`);
const attempt=(card,token,i,kind,source,attend=true)=>({token,operation_id:op(i),card_revision:card.card_revision,last_id:card.last_id,source_kind:kind,source_id:op(source),attendance_confirmed:attend,confirmed:true,identity_checked:true});
const manual=(card,token,i,reference)=>({...attempt(card,token,i,'order',1),reference});
const match=code=>e=>e.message.includes(code);
let n=0;const check=async(name,fn)=>{await fn();console.log('OK',name);n++};
await order(1,'completado');await order(2,'pendiente');await order(3,'completado',other);await order(4,'completado',lab,null,'Otra personas');await order(5,'completado',lab,user(10));await order(6,'completado');await order(7,'completado',lab,user(11));
await apt(11,'confirmed');await apt(12,'confirmed','current_date+2');await apt(13,'pending');await apt(14,'rejected');await apt(15,'confirmed',"(now() AT TIME ZONE 'America/La_Paz')::date");await db.exec(`UPDATE appointments SET start_time='00:00',duration_minutes=1440 WHERE id='${op(15)}'`);
await check('acceso privado y limitado al Laboratorio',async()=>{
 await assert.rejects(()=>visit('linked_stamp',attempt(ca,a.token,100,'order',1),2),match('FID_FORBIDDEN'));
 await assert.rejects(()=>visit('linked_stamp',attempt(ca,a.token,100,'order',1),1,other),match('FID_FORBIDDEN'));
 await assert.rejects(()=>query('authenticated',user(1),`SELECT maxinego_internal.fideliza_source_eligible('${lab}','${p1}','LAB-OP-ORDER-${op(1)}',false)`),e=>e.code==='42501');
});
await check('no acredita pendientes, ajenos, otra identidad, inexistentes ni cuenta separada',async()=>{
 for(const src of [2,3,4,99,5])await assert.rejects(()=>visit('linked_stamp',attempt(ca,a.token,101,'order',src)),match('FID_SOURCE_INVALID'));
});
await check('pedido completado y contacto exacto normalizado',async()=>{
 const input=attempt(ca,a.token,102,'order',1);ca=await visit('linked_stamp',input);assert.equal(ca.balance,1);assert.equal((await visit('linked_stamp',input)).replayed,true);
 await assert.rejects(()=>visit('linked_stamp',attempt(ca,a.token,103,'order',1)),match('FID_DUPLICATE_REF'));
 await assert.rejects(()=>visit('linked_stamp',attempt(cb,b.token,103,'order',1)),match('FID_DUPLICATE_REF'));
});
await check('citas solo confirmadas y finalizadas con asistencia explícita',async()=>{
 for(const src of [12,13,14,15])await assert.rejects(()=>visit('linked_stamp',attempt(ca,a.token,104,'appointment',src)),match('FID_SOURCE_INVALID'));
 await assert.rejects(()=>visit('linked_stamp',attempt(ca,a.token,104,'appointment',11,false)),match('FID_ATTENDANCE'));
 ca=await visit('linked_stamp',attempt(ca,a.token,104,'appointment',11));assert.equal(ca.balance,2);assert.equal(ca.available,1);assert.equal(ca.stamp_mode,'linked');assert.equal(ca.credited_refs.length,2);
});
await check('cuenta autenticada separada y validada',async()=>{cb=await visit('linked_stamp',attempt(cb,b.token,105,'order',5));assert.equal(cb.balance,1);});
await check('referencia reservada y separación de simulación',async()=>{
 await assert.rejects(()=>visit('stamp',manual(cc,c.token,106,'LAB-OP-ORDER-'+op(7))),match('FID_REF_INVALID'));
 await assert.rejects(()=>visit('stamp',manual(ca,a.token,106,'LAB-001')),match('FID_MODE_CONFLICT'));
 cc=await visit('stamp',manual(cc,c.token,106,'LAB-001'));assert.equal(cc.balance,1);assert.equal(cc.stamp_mode,'manual');
 await assert.rejects(()=>visit('linked_stamp',attempt(cc,c.token,107,'order',7)),match('FID_MODE_CONFLICT'));
});
await check('anular origen bloquea canje y no lo cuenta como disponible',async()=>{
 await db.exec(`UPDATE orders SET status='cancelado' WHERE id='${op(1)}'`); ca=await visit('lookup',{token:a.token});assert.equal(ca.needs_review,true);
 assert.equal((await visit('read')).available,0);
 await assert.rejects(()=>visit('redeem',manual(ca,a.token,108,null)),match('FID_SOURCE_REVIEW'));
 await db.exec(`UPDATE orders SET status='completado' WHERE id='${op(1)}'`);ca=await visit('lookup',{token:a.token});assert.equal(ca.needs_review,false);
 ca=await visit('redeem',manual(ca,a.token,108,null));assert.equal(ca.balance,0);
});
await check('no cambia pedido, cita, ni datos de clientes; movimientos trazables',async()=>{
 const s=await visit('read');assert.equal(s.issued_stamps,4);assert.equal(s.redeemed,1);
 assert.equal(s.recent.filter(m=>m.reference?.startsWith('LAB-OP-')).length,3);
 assert.equal((await db.query('SELECT count(*)::int n FROM orders')).rows[0].n,7);
 assert.equal((await db.query('SELECT count(*)::int n FROM appointments')).rows[0].n,5);
});
const fifth=readFileSync(new URL('../supabase/migrations/20261223010223_fideliza_reports_reconciliation_pilot.sql',import.meta.url),'utf8');
await db.exec('BEGIN;'+fifth+'COMMIT;');
const report=(action='report',input={},i=1,tenant=lab,role='authenticated')=>rpc('fideliza_report_pilot',i,action,input,tenant,role);
let review,req;
await check('migración conserva movimientos/tarjetas existentes; totales completos',async()=>{
 const r=await report();assert.equal(r.active_cards,3);assert.equal(r.orders,2);assert.equal(r.services,1);assert.equal(r.simulations,1);assert.equal(r.redeemed,1);assert.equal(r.adjustments,0);assert.equal(r.pending_reviews,0);
 assert.equal((await visit('read')).issued_stamps,4);
});
await check('reporte y ajustes limitados a administradores del Laboratorio',async()=>{
 for(const [i,role] of [[0,'anon'],[1,'service_role'],[2,'authenticated'],[3,'authenticated'],[4,'authenticated'],[6,'authenticated'],[0,'authenticated']])await assert.rejects(()=>report('report',{},i,lab,role),e=>e.code==='42501');
 await assert.rejects(()=>report('report',{},5,other),e=>e.code==='42501');
 for(const role of ['anon','authenticated','service_role'])await assert.rejects(()=>query(role,user(1),'SELECT * FROM maxinego_internal.fideliza_adjustments'),e=>e.code==='42501');
});
await check('anulación posterior a canje ya entregado identifica revisión',async()=>{
 await db.exec(`UPDATE orders SET status='cancelado' WHERE id='${op(1)}'`);
 const r=await report();assert.equal(r.pending_reviews,1);assert.equal(r.redeemed,1);review=r.reviews[0];assert.equal(review.net_balance,0);
 assert.equal(review.reference,'LAB-OP-ORDER-'+op(1).toUpperCase());assert(!JSON.stringify(r).includes(a.token));
 req={confirmed:true,movement_id:review.movement_id,card_revision:review.card_revision,last_id:review.last_id,operation_id:op(111)};
});
await check('sin confirmación, revisión obsoleta u operación nuevamente válida no ajusta',async()=>{
 await assert.rejects(()=>report('reconcile',{...req,confirmed:false}),match('FID_CONFIRM'));
 await assert.rejects(()=>report('reconcile',{...req,card_revision:op(999)}),match('FID_STALE'));
 await db.exec(`UPDATE orders SET status='completado' WHERE id='${op(1)}'`);
 await assert.rejects(()=>report('reconcile',req),match('FID_SOURCE_VALID'));
 await db.exec(`UPDATE orders SET status='cancelado' WHERE id='${op(1)}'`);
});
await check('ajuste único e idempotente; no retira premio; deuda en sellos no dinero',async()=>{
 assert.equal((await report('reconcile',req)).replayed,false);
 assert.equal((await report('reconcile',req)).replayed,true);
 await assert.rejects(()=>report('reconcile',{...req,operation_id:op(112)}),match('FID_ALREADY_ADJUSTED'));
 const r=await report();assert.equal(r.pending_reviews,0);assert.equal(r.adjustments,1);assert.equal(r.compensation_due,1);assert.equal(r.redeemed,1);assert.equal(r.recent_adjustments[0].movement_id,review.movement_id);
 ca=await visit('lookup',{token:a.token});assert.equal(ca.needs_review,false);assert.equal(ca.compensation_due,1);assert.equal(ca.balance,0);assert.equal(ca.available,0);
 await assert.rejects(()=>visit('redeem',manual(ca,a.token,113,null)),match('FID_INSUFFICIENT'));
});
await check('los siguientes sellos compensan el ajuste; no duplicar sello restaurado',async()=>{
 ca=await visit('linked_stamp',attempt(ca,a.token,114,'order',6));assert.equal(ca.compensation_due,0);assert.equal(ca.balance,0);
 await db.exec(`UPDATE orders SET status='completado' WHERE id='${op(1)}'`);
 await assert.rejects(()=>visit('linked_stamp',attempt(ca,a.token,115,'order',1)),match('FID_DUPLICATE_REF'));
 await order(8,'completado');ca=await visit('linked_stamp',attempt(ca,a.token,116,'order',8));assert.equal(ca.balance,1);
});
await check('ajuste con saldo positivo descuenta exactamente uno y serializa revisión',async()=>{
 await db.exec(`UPDATE orders SET status='cancelado' WHERE id='${op(5)}'`);
 const r=await report();const bReview=r.reviews.find(x=>x.card_id===b.id);assert.equal(bReview.net_balance,1);
 const payload={confirmed:true,movement_id:bReview.movement_id,card_revision:bReview.card_revision,last_id:bReview.last_id,operation_id:op(117)};
 await assert.rejects(()=>report('reconcile',{...payload,operation_id:op(111)}),match('FID_REQUEST_CONFLICT'));
 await report('reconcile',payload);const updated=await visit('lookup',{token:b.token});assert.equal(updated.balance,0);assert.equal(updated.compensation_due,0);assert.notEqual(updated.card_revision,cb.card_revision);
 await assert.rejects(()=>visit('linked_stamp',attempt(cb,b.token,118,'order',6)),match('FID_STALE'));
});
await check('ni referencias ficticias ni identificadores inexistentes pueden ajustarse',async()=>{
 const manualId=(await visit('read')).recent.find(x=>x.reference==='LAB-001').id;
 for(const movement_id of [manualId,'999999'])await assert.rejects(()=>report('reconcile',{...req,movement_id,operation_id:op(120)}),match('FID_SOURCE_INVALID'));
});
await check('ajustes son inmutables y la baja del comercio elimina en cascada',async()=>{
 await assert.rejects(()=>query('authenticated',user(1),'DELETE FROM maxinego_internal.fideliza_adjustments'),e=>e.code==='42501');
 const summary=await report();assert.equal(summary.adjustments,2);assert.equal(summary.pending_reviews,0);assert.equal(summary.redeemed,1);
 await db.exec(`DELETE FROM stores WHERE id='${lab}'`);assert.equal((await db.query('SELECT count(*)::int n FROM maxinego_internal.fideliza_adjustments')).rows[0].n,0);
});
console.log(n+' verificaciones SQL aisladas 2C+2D, 9 nuevas de reportes correctas');await db.close();
