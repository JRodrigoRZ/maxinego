import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import handler, { allowedEndpoint } from '../src/server/panelPush';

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
