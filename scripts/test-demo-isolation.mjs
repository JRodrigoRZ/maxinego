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
  const home = read('src/components/PortalHome.tsx');
  const heroActions = home.split('hero-anim-item-4 flex')[1].split('Pilares de valor comercial')[0];
  const demoLinks = [...heroActions.matchAll(/<a\s+href="\/demos"[^>]*>[\s\S]*?<\/a>/g)];
  assert.equal(demoLinks.length, 1);
  assert.match(demoLinks[0][0], /<span>Ver demos<\/span>/);
  assert.doesNotMatch(heroActions, /Explorar tiendas/);
  assert.match(heroActions, /<span>Crear mi tienda<\/span>/);
  assert.ok(read('vite.config.ts').includes(String.raw`navigateFallbackDenylist: [/^\/demos(?:[/?]|$)/]`));
});
test('El botón al final de Demos aterriza en el formulario, no al inicio de la sección', () => {
  const footer = read('public/demos/index.html').split('<footer')[1];
  assert.match(footer, /href="\/#formulario-contacto">Creá tu tienda en MaxiNego/);
  const section = read('src/components/ContactSection.tsx');
  assert.match(section, /id="contacto"/);
  assert.match(section, /id="formulario-contacto"\s+tabIndex=\{-1\}[\s\S]*?Solicita información[\s\S]*?<form onSubmit=\{handleSubmit\}/);
  const home = read('src/components/PortalHome.tsx');
  assert.match(home, /hash === 'formulario-contacto'[\s\S]{0,250}scrollIntoView/);
});
test('La vitrina ficticia solo usa sus archivos y no abre servicios externos', () => {
  const files = ['index.html', 'app.mjs', 'model.mjs'];
  for (const name of files) {
    const raw = read('public/demos/la-plancha/' + name);
    // Open Graph URLs and the canonical link are metadata, not runtime
    // requests. Ignore only the approved origin and paths, in the head.
    const content = name === 'index.html'
      ? raw.replace(/<head>[\s\S]+?<\/head>/, head => head
          .replace(/<meta (?:property="og:(?:url|image)"|name="twitter:image") content="https:\/\/www\.maxinego\.app\/(?:demos\/la-plancha|assets\/share\/demo-la-plancha-v1\.jpg)">/g, '')
          .replace(/<link rel="canonical" href="https:\/\/www\.maxinego\.app\/demos\/la-plancha">/g, ''))
      : raw;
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
