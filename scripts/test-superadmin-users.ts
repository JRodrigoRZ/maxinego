// node --import tsx --test scripts/test-superadmin-users.ts
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { matchesUser } from '../src/lib/userDirectory';
import type { SuperAdminUserRecord } from '../src/types';

test('Directorio global con Supabase simulado y acceso de solo lectura', async t => {
  const root = 'ab000000-0000-4000-8000-000000000001';
  const date = '2026-04-15T12:00:00Z';
  process.env.SUPERADMIN_AUTH_USER_ID = root;
  process.env.VITE_SUPABASE_URL = 'https://directory.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'server-test';
  process.env.VITE_SUPABASE_ANON_KEY = 'anon-test';

  function account(id: string, email = id + '@example.invalid') {
    return { id, email, created_at: date, last_sign_in_at: null, user_metadata: {
      role: 'superadmin', hidden: 'private-field', full_name: 'Nombre ' + id,
    }, app_metadata: { other: 'private-field' } };
  }

  const accounts = [account(root), account('admin', 'shared@example.invalid'),
    account('inactive'), account('public', 'shared@example.invalid'), account('team')];
  const stores = ['norte', 'sur', 'sin-admin'].map(id => ({ id, name: 'Tienda ' + id, slug: id }));
  const links = [
    { user_id: root, role: 'superadmin', tenant_id: 'norte', is_active: true },
    { user_id: 'admin', role: 'admin', tenant_id: 'norte', is_active: true },
    { user_id: 'admin', role: 'admin', tenant_id: 'sur', is_active: true },
    { user_id: 'inactive', role: 'staff', tenant_id: 'norte', is_active: false },
    { user_id: 'team', role: 'staff', tenant_id: 'sur', is_active: true },
    { user_id: 'team', role: 'admin', tenant_id: 'sin-admin', is_active: false },
  ].map((link, n) => ({ ...link, id: 'link' + n, full_name: null }));

  let caller = root;
  let authorized = true;
  let fault = '';
  let reads = 0;
  const requests: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    const url = new URL(String(input));
    assert.equal(url.host, 'directory.invalid');
    const q = url.searchParams;
    requests.push(init.method || 'GET');
    const json = (body: unknown, headers = {}, status = 200) =>
      Response.json(body, { status, headers });
    if (url.pathname === '/auth/v1/user') {
      if (caller === 'expired') return json({ message: 'expired' }, {}, 401);
      return json(account(caller));
    }
    if (url.pathname === '/rest/v1/store_users' && q.has('user_id')) {
      assert.equal(q.get('user_id'), 'eq.' + root);
      assert.equal(q.get('role'), 'eq.superadmin');
      assert.equal(q.get('is_active'), 'eq.true');
      return json(authorized ? [{ id: 'link0' }] : []);
    }
    reads++;
    if (url.pathname === '/auth/v1/admin/users') {
      const page = Number(q.get('page'));
      if (page === 2 && fault === 'auth') return json({ message: 'private-field' }, {}, 400);
      const from = page === 2 && fault === 'duplicate' ? 0 : (page - 1) * 3;
      return json({ users: accounts.slice(from, from + 3) }, {
        link: '<https://directory.invalid/?page=2>; rel="last"', 'x-total-count': String(accounts.length),
      });
    }
    assert.match(url.pathname, /^\/rest\/v1\/(stores|store_users)$/);
    const table = url.pathname.endsWith('/stores') ? stores : links;
    const offset = Number(q.get('offset'));
    if (fault === 'links' && table === links && offset > 0) return json({ message: 'private-field' }, {}, 400);
    const rows = table.slice(offset, offset + 2);
    return json(rows, { 'Content-Range': offset + '-' + (offset + rows.length - 1) + '/' + table.length });
  });

  const { default: handler } = await import('../api/commercial/metrics');
  const { AccountRow } = await import('../src/components/superadmin/SuperAdminUsers');
  async function request(detail = true, token = 'session') {
    const headers: Record<string, string> = {};
    const response = {
      code: 0, body: null as any,
      setHeader(key: string, value: string) { headers[key] = value; },
      status(code: number) { this.code = code; return this; },
      json(body: unknown) { this.body = body; },
    };
    await handler({
      method: 'GET', query: { view: 'users', detail: detail ? '1' : undefined },
      headers: token ? { authorization: 'Bearer ' + token } : {},
    }, response);
    assert.equal(headers['Cache-Control'], 'private, no-store');
    assert.equal(headers['Access-Control-Allow-Origin'], undefined);
    assert.doesNotMatch(JSON.stringify(response.body), /private-field|server-test|user_metadata|app_metadata/);
    return response;
  }

  await t.test('sin sesión, sesión vencida, otro usuario y rol inactivo no leen el directorio', async () => {
    assert.equal((await request(true, '')).code, 401);
    caller = 'expired';
    assert.equal((await request()).code, 401);
    caller = 'admin';
    assert.equal((await request()).code, 403);
    caller = root;
    authorized = false;
    assert.equal((await request()).code, 403);
    assert.equal(reads, 0);
    authorized = true;
  });

  await t.test('el resumen y el detalle cuentan personas por ID y distinguen comercios y perfiles', async () => {
    const summary = await request(false);
    assert.equal(summary.code, 200);
    assert.deepEqual(summary.body, { success: true, summary: {
      all: 5, withActiveRole: 3, superadmin: 1, admin: 1, staff: 1, public_client: 2,
      unlinked: 1, inactiveOnly: 1, storesWithAdmin: 2, storesWithoutAdmin: 1,
    } });
    const detail = await request();
    assert.equal(detail.code, 200);
    assert.deepEqual(detail.body.summary, summary.body.summary);
    const users: SuperAdminUserRecord[] = detail.body.users;
    assert.equal(users.filter(u => matchesUser(u, 'all', 'shared@')).length, 2);
    assert.equal(users.filter(u => matchesUser(u, 'public_client', '')).length, 2);
    assert.equal(users.filter(u => matchesUser(u, 'admin', 'sur')).length, 1);
    assert.equal(users.filter(u => matchesUser(u, 'superadmin', 'norte')).length, 1);
    assert.equal(users.filter(u => matchesUser(u, 'staff', 'norte')).length, 0);
    const byId = (id: string) => users.find(u => u.id === id)!;
    assert.equal(byId('admin').memberships.length, 2);
    assert.equal(byId('public').memberships.length, 0);
    assert.equal(matchesUser(byId('inactive'), 'inactiveOnly', ''), true);
    const html = (id: string) => renderToStaticMarkup(createElement(AccountRow, { user: byId(id), current: id === root }));
    assert.match(html('admin'), /Tienda norte.*Tienda sur/);
    assert.match(html(root), /Superadministración global/);
    assert.match(html('inactive'), /Cliente público.*Vínculo inactivo/);
    assert.match(html('public'), /Sin vínculos/);
    assert.match(html('team'), /Vínculo activo.*Vínculo inactivo/);
  });

  await t.test('una lectura incompleta o repetida no publica ceros ni resultados parciales', async () => {
    for (fault of ['links', 'auth', 'duplicate']) {
      const result = await request();
      assert.equal(result.code, 503);
      assert.equal(result.body.summary, undefined);
      assert.equal(result.body.users, undefined);
    }
    fault = '';
    assert.equal((await request()).code, 200);
  });
  assert.deepEqual([...new Set(requests)], ['GET']);
});
