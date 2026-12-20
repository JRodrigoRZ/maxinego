import test from 'node:test';
import assert from 'node:assert/strict';

test('Fotos del catálogo con Supabase simulado', async t => {
  process.env.VITE_SUPABASE_URL = 'https://photos.invalid';
  process.env.VITE_SUPABASE_ANON_KEY = 'test';
  const tenant = '11111111-1111-4111-8111-111111111111';
  const id = '22222222-2222-4222-8222-222222222222';
  const base = 'https://photos.invalid/storage/v1/object/public/product-images/';
  const main = tenant + '/' + id + '.jpg';
  const slot = tenant + '/' + id + '_slot1.png';
  const shared = tenant + '/' + id + '_slot2.webp';
  const row = {
    id, tenant_id: tenant, name: 'Prueba', price: 12, updated_at: '2026-01-01T12:00:00Z',
    category_id: null, description: '', status: 'activo' as const, is_available: true,
    created_at: '2026-01-01T12:00:00Z', image_url: base + main, attributes: {
      images: [base + main + '?v=3', base + slot],
      gallery_images: [base + shared, base + id + '/' + id + '.jpg',
        base.replace('photos.', 'external.') + tenant + '/' + id + '.png'],
      sku: 'P1',
    },
  };
  const calls: string[] = [];
  const states = new Map([[shared, 'referenced']]);
  const storage = new Map<string, string>();
  let mode = 'ok';
  let filters = new URLSearchParams();

  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    const url = new URL(input);
    assert.equal(url.hostname, 'photos.invalid');
    if (url.pathname.endsWith('/rpc/product_image_cleanup_state')) {
      const path = JSON.parse(String(init.body)).p_path;
      calls.push('check ' + path);
      if (mode === 'offline') return Response.json({ message: 'offline' }, { status: 403 });
      return Response.json(states.get(path) ?? 'unused');
    }
    assert.equal(url.pathname, '/rest/v1/products');
    calls.push(String(init.method));
    filters = url.searchParams;
    if (init.method === 'GET') return Response.json(row);
    if (mode === 'linked') return Response.json({ code: '23503' }, { status: 409 });
    if (mode === 'denied') return Response.json({ code: '42501' }, { status: 403 });
    if (mode === 'empty') return new Response(null, { status: 204 });
    if (mode === 'wrong') return Response.json({ ...row, id: tenant });
    if (mode === 'tenant') return Response.json({ ...row, tenant_id: id });
    if (init.method === 'PATCH' && mode !== 'unchanged') {
      return Response.json({ ...row, ...JSON.parse(String(init.body)) });
    }
    return Response.json(row);
  });

  const svc = await import('../src/lib/storeAdminService');
  const photos = await import('../src/lib/productImages');
  const { supabase } = await import('../src/lib/supabase');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {} });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  } });
  t.mock.method(supabase.storage, 'from', (bucket: string) => {
    assert.equal(bucket, 'product-images');
    return {
      getPublicUrl: (path: string) => ({ data: { publicUrl: base + path } }),
      upload: async (path: string, _file: File, options: { upsert: boolean }) => {
        assert.equal(options.upsert, false);
        calls.push('upload ' + path);
        return { error: null };
      },
      remove: async ([name]: string[]) => {
        calls.push('remove ' + name);
        if (mode === 'failed') throw new Error('Interrupción simulada');
        return { data: mode === 'zero' ? [] : [{ name }], error: null };
      },
    };
  });
  const remove = () => svc.deleteStoreProduct(tenant, id);
  const count = () => photos.pendingPhotoCount(tenant);

  await t.test('Con vínculo, denegación, cero filas o fila equivocada, conservar fotos y caché', async () => {
    const cached = { ...row, image_url: base + tenant + '/' + id + '.webp' };
    svc.saveStoreProducts(tenant, [cached]);
    assert.equal(svc.getCachedStoreProducts(tenant).length, 1);
    for (mode of ['linked', 'denied', 'empty', 'wrong', 'tenant']) {
      calls.length = 0;
      const res = await remove();
      assert.equal(res.success, false);
      if (mode === 'linked') assert.match(res.error!, /desactivarlo/);
      assert.deepEqual(calls, ['DELETE']);
      assert.equal(svc.getCachedStoreProducts(tenant).length, 1);
      assert.equal(count(), 0);
    }
  });

  await t.test('Limpiar solo las fotos propias, únicas y libres de la fila eliminada', async () => {
    mode = 'ok';
    calls.length = 0;
    assert.equal((await remove()).success, true);
    assert.equal(filters.get('id'), 'eq.' + id);
    assert.equal(filters.get('tenant_id'), 'eq.' + tenant);
    assert.deepEqual(calls, ['DELETE', 'check ' + main, 'remove ' + main, 'check ' + slot,
      'remove ' + slot, 'check ' + shared]);
    assert.equal(svc.getCachedStoreProducts(tenant).length, 0);
    assert.equal(count(), 0);
  });

  await t.test('Reintentar solo archivos pendientes y verificar de nuevo cada referencia', async () => {
    for (mode of ['offline', 'failed', 'zero']) {
      calls.length = 0;
      const problem = mode;
      assert.equal((await remove()).success, true);
      assert.equal(count(), problem === 'offline' ? 3 : 2);
      if (problem === 'offline') assert.ok(!calls.some(s => s.startsWith('remove')));
      calls.length = 0;
      states.set(main, 'referenced');
      mode = 'ok';
      await photos.retryProductPhotos(tenant);
      assert.deepEqual(calls.filter(s => !s.startsWith('check')), ['remove ' + slot]);
      assert.equal(count(), 0);
      states.delete(main);
    }
  });

  await t.test('Subir sin sobrescribir, conservar la foto anterior si falla la edición', async () => {
    calls.length = 0;
    const file = new File(['test'], 'test.jpg', { type: 'image/jpeg' });
    const first = await svc.uploadProductImage(tenant, id, file, 1);
    const second = await svc.uploadProductImage(tenant, id, file, 1);
    assert.ok(first.path && second.path && second.publicUrl);
    assert.notEqual(first.path, second.path);
    assert.ok(first.path.startsWith(tenant + '/' + id + '_slot1_'));
    assert.deepEqual(calls, ['upload ' + first.path, 'upload ' + second.path]);
    const edit = (updated_at: string) => svc.updateStoreProduct(tenant, id, {
      images: [second.publicUrl!, base + slot], updated_at,
    });
    calls.length = 0;
    assert.equal((await edit('anterior')).success, false);
    assert.deepEqual(calls, ['GET']);
    for (mode of ['denied', 'empty', 'unchanged', 'wrong']) {
      calls.length = 0;
      assert.equal((await edit(row.updated_at)).success, false);
      assert.deepEqual(calls, ['GET', 'PATCH']);
    }
    mode = 'ok';
    calls.length = 0;
    photos.queueUnconfirmedPhotos(tenant, [first.path, second.path, main + '/..']);
    assert.equal(count(), 2);
    states.set(second.path, 'referenced');
    await photos.retryProductPhotos(tenant);
    assert.deepEqual(calls, ['check ' + first.path, 'remove ' + first.path, 'check ' + second.path]);
    assert.equal(count(), 0);
    calls.length = 0;
    const saved = await edit(row.updated_at);
    assert.equal(saved.success, true);
    assert.equal(saved.product?.attributes?.sku, 'P1');
    assert.equal(filters.get('updated_at'), 'eq.' + row.updated_at);
    assert.deepEqual(calls, ['GET', 'PATCH', 'check ' + main, 'remove ' + main, 'check ' + shared]);
  });
});
