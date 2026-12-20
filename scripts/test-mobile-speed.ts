import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Product, Store } from '../src/types';
import { CatalogView, filterCatalog } from '../src/components/publicStore/CatalogView';
import { RouteSkeleton } from '../src/components/RouteSkeleton';

test('La primera pantalla limita las tarjetas sin limitar las búsquedas', () => {
  const products = Array.from({ length: 60 }, (_, i) => ({
    id: String(i), name: 'Producto ' + i, image_url: '/img/' + i + '.png',
    category_id: i < 30 ? 'a' : 'b', status: 'activo', price: 20, is_available: true,
  })) as Product[];
  const view = (selectedCategoryId: string) => renderToStaticMarkup(createElement(CatalogView, {
    products, selectedCategoryId, categories: [], storeType: 'restaurante',
    onSelectProduct() {}, onQuickAddToCart() {},
  }));
  const html = view('all');
  assert.equal(html.match(/<img /g)?.length, 24);
  assert.match(html, /36 restantes/);
  assert.doesNotMatch(html, /Producto 59/);
  assert.match(view('b'), /6 restantes/);
  assert.equal(filterCatalog(products, 'all', ' PRODUCTO 59 ')[0]?.id, '59');
  assert.equal(filterCatalog(products, 'a', 'Producto 59').length, 0);
  assert.match(renderToStaticMarkup(createElement(RouteSkeleton, { kind: 'store' })), /role="status"/);
});

test('Una consulta de configuración por apertura y lecturas simultáneas separadas por tienda', async t => {
  process.env.VITE_SUPABASE_URL = 'https://mobile.invalid';
  process.env.VITE_SUPABASE_ANON_KEY = 'test';
  const a = '11111111-1111-4111-8111-111111111111';
  const b = '22222222-2222-4222-8222-222222222222';
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    const url = new URL(input);
    assert.equal(url.hostname, 'mobile.invalid');
    assert.equal(init.method, 'GET');
    const table = url.pathname.split('/').pop();
    const id = url.searchParams.get(table === 'stores' ? 'id' : 'tenant_id')!.slice(3);
    calls.push(table + '/' + id);
    if (table !== 'stores') return Response.json([], { headers: { 'Content-Range': '*/0' } });
    return Response.json([{ id, name: 'Local ' + id, plan_id: 'basic', profile: {},
      appearance: {}, payment_settings: { bankTransfer: true, qrSimple: false, cashOnDelivery: false },
      scheduled_orders: {}, schedule: [], shipping: {}, vertical_config: {} }]);
  });
  const m = await import('../src/lib/storeAdminService');
  const read = m.loadStorefrontSettings(a);
  const [profile, payments] = await Promise.all([
    m.fetchStoreProfile(a, read), m.fetchStorePaymentSettings(a, read),
    m.getStoreAppearance({ id: a, plan_id: 'basic' } as Store, read), m.fetchStoreSchedule(a, read),
    m.fetchStoreShipping(a, read), m.fetchStoreScheduledOrders(a, read),
    m.fetchFashionSettings(a, read), m.fetchRestaurantSettings(a, read), m.fetchGeneralSettings(a, read),
  ]);
  assert.equal(profile.name, 'Local ' + a);
  assert.equal(payments.bankTransfer, true);
  assert.deepEqual(calls, ['stores/' + a]);
  assert.equal((await m.fetchStoreProfile(b, read)).name, 'Local ' + b);
  assert.deepEqual(calls, ['stores/' + a, 'stores/' + b]);
  for (const fetchRows of [m.fetchStoreProducts, m.fetchStoreCategories]) {
    calls.length = 0;
    await Promise.all([fetchRows(a), fetchRows(a), fetchRows(b)]);
    assert.equal(calls.length, 2);
    assert.ok(calls.some(key => key.endsWith(b)));
    await fetchRows(a);
    assert.equal(calls.length, 3);
  }
});
