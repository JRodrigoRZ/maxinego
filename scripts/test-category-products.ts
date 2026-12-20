import test from 'node:test';
import assert from 'node:assert/strict';

test('Categorías del panel con Supabase simulado', async t => {
  process.env.VITE_SUPABASE_URL = 'https://categories.invalid';
  process.env.VITE_SUPABASE_ANON_KEY = 'test';
  const tenant = '11111111-1111-4111-8111-111111111111';
  const id = '22222222-2222-4222-8222-222222222222';
  const other = '33333333-3333-4333-8333-333333333333';
  const row = { id, tenant_id: tenant, name: 'A', products: [{ count: 2 }] };
  const empty = { ...row, id: other, name: 'B', products: [{ count: 0 }] };
  const storage = new Map<string, string>();
  let pages: Response[] = [];
  let deletion: Response | undefined;
  const requests: URLSearchParams[] = [];

  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    const url = new URL(input);
    assert.equal(url.origin, 'https://categories.invalid');
    assert.equal(url.pathname, '/rest/v1/categories');
    requests.push(url.searchParams);
    const response = init.method === 'DELETE' ? deletion : pages.shift();
    assert.ok(response);
    return response;
  });
  const svc = await import('../src/lib/storeAdminService');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {} });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  } });
  const page = (rows: unknown[], range = '0-0/1') =>
    Response.json(rows, { headers: { 'Content-Range': range } });
  const cachedIds = () => svc.getCachedStoreCategories(tenant).map(c => c.id);

  await t.test('sin caché cuenta todos los estados del comercio y acepta ceros explícitos', async () => {
    assert.deepEqual(cachedIds(), []);
    pages = [page([row], '0-0/2'), page([empty], '1-1/2')];
    const inventory = await svc.fetchCategoryInventory(tenant);
    assert.deepEqual([...inventory.counts], [[id, 2], [other, 0]]);
    assert.deepEqual(cachedIds(), [id, other]);
    assert.deepEqual(requests.map(q => q.get('offset')), ['0', '1']);
    for (const q of requests) {
      assert.equal(q.get('tenant_id'), 'eq.' + tenant);
      assert.equal(q.get('products.tenant_id'), 'eq.' + tenant);
      assert.equal(q.get('select'), '*,products!products_category_id_fkey(count)');
      assert.equal(q.has('products.status'), false);
      assert.equal(q.has('products.is_available'), false);
    }
  });

  await t.test('los recuentos ausentes o inválidos y las lecturas incompletas no autorizan el borrado', async () => {
    for (const products of [undefined, [], [{ count: -1 }], [{ count: null }], [{ count: '0' }]]) {
      pages = [page([{ ...row, products }])];
      await assert.rejects(svc.fetchCategoryInventory(tenant));
    }
    pages = [page([{ ...row, tenant_id: other }])];
    await assert.rejects(svc.fetchCategoryInventory(tenant));
    pages = [page([empty], '0-0/2'), Response.json({ message: 'error' }, { status: 403 })];
    await assert.rejects(svc.fetchCategoryInventory(tenant));
    assert.deepEqual(cachedIds(), [id, other]);
  });

  await t.test('asignación entre lectura y borrado conserva la categoría y explica cómo resolverlo', async () => {
    deletion = Response.json({ code: '23503', message: 'FK' }, { status: 409 });
    const result = await svc.deleteStoreCategory(tenant, other);
    assert.equal(result.success, false);
    assert.match(result.error ?? '', /productos asociados/);
    assert.deepEqual(cachedIds(), [id, other]);
  });

  await t.test('exige una fila eliminada de la categoría y el comercio solicitados', async () => {
    for (const response of [
      new Response(null, { status: 204 }),
      Response.json({ id, tenant_id: tenant }),
      Response.json({ id: other, tenant_id: id }),
    ]) {
      deletion = response;
      assert.equal((await svc.deleteStoreCategory(tenant, other)).success, false);
      assert.deepEqual(cachedIds(), [id, other]);
    }
    deletion = Response.json({ id: other, tenant_id: tenant });
    assert.equal((await svc.deleteStoreCategory(tenant, other)).success, true);
    assert.deepEqual(cachedIds(), [id]);
    const q = requests[requests.length - 1];
    assert.equal(q.get('tenant_id'), 'eq.' + tenant);
    assert.equal(q.get('id'), 'eq.' + other);
    assert.equal(q.get('select'), 'id,tenant_id');
  });
});
