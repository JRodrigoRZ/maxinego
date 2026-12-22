import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import handler, { allowedEndpoint, classifyPushFailure } from '../src/server/panelPush';

import { isTirceTrialOpen } from '../src/lib/panelTirceTrial';

const tenant = '1d4b2121-1111-4111-8111-111111111111';
const tag = '1d4b2121-1111-4111-8111-111111111112';
test('accepts supported HTTPS providers only', () => {
  assert(allowedEndpoint('https://fcm.googleapis.com/fcm/send/device-fixture'));
  assert(allowedEndpoint('https://updates.push.services.mozilla.com/wpush/v2/device-fixture'));
  assert(!allowedEndpoint('https://push.example.org/device-fixture'));
  assert(!allowedEndpoint('http://fcm.googleapis.com/fcm/send/device-fixture'));
  assert(!allowedEndpoint('https://fcm.googleapis.com:8443/device-fixture'));
});
test('unconfigured API stays inert', async () => {
  const before = process.env.PANEL_PUSH_ENABLED;
  process.env.PANEL_PUSH_ENABLED = '0';
  let status = 0;
  const response = { setHeader() {}, status(code: number) { status = code; return this; }, json() {} };
  try {
    await handler({ method: 'POST', body: { action: 'enable', tenant } }, response);
    assert.equal(status, 503);
  } finally {
    if (before === undefined) delete process.env.PANEL_PUSH_ENABLED;
    else process.env.PANEL_PUSH_ENABLED = before;
  }
});
test('worker shows only generic notification data and opens the authenticated panel on the same origin', async () => {
  const listeners: Record<string, (event: any) => void> = {};
  let shown: any;
  let target: string | undefined;
  let pending: Promise<unknown> | undefined;
  const waitUntil = (work: Promise<unknown>) => { pending = work; };
  runInNewContext(readFileSync('public/panel-push-sw.js', 'utf8'), { URL, self: {
    addEventListener(name: string, fn: (event: any) => void) { listeners[name] = fn; },
    location: { origin: 'https://mx-test.example' },
    registration: { showNotification(title: string, options: unknown) { shown = { title, options }; return Promise.resolve(); } },
    clients: { matchAll: async () => [], openWindow: async (url: string) => { target = url; } },
  } });
  listeners.push({ waitUntil, data: { json: () => ({ kind: 'order', tenant, tag, phone: 'fake-client' }) } });
  await pending;
  assert.equal(shown.title, 'Nuevo pedido');
  assert.equal(shown.options.tag, 'panel-' + tag);
  assert.equal(shown.options.renotify, false);
  assert(!JSON.stringify(shown).includes('fake-client'));
  listeners.notificationclick({ waitUntil, notification: { data: shown.options.data, close() {} } });
  await pending;
  assert.equal(target, 'https://mx-test.example/#/admin/' + tenant);
  listeners.push({ waitUntil, data: { json: () => ({ kind: 'appointment', tenant, tag }) } });
  await pending;
  assert.equal(shown.title, 'Nueva solicitud de cita');
  listeners.push({ waitUntil, data: { json: () => ({ kind: 'tirce-trial', tenant, tag }) } });
  await pending;
  assert.equal(shown.title, 'Prueba de aviso de Tirce');
  assert.match(shown.options.body, /No hay un pedido ni una cita nuevos/);
});

test('the API rejects another tenant before any database or push call', async () => {
  const config = {
    PANEL_PUSH_ENABLED: '1',
    PANEL_PUSH_PILOT_TENANT_ID: '1d4b2121-1111-4111-8111-111111111113',
    PANEL_PUSH_SUPABASE_URL: 'http://127.0.0.1:4597',
    PANEL_PUSH_SERVICE_ROLE_KEY: 'synthetic',
    PANEL_PUSH_PUBLIC_KEY: Buffer.alloc(65, 1).toString('base64url'),
    PANEL_PUSH_PRIVATE_KEY: Buffer.alloc(32, 1).toString('base64url'),
    PANEL_PUSH_CONTACT: 'mailto:lab@example.com',
    PANEL_PUSH_DISPATCH_TOKEN: 'synthetic-value-for-local-test-only',
  };
  const prior = Object.fromEntries(Object.keys(config).map(key => [key, process.env[key]]));
  Object.assign(process.env, config);
  let status = 0;
  const response = { setHeader() {}, status(code: number) { status = code; return this; }, end() {} };
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error('must not call network'); };
  try {
    for (const action of ['status', 'enable', 'disable']) {
      await handler({ method: 'POST', headers: { authorization: 'Bearer fixture' }, body: { action, tenant } }, response);
      assert.equal(status, 403);
    }
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = original;
    for (const [key,value] of Object.entries(prior)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('SuperAdmin opts in on own existing role; former global role and outsiders cannot subscribe', async () => {
  const pilot = '1d4b2121-1111-4111-8111-111111111113';
  const globalId = '1d4b2121-1111-4111-8111-111111111114';
  const globalMembership = '1d4b2121-1111-4111-8111-111111111115';
  const outsider = '1d4b2121-1111-4111-8111-111111111116';
  const config = {
    PANEL_PUSH_ENABLED: '1', PANEL_PUSH_PILOT_TENANT_ID: pilot,
    PANEL_PUSH_SUPABASE_URL: 'http://127.0.0.1:4597', PANEL_PUSH_SERVICE_ROLE_KEY: 'synthetic',
    PANEL_PUSH_PUBLIC_KEY: Buffer.alloc(65, 1).toString('base64url'),
    PANEL_PUSH_PRIVATE_KEY: Buffer.alloc(32, 1).toString('base64url'),
    PANEL_PUSH_CONTACT: 'mailto:lab@example.com', PANEL_PUSH_DISPATCH_TOKEN: 'synthetic-value-for-local-test-only',
    SUPERADMIN_AUTH_USER_ID: globalId,
  };
  const previous = Object.fromEntries(Object.keys(config).map(key => [key, process.env[key]]));
  Object.assign(process.env, config);
  const saved: any[] = [];
  const original = globalThis.fetch;
  let active = true;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.origin !== config.PANEL_PUSH_SUPABASE_URL) throw new Error('network not allowed');
    if (url.pathname.endsWith('/user')) return Response.json({ id: new Headers(init?.headers).get('authorization')?.endsWith('global') ? globalId : outsider });
    if (url.pathname.endsWith('/stores')) return Response.json([{ id: pilot }]);
    if (url.pathname.endsWith('/store_users')) {
      const isGlobalRole = url.searchParams.get('role') === 'eq.superadmin' && url.searchParams.get('user_id') === 'eq.' + globalId;
      return Response.json(active && isGlobalRole ? [{ tenant_id: globalMembership }] : []);
    }
    if (url.pathname.endsWith('/panel_push_subscriptions') && init?.method === 'POST') {
      saved.push(JSON.parse(String(init.body)));
      return new Response(null, { status: 201 });
    }
    throw new Error(url.pathname);
  };
  const responseCode = async (token: string) => {
    let status = 0;
    const response = { setHeader() {}, status(code: number) { status = code; return this; }, end() {}, json() {} };
    await handler({ method: 'POST', headers: { authorization: 'Bearer ' + token }, body: {
      action: 'enable', tenant: pilot, endpoint: 'https://fcm.googleapis.com/fcm/send/browser-fixture',
      p256dh: Buffer.alloc(65, 1).toString('base64url'), auth: Buffer.alloc(16, 1).toString('base64url'),
    } }, response);
    return status;
  };
  try {
    assert.equal(await responseCode('global'), 200);
    assert.equal(saved[0].tenant_id, pilot);
    assert.equal(saved[0].member_tenant_id, globalMembership);
    assert.equal(saved[0].user_id, globalId);
    assert.equal(await responseCode('outsider'), 403);
    active = false;
    assert.equal(await responseCode('global'), 403);
    assert.equal(saved.length, 1);
  } finally {
    globalThis.fetch = original;
    for (const [key,value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('the existing app credential is reused only for the explicitly matching URL', async () => {
  const config = {
    PANEL_PUSH_ENABLED: '1', PANEL_PUSH_PILOT_TENANT_ID: tenant,
    PANEL_PUSH_SUPABASE_URL: 'http://127.0.0.1:4597',
    PANEL_PUSH_PUBLIC_KEY: Buffer.alloc(65, 1).toString('base64url'),
    PANEL_PUSH_PRIVATE_KEY: Buffer.alloc(32, 1).toString('base64url'),
    PANEL_PUSH_CONTACT: 'mailto:lab@example.com',
    PANEL_PUSH_DISPATCH_TOKEN: 'synthetic-value-for-local-test-only',
    SUPABASE_SERVICE_ROLE_KEY: 'fixture-key', VITE_SUPABASE_URL: 'http://127.0.0.1:4598/',
  };
  const previous = Object.fromEntries([...Object.keys(config), 'PANEL_PUSH_SERVICE_ROLE_KEY'].map(k => [k, process.env[k]]));
  Object.assign(process.env, config);
  delete process.env.PANEL_PUSH_SERVICE_ROLE_KEY;
  let status = 0;
  const response = { setHeader() {}, status(code: number) { status = code; return this; }, end() {}, json() {} };
  try {
    await handler({ method: 'POST', headers: {}, body: { action: 'status', tenant } }, response);
    assert.equal(status, 503);
    process.env.VITE_SUPABASE_URL = 'http://127.0.0.1:4597/';
    await handler({ method: 'POST', headers: {}, body: { action: 'status', tenant } }, response);
    assert.equal(status, 401);
  } finally {
    for (const [k,v] of Object.entries(previous)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});


test('diagnostics distinguish provider rejection, expiry and retry without exposing responses', () => {
  assert.deepEqual(classifyPushFailure({ statusCode: 403, body: 'private provider message' }), { outcome: 'rejected', status: 403 });
  assert.deepEqual(classifyPushFailure({ statusCode: 410 }), { outcome: 'expired', status: 410 });
  assert.deepEqual(classifyPushFailure({ statusCode: 429 }), { outcome: 'deferred', status: 429 });
  assert.deepEqual(classifyPushFailure({ statusCode: 503 }), { outcome: 'deferred', status: 503 });
  assert.deepEqual(classifyPushFailure(new Error('network timeout')), { outcome: 'deferred', status: null });
  assert.deepEqual(classifyPushFailure({ statusCode: 'unexpected' }), { outcome: 'deferred', status: null });
});


test('Tirce diagnostic window is strictly bounded and defaults to off', () => {
  const start = 1797890000000;
  assert(isTirceTrialOpen(start + ':' + (start + 600_000), start + 1));
  assert(!isTirceTrialOpen(start + ':' + (start + 600_000), start + 600_000));
  assert(!isTirceTrialOpen(start + ':' + (start + 721_000), start + 1));
  assert(!isTirceTrialOpen(start + ':' + (start + 600_000), start - 1));
  assert(!isTirceTrialOpen(undefined, start));
});

test('Tirce pilot does not grant notification access to ordinary merchant users or to another tenant', async () => {
  const pilot = '1d4b2121-1111-4111-8111-111111111113';
  const tirce = '1d4b2121-1111-4111-8111-111111111114';
  const unrelated = '1d4b2121-1111-4111-8111-111111111115';
  const globalId = '1d4b2121-1111-4111-8111-111111111116';
  const merchant = '1d4b2121-1111-4111-8111-111111111117';
  const config = {
    PANEL_PUSH_ENABLED: '1', PANEL_PUSH_PILOT_TENANT_ID: pilot, PANEL_PUSH_TIRCE_PILOT_TENANT_ID: tirce,
    PANEL_PUSH_SUPABASE_URL: 'http://127.0.0.1:4597', PANEL_PUSH_SERVICE_ROLE_KEY: 'synthetic',
    PANEL_PUSH_PUBLIC_KEY: Buffer.alloc(65, 1).toString('base64url'),
    PANEL_PUSH_PRIVATE_KEY: Buffer.alloc(32, 1).toString('base64url'),
    PANEL_PUSH_CONTACT: 'mailto:lab@example.com', PANEL_PUSH_DISPATCH_TOKEN: 'synthetic-value-for-local-test-only',
    SUPERADMIN_AUTH_USER_ID: globalId,
  };
  const prior = Object.fromEntries(Object.keys(config).map(k=>[k,process.env[k]]));
  Object.assign(process.env, config);
  const fetchOriginal=globalThis.fetch;
  let activeGlobal = true, storesReads = 0, subscriptionWrites = 0;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.origin !== config.PANEL_PUSH_SUPABASE_URL) throw new Error('No external network for test');
    if (url.pathname.endsWith('/user')) return Response.json({id:new Headers(init?.headers).get('authorization')?.endsWith('global') ? globalId : merchant});
    if (url.pathname.endsWith('/stores')) { storesReads++; return Response.json([{id: url.searchParams.get('id')?.slice(3)}]); }
    if (url.pathname.endsWith('/store_users')) return Response.json(activeGlobal?[{tenant_id: unrelated}]:[]);
    if (url.pathname.endsWith('/panel_push_subscriptions') && init?.method === 'POST') {
      const body = JSON.parse(String(init.body)); subscriptionWrites++;
      assert.equal(body.user_id, globalId);
      assert.equal(body.tenant_id, tirce);
      return new Response(null,{status:201});
    }
    throw new Error(url.pathname);
  };
  async function call(token:string, tenant:string){
    let status=0;
    await handler({method:'POST',headers:{authorization:'Bearer '+token},
      body:{action:'enable',tenant,endpoint:'https://fcm.googleapis.com/fcm/send/fixture',
        p256dh:Buffer.alloc(65,1).toString('base64url'),auth:Buffer.alloc(16,1).toString('base64url')}},
      {setHeader(){},status(code:number){status=code;return this;},json(){},end(){}});
    return status;
  }
  try {
    assert.equal(await call('global',unrelated),403);
    assert.equal(storesReads,0);
    assert.equal(await call('merchant',tirce),403);
    assert.equal(await call('global',tirce),200);
    activeGlobal=false;
    assert.equal(await call('global',tirce),403);
    assert.equal(subscriptionWrites,1);
  } finally {
    globalThis.fetch=fetchOriginal;
    for (const [key,value] of Object.entries(prior)){
      if(value===undefined) delete process.env[key];
      else process.env[key]=value;
    }
  }
});
