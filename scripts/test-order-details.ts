// node --import tsx --test scripts/test-order-details.ts
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { OrderDetails } from '../src/components/storeadmin/OrderDetails';

const store = '11111111-1111-4111-8111-111111111111';
const product = '22222222-2222-4222-8222-222222222222';
const orderId = '33333333-3333-4333-8333-333333333333';

test('Pedidos de invitados y lectura del comercio desde una sesión sin caché', async t => {
  process.env.VITE_SUPABASE_URL = 'https://orders.invalid';
  process.env.VITE_SUPABASE_ANON_KEY = 'test';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test';
  let now = Date.parse('2030-01-05T14:00:00Z');
  t.mock.method(Date, 'now', () => now);
  const dates = { start_date: '2030-01-05', end_date: '2030-01-05' };
  const schedule = { enabled: true, minAdvanceHours: 3, maxAdvanceDays: 5, availableSlots: ['12:00 - 13:00'] };
  const payments = { qrSimple: true, qrImageUrl: 'https://orders.invalid/qr', cashOnDelivery: true, bankTransfer: false };
  let saved: any;
  let reply: 'ok' | 'fail' | 'partial' = 'ok';
  let old = false;
  let mutations = 0;
  let reads = 0;
  const request = {
    tenantId: store, orderId, customerName: 'Prueba', customerPhone: '00000000',
    customerEmail: 'prueba@example.invalid', deliveryMethod: 'delivery', deliveryAddress: 'Calle de prueba',
    deliveryReference: 'Puerta azul', orderNotes: 'Tocar el timbre', isScheduled: true,
    scheduledDate: '2030-01-07', scheduledSlot: '12:00 - 13:00', paymentMethod: 'qr',
    promoCode: 'PROMO', total: 1, shippingCost: 999,
    items: [{ productId: product, quantity: 2, unitPrice: 1, selectedSize: 'M',
      selectedColor: { name: 'Rojo' }, selectedModifiers: [{ name: 'Extra', price: 0 }], kitchenNotes: 'Sin sal' }],
  };
  const header = {
    id: orderId, tenant_id: store, created_at: '2026-12-18T00:00:00Z', status: 'pendiente', total: 54.6,
    order_number: 'ORD-333333333333',
  };

  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method || 'GET';
    assert.equal(url.host, 'orders.invalid');
    if (url.pathname.endsWith('/stores')) return Response.json({ id: store, status: 'activo', name: 'Ejemplo', slug: 'ejemplo',
      scheduled_orders: schedule, payment_settings: payments,
      profile: { phone: '00000001', whatsapp: '00000002' } });
    if (url.pathname.endsWith('/products')) return Response.json([{
      id: product, tenant_id: store, status: 'activo', is_available: true, price: 20, name: 'Menú original',
      attributes: { sizes: ['M'], colors: [{ name: 'Rojo', hex: '#ff0000' }], modifiers: [{ name: 'Extra', price: 2 }],
        is_combo: true, combo_items: ['Bebida'] },
    }]);
    if (url.pathname.endsWith('/promotions')) return Response.json([{
      id: 'promo', code: 'PROMO', ...dates, is_active: true, discount_type: 'percentage', discount_value: 10,
    }]);
    if (url.pathname.endsWith('/rpc/create_order_atomic')) {
      mutations++;
      saved = JSON.parse(String(init.body));
      if (reply === 'fail') return Response.json({ code: '22023' }, { status: 400 });
      return Response.json({ ...header, item_count: reply === 'partial' ? 0 : 1, total: saved.p_total });
    }
    if (url.pathname.endsWith('/orders')) {
      assert.equal(url.searchParams.get('tenant_id'), 'eq.' + store);
      if (method === 'PATCH') return Response.json({ code: '42501' }, { status: 403 });
      assert.equal(method, 'GET');
      reads++;
      if (!url.searchParams.has('id')) return Response.json([header]);
      assert.equal(url.searchParams.get('id'), 'eq.' + orderId);
      assert.equal(url.searchParams.get('order_items.tenant_id'), 'eq.' + store);
      return Response.json({ ...header, checkout_details: old ? null : saved.p_checkout,
        order_items: [{ tenant_id: store, order_id: orderId, id: 'line', product_id: product,
          quantity: 2, unit_price: 22, item_details: old ? null : { ...saved.p_items[0], position: 1 },
          products: { name: 'Nombre posterior' } }] });
    }
    throw new Error('Operación inesperada');
  });

  const { default: checkout } = await import('../api/checkout/create-order');
  const { fetchStoreOrders, fetchOrderDetails, updateOrderStatus } = await import('../src/lib/storeAdminService');
  async function send(body: any) {
    return checkout({ method: 'POST', body }, {
      code: 0, setHeader() {}, status(code: number) { this.code = code; return this; },
      json(result: any) { return { code: this.code, result }; },
    });
  }

  await t.test('Se verifican precios, envío, cupón, opciones y programación', async () => {
    const { code, result } = await send(request);
    assert.equal(code, 200);
    assert.equal(result.orderNumber, header.order_number);
    assert.equal(mutations, 1);
    assert.equal(saved.p_total, 54.6);
    assert.equal(saved.p_checkout.storePhone, '00000001');
    assert.equal(saved.p_checkout.storeWhatsapp, '00000002');
    assert.equal(saved.p_checkout.shippingCost, 15);
    assert.equal(saved.p_checkout.discount, 4.4);
    assert.equal(saved.p_checkout.scheduledDate, request.scheduledDate);
    assert.equal(saved.p_checkout.deliveryReference, request.deliveryReference);
    assert.equal(saved.p_items[0].selectedModifiers[0].price, 2);
    assert.equal(saved.p_items[0].unitPrice, 22);
  });

  await t.test('Lectura y presentación remota sin depender del catálogo actual', async () => {
    const [order] = await fetchStoreOrders(store, true);
    assert.equal(order.order_number, header.order_number);
    const details = await fetchOrderDetails(store, orderId);
    const html = renderToStaticMarkup(createElement(OrderDetails, { order, ...details }));
    for (const text of ['Menú original','Sin sal','Calle de prueba','Puerta azul','Tocar el timbre',
      '07/01/2030','12:00 - 13:00','QR','PROMO','Rojo','Talla: M','Extra','Bebida','54.60']) {
      assert.ok(html.includes(text), text);
    }
    assert.ok(!html.includes('Nombre posterior'));
    assert.equal(reads, 2);
    old = true;
    const historic = await fetchOrderDetails(store, orderId);
    assert.equal(historic.checkout, null);
    assert.equal(historic.items[0].product_name, 'Nombre posterior');
    assert.match(renderToStaticMarkup(createElement(OrderDetails, { order, ...historic })), /Pedido anterior/);
  });

  await t.test('Retiro sin exponer una dirección guardada y sin programación', async () => {
    const { code } = await send({ ...request, deliveryMethod: 'pickup', pickupNotes: 'Al llegar',
      isScheduled: false, paymentMethod: 'contra_entrega', orderNotes: null });
    assert.equal(code, 200);
    assert.equal(saved.p_checkout.pickupNotes, 'Al llegar');
    assert.equal(saved.p_checkout.deliveryAddress, null);
    assert.equal(saved.p_checkout.scheduledSlot, null);
    assert.equal(saved.p_checkout.shippingCost, 0);
    assert.equal(saved.p_total, 39.6);
  });
  await t.test('El servidor cambia los cupones exactamente a medianoche en Bolivia', async () => {
    const original = now;
    const immediate = { ...request, isScheduled: false, scheduledDate: null, scheduledSlot: null };
    for (const time of ['19:59:59', '20:00:00', '23:59:59', '00:00:00']) {
      const nextDay = time === '00:00:00';
      now = Date.parse((nextDay ? '2030-01-06' : '2030-01-05') + 'T' + time + '-04:00');
      for (const day of ['2030-01-05', '2030-01-06']) {
        dates.start_date = dates.end_date = day;
        const before = mutations;
        const valid = nextDay === (day === '2030-01-06');
        const { code, result } = await send(immediate);
        assert.equal(code, valid ? 200 : 400, time + ' / ' + day);
        assert.equal(mutations, before + Number(valid));
        if (valid) assert.equal(saved.p_checkout.discount, 4.4);
        else assert.match(result.error, nextDay ? /expirado/ : /no ha iniciado/);
      }
    }
    dates.start_date = dates.end_date = '2030-01-05';
    now = original;
  });

  await t.test('El servidor usa la configuración de la tienda y rechaza cambios sin escribir', async () => {
    const before = mutations;
    for (const override of [
      { scheduledDate: '2030-01-04' }, { scheduledDate: '2030-01-05' },
      { scheduledDate: '2030-01-11' }, { scheduledSlot: '13:00 - 14:00' },
      { paymentMethod: 'transferencia', payment_settings: { bankTransfer: true } },
      { paymentMethod: 'acordado' },
    ]) {
      assert.equal((await send({ ...request, ...override })).code, 400);
    }
    schedule.enabled = false;
    assert.equal((await send({ ...request, scheduled_orders: { enabled: true } })).code, 400);
    schedule.enabled = true;
    payments.qrImageUrl = ' ';
    assert.equal((await send(request)).code, 400);
    payments.qrImageUrl = 'https://orders.invalid/qr';
    assert.equal(mutations, before);
  });


  await t.test('No se acepta una entrega incompleta ni un guardado sin verificar', async () => {
    const before = mutations;
    for (const override of [{deliveryAddress:''}, {scheduledSlot:''}, {paymentMethod:undefined}]) {
      assert.equal((await send({ ...request, ...override })).code, 400);
    }
    assert.equal(mutations, before);
    reply = 'partial';
    assert.equal((await send(request)).code, 503);
    reply = 'fail';
    assert.equal((await send(request)).result.success, false);
    assert.equal((await updateOrderStatus(store, orderId, 'pagado')).success, false);
  });
});
