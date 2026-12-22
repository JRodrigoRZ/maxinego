import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/health';

function request(method: string, query: Record<string,string> = {}) {
  let status = 0, ended = false;
  let payload: any;
  const headers: Record<string,string> = {};
  const res = {
    setHeader(k: string,v: string) { headers[k.toLowerCase()] = v; },
    status(code: number) { status=code; return this; },
    json(body: any) { payload=body; },
    end() { ended=true; },
  };
  return handler({method, query} as any,res as any).then(()=>({status,payload,headers,ended}));
}
const fixture = 'https://fixture.invalid';
const key = 'test-publishable-key';
test('health liveness provides no diagnostics or DB requests; HEAD and OPTIONS are empty', async t => {
  let calls = 0;
  t.mock.method(globalThis,'fetch',async ()=>{calls++; throw Error('unexpected request')});
  const result = await request('GET');
  assert.equal(result.status,200);
  assert.equal(result.payload.status,'ok');
  assert.equal(result.payload.check,'liveness');
  assert.deepEqual(Object.keys(result.payload).sort(),['check','status','timestamp']);
  assert.equal(result.headers['cache-control'],'no-store');
  assert.equal(result.headers['x-robots-tag'],'noindex');
  const head=await request('HEAD'); assert.equal(head.status,200); assert(head.ended); assert.equal(head.payload,undefined);
  const options=await request('OPTIONS'); assert.equal(options.status,204); assert(options.ended);
  const post=await request('POST'); assert.equal(post.status,405);
  assert.equal(calls,0);
});
test('explicit database check reads only one public ID with a bounded timeout, hides backend details', async t=>{
  const keys=['VITE_SUPABASE_URL','SUPABASE_URL','VITE_SUPABASE_ANON_KEY','SUPABASE_ANON_KEY'];
  const prior=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
  t.after(()=>{for(const [k,v] of Object.entries(prior)){if(v===undefined) delete process.env[k];else process.env[k]=v;}});
  for(const k of keys)delete process.env[k];
  let calls=0;
  let mode='ok';
  t.mock.method(globalThis,'fetch',async (input: URL,init:RequestInit)=>{
    calls++;
    assert.equal(input.origin,fixture);
    assert.equal(input.pathname,'/rest/v1/stores');
    assert.equal(input.searchParams.get('select'),'id');
    assert.equal(input.searchParams.get('limit'),'1');
    assert.equal((init.headers as Record<string,string>).apikey,key);
    assert.equal(init.redirect,'error');
    assert(init.signal instanceof AbortSignal);
    if(mode==='failure')return new Response('unavailable',{status:503});
    if(mode==='object')return Response.json({bad:true});
    if(mode==='invalid')return new Response('invalid',{status:200});
    if(mode==='timeout')throw new DOMException('timed out','TimeoutError');
    return Response.json([{id:'private-id'}]);
  });
  const missing=await request('GET',{check:'database'});assert.equal(missing.status,503);assert.equal(calls,0);
  process.env.VITE_SUPABASE_URL=fixture;process.env.VITE_SUPABASE_ANON_KEY=key;
  const good=await request('GET',{check:'database'});assert.equal(good.status,200);assert.equal(good.payload.check,'database-api');
  assert.doesNotMatch(JSON.stringify(good.payload),/fixture|private-id|test-publishable-key/);
  for(const bad of ['failure','object','invalid','timeout']){
    mode=bad; const failure=await request('GET',{check:'database'});assert.equal(failure.status,503);assert.equal(failure.payload.status,'unavailable');assert.deepEqual(Object.keys(failure.payload).sort(),['check','status','timestamp']);
  }
  mode='ok';const head=await request('HEAD',{check:'database'});assert.equal(head.status,200);assert(head.ended);
  assert.equal(calls,6);
});
test('existing panel push rewrite delegates without invoking health readiness',async t=>{
  const before=process.env.PANEL_PUSH_ENABLED;process.env.PANEL_PUSH_ENABLED='0';
  t.after(()=>{if(before===undefined)delete process.env.PANEL_PUSH_ENABLED;else process.env.PANEL_PUSH_ENABLED=before});
  t.mock.method(globalThis,'fetch',async()=>{throw Error('unexpected DB fetch')});
  const r=await request('POST',{route:'panel-push'});
  assert.equal(r.status,503);
  assert.notEqual(r.payload?.check,'database-api');
});
