// node --import tsx --test scripts/test-store-traffic.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { recordTraffic } from '../src/lib/storeTraffic';

const tenantId = '11111111-1111-4111-8111-111111111111';
const product = '22222222-2222-4222-8222-222222222222';
const receipt = '33333333-3333-4333-8333-333333333333';

test('Medición de tiendas sin conexiones externas', async t => {
  process.env.VITE_SUPABASE_URL = 'https://traffic.invalid';
  process.env.VITE_SUPABASE_ANON_KEY = 'test';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'server-test';
  const { default: handler } = await import('../api/commercial/events');
  const { getStoreStatistics } = await import('../src/lib/storeAdminService');
  const { StatisticsReport } = await import('../src/components/storeadmin/StoreAdminEstadisticas');
  const events: any[] = [];
  let report: any = {
    todayVisits: 0, last7DaysVisits: 0, last30DaysVisits: 0, convertedVisits: 0,
    mostViewedProducts: [], totalOrders: 0, completedOrders: 0, completedAmount: 0, appointments: 0,
  };
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let device = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => device.get(key) ?? null,
    setItem: (key: string, value: string) => device.set(key, value),
  } });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });

  const post = async (body: any) => {
    let code = 0;
    await handler({ method: 'POST', body }, {
      setHeader() {}, status(n: number) { code = n; return this; }, json() {},
    });
    return code;
  };
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    if (input === '/api/commercial/events') {
      assert.equal(init.credentials, 'omit');
      return new Response(null, { status: await post(body) });
    }
    const url = new URL(String(input));
    assert.equal(url.host, 'traffic.invalid');
    if (url.pathname.endsWith('/rpc/record_store_traffic')) {
      events.push(body);
      return new Response(null, { status: 204 });
    }
    assert.equal(url.pathname, '/rest/v1/rpc/store_analytics');
    assert.deepEqual(body, { p_tenant_id: tenantId });
    return Response.json(report);
  });

  await t.test('Tienda vacía sin estadísticas simuladas ni división por cero', async () => {
    const stats = await getStoreStatistics(tenantId);
    assert.equal(stats.conversionRate, null);
    const html = renderToStaticMarkup(createElement(StatisticsReport, { stats }));
    assert.match(html, /Sin visitas registradas/);
    assert.match(html, /Aún no hay consultas/);
    assert.doesNotMatch(html, /1[.,]?200|NaN|Infinity/);
  });

  await t.test('Recargas, dos dispositivos, dos comercios y fin de la ventana de 30 minutos', async () => {
    let now = Date.now();
    t.mock.method(Date, 'now', () => now);
    await recordTraffic(tenantId);
    now += 1799999;
    await recordTraffic(tenantId, product);
    await recordTraffic(tenantId, undefined, receipt);
    await recordTraffic(product);
    now += 1;
    await recordTraffic(tenantId);
    device = new Map();
    await recordTraffic(tenantId);
    assert.equal(events.length, 6);
    const session = events[0].p_session_id;
    assert.equal(session, events[1].p_session_id);
    assert.equal(session, events[2].p_session_id);
    assert.equal(events[1].p_product_id, product);
    assert.equal(events[2].p_receipt_id, receipt);
    assert.equal(new Set(events.map(x => x.p_session_id)).size, 4);
    assert.equal(await post({ type: 'store_session', tenantId, sessionId: 'incorrecto' }), 400);
    assert.equal(events.length, 6);
    assert.deepEqual(Object.keys(events[0]).sort(), ['p_product_id','p_receipt_id','p_session_id','p_tenant_id']);
  });

  await t.test('El informe usa mediciones, separa el histórico y señala errores', async () => {
    report = { ...report, todayVisits: 2, last7DaysVisits: 2, last30DaysVisits: 2, convertedVisits: 1,
      totalOrders: 50, completedOrders: 3, completedAmount: 100, appointments: 9,
      mostViewedProducts: [{ id: product, name: 'Artículo de prueba', views: 1 }] };
    const stats = await getStoreStatistics(tenantId);
    assert.equal(stats.conversionRate, 50);
    const html = renderToStaticMarkup(createElement(StatisticsReport, { stats }));
    assert.match(html, /50%/);
    assert.match(html, /Artículo de prueba/);
    assert.match(html, /Bs 100/);
    report = null;
    await assert.rejects(getStoreStatistics(tenantId));
  });
});
