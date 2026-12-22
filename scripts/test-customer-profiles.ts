import test from 'node:test';
import assert from 'node:assert/strict';
import {CUSTOMER_DIRECTORY_PILOT_ID as lab,buildCustomerDirectory,matchesCustomer,type CustomerOperation} from '../src/lib/customerDirectory';
import {attachCustomerProfiles,fidelizaPreparation,profileKeyHash,validateManualContact,validateTags,type CustomerProfile} from '../src/lib/customerProfiles';
const buyer='20000000-0000-4000-8000-000000000001';
const other='10000000-0000-4000-8000-000000000002';
const created_at='2026-12-22T10:00:00Z';
const input={name:'Cliente Ficticio',phone:'70000001',email:'',tags:['VIP'] as const};
const contact=validateManualContact({...input,tags:[...input.tags]});
const profile=async(overrides:Partial<CustomerProfile>={}):Promise<CustomerProfile>=>({id:crypto.randomUUID(),tenant_id:lab,key_hash:await profileKeyHash(lab,contact.key),manual:true,name:contact.name,phone:contact.phone,email:contact.email,tags:contact.tags,created_at,revision:crypto.randomUUID(),...overrides});
const order=(overrides:Partial<CustomerOperation>={}):CustomerOperation=>({id:crypto.randomUUID(),tenant_id:lab,customer_id:null,customer_name:contact.name,customer_phone:contact.phone,customer_email:null,created_at,kind:'order',status:'completado',total:35,reference:null,...overrides} as CustomerOperation);

test('registro manual normaliza contacto y no inventa ventas, citas o actividad',async()=>{
 const [c]=await attachCustomerProfiles(lab,[],[await profile()]);
 assert.equal(c.identity,'manual');assert.equal(c.phone,'59170000001');assert.equal(c.operations.length,0);assert.equal(c.orderAmount,0);assert.equal(c.lastDay,'');assert.equal(c.inactive,false);assert.deepEqual(c.profile?.tags,['VIP']);
 assert.equal(c.activity.daysSinceLastRequest,null);assert.equal(c.activity.recentCompletedOrders,0);assert.equal(c.activity.upcomingConfirmedAppointments,0);
 assert.equal(matchesCustomer(c,'no_operations',''),true);assert.equal(matchesCustomer(c,'inactive',''),false);assert.equal(matchesCustomer(c,'upcoming',''),false);
});
test('coincidencia declarada exacta une ficha, sin fusionar otra cuenta ni teléfono compartido',async()=>{
 const entries=buildCustomerDirectory(lab,[order(),order({customer_id:buyer}),order({customer_name:'Otra persona'}),order({customer_email:'other@example.invalid'})]);
 const result=await attachCustomerProfiles(lab,entries,[await profile()]);
 assert.equal(result.length,4);assert.equal(result.filter(c=>c.profile).length,1);assert.equal(result.find(c=>c.profile)?.orderAmount,35);assert.equal(result.find(c=>c.profile)?.identity,'declared');
});
test('hash separado por comercio, mismo contacto normalizado, correo distinto genera otra clave',async()=>{
 const copy=validateManualContact({name:'  CLIENTE   FICTICIO ',phone:'+591 70000001',email:'',tags:[]});
 assert.equal(copy.key,contact.key);assert.notEqual(await profileKeyHash(lab,copy.key),await profileKeyHash(other,copy.key));
 assert.notEqual(validateManualContact({name:contact.name,phone:contact.phone,email:'x@example.invalid',tags:[]}).key,contact.key);
});
test('rechaza teléfono, correo y etiquetas inválidas o duplicadas',()=>{
 assert.throws(()=>validateManualContact({name:'Demo',phone:'123',email:'',tags:[]}));
 assert.throws(()=>validateManualContact({name:'Demo',phone:'70000001',email:'x@@example.invalid',tags:[]}));
 assert.throws(()=>validateTags(['VIP','VIP']));assert.throws(()=>validateTags(['Clínico'] as any));
});
test('perfiles de otro comercio, duplicados y hash manual falsificado no se muestran',async()=>{
 const p=await profile();
 await assert.rejects(()=>attachCustomerProfiles(other,[],[p]));
 await assert.rejects(()=>attachCustomerProfiles(lab,[],[p,p]));
 await assert.rejects(()=>attachCustomerProfiles(lab,[],[{...p,key_hash:'0'.repeat(64)}]));
});
test('etiqueta sin historial no inventa cliente ni historial, y con historial conserva datos originales',async()=>{
 const p=await profile({manual:false,name:null,phone:null,email:null});
 assert.equal((await attachCustomerProfiles(lab,[],[p])).length,0);
 const [c]=await attachCustomerProfiles(lab,buildCustomerDirectory(lab,[order()]),[p]);
 assert.equal(c.operations.length,1);assert.equal(c.orderAmount,35);assert.equal(c.profile?.tags[0],'VIP');
});

test('servicio de fichas bloquea otras tiendas antes de cualquier acceso, verifica duplicado y revisión',async()=>{
 process.env.VITE_SUPABASE_URL='http://127.0.0.1:54321';process.env.VITE_SUPABASE_ANON_KEY='dummy-fixture-only';
 const {registerManualCustomer,saveCustomerTags,fetchCustomerDirectoryWithProfiles}=await import('../src/lib/customerProfilesService');
 let profiles:CustomerProfile[]=[];let writes=0;let reads=0;let role='admin';
 const fake:any={auth:{getUser:async()=>({data:{user:{id:buyer}},error:null})},from:(table:string)=>{
  reads++;let mutation:any=null,filters:Record<string,unknown>={};let mode='';
  const run=async()=>{
   if(table==='store_users')return {data:[{tenant_id:lab,user_id:buyer,role,is_active:true}],error:null};
   if(table==='orders'||table==='appointments')return {data:[],count:0,error:null};
   assert.equal(table,'merchant_customer_profiles');
   if(mode==='insert'){writes++;if(profiles.some(p=>p.key_hash===mutation.key_hash))return {data:null,error:{code:'23505'}};
    const p=await profile(mutation);profiles.push(p);return {data:p,error:null};}
   if(mode==='update'){writes++;const p=profiles.find(p=>p.id===filters.id&&p.revision===filters.revision&&p.tenant_id===filters.tenant_id);if(!p)return {data:null,error:null};Object.assign(p,mutation,{revision:crypto.randomUUID()});return {data:p,error:null};}
   assert.equal(filters.tenant_id,lab);return {data:structuredClone(profiles),count:profiles.length,error:null};
  };
  const q:any={select:()=>q,eq:(k:string,v:unknown)=>{filters[k]=v;return q},order:()=>q,range:()=>q,abortSignal:()=>q,
   insert:(v:any)=>{mode='insert';mutation=v;return q},update:(v:any)=>{mode='update';mutation=v;return q},single:()=>run(),maybeSingle:()=>run(),then:(resolve:any,reject:any)=>run().then(resolve,reject)};
  return q;
 }};
 const data={...input,tags:[...input.tags]};
 await assert.rejects(()=>registerManualCustomer(other,buyer,data,undefined,fake));assert.equal(reads,0);
 await registerManualCustomer(lab,buyer,data,undefined,fake);assert.equal(writes,1);
 await assert.rejects(()=>registerManualCustomer(lab,buyer,data,undefined,fake),/Ya existe/);assert.equal(writes,1);
 const [entry]=await fetchCustomerDirectoryWithProfiles(lab,buyer,undefined,fake);
 await saveCustomerTags(lab,buyer,entry,['Nuevo'],undefined,fake);assert.equal(writes,2);assert.deepEqual(profiles[0].tags,['Nuevo']);
 await assert.rejects(()=>saveCustomerTags(lab,buyer,entry,['VIP'],undefined,fake),/cambió/);assert.equal(writes,2);
 role='staff';await assert.rejects(()=>fetchCustomerDirectoryWithProfiles(lab,buyer,undefined,fake));assert.equal(writes,2);
});

test('Fideliza distingue ficha persistente, pendiente y contacto sin coincidencia',async()=>{
 const entries=buildCustomerDirectory(lab,[order(),order({customer_phone:null}),order({customer_id:buyer})]);
 const current=entries.find(c=>c.identity==='declared')!;
 assert.equal(fidelizaPreparation(current),'pending');
 assert.equal(fidelizaPreparation(entries.find(c=>c.identity==='account')!),'pending');
 const unmatched=entries.find(c=>c.identity==='unmatched')!;
 assert.equal(fidelizaPreparation(unmatched),'unidentified');
 const [manual]=await attachCustomerProfiles(lab,[],[await profile()]);
 assert.equal(fidelizaPreparation(manual),'prepared');
 const tagged=(await attachCustomerProfiles(lab,entries,[await profile({manual:false,name:null,phone:null,email:null,key_hash:await profileKeyHash(lab,unmatched.key)})])).find(c=>c.key===unmatched.key)!;
 assert.ok(tagged.profile);assert.equal(fidelizaPreparation(tagged),'unidentified'); // etiquetas no verifican identidad
});

test('preparar ficha base sin duplicar contacto, con UUID persistente y reintento idempotente',async()=>{
 process.env.VITE_SUPABASE_URL='http://127.0.0.1:54321';process.env.VITE_SUPABASE_ANON_KEY='dummy-fixture-only';
 const {prepareFidelizaProfile,fetchCustomerDirectoryWithProfiles,saveCustomerTags}=await import('../src/lib/customerProfilesService');
 const rows=[order(),order({customer_name:'Contacto sin número',customer_phone:null}),order({customer_id:buyer}),order({customer_name:'Otra persona',customer_email:'other@example.invalid'})];
 let profiles:CustomerProfile[]=[];let writes=0;let accesses=0;let role='admin';let race=false;
 const fake:any={auth:{getUser:async()=>({data:{user:{id:buyer}},error:null})},from:(table:string)=>{
  accesses++;let mutation:any=null,filters:Record<string,unknown>={};let mode='';
  const run=async()=>{
   if(table==='store_users')return {data:[{tenant_id:lab,user_id:buyer,role,is_active:true}],error:null};
   if(table==='orders'||table==='appointments'){assert.equal(filters.tenant_id,lab);return {data:table==='orders'?rows:[],count:table==='orders'?rows.length:0,error:null};}
   assert.equal(table,'merchant_customer_profiles');
   if(mode==='insert'){
     writes++;
     assert.equal(mutation.tenant_id,lab);
     assert.equal(mutation.manual,false);
     assert.equal(mutation.name,null);assert.equal(mutation.phone,null);assert.equal(mutation.email,null);
     const p=await profile({...mutation,tags:race?['VIP']:mutation.tags});profiles.push(p);
     if(race){race=false;return {data:null,error:{code:'23505'}};}
     return {data:structuredClone(p),error:null};
   }
   if(mode==='update'){writes++;const p=profiles.find(p=>p.id===filters.id&&p.revision===filters.revision&&p.tenant_id===filters.tenant_id);if(!p)return {data:null,error:null};Object.assign(p,mutation,{revision:crypto.randomUUID()});return {data:structuredClone(p),error:null};}
   assert.equal(filters.tenant_id,lab);return {data:structuredClone(profiles),count:profiles.length,error:null};
  };
  const q:any={select:()=>q,eq:(k:string,v:unknown)=>{filters[k]=v;return q},order:()=>q,range:()=>q,abortSignal:()=>q,
   insert:(v:any)=>{mode='insert';mutation=v;return q},update:(v:any)=>{mode='update';mutation=v;return q},single:()=>run(),maybeSingle:()=>run(),then:(resolve:any,reject:any)=>run().then(resolve,reject)};
  return q;
 }};
 const [declared]=buildCustomerDirectory(lab,[rows[0]]);
 await assert.rejects(()=>prepareFidelizaProfile(other,buyer,declared,undefined,fake),/todavía no/);assert.equal(accesses,0);
 const initial=await fetchCustomerDirectoryWithProfiles(lab,buyer,undefined,fake);
 const unmatched=initial.find(c=>c.identity==='unmatched')!;
 await assert.rejects(()=>prepareFidelizaProfile(lab,buyer,unmatched,undefined,fake),/identificable/);
 await assert.rejects(()=>prepareFidelizaProfile(lab,buyer,{key:'otro-comercio'},undefined,fake),/identificable/);assert.equal(writes,0);
 role='staff';await assert.rejects(()=>prepareFidelizaProfile(lab,buyer,declared,undefined,fake),/acceso/);assert.equal(writes,0);role='admin';
 const controller=new AbortController();controller.abort();await assert.rejects(()=>prepareFidelizaProfile(lab,buyer,declared,controller.signal,fake));assert.equal(writes,0);
 await prepareFidelizaProfile(lab,buyer,declared,undefined,fake);
 assert.equal(writes,1);assert.equal(profiles.length,1);assert.deepEqual(profiles[0].tags,[]);
 const persisted=profiles[0].id;
 let current=(await fetchCustomerDirectoryWithProfiles(lab,buyer,undefined,fake)).find(c=>c.key===declared.key)!;
 assert.equal(fidelizaPreparation(current),'prepared');assert.equal(current.profile?.id,persisted);assert.equal(current.completedOrders,1);
 await prepareFidelizaProfile(lab,buyer,declared,undefined,fake);assert.equal(writes,1);
 await saveCustomerTags(lab,buyer,current,['Nuevo'],undefined,fake);assert.equal(writes,2);
 await prepareFidelizaProfile(lab,buyer,declared,undefined,fake);assert.equal(writes,2);assert.deepEqual(profiles[0].tags,['Nuevo']);assert.equal(profiles[0].id,persisted);
 const account=initial.find(c=>c.identity==='account')!;race=true;
 await prepareFidelizaProfile(lab,buyer,account,undefined,fake);
 assert.equal(writes,3);assert.equal(profiles.length,2);assert.deepEqual(profiles[1].tags,['VIP']);
 await prepareFidelizaProfile(lab,buyer,account,undefined,fake);assert.equal(writes,3);
 // Separación estricta: el tercero, aunque comparte teléfono, sigue pendiente.
 current=(await fetchCustomerDirectoryWithProfiles(lab,buyer,undefined,fake)).find(c=>c.name==='Otra persona')!;
 assert.equal(fidelizaPreparation(current),'pending');assert.equal(current.profile,undefined);
});
