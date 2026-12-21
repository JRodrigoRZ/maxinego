import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import test from 'node:test';
import { products, addLine, summarize } from '../public/demos/la-plancha/model.mjs';
const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');

test('Las demos tienen rutas independientes y una entrada en la portada', () => {
  const { rewrites } = JSON.parse(read('vercel.json'));
  assert.deepEqual(rewrites.slice(0, 2), [
    { source: '/demos', destination: '/demos/index.html' },
    { source: '/demos/la-plancha', destination: '/demos/la-plancha/index.html' },
  ]);
  assert.match(read('src/components/PortalHome.tsx'), /href="\/demos"[\s\S]{0,450}Ver demos/);
  assert.ok(read('vite.config.ts').includes(String.raw`navigateFallbackDenylist: [/^\/demos(?:[/?]|$)/]`));
});
test('La vitrina ficticia solo usa sus archivos y no abre servicios externos', () => {
  const files = ['index.html', 'app.mjs', 'model.mjs'];
  for (const name of files) {
    const content = read('public/demos/la-plancha/' + name);
    assert.doesNotMatch(content, /https?:\/\/|fetch\s*\(|XMLHttpRequest|\/api\/|navigator\.sendBeacon|window\.open|localStorage|sessionStorage/i);
    for (const [, file] of content.matchAll(/\/demos\/la-plancha\/([\w.-]+)/g)) {
      assert.ok(existsSync(new URL('../public/demos/la-plancha/' + file, import.meta.url)), file);
    }
  }
  assert.match(read('public/demos/la-plancha/index.html'), /Tienda ficticia · Sin pedidos reales/);
  assert.match(read('public/demos/la-plancha/index.html'), /Agente Max/);
});
test('El ejemplo del carrito incluye cheddar y delivery y se mantiene simulado', () => {
  const lines = [];
  addLine(lines, products.find(p => p.id === 'doble'), ['queso']);
  assert.deepEqual(summarize(lines, 'delivery'), { subtotal: 40, shipping: 10, total: 50 });
  assert.match(read('public/demos/la-plancha/app.mjs'), /No se guardó ni se envió ningún pedido/);
});
