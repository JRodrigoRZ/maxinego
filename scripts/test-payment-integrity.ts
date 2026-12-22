import test from 'node:test';
import assert from 'node:assert/strict';
import { pendingOrder } from '../src/lib/orderAttempt';

const tenant = '11111111-1111-4111-8111-111111111111';
const version = '2026-11-10T12:00:00Z';
const qr = { qrSimple: true, qrImageUrl: 'https://store.invalid/current', cashOnDelivery: false, bankTransfer: false };
const store = { id: tenant, updated_at: version, status: 'activo', plan_id: 'pro', store_type: 'general', name: 'Ejemplo',
  payment_settings: qr, scheduled_orders: {}, profile: {} };

process.env.VITE_SUPABASE_URL = 'https://store.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test';
process.env.VITE_SUPABASE_ANON_KEY = 'test';

test('El intento pendiente se reutiliza solo para el mismo comprador, tienda y carrito', async () => {
  const memory = new Map<string, string>();
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    getItem: (k: string) => memory.get(k), removeItem: (k: string) => memory.delete(k),
    setItem: (k: string, v: string) => memory.set(k, v),
  } });
  try {
    for (const buyer of [undefined, 'buyer']) {
      const first = await pendingOrder(tenant, buyer, 'private-intent', 'first');
      const again = await pendingOrder(tenant, buyer, 'private-intent', 'repeat');
      assert.equal(again.id, first.id);
      assert.equal((await pendingOrder(tenant, 'other', 'private-intent', 'other')).id, 'other');
      assert.equal((await pendingOrder('store2', buyer, 'private-intent', 'shop')).id, 'shop');
      assert.equal((await pendingOrder(tenant, buyer, 'other-items', 'changed')).id, 'changed');
      assert.ok(!JSON.stringify([...memory]).includes('private-intent'));
      again.finish();
      const fresh = await pendingOrder(tenant, buyer, 'private-intent', 'fresh');
      assert.equal(fresh.id, 'fresh');
      fresh.finish();
    }
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'sessionStorage', descriptor);
    else Reflect.deleteProperty(globalThis, 'sessionStorage');
  }
});

test('Lecturas estrictas, escrituras con versión y eliminación de QR verificada', async t => {
  let mode = 'ok';
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    const url = new URL(input);
    assert.equal(url.hostname, 'store.invalid');
    assert.equal(url.searchParams.get('id'), 'eq.' + tenant);
    if (mode === 'offline') return Response.json({message: 'offline'}, {status: 403});
    if (init.method !== 'PATCH') return Response.json(store);
    assert.equal(url.searchParams.get('updated_at'), 'eq.' + version);
    if (mode === 'empty') return Response.json([]);
    const body = JSON.parse(String(init.body));
    return Response.json({ ...store, ...body, ...(mode === 'old' ? {payment_settings: qr} : {}) });
  });
  const api = await import('../src/lib/storeAdminService');
  const original = await api.readCheckoutSetting(tenant, 'payment_settings');
  const schedule = await api.readCheckoutSetting(tenant, 'scheduled_orders');
  const remove = () => api.saveStorePaymentSettings(tenant, {...original.value, qrImageUrl:null}, original.version);
  mode = 'offline';
  await assert.rejects(api.readCheckoutSetting(tenant, 'payment_settings'));
  await assert.rejects(api.readCheckoutSetting(tenant, 'scheduled_orders'));
  mode = 'empty';
  assert.equal((await remove()).success, false);
  assert.equal((await api.saveStoreScheduledOrders(tenant, schedule.value, schedule.version)).success, false);
  mode = 'old';
  assert.equal((await remove()).success, false);
  mode = 'ok';
  assert.equal((await remove()).success, true);
  assert.equal((await api.saveStoreScheduledOrders(tenant, schedule.value, schedule.version)).success, true);
});

test('El chat distingue consultas y confirmación sin divulgar destinos al modelo', async t => {
  let context = '';
  process.env.GEMINI_API_KEY = 'test';
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.hostname === 'generativelanguage.googleapis.com') {
      const raw = input instanceof Request ? await input.text() : String(init?.body);
      context = JSON.stringify(JSON.parse(raw).systemInstruction);
      return Response.json({candidates:[{content:{role:'model',parts:[{text:'Su pedido queda anotado.'}]}}]});
    }
    assert.equal(url.hostname, 'store.invalid');
    return Response.json(url.pathname.endsWith('/stores') ? [store] : [], {headers:{'Content-Range':'*/0'}});
  });
  const {default: chat} = await import('../api/chat');
  const request = (message: string) => chat({method:'POST',body:{tenantId:tenant, message,
      qrImageUrl:'https://store.invalid/old'}}, {setHeader(){},status(code: number){
    assert.equal(code,200);
    return {json:(body:any)=>body.reply};
  }});
  for (const message of ['Hola', '¿Puedo pagar por QR?', 'Confirmar el pedido']) {
    const reply = await request(message);
    assert.match(reply,message==='Hola'?/información confirmada/:message.includes('QR')?/aceptamos pagos por QR/i:/carrito/);
    assert.doesNotMatch(reply,/anotado|https:|data:image/);
  }
  assert.match(context,/sin oferta/);
  assert.doesNotMatch(context,/store\.invalid|QR o Efectivo|queda anotado/);
  delete process.env.GEMINI_API_KEY;
  assert.match(await request('QR'),/aceptamos pagos por QR/i);
});

test('El chat busca en todas las páginas y distingue selección, interrupción, fallo y catálogo vacío', async t => {
  process.env.GEMINI_API_KEY = 'test';
  let scenario = 'all', context = '';
  let modelCalls = 0;
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.hostname === 'generativelanguage.googleapis.com') {
      const raw = input instanceof Request ? await input.text() : String(init?.body);
      context = JSON.stringify(JSON.parse(raw).systemInstruction);
      modelCalls++;
      return Response.json({candidates:[{content:{role:'model',parts:[{text:'Consulta procesada.'}]}}]});
    }
    assert.equal(url.hostname, 'store.invalid');
    if (url.pathname.endsWith('/stores')) return Response.json([{ ...store, store_type:'servicios', slug:'local' }]);
    assert.equal(url.searchParams.get('tenant_id'), 'eq.' + tenant);
    const products = url.pathname.endsWith('/products');
    const professionals = url.pathname.endsWith('/professionals');
    const from = Number(url.searchParams.get('offset'));
    if (products && (scenario === 'fail' || (scenario === 'partial' && from))) {
      return Response.json({message:'Fallo simulado'}, {status:403});
    }
    const count = scenario === 'empty' ? 0 : products ? 81 : professionals ? 21 : 0;
    const rows = Array.from({length:Math.min(20, count - from)}, (_, i) => ({
      id:String(from+i+1), name:(products?'Artículo ':'Persona ') + (from+i+1), price:25, attributes:{},
    }));
    return Response.json(rows, {headers:{'Content-Range':count ? from+'-'+(from+rows.length-1)+'/'+count : '*/0'}});
  });
  const {default: chat} = await import('../api/chat');
  const ask = () => chat({method:'POST',body:{tenantId:tenant,message:'¿Artículo 81 y persona 21?'}},
    {setHeader(){},status(code:number){assert.equal(code,200);return {json:(body:any)=>body}}});
  assert.match((await ask()).reply,/Ver catálogo/);
  assert.match(context,/Artículo 81/);
  assert.match(context,/Persona 21/);
  assert.match(context,/Selección parcial/);
  scenario = 'partial';
  const interrupted = await ask();
  assert.equal(interrupted.retry, true);
  assert.match(interrupted.reply, /parte de la información/);
  scenario = 'fail';
  assert.match((await ask()).reply, /no está disponible/);
  assert.equal(modelCalls,1);
  scenario = 'empty';
  assert.equal((await ask()).retry, undefined);
  assert.match(context, /no hay servicios/);
  assert.match(context, /no hay profesionales/);
  assert.equal(modelCalls,2);
  delete process.env.GEMINI_API_KEY;
});
