// node --import tsx --test scripts/test-owner-contact.ts
import assert from 'node:assert/strict';
import test from 'node:test';
import { indexContacts, ownerPhoneLabel, registrationPhone } from '../src/lib/ownerContact';

test('El teléfono de ejemplo no se acepta ni se muestra como contacto', () => {
  for (const value of [undefined, {}, '', '  ', '+591 70000000', '70000000', '+591 (700) 00-000', '00000000', 'sin dato']) {
    assert.equal(registrationPhone(value), null);
  }
  assert.equal(registrationPhone('  +1 202-555-0171 '), '+1 202-555-0171');
  assert.throws(() => indexContacts([{ userId: 'u', tenantId: 't', phone: '70000000' }]));
  assert.equal(ownerPhoneLabel(null, 't', 'u', false, true), 'Teléfono no disponible');
  assert.equal(ownerPhoneLabel(new Map(), 't', null, false, true), 'Sin teléfono registrado');
  assert.equal(ownerPhoneLabel(new Map(), 't', 'u', true, true), 'Consultando teléfono…');
});

test('Alta y consulta de contactos privados con dos sesiones simuladas', async t => {
  const root = 'ab000000-0000-4000-8000-000000000001';
  const phone = '+1 202-555-0171';
  const date = '2026-12-01T12:00:00Z';
  const store = (id: string) => ({ id, name: id, slug: id, store_type: 'general', plan_id: 'pro',
    status: 'activo', created_at: date, updated_at: date });
  const stores = [store('empty'), store('example'), store('unassigned'), store('second')];
  const link = (user_id: string, tenant_id: string, role = 'admin', is_active = true) => ({
    id: user_id + '-' + tenant_id, user_id, tenant_id, role, is_active, full_name: user_id, email: user_id + '@example.invalid',
  });
  const links = [link(root, 'empty', 'superadmin'), link('blank', 'empty'), link('legacy', 'example'),
    link('staff', 'unassigned', 'staff'), link('inactive', 'unassigned', 'admin', false)];
  const account = (id: string, value?: string) => ({
    id, email: id + '@example.invalid', created_at: date,
    user_metadata: { phone: value, role: 'admin', other: 'private-field' },
  });
  const accounts = [account(root, '2025550111'), account('blank'), account('legacy', '+591 70000000'),
    account('inactive', '2025550112'), account('staff', '2025550113'), account('client', '2025550114')];
  process.env.VITE_SUPABASE_URL = 'https://owner.invalid';
  process.env.VITE_SUPABASE_ANON_KEY = 'anon-test';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'server-test';
  process.env.SUPERADMIN_AUTH_USER_ID = root;
  let caller = root;
  let active = true;
  let broken = false;
  let accountReads = 0;
  const writes: string[] = [];
  let memory = new Map<string, string>();
  const key = 'maxinego_superadmin_stores_v2';

  const { default: create } = await import('../api/superadmin/create-store-owner');
  const { default: metrics } = await import('../api/commercial/metrics');
  const svc = await import('../src/lib/superadminService');
  const { supabase } = await import('../src/lib/supabase');
  t.mock.method(supabase.auth, 'getSession', async () => ({
    data: { session: { access_token: 'fake-session', user: { id: root } } }, error: null,
  }));
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { dispatchEvent() {} } });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => memory.set(k, v),
  } });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'window');
    Reflect.deleteProperty(globalThis, 'localStorage');
  });

  async function request(body?: unknown, token = 'fake-session', view = 'owner-phones') {
    const headers: Record<string,string> = {};
    const res = {
      code: 0, body: null as any,
      setHeader(key: string, value: string) { headers[key] = value; },
      status(code: number) { this.code = code; return this; },
      json(data: unknown) { this.body = data; },
    };
    const req = { method: body ? 'POST' : 'GET', body, query: { view, detail: '1' },
      headers: token ? { authorization: 'Bearer ' + token } : {} };
    await (body ? create : metrics)(req, res);
    if (!body) {
      assert.equal(headers['Cache-Control'], 'private, no-store');
      assert.equal(headers['Access-Control-Allow-Origin'], undefined);
    }
    return res;
  }

  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    if (String(input) === '/api/superadmin/create-store-owner') {
      const response = await request(JSON.parse(String(init.body)));
      return Response.json(response.body, { status: response.code });
    }
    const url = new URL(String(input));
    assert.equal(url.host, 'owner.invalid');
    const path = url.pathname;
    const query = url.searchParams;
    if (path === '/auth/v1/user') return Response.json(account(caller));
    if (path.endsWith('/rpc/store_analytics')) return Response.json({});
    if (init.method === 'POST') {
      writes.push(path);
      const body = JSON.parse(String(init.body));
      if (path === '/auth/v1/admin/users') {
        assert.equal(body.user_metadata.phone, phone);
        const row = account('new-user', body.user_metadata.phone);
        accounts.push(row);
        return Response.json(row);
      }
      if (path === '/rest/v1/stores') {
        assert.ok(!JSON.stringify(body).includes(phone));
        const row = { ...store('new-store'), ...body[0] };
        stores.push(row);
        return Response.json(row);
      }
      assert.equal(path, '/rest/v1/store_users');
      const row = { id: 'new-link', ...body };
      links.push(row);
      return Response.json(row);
    }
    assert.equal(init.method, 'GET');
    if (path === '/auth/v1/admin/users') {
      accountReads++;
      if (broken) return Response.json({ message: 'private-field' }, { status: 400 });
      return Response.json({ users: accounts });
    }
    if (path === '/rest/v1/store_users' && query.has('user_id')) {
      return Response.json(active ? [{ id: 'global' }] : []);
    }
    const rows = path === '/rest/v1/stores' ? stores : path === '/rest/v1/store_users' ? links : [];
    return Response.json(rows, { headers: { 'Content-Range': rows.length ? '0-' + (rows.length - 1) + '/' + rows.length : '*/0' } });
  });

  await t.test('rechaza el número de ejemplo antes de crear cuentas o comercios', async () => {
    const result = await request({ ownerEmail: 'new@example.invalid', ownerPhone: '+591 70000000' });
    assert.equal(result.code, 400);
    assert.deepEqual(writes, []);
  });

  await t.test('guarda el teléfono en Supabase Auth simulado y no lo copia al comercio ni al navegador', async () => {
    const created = await svc.createSuperAdminStore({ name: 'Tienda', store_type: 'general', ownerName: 'Persona',
      ownerEmail: 'new@example.invalid', ownerPhone: phone, planId: 'pro', status: 'activo' });
    assert.equal(created.credentials.ownerPhone, phone);
    assert.equal(created.store.owner.userId, 'new-user');
    assert.ok(!memory.get(key)!.includes(phone));
    assert.deepEqual(writes, ['/auth/v1/admin/users', '/rest/v1/stores', '/rest/v1/store_users']);
  });

  await t.test('el listado solo se entrega con sesión y rol global activo', async () => {
    assert.equal((await request(undefined, '')).code, 401);
    caller = 'new-user';
    assert.equal((await request()).code, 403);
    caller = root;
    active = false;
    assert.equal((await request()).code, 403);
    active = true;
    assert.equal(accountReads, 0);
  });

  await t.test('otro navegador sin caché consulta por comercio y usuario, sin exponer otros teléfonos', async () => {
    memory = new Map();
    links.push(link('new-user', 'second'));
    const rows = await svc.fetchSuperAdminStores();
    const result = await request();
    assert.equal(result.code, 200);
    assert.deepEqual(Object.keys(result.body).sort(), ['contacts', 'success']);
    const contacts = indexContacts(result.body.contacts);
    assert.equal(contacts.size, 4);
    const label = (id: string) => ownerPhoneLabel(contacts, id, rows.find(s => s.id === id)!.owner.userId, false, true);
    assert.equal(label('new-store'), phone);
    assert.equal(label('second'), phone);
    assert.equal(label('empty'), 'Sin teléfono registrado');
    assert.equal(label('example'), 'Sin teléfono registrado');
    assert.equal(label('unassigned'), 'Sin teléfono registrado');
    assert.equal(ownerPhoneLabel(contacts, 'new-store', 'blank', false, true), 'Teléfono no disponible');
    assert.equal(ownerPhoneLabel(contacts, 'new-store', 'new-user', false, false), 'Teléfono no disponible');
    assert.doesNotMatch(JSON.stringify(result.body), /private-field|70000000|202555011|@example/);
    assert.ok(!memory.get(key)!.includes(phone));
    const users = await request(undefined, 'fake-session', 'users');
    assert.equal(users.code, 200);
    assert.ok(!JSON.stringify(users.body).includes(phone));
  });

  await t.test('una copia antigua y una lectura fallida no sustituyen el número registrado', async () => {
    const cached = JSON.parse(memory.get(key)!);
    cached[0].owner.phone = '+591 70000000';
    cached[0].owner.socials = { whatsapp: '70000000' };
    memory.set(key, JSON.stringify(cached));
    assert.doesNotMatch(JSON.stringify(svc.getSuperAdminStores()[0].owner), /70000000/);
    broken = true;
    const failed = await request();
    assert.equal(failed.code, 503);
    assert.equal(failed.body.contacts, undefined);
    assert.doesNotMatch(JSON.stringify(failed.body), /private-field/);
    assert.equal(writes.length, 3);
  });
});
