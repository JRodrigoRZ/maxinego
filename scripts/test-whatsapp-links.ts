import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Store, StoreProfileSettings } from '../src/types';
import { whatsappNumber } from '../src/lib/orderContact';
import { tirceContact, tirceContactSource } from '../src/components/publicStore/tirce/model';

const samples = [
  ['71234567', '59171234567'], ['+591 7123-4567', '59171234567'],
  ['59171234567', '59171234567'], ['+1 (202) 555-0145', '12025550145'],
  ['001 202 555 0145', '12025550145'], ['+34 600 123 456', '34600123456'],
  ['+591 70000000', '59170000000'], ['+591 123', ''], ['+1 202555', ''],
  ['12345', ''], ['+00 00000000', ''], ['+12 1234567890123456', ''], ['sin número', ''], ['', ''],
] as const;

test('WhatsApp conserva el prefijo internacional y no crea enlaces incompletos', () => {
  for (const [input, expected] of samples) {
    assert.equal(whatsappNumber(input), expected);
    assert.equal(whatsappNumber(expected), expected);
  }
  assert.equal(tirceContact('+591 70000000'), '');
  assert.equal(tirceContact('+1 (202) 555-0145'), '12025550145');
});

test('La cabecera y los pedidos generan el mismo enlace sin cambiar el perfil', async () => {
  process.env.VITE_SUPABASE_URL = 'https://contacts.invalid';
  process.env.VITE_SUPABASE_ANON_KEY = 'test';
  const { PublicStoreHeader } = await import('../src/components/publicStore/PublicStoreHeader');
  const { OrderContactActions } = await import('../src/components/publicStore/OrderContactActions');
  const store = { name: 'Tienda', store_type: 'general' } as Store;
  for (const [whatsapp, expected] of samples) {
    const profile = Object.freeze({ name: store.name, whatsapp }) as StoreProfileSettings;
    const header = renderToStaticMarkup(createElement(PublicStoreHeader, { store, profile, schedule: [] }));
    const order = renderToStaticMarkup(createElement(OrderContactActions, {
      storeName: store.name, storeWhatsapp: whatsapp, summary: 'Resumen', onClose() {},
    }));
    for (const html of [header, order]) {
      const links = Array.from(html.matchAll(/href="https:\/\/wa\.me\/([^"?]*)/g), match => match[1]);
      assert.deepEqual(links, expected ? [expected] : []);
    }
    assert.equal(profile.whatsapp, whatsapp);
  }
});

test('Tirce conserva el indicador internacional para reserva e historial y excluye el ejemplo', () => {
  for (const [raw, expected] of [
    ['+47 12 34 56', '47123456'], ['0047 12 34 56', '47123456'],
    ['71234567', '59171234567'], ['+59170000000',''], ['70000000',''], ['',''],
  ]) {
    const original = tirceContactSource(raw);
    assert.equal(tirceContact(original), expected);
    assert.equal(whatsappNumber(original), expected);
  }
  assert.equal(tirceContactSource('70000000', '+47 12 34 56'), '+47 12 34 56');
});
