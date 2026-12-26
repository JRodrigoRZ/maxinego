import assert from 'node:assert/strict';
import test from 'node:test';
import {initialStoreDraft,storeSlug,validateStoreDraft} from '../src/lib/storeOnboarding';

test('Alta progresiva: valores iniciales, enlace y validación por etapa',()=>{
  const draft=initialStoreDraft();
  assert.equal(draft.status,'inactivo');
  assert.equal(draft.planId,'basic');
  assert.ok(validateStoreDraft(draft,0).name);
  assert.ok(validateStoreDraft(draft,0).slug);
  assert.equal(storeSlug(' Ágora & Café '),'agora-cafe');
  draft.name='Ágora & Café';draft.slug='agora-cafe';
  assert.deepEqual(validateStoreDraft(draft,0),{});
  assert.deepEqual(validateStoreDraft({...draft,store_type:'billar'},0),{});
  assert.deepEqual(validateStoreDraft({...draft,store_type:'salud'},0),{});
  assert.ok(validateStoreDraft(draft,1).ownerEmail);
  draft.ownerName='Responsable ficticio';draft.ownerEmail='responsable@example.invalid';draft.ownerPhone='+1 202-555-0171';
  assert.deepEqual(validateStoreDraft(draft,1),{});
  assert.deepEqual(validateStoreDraft(draft,2),{});
  for(const status of ['activo','prueba'] as const){
    assert.ok(validateStoreDraft({...draft,status},2).confirm);
    assert.deepEqual(validateStoreDraft({...draft,status},2,true),{});
  }
  assert.deepEqual(validateStoreDraft({...draft,store_type:'salud',status:'inactivo'},2),{});
  for (const status of ['activo','prueba'] as const) assert.ok(validateStoreDraft({...draft,store_type:'salud',status},2,true).status);
  assert.ok(validateStoreDraft({...draft,ownerPhone:'70000000'},2).ownerPhone);
  assert.ok(validateStoreDraft({...draft,ownerEmail:'mal@'},2).ownerEmail);
});

test('API de alta: inactivo por omisión, excepciones explícitas y rechazo previo a escrituras',async t=>{
  const admin='11111111-1111-4111-8111-111111111111', owner='22222222-2222-4222-8222-222222222222', store='33333333-3333-4333-8333-333333333333';
  process.env.VITE_SUPABASE_URL='https://alta-api.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY='fixture-server-key';
  process.env.SUPERADMIN_AUTH_USER_ID=admin;
  const {default:handler}=await import('../api/superadmin/create-store-owner');
  const writes:{path:string;body:any}[]=[];
  let actor=admin,collision=false;
  const date='2026-12-21T00:00:00Z';
  const base={id:store,name:'Existente',slug:'existente',status:'activo',plan_id:'basic',store_type:'general',created_at:date,updated_at:date};
  t.mock.method(globalThis,'fetch',async(input:string,init:RequestInit)=>{
    const url=new URL(String(input));assert.equal(url.host,'alta-api.invalid');
    const path=url.pathname;
    if(path==='/auth/v1/user')return Response.json({id:actor,email:'admin@example.invalid'});
    if(init.method==='POST'){
      const body=JSON.parse(String(init.body));writes.push({path,body});
      if(path==='/auth/v1/admin/users'){
        if(collision)return Response.json({code:'email_exists',message:'already registered'},{status:422});
        assert.equal(body.user_metadata.phone,'+1 202-555-0171');
        return Response.json({id:owner,email:body.email});
      }
      if(path==='/rest/v1/stores')return Response.json({...base,...body[0],id:store});
      if(path==='/rest/v1/store_users')return Response.json({id:'link',...body});
      assert.fail('unexpected write '+path);
    }
    assert.equal(init.method,'GET');assert.equal(path,'/rest/v1/stores');
    return Response.json([base]);
  });
  const draft={name:'Tienda ficticia',slug:'tienda-ficticia',store_type:'general',planId:'pro',ownerName:'Responsable ficticio',ownerEmail:'persona@example.invalid',ownerPhone:'+1 202-555-0171'};
  async function request(body:any,token='fixture'){let code=0,payload:any;const res={setHeader(){},status(c:number){code=c;return this;},json(d:any){payload=d;return this;},end(){return this;}};await handler({method:'POST',headers:token?{authorization:'Bearer '+token}:{},body},res);return {code,payload};}
  assert.equal((await request(draft,'')).code,401);
  actor=owner;assert.equal((await request(draft)).code,403);actor=admin;
  for(const patch of [{status:'inventado'},{planId:'inventado'},{store_type:'inventado'},{ownerPhone:'70000000'},{name:''},{ownerName:' '},{ownerEmail:'sin-arroba'}])assert.equal((await request({...draft,...patch})).code,400);
  assert.equal(writes.length,0);
  const result=await request(draft);
  assert.equal(result.code,200,JSON.stringify(result.payload));
  assert.equal(result.payload.store.status,'inactivo');
  assert.equal(writes[1].body[0].status,'inactivo');
  assert.equal(writes[1].body[0].plan_id,'pro');
  assert.equal(writes[2].body.role,'admin');assert.equal(writes[2].body.is_active,true);
  assert.equal(writes[2].body.tenant_id,store);
  for(const state of ['activo','prueba','inactivo']){
    writes.length=0;const r=await request({...draft,status:state});assert.equal(r.code,200);assert.equal(writes[1].body[0].status,state);
  }
  writes.length=0;
  const billiards=await request({...draft,store_type:'billar',status:'prueba'});
  assert.equal(billiards.code,200,JSON.stringify(billiards.payload));
  assert.equal(writes[1].body[0].store_type,'billar');
  assert.equal(billiards.payload.store.store_type,'billar');
  writes.length=0;
  for (const patch of [{status:'activo'},{status:'prueba'},{status:'suspendido'},{planId:'free'}]) assert.equal((await request({...draft,store_type:'salud',...patch})).code,400);
  assert.equal(writes.length,0);
  const health=await request({...draft,store_type:'salud',status:'inactivo'});
  assert.equal(health.code,200);assert.equal(health.payload.store.store_type,'salud');assert.equal(writes[1].body[0].status,'inactivo');
  writes.length=0;collision=true;assert.equal((await request(draft)).code,409);assert.deepEqual(writes.map(w=>w.path),['/auth/v1/admin/users']);
});
