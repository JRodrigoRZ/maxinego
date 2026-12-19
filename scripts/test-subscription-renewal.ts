// node --import tsx --test scripts/test-subscription-renewal.ts
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RenewalDate } from '../src/components/superadmin/RenewalDate';

const absent = 'Sin fecha registrada';
const key = 'maxinego_superadmin_stores_v2';
const legacyKey = 'centralbo_superadmin_stores_v2';
const store = {
  id: '11111111-1111-4111-8111-111111111111', name: 'Ejemplo', slug: 'ejemplo',
  store_type: 'general', plan_id: 'pro', status: 'activo', created_at: '2026-07-03T12:00:00Z',
};

test('La fecha de renovación es un día de calendario, nunca una estimación', () => {
  const render = (date: string | null) => renderToStaticMarkup(createElement(RenewalDate, { date }));
  for (const value of [null, '', '2026-02-29', '2026-13-01', 'texto']) {
    assert.ok(render(value).includes(absent));
  }
  assert.match(render('2028-02-29'), /29\/02\/2028/);
});

test('Renovación en superadministración sin modificar tiendas ni pagos', async t => {
  process.env.VITE_SUPABASE_URL = 'https://renewals.invalid';
  process.env.VITE_SUPABASE_ANON_KEY = 'test';
  let offline = false;
  const writes: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    const method = init?.method || 'GET';
    if (String(input) === '/api/superadmin/create-store-owner') {
      writes.push('alta simulada');
      return Response.json({ success: true, store, credentials: {} });
    }
    const url = new URL(String(input));
    assert.equal(url.host, 'renewals.invalid');
    if (method === 'POST' && url.pathname.endsWith('/rpc/store_analytics')) return Response.json({});
    if (method !== 'GET') writes.push(method + ' ' + url.pathname);
    if (url.pathname.endsWith('/stores')) {
      if (offline) return Response.json({ code: '42501' }, { status: 403 });
      return Response.json([store]);
    }
    return Response.json([]);
  });

  const svc = await import('../src/lib/superadminService');
  const { SuperAdminSubscriptions } = await import('../src/components/superadmin/SuperAdminSubscriptions');
  const memory = new Map<string, string>();
  const local = {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, value: string) => memory.set(k, value),
  };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { dispatchEvent() {} } });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: local });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'window');
    Reflect.deleteProperty(globalThis, 'localStorage');
  });
  const screen = () => renderToStaticMarkup(createElement(SuperAdminSubscriptions));
  const history = [{ id: 'anterior', date: '2026-07-03', amount: 49, reference: 'anterior' }];

  await t.test('Sesión limpia, caché actual y heredada, incluso al fallar la conexión', async () => {
    for (const [source, previous] of [[key, '2026-10-01'], [legacyKey, '2032-12-31'], ['', '']] as const) {
      memory.clear();
      if (source) {
        const data = JSON.stringify([{ ...store, subscription: {
          planId: 'pro', planName: 'Pro', status: 'activa', startDate: '2026-07-03',
          billingCycle: 'mensual', renewalDate: previous, paymentHistory: history,
        } }]);
        memory.set(source, data);
        assert.equal(svc.getSuperAdminStoreById(store.id)?.subscription.renewalDate, null);
        assert.ok(screen().includes(absent));
        assert.ok(!screen().includes(previous));
        assert.equal(memory.get(source), data);
        offline = true;
        const [cached] = await svc.fetchSuperAdminStores();
        assert.equal(cached.subscription.renewalDate, null);
        offline = false;
      }
      const [row] = await svc.fetchSuperAdminStores();
      assert.equal(row.status, store.status);
      assert.equal(row.subscription.planId, store.plan_id);
      assert.equal(row.subscription.renewalDate, null);
      assert.deepEqual(row.subscription.paymentHistory, source ? history : []);
      assert.equal(row.subscription.legacyRenewalDate, previous || undefined);
      assert.ok(screen().includes(absent));
      if (previous) assert.ok(!screen().includes(previous));
      assert.equal(svc.getSuperAdminStoreById(store.id)?.subscription.renewalDate, null);
    }
    assert.deepEqual(writes, []);
  });

  await t.test('El alta simulada tampoco programa una renovación a 30 días', async () => {
    memory.clear();
    const result = await svc.createSuperAdminStore({
      name: store.name, store_type: 'general', ownerName: 'Ejemplo', ownerEmail: 'demo@example.invalid',
      ownerPhone: '00000000', planId: 'pro', status: 'activo',
    });
    assert.equal(result.store.subscription.renewalDate, null);
    assert.equal(result.store.status, 'activo');
    assert.ok(screen().includes(absent));
    assert.deepEqual(writes, ['alta simulada']);
  });
});
