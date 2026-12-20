import test from 'node:test';
import assert from 'node:assert/strict';
import { filterCatalog } from '../src/components/publicStore/CatalogView';

const tenant = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const id = (n: number) => '33333333-3333-4333-8333-' + String(n).padStart(12, '0');
const schedule = Array.from({ length: 7 }, (_, dayOfWeek) =>
  ({ dayOfWeek, isOpen: true, startTime: '09:00', endTime: '17:00' }));
const row = (n: number) => ({
  id: id(n), tenant_id: tenant, name: 'Entrada ' + n, category_id: id(n),
  status: 'activo', price: 15, is_available: true, is_service: true,
  code: 'PR' + n, start_date: '2020-01-01', end_date: '2099-12-31',
  discount_type: 'fixed', discount_value: 3, min_purchase: 15, is_active: true,
});

test('Catálogo y cupones con Supabase simulado', async t => {
  process.env.VITE_SUPABASE_URL = 'https://catalog.invalid';
  process.env.VITE_SUPABASE_ANON_KEY = 'test';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test';
  const svc = await import('../src/lib/storeAdminService');
  const { default: active } = await import('../api/promotions/active');
  const { default: availability } = await import('../api/appointments/availability');
  const storage = new Map<string, string>();
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {} });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  } });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'window');
    Reflect.deleteProperty(globalThis, 'localStorage');
  });

  let size = 1001, limit = 100, mode = 'normal';
  const calls: URL[] = [];
  async function endpoint(path: string) {
    const handler = path.endsWith('/active') ? active : availability;
    const res = {
      setHeader() {},
      status(code: number) { return { json: (body: unknown) => Response.json(body, { status: code }) }; },
    };
    return handler({ method: 'GET', query: { tenantId: tenant, view: 'professionals' } }, res);
  }

  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    if (input.startsWith('/api/')) return endpoint(input.split('?')[0]);
    const url = new URL(input);
    assert.equal(url.origin, 'https://catalog.invalid');
    const table = url.pathname.split('/').pop();
    const q = url.searchParams;
    if (table === 'stores') return Response.json([{ id: tenant, status: 'activo' }]);
    calls.push(url);
    assert.equal(q.get('tenant_id'), 'eq.' + tenant);
    if (init.method === 'DELETE') {
      assert.equal(q.get('id'), 'eq.' + id(1));
      assert.match(q.get('select') ?? '', /id,tenant_id/);
      if (mode === 'denied') return new Response(null, { status: 204 });
      if (mode === 'other') return Response.json({ ...row(1), tenant_id: other });
      return Response.json(row(mode === 'wrong' ? 2 : 1));
    }
    assert.equal(init.method, 'GET');
    const start = Number(q.get('offset'));
    if (mode === 'offline' || (mode === 'partial' && start > 0)) {
      return Response.json({ message: 'denied' }, { status: 403 });
    }
    assert.match(new Headers(init.headers).get('prefer') ?? '', /count=exact/);
    assert.match(q.get('order') ?? '', /id\.asc$/);
    if (q.has('status')) assert.equal(q.get('status'), 'eq.activo');
    const length = Math.min(limit, Number(q.get('limit')), size - start);
    const rows = Array.from({ length }, (_, i) => {
      const n = start + i + 1;
      const item = row(mode === 'duplicate' && start && i === 0 ? 1 : n);
      if (mode === 'other') item.tenant_id = other;
      return table === 'professionals' ? { ...item, schedule, service_ids: [item.id] } : item;
    });
    const total = mode === 'changed' && start ? size + 1 : size;
    const range = length ? start + '-' + (start + length - 1) + '/' + total : '*/0';
    return Response.json(rows, { headers: mode === 'missing' ? {} : { 'Content-Range': range } });
  });

  const lists = [
    [svc.fetchStoreProducts, svc.getCachedStoreProducts, svc.deleteStoreProduct],
    [svc.fetchStoreCategories, svc.getCachedStoreCategories, svc.deleteStoreCategory],
    [svc.fetchStorePromotions, svc.getCachedStorePromotions, svc.deleteStorePromotion],
  ] as const;

  await t.test('1.001 filas, topes variables, búsqueda y filtro en la última página', async () => {
    for (limit of [1000, 100]) {
      for (const [load, cache] of lists) {
        calls.length = 0;
        const items = await load(tenant);
        assert.equal(items.length, size);
        assert.equal(cache(tenant).at(-1)?.id, id(size));
        assert.equal(calls.length, Math.ceil(size / Math.min(500, limit)));
      }
      const products = await svc.fetchPublicProducts(tenant);
      assert.equal(filterCatalog(products, id(size), 'entrada 1001')[0]?.id, id(size));
      assert.equal((await svc.fetchPublicCategories(tenant)).length, size);
    }
  });

  await t.test('fallo, página repetida, total ausente o cambiante y otro comercio conservan la copia anterior', async () => {
    size = 201;
    for (const [load, cache] of lists) {
      for (mode of ['offline', 'partial', 'missing', 'changed', 'duplicate', 'other']) {
        await assert.rejects(load(tenant));
        assert.equal(cache(tenant).length, 1001);
      }
      mode = 'normal';
      size = 0;
      assert.deepEqual(await load(tenant), []);
      assert.deepEqual(cache(tenant), []);
      size = 201;
    }
  });

  await t.test('la agenda pública y los cupones leen todas las páginas o rechazan la consulta', async () => {
    size = 1001;
    const staff = await svc.fetchPublicProfessionals(tenant);
    assert.equal(staff.length, size);
    assert.deepEqual(staff.at(-1)?.serviceIds, [id(size)]);
    assert.equal((await svc.fetchPublicActivePromotions(tenant)).length, size);
    mode = 'partial';
    await assert.rejects(svc.fetchPublicProfessionals(tenant));
    await assert.rejects(svc.fetchPublicActivePromotions(tenant));
    assert.equal(svc.getCachedPublicPromotions(tenant).length, size);
  });

  await t.test('panel, tienda sin cupones, panel sin conexión y recuperación', async () => {
    mode = 'normal';
    size = 2;
    await svc.fetchStorePromotions(tenant);
    size = 0;
    assert.deepEqual(await svc.fetchPublicActivePromotions(tenant), []);
    assert.deepEqual(svc.getCachedPublicPromotions(tenant), []);
    mode = 'offline';
    await assert.rejects(svc.fetchStorePromotions(tenant));
    assert.equal(svc.getCachedStorePromotions(tenant).length, 2);
    assert.equal(svc.getCachedStorePromotions(other).length, 0);
    mode = 'normal';
    size = 1;
    assert.equal((await svc.fetchStorePromotions(tenant)).length, 1);
  });

  await t.test('eliminación confirmada, 204 incierto, ID erróneo, otro comercio y dos administradores', async () => {
    for (const [load, cache, remove] of lists) {
      mode = 'normal';
      size = 1;
      await load(tenant);
      for (mode of ['denied', 'wrong', 'other']) {
        assert.equal((await remove(tenant, id(1))).success, false);
        assert.equal(cache(tenant).length, 1);
      }
      mode = 'normal';
      assert.equal((await remove(tenant, id(1))).success, true);
      assert.deepEqual(cache(tenant), []);
      mode = 'denied';
      assert.equal((await remove(tenant, id(1))).success, false);
      mode = 'normal';
      size = 0;
      assert.deepEqual(await load(tenant), []);
    }
  });
});
