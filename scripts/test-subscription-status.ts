// node --import tsx --test scripts/test-subscription-status.ts
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { countPaymentTerms, paymentTerm } from '../src/lib/subscriptionStatus';
import { bookingClock } from '../src/lib/bookingTime';
import type { StoreStatus, SuperAdminStoreRecord } from '../src/types';
import type { SubscriptionPayment } from '../src/lib/subscriptionPayments';

process.env.VITE_SUPABASE_URL = 'https://status.invalid';
process.env.VITE_SUPABASE_ANON_KEY = 'test';
const id = '11111111-1111-4111-8111-111111111111';
const key = 'maxinego_superadmin_stores_v2';
const store = {
  id, name: 'Ejemplo', slug: 'ejemplo', store_type: 'general', plan_id: 'pro',
  created_at: '2026-01-01T00:00:00Z', status: 'activo' as StoreStatus,
};
const verified: SubscriptionPayment = {
  id: 'p1', tenant_id: id, plan_id: 'pro', cycle: 'mensual', paid_on: '2026-02-10',
  amount: 99, reference: 'REF-1', reported_at: '2026-02-10T14:00:00Z',
  reviewed_at: '2026-02-11T01:00:00Z', period_started_on: null, renewal_on: '2026-03-10', status: 'verified', rejection_reason: null,
};

test('La vigencia cambia tras el día de renovación en Bolivia', () => {
  const day = (utc: string) => bookingClock(Date.parse(utc)).today;
  assert.equal(paymentTerm('2026-03-10', day('2026-03-11T03:59:59Z')), 'vigente');
  assert.equal(paymentTerm('2026-03-10', day('2026-03-11T04:00:00Z')), 'vencido');
  assert.equal(paymentTerm(undefined, '2026-03-11'), 'sin_pago');
  assert.throws(() => paymentTerm('2026-02-30', '2026-03-11'));
});

test('Dos dispositivos, estados y pagos independientes', async t => {
  const svc = await import('../src/lib/superadminService');
  const { supabase } = await import('../src/lib/supabase');
  const { SubscriptionList } = await import('../src/components/superadmin/SuperAdminSubscriptions');
  const { renewalByStore, listVerifiedRenewals, listPayments } = await import('../src/lib/subscriptionPayments');
  let memory = new Map<string, string>();
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { dispatchEvent() {} } });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => memory.set(k, v),
  } });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'window');
    Reflect.deleteProperty(globalThis, 'localStorage');
  });
  const mockPayments = [
    { ...verified, id: 'p0', reviewed_at: '2026-02-10T20:00:00Z', renewal_on: '2027-01-01' },
    verified, { ...verified, id: 'p2', tenant_id: 'otro', renewal_on: '2028-01-01' },
  ];
  let failedPage = false;
  let updates = 0;
  t.mock.method(supabase.auth, 'getSession', async () => ({ data: { session: { access_token: 'test' } } }));
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    if (String(input) === '/api/superadmin/update-store-status') {
      updates++;
      const body = JSON.parse(String(init.body));
      store.status = body.newStatus;
      return Response.json({ success: true, store });
    }
    const url = new URL(String(input));
    assert.equal(url.host, 'status.invalid');
    if (url.pathname.endsWith('/rpc/store_analytics')) return Response.json({});
    assert.equal(init.method, 'GET');
    if (url.pathname.endsWith('/stores')) {
      return Response.json([store], { headers: { 'Content-Range': '0-0/1' } });
    }
    if (url.pathname.endsWith('/subscription_payments')) {
      const offset = Number(url.searchParams.get('offset') ?? 0);
      if (failedPage && offset > 0) return Response.json({}, { status: 403 });
      const summary = url.searchParams.get('status') === 'eq.verified';
      const fields = url.searchParams.get('select')!.split(',');
      if (summary) assert.deepEqual(fields, ['id','tenant_id','status','reviewed_at','renewal_on']);
      const record = Object.fromEntries(Object.entries(mockPayments[offset]).filter(([k]) => fields.includes(k)));
      return Response.json([record], { headers: { 'Content-Range': offset + '-' + offset + '/3' } });
    }
    return Response.json([], { headers: { 'Content-Range': '*/0' } });
  });
  function render(stores: SuperAdminStoreRecord[], rows: SubscriptionPayment[] = [], error = false) {
    return renderToStaticMarkup(createElement(SubscriptionList, {
      stores,
      ledger: { rows, error, loading: false, renewals: renewalByStore(rows), refresh: async () => {}, accept: () => {} },
    }));
  }

  await t.test('El estado remoto prevalece sobre la caché y coincide con el resumen', async () => {
    const deviceA = memory;
    const deviceB = new Map<string, string>();
    const previous = { ...store, subscription: {
      status: 'cancelada', billingCycle: 'anual', renewalDate: '2031-02-01',
      paymentHistory: [{ id: 'local', reference: 'ANTERIOR' }],
    } };
    deviceA.set(key, JSON.stringify([previous]));
    for (const [status, name, label, metric] of [
      ['activo', 'activa', 'Activa', 'activas'], ['suspendido', 'suspendida', 'Suspendida', 'suspendidas'],
      ['prueba', 'prueba', 'En prueba', 'prueba'], ['inactivo', 'inactiva', 'Inactiva', 'inactivas'],
    ] as const) {
      store.status = status;
      deviceB.clear();
      for (memory of [deviceA, deviceB]) {
        const stores = await svc.fetchSuperAdminStores();
        assert.equal(stores[0].subscription.status, name);
        const summary = svc.getSuperAdminDashboardMetrics().subscriptions;
        assert.equal(summary[metric], 1);
        assert.equal(summary.total, 1);
        const html = render(stores);
        assert.ok(html.includes('>' + label + '<'));
        assert.match(html, />Sin pago verificado</);
        assert.doesNotMatch(html, /Cancelada|2031-02-01|Ciclo anual/);
        assert.equal(stores[0].subscription.paymentHistory.length, memory === deviceA ? 1 : 0);
      }
    }
    assert.equal(updates, 0);
  });

  await t.test('Cambio de acceso confirmado y reactivación sin inventar un cobro', async () => {
    assert.equal((await svc.suspendStore(id)).subscription.status, 'suspendida');
    assert.equal((await svc.activateStore(id)).subscription.status, 'activa');
    assert.equal(updates, 2);
    const stores = await svc.fetchSuperAdminStores();
    const pending = { ...verified, status: 'pending' as const, renewal_on: null, reviewed_at: null };
    const rejected = { ...pending, id: 'p3', status: 'rejected' as const };
    assert.match(render(stores, [pending, rejected]), />Sin pago verificado</);
    assert.match(render(stores, [pending, rejected, verified]), />Activa</);
    assert.match(render(stores, [{ ...verified, renewal_on: '2001-01-01' }]), /Periodo vencido/);
    assert.match(render(stores, [{ ...verified, renewal_on: '2999-01-01' }]), /Pago vigente/);
    const failed = render(stores, [], true);
    assert.match(failed, /Pago no disponible/);
    assert.doesNotMatch(failed, />Sin pago verificado<\/span>/);
    assert.equal(stores[0].subscription.status, 'activa');
  });

  await t.test('Resumen y detalle usan la misma última verificación y no muestran páginas parciales', async () => {
    const summary = await listVerifiedRenewals();
    const detail = renewalByStore(await listPayments());
    assert.equal(summary.get(id)?.renewal_on, '2026-03-10');
    assert.equal(summary.get(id)?.renewal_on, detail.get(id)?.renewal_on);
    assert.equal('reference' in summary.get(id)!, false);
    assert.deepEqual(countPaymentTerms([{ id }, { id: 'otro' }, { id: 'sin' }], summary, '2026-03-11'),
      { vigente: 1, vencido: 1, sin_pago: 1 });
    failedPage = true;
    await assert.rejects(listVerifiedRenewals());
    await assert.rejects(listPayments());
    assert.equal(updates, 2);
    assert.doesNotMatch(memory.get(key)!, /REF-1/);
  });
});
