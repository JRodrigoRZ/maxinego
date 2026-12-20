import test from 'node:test';
import assert from 'node:assert/strict';
import { deliveryTerms, matchesQuote, validRevision, type OrderQuote } from '../src/lib/orderQuote';

const store = '11111111-1111-4111-8111-111111111111';
const product = '22222222-2222-4222-8222-222222222222';
const orderId = '33333333-3333-4333-8333-333333333333';

function pickup(price: number): OrderQuote {
  return {
    items: [{ productId: product, productName: 'Ejemplo', quantity: 1, unitPrice: price,
      basePrice: price, expectedOfferPrice: null, selectedModifiers: [] }],
    total: price, subtotal: price, discountAmount: 0, shippingCost: 0, promoTerms: null, deliveryTerms: null,
  };
}

test('No confirmar una cotización incompleta, de otro carrito o con importes incoherentes', () => {
  const before = pickup(30);
  const next = pickup(40);
  assert.ok(validRevision(next, before));
  assert.equal(validRevision(structuredClone(before), before), false);
  for (const invalid of [null, {}, { ...next, total: 30 }, { ...next, items: [] },
    { ...next, shippingCost: -1 }, { ...next, subtotal: NaN },
    { ...next, items: [{ ...next.items[0], productId: store }] },
    { ...next, items: [{ ...next.items[0], quantity: 2 }] },
    { ...next, items: [{ ...next.items[0], selectedModifiers: [{ name: 'Otro', price: 1 }] }] }]) {
    assert.equal(validRevision(invalid, before), false);
  }
  assert.equal(matchesQuote({ ...before, total: '30' }, before), false);
  assert.equal(matchesQuote({ ...before, shippingCost: undefined }, before), false);
});

test('Aunque el total coincida, comparar extras, ofertas, descuento y requisitos del cupón', () => {
  const quote = pickup(40);
  quote.items[0].basePrice = 35;
  quote.items[0].selectedModifiers = [{ name: 'Extra', price: 5 }];
  quote.promoTerms = { code: 'DOS', discountType: 'fixed', discountValue: 2, minPurchase: 10 };
  quote.discountAmount = 2;
  quote.total = 38;
  assert.ok(matchesQuote(structuredClone(quote), quote));
  for (const change of [
    { ...quote, promoTerms: { ...quote.promoTerms, minPurchase: 15 } },
    { ...quote, items: [{ ...quote.items[0], expectedOfferPrice: 35 }] },
    { ...quote, items: [{ ...quote.items[0], basePrice: 36, selectedModifiers: [{ name: 'Extra', price: 4 }] }] },
  ]) {
    assert.equal(matchesQuote(change, quote), false);
    assert.ok(validRevision(change, quote));
  }
});

test('El servidor exige revisar antes de escribir y recalcula en cada intento', async t => {
  process.env.VITE_SUPABASE_URL = 'https://quote.invalid';
  process.env.VITE_SUPABASE_ANON_KEY = 'test';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test';
  t.mock.method(Date, 'now', () => Date.parse('2030-01-08T16:00:00Z'));
  let price = 40;
  const shipping = { offersShipping: true, shippingType: 'fixed' as const, fixedCost: 15,
    minOrderAmount: 0, maxOrderAmount: 0, availableDays: ['Martes'], availableHours: '11:00 a 20:00' };
  let writes = 0;
  const rows = new Map<string, unknown>();
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    const u = new URL(input);
    assert.equal(u.host, 'quote.invalid');
    if (u.pathname === '/auth/v1/user') return Response.json({ id: product, email: 'cuenta@example.invalid', is_anonymous: false });
    if (u.pathname.endsWith('/stores')) return Response.json({ id: store, status: 'activo', name: 'Local',
      slug: 'local', shipping, profile: {}, scheduled_orders: {}, payment_settings: {} });
    if (u.pathname.endsWith('/products')) return Response.json([{ id: product, name: 'Ejemplo',
      tenant_id: store, price, status: 'activo', is_available: true, attributes: {} }]);
    if (u.pathname.endsWith('/rpc/create_order_atomic') || u.pathname.endsWith('/rpc/create_buyer_order')) {
      writes++;
      const data = JSON.parse(String(init.body));
      if (rows.has(data.p_id)) assert.deepEqual(rows.get(data.p_id), data);
      rows.set(data.p_id, data);
      return Response.json({ id: data.p_id, tenant_id: store, customer_id: data.p_customer_id,
        created_at: '2030-01-08T16:00:00Z', status: 'pendiente', item_count: 1,
        total: data.p_total, order_number: data.p_checkout.orderNumber });
    }
    throw new Error('Petición no prevista');
  });

  const { default: checkout } = await import('../api/checkout/create-order');
  function send(quote: OrderQuote, delivery = false, buyer = false) {
    const body = { ...quote, orderId, tenantId: store, customerName: 'Prueba', customerPhone: '00000000',
      deliveryMethod: delivery ? 'delivery' : 'pickup', deliveryAddress: delivery ? 'Calle de prueba' : null,
      paymentMethod: 'acordado', isScheduled: false, requiresAccount: buyer, acceptChanges: true };
    return checkout({ method: 'POST', headers: buyer ? { authorization: 'Bearer cuenta' } : {}, body }, {
      code: 0, setHeader() {}, status(code: number) { this.code = code; return this; },
      json(result: any) { return { code: this.code, result }; },
    });
  }
  await t.test('Subida, nueva rebaja antes de confirmar y reintento con el mismo ID', async () => {
    const first = await send(pickup(30));
    assert.equal(first.code, 409);
    assert.equal(first.result.code, 'ORDER_CHANGED');
    assert.equal(first.result.orderId, orderId);
    assert.deepEqual(first.result.quote, pickup(40));
    assert.equal(writes, 0);
    price = 25;
    const second = await send(first.result.quote);
    assert.equal(second.code, 409);
    assert.deepEqual(second.result.quote, pickup(25));
    assert.equal(writes, 0);
    const confirmed = await send(second.result.quote);
    assert.equal(confirmed.code, 200);
    assert.equal(confirmed.result.confirmedTotal, 25);
    assert.equal((await send(second.result.quote)).code, 200);
    assert.equal(rows.size, 1);
    assert.equal(confirmed.result.order.id, orderId);
  });
  await t.test('Compra con cuenta, tarifa nueva y compensación entre precio y envío', async () => {
    rows.clear();
    const attempts = writes;
    const previous = { ...pickup(30), deliveryTerms: deliveryTerms('delivery', shipping), shippingCost: 15, total: 45 };
    shipping.fixedCost = 20;
    const first = await send(previous, true, true);
    assert.equal(first.code, 409);
    assert.equal(first.result.quote.total, 45);
    assert.equal(first.result.quote.shippingCost, 20);
    assert.ok(validRevision(first.result.quote, previous));
    shipping.fixedCost = 8;
    const second = await send(first.result.quote, true, true);
    assert.equal(second.code, 409);
    assert.equal(second.result.quote.total, 33);
    assert.equal(writes, attempts);
    const accepted = await send(second.result.quote, true, true);
    assert.equal(accepted.code, 200);
    assert.equal(accepted.result.confirmedShippingCost, 8);
    assert.equal(accepted.result.order.customer_id, product);
    assert.equal(writes, attempts + 1);
  });
});
