import test from 'node:test';
import assert from 'node:assert/strict';
import { checkoutError, checkoutPayments, orderWindow, validDeliverySlot } from '../src/lib/checkoutOptions';

const now = Date.parse('2030-01-01T00:00:00Z'); // 31 de diciembre, 20:00 en Bolivia
const schedule = { enabled: true, minAdvanceHours: 2, maxAdvanceDays: 2,
  availableSlots: ['10:00 - 11:00', '21:59 - 22:59', '22:00 - 23:00'] };

test('El inicio respeta el plazo exacto y el máximo usa la fecha boliviana', () => {
  const window = orderWindow(schedule, now)!;
  assert.equal(window.minDate, '2029-12-31');
  assert.equal(window.maxDate, '2030-01-02');
  assert.deepEqual(window.slotsFor('2029-12-31'), ['22:00 - 23:00']);
  assert.deepEqual(window.slotsFor('2030-01-02'), schedule.availableSlots);
  assert.deepEqual(window.slotsFor('2030-01-03'), []);
  assert.equal(orderWindow(schedule, now + 1)?.minDate, '2030-01-01');
  assert.equal(orderWindow({ ...schedule, minAdvanceHours: 72 }, now), null);
});

test('Las franjas inválidas, vacías o deshabilitadas no se ofrecen', () => {
  for (const slot of ['hora', '12:00 - 11:00', '12:00 - 12:00', '24:00 - 25:00', '11:60 - 13:00']) {
    assert.equal(validDeliverySlot(slot), false);
  }
  assert.equal(orderWindow({ ...schedule, availableSlots: [] }, now), null);
  assert.equal(orderWindow({ ...schedule, enabled: false }, now), null);
  assert.equal(orderWindow(null, now), null);
});

test('WhatsApp solo coordina pagos cuando no hay método habilitado', () => {
  assert.deepEqual(checkoutPayments({ qrSimple: true, qrImageUrl: ' ' }), ['acordado']);
  assert.deepEqual(checkoutPayments({ qrSimple: false, qrImageUrl: 'qr', bankTransfer: true }), ['transferencia']);
  const order = { isScheduled: false, paymentMethod: 'acordado' };
  assert.equal(checkoutError(order, {}, null, now), null);
  assert.ok(checkoutError(order, { cashOnDelivery: true }, null, now));
  assert.ok(checkoutError({ ...order, paymentMethod: 'contra_entrega' }, {}, null, now));
  assert.equal(checkoutError({ ...order, paymentMethod: 'transferencia' }, { bankTransfer: true }, null, now), null);
});
