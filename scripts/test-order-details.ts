// node --import tsx --test scripts/test-order-details.ts
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { OrderContactActions, copyOrderSummary } from '../src/components/publicStore/OrderContactActions';
import { receiptContact, whatsappNumber } from '../src/lib/orderContact';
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
  const allDays = {
    offersShipping: true, shippingType: 'fixed', fixedCost: 15, minOrderAmount: 50, maxOrderAmount: 0,
    availableDays: ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'],
    availableHours: '00:00 a 24:00',
  };
  let shipping: Record<string, unknown> = allDays;
  const payments = { qrSimple: true, qrImageUrl: 'https://orders.invalid/qr', cashOnDelivery: true, bankTransfer: false };
  let publicProfile: Record<string, unknown> = { phone: '00000001', whatsapp: '00000002' };
  let saved: any;
  let reply: 'ok' | 'fail' | 'partial' = 'ok';
  let old = false;
  const other = '44444444-4444-4444-8444-444444444444';
  const offer: { offer_price: number; offer_active?: boolean } = { offer_price: 15 };
  const coupon = { discount_type: 'percentage', discount_value: 10, min_purchase: 0 };
  let mutations = 0;
  let reads = 0;
  const request = {
    tenantId: store, orderId, customerName: 'Prueba', customerPhone: '00000000',
    customerEmail: 'prueba@example.invalid', deliveryMethod: 'delivery', deliveryAddress: 'Calle de prueba',
    deliveryReference: 'Puerta azul', orderNotes: 'Tocar el timbre', isScheduled: true,
    scheduledDate: '2030-01-07', scheduledSlot: '12:00 - 13:00', paymentMethod: 'qr',
    promoCode: 'PROMO', total: 54.6, shippingCost: 15,
    items: [{ productId: product, quantity: 2, unitPrice: 22, selectedSize: 'M',
      selectedColor: { name: 'Rojo' }, selectedModifiers: [{ name: 'Extra', price: 2 }], kitchenNotes: 'Sin sal' }],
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
      shipping, scheduled_orders: schedule, payment_settings: payments,
      profile: publicProfile });
    if (url.pathname.endsWith('/products')) return Response.json([{
      id: product, tenant_id: store, status: 'activo', is_available: true, price: 20, name: 'Menú original',
      attributes: { ...offer, sizes: ['M'], colors: [{ name: 'Rojo', hex: '#ff0000' }], modifiers: [{ name: 'Extra', price: 2 }],
        is_combo: true, combo_items: ['Bebida'] },
    }, ...(url.searchParams.get('id')?.includes(other) ? [{
      id: other, tenant_id: store, status: 'activo', is_available: true, price: 10, name: 'Regular', attributes: {},
    }] : [])]);
    if (url.pathname.endsWith('/promotions')) return Response.json([{
      id: 'promo', code: 'PROMO', ...dates, is_active: true, ...coupon,
    }]);
    if (url.pathname === '/auth/v1/user') {
      return new Headers(init.headers).get('authorization') === 'Bearer comprador'
        ? Response.json({ id: product, email: 'comprador@example.invalid', is_anonymous: false })
        : Response.json({ message: 'expired' }, { status: 401 });
    }
    if (url.pathname.endsWith('/rpc/create_buyer_order')) {
      mutations++;
      saved = JSON.parse(String(init.body));
      return Response.json({ ...header, customer_id: saved.p_customer_id, item_count: saved.p_items.length, total: saved.p_total });
    }
    if (url.pathname.endsWith('/rpc/create_order_atomic')) {
      mutations++;
      saved = JSON.parse(String(init.body));
      if (reply === 'fail') return Response.json({ code: '22023' }, { status: 400 });
      return Response.json({ ...header, item_count: reply === 'partial' ? 0 : saved.p_items.length, total: saved.p_total });
    }
    if (url.pathname.endsWith('/orders')) {
      assert.equal(url.searchParams.get('tenant_id'), 'eq.' + store);
      if (method === 'PATCH') return Response.json({ code: '42501' }, { status: 403 });
      assert.equal(method, 'GET');
      reads++;
      if (!url.searchParams.has('id')) return Response.json([header], { headers: { 'Content-Range': '0-0/1' } });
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
  async function send(body: any, authorization?: string) {
    return checkout({ method: 'POST', body, headers: { authorization } }, {
      code: 0, setHeader() {}, status(code: number) { this.code = code; return this; },
      json(result: any) { return { code: this.code, result }; },
    });
  }

  await t.test('Se verifican precios, envío, cupón, opciones y programación', async () => {
    const stale = await send({ ...request, total: 1, shippingCost: 999,
      items: [{ ...request.items[0], unitPrice: 1, selectedModifiers: [{ name: 'Extra', price: 0 }] }] });
    assert.equal(stale.code, 409);
    assert.equal(stale.result.quote.total, 54.6);
    assert.equal(stale.result.quote.items[0].selectedModifiers[0].price, 2);
    assert.equal(mutations, 0);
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

  await t.test('El pedido se vincula solo a la identidad comprobada y nunca a un ID del formulario', async () => {
    const before = mutations;
    const signed = { ...request, requiresAccount: true, customer_id: store, buyerId: store };
    assert.equal((await send(signed)).code, 401);
    assert.equal((await send(signed, 'Bearer caducado')).code, 401);
    assert.equal(mutations, before);
    const registered = await send(signed, 'Bearer comprador');
    assert.equal(registered.code, 200);
    assert.equal(registered.result.order.customer_id, product);
    assert.equal(saved.p_customer_id, product);
    assert.equal((await send({ ...request, customer_id: store })).code, 200);
    assert.equal(saved.p_customer_id, undefined);
  });

  await t.test('Retiro sin exponer una dirección guardada y sin programación', async () => {
    const { code } = await send({ ...request, deliveryMethod: 'pickup', total: 39.6, shippingCost: 0, pickupNotes: 'Al llegar',
      isScheduled: false, paymentMethod: 'contra_entrega', orderNotes: null });
    assert.equal(code, 200);
    assert.equal(saved.p_checkout.pickupNotes, 'Al llegar');
    assert.equal(saved.p_checkout.deliveryAddress, null);
    assert.equal(saved.p_checkout.scheduledSlot, null);
    assert.equal(saved.p_checkout.shippingCost, 0);
    assert.equal(saved.p_total, 39.6);
  });
  await t.test('Ofertas explícitas, precios confirmados y cupones sin acumulación', async () => {
    const pickup = { ...request, deliveryMethod: 'pickup', total: 39.6, shippingCost: 0, isScheduled: false, paymentMethod: 'contra_entrega' };
    // El cliente puede enviar precios e indicadores incorrectos. El servidor consulta el catálogo.
    const mixed = { ...pickup, total: 52, items: [
      { ...request.items[0], unitPrice: 17, expectedOfferPrice: 15, hasOffer: false },
      { productId: other, quantity: 2, unitPrice: 10, hasOffer: true, expectedOfferPrice: null },
    ] };
    try {
      offer.offer_active = true;
      let before = mutations;
      const changed = await send({ ...pickup, items: [{ ...request.items[0], expectedOfferPrice: null }] });
      assert.equal(changed.code, 409);
      assert.equal(changed.result.code, 'OFFER_CHANGED');
      assert.equal((await send(pickup)).code, 400);
      assert.equal(mutations, before);
      const only = await send({ ...pickup, total: 34, items: [mixed.items[0]], promoCode: '' });
      assert.equal(only.code, 200);
      assert.equal(only.result.confirmedTotal, 34);
      assert.equal(only.result.confirmedItems[0].basePrice, 15);
      assert.equal(saved.p_items[0].unitPrice, 17);
      coupon.min_purchase = 50;
      const guest = await send(mixed);
      assert.equal(guest.code, 200);
      assert.equal(guest.result.confirmedSubtotal, 54);
      assert.equal(guest.result.confirmedTotal, 52);
      assert.equal(saved.p_checkout.discount, 2);
      assert.equal(saved.p_items[0].hasOffer, true);
      const receipt = saved;
      coupon.discount_type = 'fixed';
      coupon.discount_value = 30;
      const buyer = await send({ ...mixed, total: 34, requiresAccount: true }, 'Bearer comprador');
      assert.equal(buyer.code, 200);
      assert.equal(saved.p_checkout.discount, 20);
      assert.equal(saved.p_total, 34);
      coupon.min_purchase = 55;
      before = mutations;
      assert.equal((await send(mixed)).code, 400);
      offer.offer_active = false;
      assert.equal((await send(mixed)).code, 409);
      assert.equal(mutations, before);
      const regular = await send({ ...pickup, total: 44, promoCode: '' });
      assert.equal(regular.result.confirmedTotal, 44);
      assert.equal(receipt.p_checkout.subtotal, 54);
      assert.equal(receipt.p_items[0].unitPrice, 17);
      assert.equal(receipt.p_total, 52);
    } finally {
      delete offer.offer_active;
      Object.assign(coupon, { discount_type: 'percentage', discount_value: 10, min_purchase: 0 });
    }
  });

  await t.test('El servidor controla límites, pausa, horarios y retiro sin confiar en el navegador', async () => {
    const current = { ...request, isScheduled: false };
    const quantity = (n: number) => ({ ...current, items: [{ ...request.items[0], quantity: n }] });
    const pickup = { ...request, deliveryMethod: 'pickup', total: 39.6, shippingCost: 0 };
    try {
      shipping = { ...allDays, minDeliveryAmount: 40, maxOrderAmount: 80 };
      const first = mutations;
      assert.equal((await send({ ...quantity(1), shipping: { minDeliveryAmount: 0 } })).code, 400);
      assert.equal((await send(quantity(4))).code, 400);
      assert.equal(mutations, first);
      assert.equal((await send(quantity(2))).result.confirmedShippingCost, 15);
      assert.equal((await send({ ...quantity(3), shippingCost: 0, total: 59.4 })).result.confirmedShippingCost, 0);
      shipping = { ...shipping, availableDays: ['Martes'], availableHours: '14:00 a 16:00' };
      const before = mutations;
      assert.equal((await send(current)).code, 400);
      assert.equal((await send(request)).code, 400);
      const tuesday = { ...request, scheduledDate: '2030-01-08' };
      assert.equal((await send(tuesday)).code, 400);
      assert.equal(mutations, before);
      assert.equal((await send(pickup)).result.confirmedShippingCost, 0);
      shipping = { ...shipping, availableHours: '12:00 a 13:00' };
      assert.equal((await send(tuesday)).result.confirmedTotal, 54.6);
      shipping = {};
      const previous = mutations;
      assert.equal((await send({ ...request, shipping: allDays })).code, 400);
      assert.equal(mutations, previous);
      assert.equal((await send(pickup)).result.confirmedShippingCost, 0);
    } finally {
      shipping = allDays;
    }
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


  await t.test('El destino viene de la tienda al guardar y nunca del comprador ni de una copia anterior', async () => {
    const previous = publicProfile;
    const button = (receipt: any) => renderToStaticMarkup(createElement(OrderContactActions, {
      storeName: 'Ejemplo', storeWhatsapp: receiptContact(receipt).storeWhatsapp, summary: 'Pedido #A', onClose() {},
    }));
    assert.doesNotMatch(button({}), /wa\.me/);
    try {
      payments.qrSimple = false;
      payments.cashOnDelivery = false;
      for (const [profile, target] of [
        [{}, ''],
        [{ phone: null, whatsapp: '   ' }, ''],
        [{ phone: '71234567' }, '59171234567'],
        [{ phone: '71234567', whatsapp: '+591 7654-3210' }, '59176543210'],
        [{ whatsapp: '+591 70000000' }, '59170000000'],
      ] as const) {
        publicProfile = profile;
        const snapshot = JSON.stringify(profile);
        const { code, result } = await send({ ...request, paymentMethod: 'acordado',
          storePhone: '70000001', storeWhatsapp: '70000002' });
        assert.equal(code, 200);
        assert.equal(result.storePhone, saved.p_checkout.storePhone);
        assert.equal(result.storeWhatsapp, saved.p_checkout.storeWhatsapp);
        assert.equal(JSON.stringify(profile), snapshot);
        const html = button(result);
        assert.match(html, /Copiar resumen/);
        assert.doesNotMatch(html, /70000001|70000002/);
        const merchant = renderToStaticMarkup(createElement(OrderDetails, {
          order: result.order, checkout: saved.p_checkout, items: [],
        }));
        if (target) {
          assert.ok(html.includes('https://wa.me/' + target + '?text=Pedido%20%23A'));
          assert.doesNotMatch(merchant, /no había un WhatsApp/);
        } else {
          assert.equal(result.storeWhatsapp, null);
          assert.doesNotMatch(html, /wa\.me|href=|70000000/);
          assert.match(merchant, /no había un WhatsApp/);
        }
      }
    } finally {
      publicProfile = previous;
      payments.qrSimple = true;
      payments.cashOnDelivery = true;
    }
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
    assert.equal((await updateOrderStatus(store, orderId, 'pagado', {status:'pendiente', updated_at: new Date().toISOString()})).success, false);
  });
});

test('Dos administradores no pueden sobrescribir la misma versión del pedido', async t => {
  const { updateOrderStatus } = await import('../src/lib/storeAdminService');
  const first = { status:'pendiente' as const, updated_at:'2026-12-01T00:00:00.123456Z' };
  let current = { ...first, status:String(first.status), id:orderId, tenant_id:store, total:54.6 };
  let writes = 0;
  const versions: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    const url = new URL(String(input));
    assert.equal(url.hostname, 'orders.invalid');
    assert.equal(init.method, 'PATCH');
    assert.equal(url.searchParams.get('id'), 'eq.' + orderId);
    assert.equal(url.searchParams.get('tenant_id'), 'eq.' + store);
    versions.push(url.searchParams.get('updated_at')!);
    if (versions.at(-1) !== 'eq.' + current.updated_at || url.searchParams.get('status') !== 'eq.' + current.status)
      return Response.json([]);
    writes++;
    current = { ...current, status:JSON.parse(String(init.body)).status, updated_at:'2026-12-02T00:00:00Z' };
    return Response.json([current]);
  });
  const done = await updateOrderStatus(store, orderId, 'completado', first);
  const stale = await updateOrderStatus(store, orderId, 'cancelado', first);
  assert.equal(done.order?.status, 'completado');
  assert.equal(stale.success, false);
  assert.match(stale.error ?? '', /pedido cambió/);
  assert.equal(writes, 1);
  assert.equal(current.status, 'completado');
  assert.deepEqual(versions, ['eq.' + first.updated_at, 'eq.' + first.updated_at]);
});

test('Vitrina sin teléfono, con caché antigua o con un propietario privado', async t => {
  const service = await import('../src/lib/storeAdminService');
  const { SUPERADMIN_STORES } = await import('../src/lib/superadminService');
  const key = 'maxinego_store_data_v4_' + store + '_profile';
  const memory = new Map<string, string>();
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {} });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, value: string) => memory.set(k, value),
  } });
  const entry = { id: store, owner: { phone: '70123456', socials: { whatsapp: '70123457' } } };
  SUPERADMIN_STORES.push(entry as any);
  t.after(() => {
    SUPERADMIN_STORES.splice(SUPERADMIN_STORES.indexOf(entry as any), 1);
    Reflect.deleteProperty(globalThis, 'window');
    Reflect.deleteProperty(globalThis, 'localStorage');
  });
  const blank = (p: { phone: string; whatsapp: string; socials: { whatsapp?: string } }) => {
    assert.equal(p.phone, '');
    assert.equal(p.whatsapp, '');
    assert.equal(p.socials.whatsapp, '');
  };
  const load = (data: any, error: any = null) => service.fetchStoreProfile(store, {
    tenantId: store, pending: Promise.resolve({ data, error }) as any,
  });
  blank(service.getStoreProfile(store));
  const cached = JSON.stringify({ phone: '+591 70000000', whatsapp: '76543210', socials: { whatsapp: '70000000' } });
  memory.set(key, cached);
  blank(service.getStorefrontPreview(store));
  blank(await load(null, { code: 'NETWORK' }));
  blank(await load({ id: 'another-store', profile: { whatsapp: '76767676' } }));
  assert.equal(memory.get(key), cached);
  blank(await load({ id: store, profile: {} }));
  blank(await load({ id: store, profile: { phone: null, whatsapp: null } }));
  blank(await load({ id: store, profile: { phone: '  ', whatsapp: ' ', socials: { whatsapp: ' ' } } }));
  const explicit = await load({ id: store, profile: { whatsapp: '+591 70000000' } });
  assert.equal(explicit.whatsapp, '+591 70000000');
  blank(service.getStorefrontPreview(store));
  blank(await load({ id: store, profile: {} }));
  const real = { phone: '76543210', whatsapp: '+591 71112222', socials: { whatsapp: '71234567' } };
  const profile = await load({ id: store, profile: real });
  assert.equal(profile.phone, real.phone);
  assert.equal(profile.whatsapp, real.whatsapp);
  assert.equal(profile.socials.whatsapp, real.socials.whatsapp);
  blank(service.getStorefrontPreview(store));
  blank(await load({ id: store, profile: {} }));
});

test('El resumen permite copia manual si el navegador deniega el portapapeles', async () => {
  let copied = '';
  assert.equal(await copyOrderSummary('Pedido', { writeText: async text => { copied = text; } }), 'done');
  assert.equal(copied, 'Pedido');
  assert.equal(await copyOrderSummary('Pedido', { writeText: async () => { throw new Error('denied'); } }), 'manual');
  assert.equal(await copyOrderSummary('Pedido', undefined), 'manual');
  assert.equal(whatsappNumber('sin teléfono'), '');
  assert.equal(whatsappNumber('   '), '');
});
