import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { slots, estimate } from '../public/demos/banda-verde/model.mjs';
const day = '2030-01-05';
test('Banda Verde: turno cruzando medianoche, mesa independiente y liberación', () => {
  const order = { day, table: '01', start: 1410, end: 1470, status: 'Pendiente' };
  const starts = slots(day, '01', 60, []);
  assert.equal(starts.length, 45);
  assert.equal(starts.at(-1).end, 27 * 60);
  const availability = (table, start, status) => slots(day, table, 60, [{ ...order, status }]).find(x => x.start === start).available;
  assert.equal(availability('01', 1440, 'Pendiente'), false);
  assert.equal(availability('01', 1470, 'Pendiente'), true);
  assert.equal(availability('02', 1440, 'Pendiente'), true);
  assert.equal(availability('01', 1410, 'Rechazada'), true);
  assert.equal(estimate('02', 90), 45);
});
test('Banda Verde: ruta pública y archivos locales, sin backend en la demo', () => {
  const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
  assert.ok(read('../public/demos/index.html').includes('href="/demos/banda-verde"'));
  assert.ok(JSON.parse(read('../vercel.json')).rewrites.some(x => x.source === '/demos/banda-verde' && x.destination === '/demos/banda-verde/index.html'));
  const html = read('../public/demos/banda-verde/index.html');
  const app = read('../public/demos/banda-verde/app.mjs');
  assert.ok(html.includes('Sin reservas reales'));
  assert.ok(html.includes('src="/demos/banda-verde/app.mjs"'));
  assert.ok(app.includes('src="/demos/banda-verde/billar-estado.mp4"'));
  assert.doesNotMatch(app, /\b(fetch|localStorage|sessionStorage|XMLHttpRequest|supabase)\b/);
});
