import assert from 'node:assert/strict';
import {randomBytes,createCipheriv,createDecipheriv,createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
const {PGlite}=await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const db=new PGlite();
const sql=(q,p=[])=>db.query(q,p);
const exec=q=>db.exec(q);
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const lab='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12', commercial=id(1), other=id(2), reception=id(3), specs=['nut','den','med','est'];
let n=0;
function check(x,label){assert.ok(x,label);n++;console.log('PASS '+label)}
await exec(`
create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;
create schema auth; 
create table auth.users(id uuid primary key,is_anonymous boolean not null default false,banned_until timestamptz);
create table auth.sessions(id uuid primary key,user_id uuid references auth.users,not_after timestamptz);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
grant usage on schema auth to authenticated,anon,service_role;
grant execute on function auth.uid(),auth.jwt() to authenticated,anon,service_role;
create type public.store_type as enum('servicios','gastronomia');
create table public.stores(id uuid primary key,status text,store_type public.store_type);
create table public.appointments(id uuid primary key,tenant_id uuid references public.stores);
create schema maxinego_internal;
grant usage on schema maxinego_internal to authenticated;
create function maxinego_internal.is_tenant_admin(c uuid) returns boolean language sql stable as $$select auth.uid()='${commercial}'::uuid and c='${lab}'::uuid$$;
insert into public.stores values('${lab}','inactivo','servicios'),('${other}','activo','gastronomia');
`);
for(const filename of ['20261223112746_salud_agenda_pilot.sql','20261223113949_salud_confirmacion_profesional.sql','20261223123729_salud_1b_centralbo_pilot.sql','20261223124741_salud_1b_panel_specialties.sql']){
 await exec(await readFile(new URL('../supabase/migrations/'+filename,import.meta.url),'utf8'));
}
for(const [i,user] of [commercial,reception,...specs.map((_,i)=>id(10+i))].entries()){
 await sql('insert into auth.users(id) values($1)',[user]);
 await sql('insert into auth.sessions(id,user_id) values($1,$2)',[id(100+Number(user.slice(-12))),user]);
}
await sql('insert into salud_private.centres values($1,$2)',[lab,'FICTICIO E2E']);
await exec(await readFile(new URL('../supabase/migrations/20261223134228_salud_1c_pilot_protection.sql',import.meta.url),'utf8'));
await sql("insert into salud_private.members values($1,$2,'reception',true,null)",[lab,reception]);
for(const [i,s] of specs.entries()) await sql("insert into salud_private.members values($1,$2,'professional',true,$3)",[lab,id(10+i),s]);
async function as(user,aal='aal2'){await exec('reset role');await sql("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",[user,JSON.stringify({sub:user,aal,session_id:id(100+Number(user.slice(-12)))})]);await exec('set role authenticated');}
async function agenda(action,input={}){await as(commercial);return (await sql('select public.salud_agenda_pilot($1,$2,$3) r',[lab,action,JSON.stringify(input)])).rows[0].r}
async function clinic(user,op,p=null,input={},aal='aal2'){await as(user,aal);return (await sql('select public.salud_1b_pilot($1,$2,$3,$4) r',[lab,p,op,JSON.stringify(input)])).rows[0].r;}
async function yes(user,op,p,input,label){const r=await clinic(user,op,p,input);check(r.ok,label);return r.data;}
async function no(user,op,p,input,label){const r=await clinic(user,op,p,input);check(!r.ok,label);}
let date=(await agenda('read')).today;while([0,6].includes(new Date(date+'T12:00:00Z').getUTCDay()))date=new Date(new Date(date+'T12:00:00Z').getTime()+86400000).toISOString().slice(0,10);
const patients=[];
const details=['Antropometría simulada','Odontograma de ejemplo','Anamnesis simulada','Valoración estética simulada'];
const body={reason:'Consulta de ejemplo',background:'Antecedente simulado',assessment:'Valoración de ejemplo',plan:'Plan simulado'};
for(const [i,specialty] of specs.entries()){
 const aid=id(201+i), user=id(10+i), qid=id(301+i);
 let a=(await agenda('create',{id:aid,specialty,date,start_minute:540})).appointments.find(x=>x.id===aid);
 check(a.status==='pending',specialty+' cita creada');
 await no(reception,'register',aid,{},specialty+' pendiente no genera ficha');
 for(const [target,mode,verified] of [['confirmed','professional',false],['arrived','reception',true],['attended','professional',true]]){
 a=(await agenda('transition',{id:aid,revision:a.revision,target,mode,identity_verified:verified})).appointments.find(x=>x.id===aid);
 check(a.status===target&&a.identity_verified===verified,specialty+' '+target);
 }
 const r=await yes(reception,'register',aid,{},specialty+' ficha asignada');
 const retry=await yes(reception,'register',aid,{},specialty+' reintento');
 check(r.id===retry.id,specialty+' sin duplicados');
 await yes(reception,'verify_identity',r.id,{evidence:'presential_demo'},specialty+' identidad verificada');
 await no(user,'open',r.id,{},specialty+' sin consentimiento no abre');
 await yes(user,'record_consent',r.id,{version:'SALUD-DEMO-1',accepted:true},specialty+' consentimiento');
 await yes(user,'create_draft',r.id,{id:qid,body:{...body,specialty,detail:details[i]}},specialty+' borrador');
 await yes(user,'close',r.id,{id:qid,revision:1},specialty+' expediente cerrado');
 await no(user,'save_draft',r.id,{id:qid,revision:2,body:{...body,specialty,detail:details[i]}},specialty+' cerrado no se modifica');
 await no(reception,'open',r.id,{},specialty+' recepción no accede al expediente');
 await no(id(10+(i+1)%4),'open',r.id,{},specialty+' otra especialidad no accede');
 patients.push({patient:r.id,user,qid});
}
const p=patients[0], m=patients[2], referral=id(401);
await no(commercial,'open',p.patient,{},'administrador comercial no puede abrir');
check(!(await clinic(p.user,'open',p.patient,{},'aal1')).ok,'sin doble factor no abre');
await yes(p.user,'refer',p.patient,{id:referral,recipient_id:m.user,consent:true,consent_version:'DERIVACION-DEMO-1',duration:'24h',purpose:'Segunda opinión de ejemplo',consultations:[p.qid]},'nutrición deriva a medicina');
const granted=await yes(m.user,'open',p.patient,{},'medicina abre derivación autorizada');
check(granted.access==='referral' && granted.grants[0].entries.length===1 && granted.grants[0].entries[0].id===p.qid,'solo consulta compartida');
await no(m.user,'create_draft',p.patient,{id:id(500),body:{...body,specialty:'med',detail:details[2]}},'destinatario no modifica');
await yes(p.user,'revoke',p.patient,{id:referral},'derivación revocada');
await no(m.user,'open',p.patient,{},'derivación revocada bloquea lectura');
await exec('reset role');
const counts=(await sql("select (select count(*) from public.appointments)::int real,(select count(*) from maxinego_internal.salud_appointments_pilot)::int pilot,(select count(*) from salud_private.patients)::int patients,(select count(*) from salud_private.consultations where closed_at is not null)::int closed")).rows[0];
check(counts.real===0&&counts.pilot===4&&counts.patients===4&&counts.closed===4,'4 expedientes únicos de prueba, cero citas comerciales');

console.log(JSON.stringify(counts));
await exec('reset role');
const protection=async()=>{await exec('reset role');return (await sql('select locked,reason from salud_private.pilot_protection where centre_id=$1',[lab])).rows[0]};
check((await protection()).locked===false,'existing fictitious pilot remains available');
await as(reception);
for (const q of ['select * from salud_private.pilot_protection','update salud_private.pilot_protection set locked=true','select * from salud_private.pilot_control_events','delete from salud_private.pilot_control_events']){
  try{await sql(q);assert.fail('ordinary role must be denied')}catch(e){check(e.code==='42501','denied direct access: '+q)}
}
await exec('reset role');
await sql("update salud_private.pilot_protection set locked=true,reason='security_incident' where centre_id=$1",[lab]);
check((await protection()).locked,'emergency lock persisted');
for(const user of [reception,...patients.map(p=>p.user)]){
  check(!(await clinic(user,'profile')).ok,'locked pilot denies profile');
  check(!(await clinic(user,'list')).ok,'locked pilot denies list');
}
await no(p.user,'open',p.patient,{},'locked pilot denies clinical reads');
await no(p.user,'create_draft',p.patient,{id:id(901),body:{...body,specialty:'nut',detail:details[0]}},'locked pilot denies clinical writes');
await as(p.user);
const direct=(await sql('select salud_private.run($1,$2,$3,$4) r',[lab,p.patient,'open','{}'])).rows[0].r;
check(!direct.ok,'private definer direct call also denied while locked');
await exec('reset role');
check((await sql("select count(*)::int n from salud_private.audit where action='pilot_locked' and patient_id is null and not allowed")).rows[0].n>=13,'locked denials audited without patient references');
check((await sql('select count(*)::int n from salud_private.consultations')).rows[0].n===4,'no consultation modified by locked requests');
try{await sql("update salud_private.pilot_protection set locked=false,reason='security_incident' where centre_id=$1",[lab]);assert.fail()}catch(e){check(e.code==='23514','invalid unlock reason denied')}
try{await sql('delete from salud_private.pilot_protection');assert.fail()}catch(e){check(e.message.includes('cannot be deleted'),'control row cannot be deleted')}
try{await sql('delete from salud_private.pilot_control_events');assert.fail()}catch(e){check(e.message.includes('Append-only'),'control history immutable')}

// Recovery rehearsal: only the ephemeral local synthetic database.
// Do not export or restore CentralBo in this test.
const fingerprint=async d=>{
 const rows=(await d.query(`select jsonb_build_object(
 'patients',(select jsonb_agg(to_jsonb(t) order by id) from salud_private.patients t),
 'consultations',(select jsonb_agg(to_jsonb(t) order by id) from salud_private.consultations t),
 'referrals',(select jsonb_agg(to_jsonb(t) order by id) from salud_private.referrals t),
 'control',(select jsonb_agg(to_jsonb(t) order by centre_id) from salud_private.pilot_protection t),
 'control_events',(select jsonb_agg(to_jsonb(t) order by id) from salud_private.pilot_control_events t),
 'audit',(select jsonb_agg(to_jsonb(t) order by id) from salud_private.audit t)) data`)).rows[0].data;
 return createHash('sha256').update(JSON.stringify(rows)).digest('hex')
};
const digest=await fingerprint(db);
let payload=Buffer.from(await (await db.dumpDataDir('gzip')).arrayBuffer());
const key=randomBytes(32),iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
const ciphertext=Buffer.concat([cipher.update(payload),cipher.final()]);const tag=cipher.getAuthTag();
payload.fill(0);
const decrypt=(buf)=>{const dec=createDecipheriv('aes-256-gcm',key,iv);dec.setAuthTag(tag);return Buffer.concat([dec.update(buf),dec.final()])};
const modified=Buffer.from(ciphertext);modified[0]^=1;
assert.throws(()=>decrypt(modified));check(true,'tampered backup rejected');
const plaintext=decrypt(ciphertext);const recovery=new PGlite({loadDataDir:new Blob([plaintext])});plaintext.fill(0);key.fill(0);
await recovery.waitReady;
check(await fingerprint(recovery)===digest,'clinical and emergency-control data restored exactly');
const lock=(await recovery.query('select locked,reason from salud_private.pilot_protection')).rows[0];
check(lock.locked&&lock.reason==='security_incident','restore retains emergency lock');
await recovery.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",[p.user,JSON.stringify({sub:p.user,aal:'aal2',session_id:id(100+Number(p.user.slice(-12)))})]);
await recovery.exec('set role authenticated');
check(!(await recovery.query('select public.salud_1b_pilot($1,$2,$3,$4) r',[lab,p.patient,'open','{}'])).rows[0].r.ok,'restored lock blocks clinical read');
await recovery.exec('reset role');await recovery.close();
await sql("update salud_private.pilot_protection set locked=false,reason='review_complete' where centre_id=$1",[lab]);
check(!(await protection()).locked,'reviewed unlock persisted');
const restored=await yes(p.user,'open',p.patient,{},'owner access restored after unlock');
check(restored.access==='owner','owner access correct');
await no(m.user,'open',p.patient,{},'revoked referral stays inaccessible after unlock');
await exec('reset role');
const events=(await sql('select locked,reason from salud_private.pilot_control_events order by id')).rows;
check(events.length===3&&!events[0].locked&&events[1].locked&&!events[2].locked,'three append-only control events');
check((await sql("select count(*)::int n from pg_class where relnamespace='salud_private'::regnamespace and relkind='r' and relrowsecurity")).rows[0].n===11,'eleven private tables protected');
console.log('TOTAL '+n+' end-to-end and protection checks');await db.close();

