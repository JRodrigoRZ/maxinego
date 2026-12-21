import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAlertDelivery } from '../src/lib/adminAlertEvents';

test('descarta eventos anteriores, vencidos y fechados en el futuro', () => {
  const deliver = createAlertDelivery();
  const now = 200_000;
  const order = (id: string, createdAt: number) => ({ id, createdAt, kind: 'order' as const });
  assert.deepEqual(deliver([order('old', 150_000), order('future', 201_000)], 160_000, now), []);
  assert.deepEqual(deliver([order('stale', 79_000)], 0, now), []);
});

test('agrupa avisos y distingue pedidos de citas aunque compartan identificador', () => {
  const deliver = createAlertDelivery();
  const order = { id: 'a', createdAt: 190_000, kind: 'order' as const };
  const order2 = { ...order, id: 'b' };
  const appointment = { ...order, kind: 'appointment' as const };
  assert.deepEqual(deliver([order, order2, appointment], 170_000, 200_000), ['order', 'appointment']);
  assert.deepEqual(deliver([order2, order, appointment], 170_000, 210_000), []);
  assert.deepEqual(deliver([{ ...order, id: 'c' }], 170_000, 210_000), ['order']);
});
