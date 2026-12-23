import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {randomBytes,createCipheriv,createDecipheriv,createHash} from 'node:crypto';
const {PGlite}=await import(process.env.PGLITE_MODULE||'@electric-sql/pglite');
const db = new PGlite();
const schema = await readFile(new URL('../supabase/migrations/20261223123729_salud_1b_centralbo_pilot.sql',import.meta.url),'utf8');
const uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const centre="87ca8cfb-2597-4cd3-9bd2-b75530c2ca12",other=uuid(2),alba=uuid(11),bruno=uuid(12),recep=uuid(13),superadmin=uuid(14),outsider=uuid(15),guest=uuid(16),inactive=uuid(17);
const clara=uuid(18),diego=uuid(19);
const users=[alba,bruno,recep,superadmin,outsider,guest,inactive,clara,diego];
const session=u=>uuid(1000+Number(u.slice(-12)));
let checks=0;
function check(x,label){assert.ok(x,label);checks++;console.log('PASS '+label)}
const exec=(s)=>db.exec(s);
const query=(s,p=[])=>db.query(s,p);
await exec(`
create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;
create schema auth;
create table auth.users(id uuid primary key,is_anonymous boolean not null default false,banned_until timestamptz);
create table auth.sessions(id uuid primary key,user_id uuid references auth.users,not_after timestamptz);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
grant usage on schema auth to authenticated,anon,service_role;
grant execute on function auth.uid(),auth.jwt() to authenticated,anon,service_role;
`);
try {await exec(schema);assert.fail('must fail without commercial schema')}catch(e){check(e.message.includes('CentralBo Salud 1A'),'refuses unrecognized database'); await exec('rollback')}
await exec("create table public.stores(id uuid primary key,status text,store_type text); create table public.appointments(id uuid primary key,tenant_id uuid references public.stores); create schema maxinego_internal; create table maxinego_internal.salud_appointments_pilot(tenant_id uuid references public.stores,id uuid,specialty text,status text,identity_verified boolean,patient_no integer generated always as identity,date date default current_date,primary key(tenant_id,id));");
await query('insert into public.stores values($1,$2,$3),($4,$5,$6)',[centre,'activo','servicios',other,'activo','servicios']);
try {await exec(schema);assert.fail('must fail if lab active')}catch(e){check(e.message.includes('Inactive Salud'),'refuses active laboratory'); await exec('rollback')}
await query("update public.stores set status='inactivo' where id=$1",[centre]);
await exec(schema);
const panelMigration=await readFile(new URL('../supabase/migrations/20261223124741_salud_1b_panel_specialties.sql',import.meta.url),'utf8');
await exec(panelMigration);
for(const u of users){
 await query('insert into auth.users(id,is_anonymous) values($1,$2)',[u,u===guest]);
 await query('insert into auth.sessions(id,user_id) values($1,$2)',[session(u),u]);
}
await query('insert into salud_private.centres values($1,$2)',[centre,'Consultas ficticias']);
for(const [c,u,r,a,spec] of [[centre,alba,'professional',true,'nut'],[centre,bruno,'professional',true,'den'],[centre,recep,'reception',true,null],[centre,guest,'professional',true,'nut'],[centre,inactive,'professional',false,'nut'],[centre,clara,'professional',true,'med'],[centre,diego,'professional',true,'est']]){
 await query('insert into salud_private.members values($1,$2,$3,$4,$5)',[c,u,r,a,spec]);
}
for(const [c,i,o,code] of [[centre,uuid(21),alba,'SAL-DEMO-001'],[centre,uuid(22),bruno,'SAL-DEMO-002'],[centre,uuid(23),alba,'SAL-DEMO-003']]){
 await query('insert into maxinego_internal.salud_appointments_pilot(tenant_id,id,specialty,status,identity_verified) values($1,$2,$3,$4,$5)',[c,i,o===bruno?'den':'nut','attended',true]);
 await query('insert into salud_private.attended_intake values($1,$2,$3,$4)',[c,i,o,code]);
 await query('insert into salud_private.patients(centre_id,id,intake_id,code,owner_id,verified_at,consent_at,consent_version) values($1,$2,$3,$4,$5,$6,$6,$7)',[c,uuid(Number(i.slice(-12))+100),i,code,o,i===uuid(23)?null:new Date(),'SALUD-DEMO-1']);
}
await query('insert into maxinego_internal.salud_appointments_pilot(tenant_id,id,specialty,status,identity_verified) values($1,$2,$3,$4,$5)',[centre,uuid(25),'nut','attended',true]);
await query('insert into salud_private.attended_intake values($1,$2,$3,$4)',[centre,uuid(25),alba,'SAL-DEMO-004']);
async function as(u,opts={}){
 await exec('reset role');
 await query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",[u??'',JSON.stringify({sub:u,aal:opts.aal??'aal2',session_id:opts.session??session(u??uuid(0)),user_metadata:{role:'professional'},is_anonymous:false})]);
 await exec('set role '+(opts.role??'authenticated'));
}
async function call(u,op,p=null,input={},c=centre,opts={}){
 await as(u,opts);
 let r=await query('select public.salud_1b_pilot($1,$2,$3,$4) as r',[c,p,op,JSON.stringify(input)]);
 return r.rows[0].r;
}
const yes=async(u,op,p,input,c,label,opts)=>{let r=await call(u,op,p,input,c,opts);check(r.ok,label??op);return r.data};
const no=async(u,op,p,input,c,label,opts)=>{let r=await call(u,op,p,input,c,opts);check(!r.ok,label??op)};
const A=uuid(121),B=uuid(122),C=uuid(123),D=uuid(124);
const body={reason:'Consulta de ejemplo',background:'Antecedente simulado',assessment:'Valoración de ejemplo',plan:'Plan simulado',specialty:'nut',detail:'Antropometría simulada'};
const q1=uuid(201),q2=uuid(202),q3=uuid(203),add=uuid(211),add2=uuid(212),r1=uuid(301),r2=uuid(302);
let x=await yes(alba,'list',null,{},centre,'assigned professional directory');
check(x.length===2&&!x.some(t=>t.id===B),'other clinician patient hidden');
x=await yes(recep,'list',null,{},centre,'reception administrative list');check(x.length===3&&x.every(t=>t.consent_at===null),'reception does not see private consultation consent');
await no(superadmin,'list',null,{},centre,'commercial SuperAdmin denied');
await no(outsider,'open',A,{},centre,'cross-tenant denied');
await no(alba,'open',D,{},other,'second tenant denied');
await no(inactive,'list',null,{},centre,'inactive member denied');
await no(guest,'list',null,{},centre,'anonymous auth account denied despite membership');
await no(alba,'list',null,{},centre,'MFA required',{aal:'aal1'});
let pre=await yes(alba,'profile',null,{},centre,'AAL1 can discover own assigned role only',{aal:'aal1'});check(pre.role==='professional'&&pre.specialty==='nut'&&pre.aal==='aal1','profile cannot expose clinical data');
await no(superadmin,'profile',null,{},centre,'commercial SuperAdmin cannot discover clinical role',{aal:'aal1'});
await no(alba,'profile',null,{},centre,'invalid AAL denied',{aal:'unknown'});
await no(alba,'list',null,{},centre,'session must belong to actor',{session:session(bruno)});
await no(alba,'open',B,{},centre,'unassigned patient denied');
await yes(bruno,'create_draft',B,{id:uuid(299),body:{...body,specialty:'den',detail:'Odontograma de ejemplo'}},centre,'den professional can use own dentistry demo template');
await yes(bruno,'close',B,{id:uuid(299),revision:1},centre,'dentistry template closes normally');
await no(recep,'open',A,{},centre,'reception cannot open private consultation record');
await no(alba,'open',C,{},centre,'identity and consent required');
await no(bruno,'record_consent',C,{version:'SALUD-DEMO-1',accepted:true},centre,'other clinician cannot record consent');
await yes(recep,'verify_identity',C,{evidence:'presential_demo'},centre,'reception verifies identity');
await no(alba,'open',C,{},centre,'identity is not consent');
await yes(alba,'record_consent',C,{version:'SALUD-DEMO-1',accepted:true},centre,'assigned clinician records consent');
await yes(alba,'open',C,{},centre,'verified and consented fictional patient opens');
await exec('reset role'); await query("update public.stores set status='activo' where id=$1",[centre]);
await no(alba,'open',C,{},centre,'pilot inaccessible if laboratory activated');
await exec('reset role'); await query("update public.stores set status='inactivo' where id=$1",[centre]);
await no(recep,'register',uuid(999),{},centre,'missing intake denied');
await exec('reset role');
await query('insert into maxinego_internal.salud_appointments_pilot(tenant_id,id,specialty,status,identity_verified) values($1,$2,$3,$4,$5)',[centre,uuid(26),'nut','pending',false]);
await query('insert into salud_private.attended_intake values($1,$2,$3,$4)',[centre,uuid(26),alba,'SAL-DEMO-005']);
await query('insert into maxinego_internal.salud_appointments_pilot(tenant_id,id,specialty,status,identity_verified) values($1,$2,$3,$4,$5)',[centre,uuid(27),'den','attended',true]);
await query('insert into salud_private.attended_intake values($1,$2,$3,$4)',[centre,uuid(27),alba,'SAL-DEMO-006']);
await query('insert into maxinego_internal.salud_appointments_pilot(tenant_id,id,specialty,status,identity_verified) values($1,$2,$3,$4,$5)',[centre,uuid(28),'med','attended',true]);
await query('insert into salud_private.attended_intake values($1,$2,$3,$4)',[centre,uuid(28),alba,'SAL-DEMO-007']);
await no(recep,'register',uuid(26),{},centre,'uncompleted intake denied');
await no(recep,'register',uuid(27),{},centre,'intake assigned wrong specialty denied');
await no(recep,'register',uuid(28),{},centre,'misassigned medicine intake denied');
await exec('reset role');
await query('insert into maxinego_internal.salud_appointments_pilot(tenant_id,id,specialty,status,identity_verified) values($1,$2,$3,$4,$5),($1,$6,$7,$4,$5)',[centre,uuid(29),'med','attended',true,uuid(30),'est']);
let incoming=await yes(recep,'intakes',null,{},centre,'reception sees eligible attended appointments');check(incoming.some(a=>a.id===uuid(29))&&incoming.some(a=>a.id===uuid(30))&&!incoming.some(a=>a.id===uuid(28)),'all four specialties eligible');
await no(alba,'intakes',null,{},centre,'professional cannot see intake queue');
let recipientList=await yes(alba,'directory',null,{},centre,'professional recipient directory');check(recipientList.some(a=>a.id===clara)&&recipientList.some(a=>a.id===diego)&&!recipientList.some(a=>a.id===recep||a.id===guest),'only eligible professional recipients');
for(const [id,u,spec,detail] of [[uuid(29),clara,'med','Anamnesis simulada'],[uuid(30),diego,'est','Valoración estética simulada']]){
 const reg=await yes(recep,'register',id,{},centre,'auto-bind '+spec+' attended appointment');
 await yes(recep,'verify_identity',reg.id,{evidence:'presential_demo'},centre,'verify '+spec);
 await yes(u,'record_consent',reg.id,{version:'SALUD-DEMO-1',accepted:true},centre,'consent '+spec);
 const did=crypto.randomUUID();await yes(u,'create_draft',reg.id,{id:did,body:{...body,specialty:spec,detail}},centre,'draft '+spec);
 await yes(u,'close',reg.id,{id:did,revision:1},centre,'close '+spec);
 await no(alba,'open',reg.id,{},centre,'nutrition cannot access '+spec);
}
x=await yes(recep,'register',uuid(25),{},centre,'register from attended intake');
let y=await yes(recep,'register',uuid(25),{},centre,'idempotent intake');
check(x.id===y.id,'intake cannot duplicate');
await no(alba,'register',uuid(25),{},centre,'clinician cannot treat intake as reception');
await no(alba,'create_draft',A,{id:q1,body:{...body,reason:'real diagnosis'}},centre,'real or nonfixture text rejected');
await no(alba,'create_draft',A,{id:q1,body:{...body,specialty:'med',detail:'Diagnóstico real'}},centre,'outside approved specialty rejected');
await no(alba,'create_draft',A,{id:q1,body:{...body,specialty:'den',detail:'Odontograma de ejemplo'}},centre,'wrong professional specialty rejected');
await no(alba,'create_draft',A,{id:q1,body:'invalid'},centre,'malformed body denied without server exception');
await no(alba,'create_draft',A,{id:'not-a-uuid',body},centre,'malformed identifiers safely denied');
await yes(alba,'create_draft',A,{id:q1,body},centre,'create draft');
await yes(alba,'create_draft',A,{id:q1,body},centre,'retry draft');
await no(alba,'close',A,{id:q1,revision:0},centre,'stale close denied');
await yes(alba,'save_draft',A,{id:q1,revision:1,body:{...body,plan:'Control simulado'}},centre,'revision locked save');
await no(alba,'save_draft',A,{id:q1,revision:1,body},centre,'stale write denied');
await yes(alba,'close',A,{id:q1,revision:2},centre,'close consultation');
await no(alba,'save_draft',A,{id:q1,revision:3,body},centre,'closed entry cannot be replaced');
await yes(alba,'addendum',A,{id:add,consultation_id:q1,body:'Aclaración ficticia'},centre,'append clarification');
await yes(alba,'create_draft',A,{id:q2,body},centre,'second draft');
await yes(alba,'create_draft',A,{id:q3,body},centre,'third consultation');
await yes(alba,'close',A,{id:q3,revision:1},centre,'close third');
const referral={id:r1,recipient_id:bruno,consent:true,consent_version:'DERIVACION-DEMO-1',duration:'24h',purpose:'Segunda opinión de ejemplo',consultations:[q1]};
await no(alba,'refer',A,{...referral,consent:false},centre,'specific referral consent required');
await no(alba,'refer',A,{...referral,recipient_id:outsider},centre,'cross-centre referral denied');
await no(alba,'refer',A,{...referral,recipient_id:recep},centre,'recipient must be professional');
await no(alba,'refer',A,{...referral,consultations:[q2]},centre,'draft cannot be referred');
await no(alba,'refer',A,{...referral,consultations:[]},centre,'selection cannot be empty');
await no(alba,'refer',A,{...referral,consultations:[q1,uuid(999)]},centre,'foreign consultation denied atomically');
await yes(alba,'refer',A,referral,centre,'selected referral granted');
x=await yes(bruno,'open',A,{},centre,'recipient can open limited grant');
check(x.access==='referral'&&x.grants[0].entries.length===1&&x.grants[0].entries[0].id===q1&&!('drafts' in x),'only selected closed consultation');
check(x.grants[0].entries[0].addenda.length===1,'existing alteration included');
await yes(alba,'addendum',A,{id:add2,consultation_id:q1,body:'Seguimiento ficticio'},centre,'later addendum recorded');
x=await yes(bruno,'open',A,{},centre,'referral re-open');
check(x.grants[0].entries[0].addenda.length===1,'later addendum not silently shared');
await no(bruno,'create_draft',A,{id:uuid(204),body},centre,'recipient cannot edit');
await no(bruno,'refer',A,{...referral,recipient_id:alba},centre,'recipient cannot re-share');
await no(bruno,'audit',A,{},centre,'recipient cannot view full audit');
await no(bruno,'request_copy',A,{evidence:'presential_demo'},centre,'recipient cannot request copy');
await yes(alba,'revoke',A,{id:r1},centre,'owner revokes referral');
await no(bruno,'open',A,{},centre,'revocation immediately blocks reads');
x=await yes(bruno,'list',null,{},centre,'recipient list after revoke');check(!x.some(t=>t.id===A),'revoked patient hidden');
await yes(alba,'refer',A,{...referral,id:r2,duration:'7d'},centre,'second grant');
await exec('reset role');
await query("update salud_private.referrals set granted_at=now()-interval '8 days',expires_at=now()-interval '1 day' where id=$1",[r2]);
await no(bruno,'open',A,{},centre,'expired grant blocked at server');
await no(recep,'request_copy',A,{},centre,'copy requires renewed identity check');
let cp=await yes(recep,'request_copy',A,{evidence:'presential_demo'},centre,'copy requested');
await no(recep,'prepare_copy',A,{id:cp.id},centre,'reception cannot prepare content');
await yes(alba,'prepare_copy',A,{id:cp.id},centre,'owner prepares immutable snapshot');
x=await yes(alba,'read_copy',A,{id:cp.id},centre,'owner reads copy');
check(x.entries.length===2&&x.entries.find(t=>t.id===q1).addenda.length===2,'copy contains closed entries only with addenda');
await no(recep,'read_copy',A,{id:cp.id},centre,'reception cannot read copy');
x=await yes(recep,'copy_status',A,{},centre,'reception sees workflow only');check(!('snapshot' in x[0]),'no copy content in reception status');
await yes(recep,'deliver_copy',A,{id:cp.id,evidence:'presential_demo'},centre,'reception records verified delivery');
await no(recep,'deliver_copy',A,{id:cp.id,evidence:'presential_demo'},centre,'delivery not duplicated');
x=await yes(alba,'audit',A,{},centre,'owner may review audit');
check(x.some(t=>!t.allowed&&t.actor_id===bruno)&&x.some(t=>t.action==='open'&&t.allowed),'audit records authenticated allowed and denied access');
check(x.every(t=>!('body' in t)&&!('input' in t)),'no clinical payloads in audit');
for(const [role,u] of [['anon',null],['service_role',alba]]){
 await as(u,{role});
 try{await query('select public.salud_1b_pilot($1,$2,$3,$4)',[centre,A,'open','{}']);assert.fail('RPC must fail')} catch(e){check(e.code==='42501',role+' cannot execute RPC')}
}
await as(alba);
for(const sql of ['select * from salud_private.patients','select * from salud_private.consultations','select * from salud_private.referrals','select * from salud_private.audit','delete from salud_private.consultations','select salud_private.closed_snapshot(null,null,null)']){
 try{await query(sql);assert.fail('must fail direct query')}catch(e){check(e.code==='42501','direct access denied: '+sql)}
}
await exec('reset role');
try{await query("update salud_private.consultations set body='{}' where id=$1",[q1]);assert.fail()}catch(e){check(e.message.includes('immutable'),'closed records immutable even on direct ordinary update')}
try{await query('delete from salud_private.addenda where id=$1',[add]);assert.fail()}catch(e){check(e.message.includes('Append-only'),'amendments append-only')}
await query('delete from auth.sessions where id=$1',[session(alba)]);
await no(alba,'open',A,{},centre,'revoked session denied without waiting for JWT expiration');
await exec('reset role');
await query('update salud_private.members set active=false where centre_id=$1 and user_id=$2',[centre,bruno]);
await no(bruno,'list',null,{},centre,'membership revoked immediately despite valid session');
await exec('reset role');
await query('update salud_private.members set active=true where centre_id=$1 and user_id=$2',[centre,bruno]);
check((await query('select count(*)::int n from public.stores')).rows[0].n===2 && (await query('select count(*)::int n from public.appointments')).rows[0].n===0,'existing commercial tables untouched');
check((await query('select count(*)::int n from maxinego_internal.salud_appointments_pilot')).rows[0].n===9,'existing Salud 1A simulated appointment rows unchanged');
const tbl=await query("select relname,relrowsecurity from pg_class where relnamespace='salud_private'::regnamespace and relkind='r'");
check(tbl.rows.every(t=>t.relrowsecurity),'all private tables have RLS');
// Restore an encrypted synthetic backup into a fresh PGlite instance. This is a
// local demonstration, not Supabase managed backups, key custody or PITR.
const fingerprint=async(database)=>{
 const rows=await database.query(`select jsonb_build_object(
 'patients',(select jsonb_agg(to_jsonb(t) order by centre_id,id) from salud_private.patients t),
 'consultations',(select jsonb_agg(to_jsonb(t) order by centre_id,patient_id,id) from salud_private.consultations t),
 'addenda',(select jsonb_agg(to_jsonb(t) order by centre_id,patient_id,id) from salud_private.addenda t),
 'referrals',(select jsonb_agg(to_jsonb(t) order by centre_id,patient_id,id) from salud_private.referrals t),
 'copies',(select jsonb_agg(to_jsonb(t) order by centre_id,patient_id,id) from salud_private.copy_requests t),
 'audit',(select jsonb_agg(to_jsonb(t) order by id) from salud_private.audit t)) as data`);
 return createHash('sha256').update(JSON.stringify(rows.rows[0].data)).digest('hex');
};
const digest=await fingerprint(db);
const raw=Buffer.from(await (await db.dumpDataDir('gzip')).arrayBuffer());
const key=randomBytes(32),iv=randomBytes(12);
const cipher=createCipheriv('aes-256-gcm',key,iv);
const encrypted=Buffer.concat([cipher.update(raw),cipher.final()]);
const tag=cipher.getAuthTag();
const decrypt=(bytes)=>{
 const d=createDecipheriv('aes-256-gcm',key,iv);d.setAuthTag(tag);
 return Buffer.concat([d.update(bytes),d.final()]);
};
const corrupted=Buffer.from(encrypted);corrupted[0]^=1;
assert.throws(()=>decrypt(corrupted));check(true,'tampered encrypted backup rejected');
const restored=new PGlite({loadDataDir:new Blob([decrypt(encrypted)])});
await restored.waitReady;
check(await fingerprint(restored)===digest,'encrypted backup restored with matching six data fingerprints');
await restored.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",[bruno,JSON.stringify({aal:'aal2',session_id:session(bruno)})]);
await restored.exec('set role authenticated');
const recovered=await restored.query('select public.salud_1b_pilot($1,$2,$3,$4) as r',[centre,A,'open','{}']);
check(!recovered.rows[0].r.ok,'expired/revoked referrals remain inaccessible after recovery');
await restored.close();await db.close();key.fill(0);raw.fill(0);
console.log('TOTAL '+checks+' checks passed');
