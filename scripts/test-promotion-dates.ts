import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultPromotionDates, promotionDay, promotionPeriod } from '../src/lib/promotionDates';

const tenantId = '11111111-1111-4111-8111-111111111111';
const rows = ['2030-12-31', '2031-01-01'].map((day, i) => ({
  id: '22222222-2222-4222-8222-22222222222' + i, tenant_id: tenantId, code: i ? 'ENERO' : 'DICIEMBRE', start_date: day, end_date: day,
  discount_type: 'fixed', discount_value: 5, min_purchase: 20, is_active: true,
}));

test('El mes de la promoción se determina por la hora en Bolivia', () => {
  assert.deepEqual(defaultPromotionDates(Date.parse('2028-03-01T00:30:00Z')),
    { startDate: '2028-02-29', endDate: '2028-03-30' });
  assert.deepEqual(defaultPromotionDates(Date.parse('2031-01-01T03:59:59Z')),
    { startDate: '2030-12-31', endDate: '2031-01-30' });
});

test('Catálogo, chat y cupón coinciden al cambiar de año, sin conexiones externas', async t => {
  process.env.VITE_SUPABASE_URL = 'https://promos.invalid';
  process.env.VITE_SUPABASE_ANON_KEY = 'test';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test';
  process.env.GEMINI_API_KEY = 'test';
  let now = 0;
  let context = '';
  const queries: string[] = [];
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.host === 'generativelanguage.googleapis.com') {
      const raw = input instanceof Request ? await input.text() : String(init?.body);
      context = JSON.stringify(JSON.parse(raw).systemInstruction);
      return Response.json({ candidates: [{ content: { role: 'model', parts: [{ text: 'Prueba' }] } }] });
    }
    assert.equal(url.host, 'promos.invalid');
    if (url.pathname.endsWith('/stores')) return Response.json([{
      id: tenantId, status: 'activo', plan_id: 'pro', store_type: 'general', name: 'Ejemplo',
    }]);
    if (url.pathname.endsWith('/promotions')) {
      const q = url.searchParams;
      const day = q.get('start_date')?.slice(4) || '';
      queries.push(day);
      assert.equal(q.get('tenant_id'), 'eq.' + tenantId);
      assert.equal(q.get('is_active'), 'eq.true');
      assert.equal(q.get('start_date'), 'lte.' + day);
      assert.equal(q.get('end_date'), 'gte.' + day);
      return Response.json(rows.filter(p => p.start_date <= day && day <= p.end_date), {
        headers: { 'Content-Range': '0-0/1' },
      });
    }
    return Response.json([], { headers: { 'Content-Range': '*/0' } });
  });
  const { default: catalog } = await import('../api/promotions/active');
  const { default: chat } = await import('../api/chat');
  const response = {
    setHeader() {},
    status(code: number) { return { json: (body: any) => ({ code, body }) }; },
  };
  for (const time of ['19:59:59', '20:00:00', '23:59:59', '00:00:00']) {
    const current = Number(time === '00:00:00');
    const { start_date: day, code } = rows[current];
    now = Date.parse(day + 'T' + time + '-04:00');
    queries.length = 0;
    context = '';
    assert.equal(promotionDay(), day);
    assert.equal(promotionPeriod(day, day), 'current');
    assert.equal(promotionPeriod(rows[1-current].start_date, rows[1-current].end_date),
      current ? 'expired' : 'upcoming');
    const result = await catalog({ method: 'GET', query: { tenantId } }, response);
    assert.equal(result.code, 200);
    assert.deepEqual(result.body.promotions.map((p: any) => p.code), [code]);
    const reply = await chat({ method: 'POST', body: { tenantId, message: '¿Hay cupones?' } }, response);
    assert.equal(reply.code, 200);
    assert.deepEqual(queries, [day, day]);
    assert.ok(context.includes(code));
    assert.ok(!context.includes(rows[1-current].code));
  }
});

test('El resumen descuenta hasta las 23:59 de Bolivia y avisa al vencer', async t => {
  process.env.VITE_SUPABASE_URL = 'https://promos.invalid';
  process.env.VITE_SUPABASE_ANON_KEY = 'test';
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('Sin conexión'); });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => null } });
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { AuthProvider } = await import('../src/context/AuthContext');
  const { CheckoutModal } = await import('../src/components/publicStore/CheckoutModal');
  let now = 0;
  t.mock.method(Date, 'now', () => now);
  const props = {
    store: { id: tenantId, name: 'Prueba' }, profile: {}, shippingSettings: { offersShipping: false },
    scheduledSettings: { enabled: false }, paymentSettings: {}, items: [{ price: 25, quantity: 1 }],
    initialPromotion: { code: 'DICIEMBRE', isActive: true, discountType: 'fixed', discountValue: 5,
      startDate: '2030-12-31', endDate: '2030-12-31' },
    onClose() {}, onOrderCompleted() {},
  };
  for (const instant of ['2031-01-01T00:00:00Z','2031-01-01T03:59:59Z','2031-01-01T04:00:00Z']) {
    now = Date.parse(instant);
    const html = renderToStaticMarkup(createElement(AuthProvider, null, createElement(CheckoutModal, props as any)));
    const expired = instant.endsWith('04:00:00Z');
    assert.ok(html.includes('Confirmar Pedido • Bs ' + (expired ? '25.00' : '20.00')));
    assert.equal(html.includes('El cupón ya no está vigente'), expired);
    assert.equal(html.includes('aplicado con éxito'), !expired);
  }
});
