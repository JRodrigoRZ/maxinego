// node --import tsx --test scripts/test-subscription-renewal.ts
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RenewalDate } from '../src/components/superadmin/RenewalDate';
import { SubscriptionPayments } from '../src/components/superadmin/SubscriptionPayments';
import type { PaymentHistoryRecord } from '../src/types';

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
      const input = JSON.parse(String(init.body));
      assert.equal(input.paymentHistory, undefined);
      return Response.json({ success: true, store: {
        ...store, status: input.status, plan_id: input.planId,
      }, credentials: { storeId: store.id } });
    }
    const url = new URL(String(input));
    assert.equal(url.host, 'renewals.invalid');
    if (method === 'POST' && url.pathname.endsWith('/rpc/store_analytics')) return Response.json({});
    if (method !== 'GET') writes.push(method + ' ' + url.pathname);
    if (url.pathname.endsWith('/stores')) {
      if (offline) return Response.json({ code: '42501' }, { status: 403 });
      return Response.json([store], { headers: { 'Content-Range': '0-0/1' } });
    }
    return Response.json([], { headers: { 'Content-Range': '*/0' } });
  });

  const svc = await import('../src/lib/superadminService');
  const { SubscriptionList } = await import('../src/components/superadmin/SuperAdminSubscriptions');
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
  const screen = () => renderToStaticMarkup(createElement(SubscriptionList, {
    stores: svc.getSuperAdminStores(),
    ledger: { rows: [], renewals: new Map(), loading: false, error: false, refresh: async () => {}, accept: () => {} },
  }));
  const history: PaymentHistoryRecord[] = [
    { id: 'pay-1783080000000', date: '2026-07-03', amount: 49, currency: 'Bs',
      period: 'Primer Mes', reference: 'REG-BOB-12345', status: 'completado' },
    { id: 'anterior', date: '2026-08-03', amount: 99, currency: 'Bs',
      period: 'Agosto', reference: 'Referencia anterior', status: 'procesado' },
  ];
  const renderPayments = (records: PaymentHistoryRecord[]) =>
    renderToStaticMarkup(createElement(SubscriptionPayments, { history: records }));

  await t.test('Conserva los registros locales sin presentarlos como pagos verificados', () => {
    const original = JSON.stringify(history);
    const html = renderPayments(history);
    assert.match(html, /Sin pagos verificados/);
    assert.match(html, /REG-BOB-12345/);
    assert.match(html, /Referencia anterior/);
    assert.match(html, /Bs 49/);
    assert.equal(html.match(/Sin verificar/g)?.length, 2);
    assert.doesNotMatch(html, /completado|al día/i);
    assert.equal(JSON.stringify(history), original);
  });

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
      assert.deepEqual(JSON.parse(memory.get(key)!)[0].subscription.paymentHistory, source ? history : []);
      assert.doesNotMatch(screen(), /al día/i);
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

  await t.test('Ningún plan ni estado acredita un pago al registrar una tienda', async () => {
    for (const planId of ['free', 'basic', 'pro'] as const) {
      for (const status of ['activo', 'prueba', 'inactivo', 'suspendido'] as const) {
        memory.clear();
        const before = writes.length;
        const { store: created, credentials } = await svc.createSuperAdminStore({
          name: store.name, store_type: 'general', ownerName: 'Ejemplo', ownerEmail: 'demo@example.invalid',
          ownerPhone: '00000000', planId, status,
        });
        assert.equal(created.status, status);
        assert.equal(created.subscription.planId, planId);
        assert.equal(created.subscription.status, { activo: 'activa', inactivo: 'inactiva', suspendido: 'suspendida', prueba: 'prueba' }[status]);
        assert.equal(created.subscription.renewalDate, null);
        assert.equal(credentials.storeId, store.id);
        assert.deepEqual(created.subscription.paymentHistory, []);
        assert.deepEqual(svc.getSuperAdminStoreById(store.id)?.subscription.paymentHistory, []);
        assert.doesNotMatch(memory.get(key)!, /REG-BOB-|pay-\d+|completado/);
        assert.doesNotMatch(screen(), /al día/i);
        const html = renderPayments(created.subscription.paymentHistory);
        assert.match(html, /Sin pagos verificados/);
        assert.doesNotMatch(html, /<table|completado/i);
        assert.deepEqual(writes.slice(before), ['alta simulada']);
      }
    }
  });
});
