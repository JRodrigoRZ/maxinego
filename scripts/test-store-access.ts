import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StorePicker } from '../src/components/StorePicker';

test('Acceso a tiendas con vínculos simulados', async t => {
  process.env.VITE_SUPABASE_URL = 'https://members.invalid';
  process.env.VITE_SUPABASE_ANON_KEY = 'test';
  const userId = '11111111-1111-4111-8111-111111111111';
  const first = { user_id: userId, tenant_id: 'a', role: 'admin', is_active: true,
    full_name: 'Cuenta A', stores: { id: 'a', name: 'Alameda', slug: 'alameda' } };
  const second = { ...first, tenant_id: 'b', role: 'staff', full_name: 'Cuenta B',
    stores: { id: 'b', name: 'Bosque', slug: 'bosque' } };
  let rows = [first];
  let offline = false;
  let retry = false;
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    const url = new URL(input);
    assert.equal(url.host, 'members.invalid');
    assert.equal(url.pathname, '/rest/v1/store_users');
    assert.equal(url.searchParams.get('user_id'), 'eq.' + userId);
    assert.equal(url.searchParams.get('is_active'), 'eq.true');
    assert.equal(init.method, 'GET');
    const joined = url.searchParams.get('select')?.includes('stores(');
    if (offline || (joined && retry)) return Response.json({ code: '42501' }, { status: 403 });
    return Response.json(joined ? rows : rows.map(({ stores, ...link }) => link));
  });
  const { resolveUserProfile, selectStore, storeAccess } = await import('../src/lib/multiTenantService');
  const load = () => resolveUserProfile(userId, 'cuenta@example.invalid');

  await t.test('Una sola tienda abre directamente su panel', async () => {
    const user = await load();
    assert.equal(user.tenantId, 'a');
    assert.equal(user.store?.name, 'Alameda');
    assert.equal(user.storeRole, 'admin');
    assert.equal(selectStore(user, 'b'), null);
  });

  await t.test('El selector conserva los roles y descarta vínculos ajenos e inactivos', async () => {
    rows = [second, first, { ...first, role: 'superadmin', is_active: false },
      { ...first, role: 'superadmin', user_id: 'otra-cuenta' }];
    const user = await load();
    assert.equal(user.profile, 'store_admin');
    assert.equal(user.tenantId, null);
    assert.equal(user.storeRole, null);
    assert.deepEqual(user.memberships?.map(m => m.tenantId), ['a', 'b']);
    const html = renderToStaticMarkup(createElement(StorePicker, {
      memberships: user.memberships!, navigate() {}, signOut() {},
    }));
    for (const text of ['Alameda', 'Bosque', 'Administrador', 'Personal']) assert.ok(html.includes(text));
    const a = selectStore(user, 'a')!;
    const b = selectStore(a, 'b')!;
    assert.equal(a.storeRole, 'admin');
    assert.equal(b.storeRole, 'staff');
    assert.equal(b.store?.id, 'b');
    assert.equal(b.fullName, 'Cuenta B');
    assert.equal(user.store, null);
    assert.equal(selectStore(user, 'c'), null);
    rows = [first, { ...second, is_active: false }];
    assert.equal(storeAccess(await load(), 'b'), undefined);
  });

  await t.test('Sin datos de la vitrina se conservan solo los vínculos autorizados', async () => {
    retry = true;
    rows = [first, second];
    const profile = await load();
    assert.equal(profile.memberships?.length, 2);
    assert.equal(selectStore(profile, 'b')?.storeRole, 'staff');
    retry = false;
  });

  await t.test('El acceso global sigue separado del rol de tienda', async () => {
    rows = [second, { ...first, role: 'superadmin' }];
    const user = await load();
    assert.equal(user.profile, 'superadmin');
    assert.equal(user.tenantId, null);
  });

  await t.test('Sin vínculos válidos o sin confirmación remota no hay acceso administrativo', async () => {
    rows = [{ ...first, stores: second.stores }, { ...second, is_active: false }];
    assert.equal((await load()).profile, 'public_client');
    rows = [first, second];
    offline = true;
    assert.equal((await load()).profile, 'public_client');
  });
});
