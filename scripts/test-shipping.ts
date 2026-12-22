import test from 'node:test';
import assert from 'node:assert/strict';
import { coversDeliverySlot, deliveryQuote, readShipping, shippingError, shippingHours,
  shippingSettingsError, shippingWindow } from '../src/lib/shipping';

const saved = {
  offersShipping: true, shippingType: 'fixed' as const, fixedCost: 15, minOrderAmount: 50,
  maxOrderAmount: 80, availableDays: ['Martes'], availableHours: '11:30 a 15:00 y 18:30 a 22:00',
};
const tuesday = '2030-01-08';
const at = (time: string) => Date.parse(tuesday + 'T' + time + ':00-04:00');
const now = at('12:00');
const immediate = { deliveryMethod: 'delivery' as const, isScheduled: false };

test('La lectura conserva el umbral anterior y no altera los datos guardados', () => {
  const copy = structuredClone(saved);
  const settings = readShipping(saved);
  assert.deepEqual(saved, copy);
  assert.equal(settings.minDeliveryAmount, 0);
  assert.equal(shippingError(settings, 40, immediate, now), null);
  assert.equal(deliveryQuote(settings, 40, now).cost, 15);
  assert.equal(deliveryQuote(settings, 50, now).cost, 0);
  assert.equal(deliveryQuote(settings, 60, now).cost, 0);
  assert.match(shippingError(settings, 100, immediate, now)!, /máximo/);
});

test('Mínimo y máximo inclusivos, tarifa fija independiente y retiro siempre sin reparto', () => {
  const settings = { ...saved, minDeliveryAmount: 40 };
  assert.match(shippingError(settings, 39.99, immediate, now)!, /mínimo/);
  for (const subtotal of [40, 49.99, 50, 80]) {
    assert.equal(shippingError(settings, subtotal, immediate, now), null);
    assert.equal(deliveryQuote(settings, subtotal, now).cost, subtotal < 50 ? 15 : 0);
  }
  assert.match(shippingError(settings, 80.01, immediate, now)!, /máximo/);
  assert.equal(deliveryQuote({ ...settings, minOrderAmount: 0 }, 75, now).cost, 15);
  assert.equal(deliveryQuote({ ...settings, shippingType: 'free' }, 40, now).cost, 0);
  for (const subtotal of [0, 90]) {
    assert.equal(shippingError(settings, subtotal, { deliveryMethod: 'pickup', isScheduled: false }, at('23:00')), null);
  }
});

test('Hora boliviana, aperturas, pausa, cierre y día de reparto', () => {
  for (const time of ['11:29', '15:00', '17:00', '22:00']) {
    assert.ok(shippingError(saved, 40, immediate, at(time)), time);
  }
  for (const time of ['11:30', '14:59', '18:30', '21:59']) {
    assert.equal(shippingError(saved, 40, immediate, at(time)), null, time);
  }
  assert.ok(shippingError(saved, 40, immediate, now - 86400000));
  assert.ok(coversDeliverySlot(saved, tuesday, '11:30 - 15:00'));
  assert.ok(!coversDeliverySlot(saved, tuesday, '14:30 - 18:45'));
  assert.ok(!coversDeliverySlot(saved, '2030-01-07', '12:00 - 13:00'));
  assert.equal(shippingHours('9:00 - 12:00, 13:00 – 20:30').length, 2);
});

test('Solo ofrecer fechas y franjas que cumplan ambas configuraciones', () => {
  const schedule = { enabled: true, minAdvanceHours: 3, maxAdvanceDays: 5,
    availableSlots: ['10:00 - 12:00','12:00 - 13:00','14:00 - 16:00','19:00 - 20:00'] };
  const slots = shippingWindow(saved, schedule, now - 86400000)!;
  assert.deepEqual(slots.dates, [tuesday]);
  assert.deepEqual(slots.slotsFor(tuesday), ['12:00 - 13:00','19:00 - 20:00']);
  assert.deepEqual(slots.slotsFor('2030-01-07'), []);
  assert.deepEqual(shippingWindow(saved, schedule, now)?.slotsFor(tuesday), ['19:00 - 20:00']);
  assert.equal(shippingWindow(saved, schedule, at('20:00')), null);
  assert.equal(shippingWindow(saved, { ...schedule, availableSlots: [] }, now), null);
  assert.equal(shippingWindow(saved, { ...schedule, enabled: false }, now), null);
});

test('Datos vacíos, deshabilitados o inválidos no activan reparto automático', () => {
  for (const raw of [null, {}, { ...saved, offersShipping: false }, { ...saved, availableDays: [] },
    { ...saved, availableHours: '11:00 a 09:00' }, { ...saved, availableHours: 'mañana' },
    { ...saved, minDeliveryAmount: 81 }, { ...saved, fixedCost: -1 }]) {
    assert.equal(readShipping(raw).offersShipping, false);
    assert.ok(shippingError(readShipping(raw), 50, immediate, now));
  }
  assert.ok(shippingSettingsError({ ...saved, minDeliveryAmount: -1 }));
  assert.ok(shippingSettingsError({ ...saved, availableHours: '11:00 a 12:00 y error' }));
});

test('Una lectura vacía sustituye la caché anterior y guardar exige una fila confirmada', async t => {
  process.env.VITE_SUPABASE_URL = 'https://shipping.invalid';
  process.env.VITE_SUPABASE_ANON_KEY = 'test';
  const storage = new Map<string, string>();
  const tenant = '11111111-1111-4111-8111-111111111111';
  let raw: unknown = saved;
  let writes = 0;
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    const url = new URL(input);
    assert.equal(url.host, 'shipping.invalid');
    assert.equal(url.searchParams.get('id'), 'eq.' + tenant);
    if (init.method === 'GET') return Response.json([{ id: tenant, shipping: raw }]);
    assert.equal(init.method, 'PATCH');
    const payload = JSON.parse(String(init.body));
    assert.equal(payload.shipping.minDeliveryAmount, 40);
    assert.equal(payload.shipping.minOrderAmount, 50);
    writes++;
    return Response.json(writes === 1 ? [] : [{ id: tenant }]);
  });
  const svc = await import('../src/lib/storeAdminService');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {} });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => storage.set(k, v),
  } });
  assert.equal((await svc.fetchStoreShipping(tenant)).minOrderAmount, 50);
  assert.equal(svc.getCachedStoreShipping(tenant).offersShipping, true);
  raw = {};
  assert.equal((await svc.fetchStoreShipping(tenant)).offersShipping, false);
  assert.equal(svc.getCachedStoreShipping(tenant).offersShipping, false);
  assert.equal((await svc.saveStoreShipping(tenant, { ...saved, minDeliveryAmount: 90 })).success, false);
  assert.equal(writes, 0);
  const next = { ...saved, minDeliveryAmount: 40 };
  assert.equal((await svc.saveStoreShipping(tenant, next)).success, false);
  assert.equal(svc.getCachedStoreShipping(tenant).offersShipping, false);
  assert.equal((await svc.saveStoreShipping(tenant, next)).success, true);
  assert.equal(svc.getCachedStoreShipping(tenant).minDeliveryAmount, 40);
});

test('Cotización por WhatsApp conserva horario sin crear envío web a costo cero',async()=>{
 const {readShipping,whatsappDeliverySettings,shippingSettingsError,deliveryQuote,shippingError}=await import('../src/lib/shipping');
 const quote={offersShipping:false,quoteByWhatsapp:true,shippingType:'fixed' as const,fixedCost:0,minOrderAmount:0,minDeliveryAmount:0,maxOrderAmount:0,availableDays:['Lunes','Martes'],availableHours:'18:00 a 23:59'};
 assert.equal(shippingSettingsError(quote),null);
 assert.equal(readShipping(quote).quoteByWhatsapp,true);
 assert.equal(whatsappDeliverySettings(quote)?.availableHours,'18:00 a 23:59');
 assert.notEqual(shippingSettingsError({...quote,offersShipping:true}),null);
 assert.notEqual(shippingSettingsError({...quote,availableHours:'sin horario'}),null);
 assert.match(deliveryQuote(quote,100).error??'',/se cotiza por WhatsApp/);
 assert.match(shippingError(quote,100,{deliveryMethod:'delivery',isScheduled:false})??'',/se cotiza por WhatsApp/);
 assert.equal(shippingError(quote,100,{deliveryMethod:'pickup',isScheduled:false}),null);
 const {deliveryAvailability}=await import('../src/lib/agenteMaxReplies');
 const reply=deliveryAvailability(quote,false,'Restaurante ficticio','+591 70000000');
 assert.match(reply,/envío a domicilio/);
 assert.match(reply,/18:00 a 23:59/);
 assert.match(reply,/wa\.me\/59170000000/);
 assert.doesNotMatch(reply,/gratuito|Bs 0|solo ofrece retiro/);
});
