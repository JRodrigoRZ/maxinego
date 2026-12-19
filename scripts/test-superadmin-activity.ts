// node --import tsx --test scripts/test-superadmin-activity.ts
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

test('Indicadores de superadministración con páginas de Supabase simuladas', async t => {
  process.env.VITE_SUPABASE_URL = 'https://activity.invalid';
  process.env.VITE_SUPABASE_ANON_KEY = 'test';
  const date = '2026-03-01T12:00:00Z';
  const store = (id: string) => ({
    id, name: id, slug: id, status: 'activo', plan_id: 'basic', store_type: 'general',
    created_at: date, updated_at: date,
  });
  const order = (n: number, total = 1, status = 'completado', tenant_id = 'a') => ({
    id: String(n).padStart(5, '0'), tenant_id, status, total, created_at: date, updated_at: date,
  });
  const tables = {
    stores: [store('a'), store('b')],
    products: [{ id: 'prod', tenant_id: 'b', created_at: date, updated_at: date }],
    orders: [order(1, 33), order(2, 14), order(3, 14, 'pendiente'), order(4, 36, 'en_preparacion')],
  };
  const memory = new Map<string, string>();
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { dispatchEvent() {} } });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => memory.set(k, v),
  } });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'window');
    Reflect.deleteProperty(globalThis, 'localStorage');
  });

  let fault = '';
  let cap = 1000;
  let orderReads = 0;
  const writes: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    const url = new URL(String(input));
    assert.equal(url.host, 'activity.invalid');
    if (url.pathname.endsWith('/rpc/store_analytics')) return Response.json({ a: 7 });
    if (init.method !== 'GET') writes.push(String(init.method));
    const table = url.pathname.split('/').pop()!;
    if (table === 'store_users') return Response.json([]);
    const rows = tables[table as keyof typeof tables];
    const offset = Number(url.searchParams.get('offset'));
    const limit = Math.min(cap, Number(url.searchParams.get('limit') ?? 1000));
    if (table === 'orders') orderReads++;
    if (fault === table || (fault === 'second' && table === 'orders' && offset > 0)) {
      return Response.json({ code: '42501' }, { status: 403 });
    }
    assert.match(url.searchParams.get('order') ?? '', /id\.asc/);
    assert.match(new Headers(init.headers).get('prefer') ?? '', /count=exact/);
    let data = rows.slice(offset, offset + limit);
    let total = rows.length;
    if (table === 'orders' && offset > 0) {
      if (fault === 'duplicate') data = rows.slice(0, data.length);
      if (fault === 'short') data = [];
      if (fault === 'changed') total++;
    }
    const range = data.length ? offset + '-' + (offset + data.length - 1) : '*';
    return Response.json(data, {
      headers: fault === 'unknown' && table === 'orders' ? {} : { 'Content-Range': range + '/' + total },
    });
  });

  const svc = await import('../src/lib/superadminService');
  const { ActivityNotice, ActivityValue, activityWarning } = await import('../src/components/superadmin/ActivitySummary');
  const activity = () => svc.getSuperAdminDashboardMetrics().activity;
  const sales = (loading = false) => renderToStaticMarkup(createElement(ActivityValue, {
    value: activity().totalVentasBs, loading, money: true,
  }));

  await t.test('Solo suma completados y no duplica lecturas simultáneas', async () => {
    assert.equal(activity().totalVentasBs, null);
    const [rows] = await Promise.all([svc.fetchSuperAdminStores(), svc.fetchSuperAdminStores()]);
    assert.equal(orderReads, 1);
    assert.equal(rows[0].activity.ventas, 47);
    assert.equal(rows[1].activity.ventas, 0);
    assert.equal(activity().totalPedidos, 4);
    assert.equal(activity().totalVentasBs, 47);
    assert.equal(activityWarning(activity()), '');
    assert.match(sales(), /Bs 47[,.]00/);
    assert.doesNotMatch(sales(true), /Bs/);
  });

  await t.test('Fallo tras una lectura válida, aviso, reintento y cero real', async () => {
    fault = 'orders';
    const rows = await svc.fetchSuperAdminStores();
    assert.equal(rows[0].activity.ventas, null);
    assert.equal(rows[1].activity.pedidos, null);
    assert.equal(activity().totalPedidos, null);
    assert.equal(activity().totalVentasBs, null);
    assert.equal(activity().totalProductos, 1);
    assert.equal(activity().totalVisitas, 7);
    assert.match(sales(), /No disponible/);
    assert.doesNotMatch(sales(), /Bs/);
    const notice = renderToStaticMarkup(createElement(ActivityNotice, {
      warning: activityWarning(activity()), retry: () => {},
    }));
    assert.match(notice, /pedidos y ventas/);
    assert.match(notice, /Reintentar/);
    fault = '';
    await svc.fetchSuperAdminStores();
    assert.equal(activity().totalVentasBs, 47);
    tables.orders = [];
    await svc.fetchSuperAdminStores();
    assert.equal(activity().totalPedidos, 0);
    assert.equal(activityWarning(activity()), '');
    assert.match(sales(), /Bs 0[,.]00/);
  });

  await t.test('1.001 pedidos, más de una página y límite del servidor menor al solicitado', async () => {
    tables.orders = Array.from({ length: 1001 }, (_, i) => order(i, 1));
    orderReads = 0;
    await svc.fetchSuperAdminStores();
    assert.equal(activity().totalVentasBs, 1001);
    assert.equal(activity().totalPedidos, 1001);
    assert.ok(orderReads > 1);
    cap = 137;
    tables.orders[1000] = order(1000, 0.15, 'completado', 'b');
    const [a, b] = await svc.fetchSuperAdminStores();
    assert.equal(a.activity.ventas, 1000);
    assert.equal(b.activity.ventas, 0.15);
    assert.equal(activity().totalVentasBs, 1000.15);
  });

  await t.test('No publica totales parciales ante páginas fallidas, repetidas o inconsistentes', async () => {
    for (fault of ['second', 'short', 'duplicate', 'changed', 'unknown']) {
      const rows = await svc.fetchSuperAdminStores();
      assert.equal(activity().totalVentasBs, null, fault);
      assert.equal(activity().totalPedidos, null, fault);
      assert.ok(rows.every(s => s.activity.ventas === null));
    }
    fault = 'products';
    await svc.fetchSuperAdminStores();
    assert.equal(activity().totalVentasBs, 1000.15);
    assert.equal(activity().totalProductos, null);
    assert.match(activityWarning(activity()), /productos/);
  });

  await t.test('Incluye comercios y productos posteriores a la primera página', async () => {
    fault = '';
    cap = 250;
    tables.stores = Array.from({ length: 1001 }, (_, i) => store('s' + i));
    tables.products = Array.from({ length: 1001 }, (_, i) => ({
      id: 'p' + i, tenant_id: 's1000', created_at: date, updated_at: date,
    }));
    tables.orders = [order(1, 14.5, 'completado', 's1000')];
    const rows = await svc.fetchSuperAdminStores();
    assert.equal(rows.length, 1001);
    assert.equal(rows[1000].activity.productos, 1001);
    assert.equal(rows[1000].activity.ventas, 14.5);
    assert.equal(activity().totalVentasBs, 14.5);
    assert.equal(activity().totalProductos, 1001);
    tables.stores = [store('a'), store('b')];
    tables.products = [];
    tables.orders = [];
    await svc.fetchSuperAdminStores();
  });

  await t.test('Una lista de comercios inaccesible no convierte la caché en ventas actuales', async () => {
    fault = 'stores';
    const snapshot = [...memory.entries()];
    const rows = await svc.fetchSuperAdminStores();
    assert.equal(rows.length, 2);
    assert.equal(rows[0].activity.ventas, null);
    assert.equal(activity().totalVentasBs, null);
    assert.equal(activity().storesSynced, false);
    assert.deepEqual([...memory.entries()], snapshot);
    fault = '';
    cap = 1;
    tables.orders = [order(1, 0.1), order(2, 0.2)];
    await svc.fetchSuperAdminStores();
    assert.equal(activity().totalVentasBs, 0.3);
    assert.equal(activity().storesSynced, true);
    assert.deepEqual(writes, []);
  });
});
