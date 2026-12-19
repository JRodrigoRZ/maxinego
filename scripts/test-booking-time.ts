import test from 'node:test';
import assert from 'node:assert/strict';
import { bookingClock, bookingDateLabel, isFutureSlot, validBookingDate, validBookingTime } from '../src/lib/bookingTime';

test('Bolivia cambia de día a medianoche, no a las 20:00', () => {
  const evening = bookingClock(Date.parse('2031-01-01T00:00:00Z'));
  assert.deepEqual(evening, { today: '2030-12-31', tomorrow: '2031-01-01', time: '20:00' });
  assert.equal(bookingClock(Date.parse('2031-01-01T03:59:59Z')).today, '2030-12-31');
  assert.deepEqual(bookingClock(Date.parse('2031-01-01T04:00:00Z')),
    { today: '2031-01-01', tomorrow: '2031-01-02', time: '00:00' });
  assert.equal(isFutureSlot(evening.today, '20:00', evening), false);
  assert.equal(isFutureSlot(evening.today, '20:15', evening), true);
  assert.equal(isFutureSlot(evening.tomorrow, '00:00', evening), true);
});

test('WhatsApp diferencia hoy, mañana y fechas posteriores incluso en año bisiesto', () => {
  const clock = bookingClock(Date.parse('2028-02-29T02:00:00Z'));
  assert.equal(bookingDateLabel('2028-02-28', clock), 'Hoy (2028-02-28)');
  assert.equal(bookingDateLabel('2028-02-29', clock), 'Mañana (2028-02-29)');
  assert.equal(bookingDateLabel('2028-03-02', clock), '2028-03-02');
  assert.ok(validBookingDate('2028-02-29'));
  assert.ok(!validBookingDate('2029-02-29'));
  assert.ok(validBookingTime('23:59'));
});

test('El servidor rechaza horas vencidas o imposibles sin escribir en Supabase', async t => {
  process.env.VITE_SUPABASE_URL = 'https://booking.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test';
  const tenantId = '11111111-1111-4111-8111-111111111111';
  const serviceId = '22222222-2222-4222-8222-222222222222';
  const professionalId = '33333333-3333-4333-8333-333333333333';
  const calls: string[] = [];
  let now = Date.parse('2030-01-07T14:00:10Z');
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const table = new URL(String(url)).pathname.split('/').pop()!;
    calls.push(table);
    if (table === 'stores') return Response.json([{ id: tenantId, status: 'activo' }]);
    if (table === 'products') return Response.json([{ id: serviceId, tenant_id: tenantId, name: 'Consulta',
      status: 'activo', is_available: true, attributes: { is_service: true, duration_minutes: 45 } }]);
    now += 60_000;
    return Response.json([{ id: professionalId, tenant_id: tenantId, name: 'Prueba', is_active: true,
      service_ids: [serviceId], schedule: [{ dayOfWeek: 1, isOpen: true, startTime: '09:00', endTime: '17:00' }] }]);
  });
  const { default: handler } = await import('../api/appointments/create-appointment');
  async function submit(date: string, time: string) {
    const body = { tenantId, serviceId, professionalId, date, time, customerName: 'Prueba', customerPhone: '00000000' };
    return handler({ method: 'POST', body }, {
      setHeader() {}, status(code: number) { return { json: (data: any) => ({ code, ...data }) }; },
    });
  }
  for (const [date, time] of [['2030-01-06', '16:00'], ['2030-01-07', '09:59'], ['2030-01-07', '10:00'],
    ['2030-02-30', '10:00'], ['2030-01-08', '24:00'], ['2030-01-08', '09:60']]) {
    assert.equal((await submit(date, time)).code, 400);
    assert.deepEqual(calls, []);
  }
  const expired = await submit('2030-01-07', '10:01');
  assert.equal(expired.code, 400);
  assert.match(expired.error, /hora de Bolivia/);
  assert.deepEqual(calls.sort(), ['products', 'professionals', 'stores']);
});
