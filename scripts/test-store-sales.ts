import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { completedSales, formatSales } from '../src/lib/storeSales';

const openOrCancelled = ['pendiente', 'recibido', 'pagado', 'en_preparacion', 'despachado', 'cancelado'] as const;
const excluded = openOrCancelled.map(status => ({ status, total: 100 }));

test('Solo los pedidos completados aportan al total y al ticket promedio', () => {
  const result = completedSales([...excluded,
    { status: 'completado', total: 10.10 }, { status: 'completado', total: 12.20 },
  ]);
  assert.deepEqual(result, { completedOrders: 2, completedAmount: 22.30 });
  assert.match(formatSales(result).average, /^Bs 11[.,]15$/);
});

test('Sin ventas se muestra cero y un pedido completado gratuito sí entra en el promedio', () => {
  for (const rows of [[], excluded]) {
    const result = completedSales(rows);
    assert.deepEqual(result, { completedOrders: 0, completedAmount: 0 });
    assert.match(formatSales(result).average, /^Bs 0[.,]00$/);
  }
  const result = completedSales([{ status: 'completado', total: 0 }, { status: 'completado', total: 0.01 }]);
  assert.match(formatSales(result).average, /^Bs 0[.,]01$/);
});

test('Resumen y estadísticas coinciden con los mismos pedidos, incluso con importes decimales', async t => {
  process.env.VITE_SUPABASE_URL = 'https://sales.invalid';
  process.env.VITE_SUPABASE_ANON_KEY = 'test';
  const tenantId = '11111111-1111-4111-8111-111111111111';
  const rows = [...excluded, { status: 'completado', total: '0.10' }, { status: 'completado', total: '0.20' }]
    .map((row, i) => ({ ...row, tenant_id: tenantId, id: String(i) }));
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const target = new URL(url);
    assert.equal(target.host, 'sales.invalid');
    if (target.pathname.endsWith('/orders')) {
      assert.equal(target.searchParams.get('tenant_id'), 'eq.' + tenantId);
      return Response.json(rows, { headers: { 'Content-Range': '0-7/8' } });
    }
    assert.ok(target.pathname.endsWith('/rpc/store_analytics'));
    assert.equal(JSON.parse(String(init.body)).p_tenant_id, tenantId);
    return Response.json({ todayVisits: 0, last7DaysVisits: 0, last30DaysVisits: 0, convertedVisits: 0,
      totalOrders: 8, completedOrders: 2, completedAmount: 0.30, appointments: 0, mostViewedProducts: [] });
  });
  const { fetchStoreOrders, getStoreStatistics } = await import('../src/lib/storeAdminService');
  const { StatisticsReport } = await import('../src/components/storeadmin/StoreAdminEstadisticas');
  const orders = await fetchStoreOrders(tenantId, true);
  const stats = await getStoreStatistics(tenantId);
  assert.equal(orders.length, 8);
  const sales = completedSales(orders);
  assert.equal(sales.completedAmount, stats.completedAmount);
  assert.equal(sales.completedOrders, stats.completedOrders);
  const html = renderToStaticMarkup(createElement(StatisticsReport, { stats }));
  assert.ok(html.includes(formatSales(sales).total));
  assert.ok(html.includes(formatSales(sales).average));
});
