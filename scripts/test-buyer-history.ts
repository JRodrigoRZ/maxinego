import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

test('Historial de comprador con sesiones simuladas', async t => {
  process.env.VITE_SUPABASE_URL = 'https://historial.invalid';
  process.env.VITE_SUPABASE_ANON_KEY = 'test';
  const { buyerPage, buyerHeaders } = await import('../src/lib/buyerHistory');
  const { supabase } = await import('../src/lib/supabase');
  const { BuyerReceipt } = await import('../src/components/publicStore/BuyerHistory');
  const cart = await import('../src/components/publicStore/cartStorage');
  const store = 'tienda-a';
  const appointment = { id: 'cita', tenantId: store, tenant_id: store, serviceName: 'Consulta',
    professionalName: 'Profesional', date: '2031-01-02', time: '10:00', durationMinutes: 45,
    storeName: 'Tienda', status: 'confirmed', createdAt: '2030-12-20T10:00:00Z' };
  let device = new Map<string,string>();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (k: string) => device.get(k) ?? null, setItem: (k: string, v: string) => device.set(k, v),
  } });
  t.after(() => { Reflect.deleteProperty(globalThis, 'localStorage'); });
  let account = 'comprador';
  let entries: any[] = [appointment];
  let error = false;
  t.mock.method(supabase.auth, 'getSession', async () => ({
    data: { session: { user: { id: account }, access_token: 'simulado' } }, error: null,
  }));
  t.mock.method(supabase, 'rpc', async (name: string, params: any) => {
    assert.equal(name, 'buyer_history');
    assert.deepEqual(Object.keys(params).sort(), ['p_before','p_before_id','p_kind','p_tenant_id']);
    if (error) return { error: { message: 'Offline' }, data: null };
    return { data: { buyerId: account, kind: params.p_kind, entries, hasMore: false }, error: null };
  });
  await t.test('Los comprobantes guardados traducen los tres estados y no mezclan comercios', () => {
    for (const [status, expected] of [['pending','pendiente'],['confirmed','confirmada'],['rejected','rechazada'],
      ['pendiente','pendiente'],['rechazada','rechazada'],['confirmada','confirmada']]) {
      cart.recordCustomerAppointment({ ...appointment, status } as any);
      assert.equal(cart.getCustomerAppointments(store)[0].status, expected);
      assert.equal(cart.getCustomerAppointments('tienda-b').length, 0);
    }
  });
  await t.test('Otro dispositivo sin almacenamiento consulta la decisión actual de la cuenta', async () => {
    device = new Map();
    for (const [status, label] of [['confirmed','Confirmada'],['rejected','Rechazada'],['pending','Pendiente']]) {
      entries = [{ ...appointment, status }];
      const page = await buyerPage(account, 'appointments', store);
      const view = renderToStaticMarkup(createElement(BuyerReceipt, { tab: 'appointments', entry: page.entries[0] }));
      assert.ok(view.includes(label));
      assert.equal(device.size, 0);
    }
  });
  await t.test('Los pedidos incluyen líneas y total, una consulta fallida no equivale a una lista vacía', async () => {
    const row = { id: 'pedido', orderNumber: 'ORD-1', status: 'pagado', total: 20, tenantId: store, storeName: 'Tienda',
      createdAt: appointment.createdAt, itemCount: 1, items: [{ productName: 'Almuerzo', unitPrice: 10, quantity: 2 }] };
    entries = [row];
    const page = await buyerPage(account, 'orders', null);
    const html = renderToStaticMarkup(createElement(BuyerReceipt, { tab: 'orders', entry: page.entries[0] }));
    assert.match(html, /Pagado/);
    assert.match(html, /Almuerzo/);
    assert.match(html, /20.00/);
    await assert.rejects(buyerPage(account, 'orders', 'tienda-b'));
    entries = [{ ...row, items: [] }];
    await assert.rejects(buyerPage(account, 'orders', store));
    entries = [];
    error = true;
    await assert.rejects(buyerPage(account, 'orders', store));
    error = false;
    assert.deepEqual((await buyerPage(account, 'orders', store)).entries, []);
  });
  await t.test('Una sesión cambiada no puede guardar ni leer como la cuenta anterior', async () => {
    assert.equal((await buyerHeaders(account))?.Authorization, 'Bearer simulado');
    account = 'otra';
    assert.equal(await buyerHeaders('comprador'), null);
    await assert.rejects(buyerPage('comprador','orders',null));
    assert.equal((await buyerHeaders())?.Authorization, undefined);
    assert.equal(device.size, 0);
  });
});
