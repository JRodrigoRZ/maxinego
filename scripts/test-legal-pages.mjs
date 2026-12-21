import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const get = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const origin = 'https://www.maxinego.app';
const terms = '/terminos-y-condiciones';
const privacy = '/privacidad';
const pages = Object.fromEntries([terms, privacy].map(route => [route, get('public/assets/legal' + route + '.html')]));

test('legal pages have public HTML before the SPA fallback and canonical URLs', () => {
  const routes = JSON.parse(get('vercel.json')).rewrites;
  const fallback = routes.findIndex(r => r.source === '/(.+)');
  assert.ok(fallback > 0);
  for (const [route, html] of Object.entries(pages)) {
    const index = routes.findIndex(r => r.source === route);
    assert.ok(index >= 0 && index < fallback);
    assert.equal(routes[index].destination, '/assets/legal' + route + '.html');
    assert.ok(html.includes(`<link rel="canonical" href="${origin}${route}">`));
    assert.ok(html.includes('datetime="2026-12-21"'));
    assert.doesNotMatch(html, /noindex|Vista previa interna|No publicada|\[Completar|<script\b|<iframe\b/i);
    assert.ok(html.includes('mailto:administracion@maxinego.app'));
    const alternate = '/demos/legal' + route;
    assert.deepEqual(routes.find(r => r.source === alternate), {
      source: alternate, destination: '/assets/legal' + route + '.html',
    });
    assert.ok(routes.findIndex(r => r.source === alternate) < fallback);
    assert.ok(html.includes('href="/demos/legal' + (route === terms ? privacy : terms) + '"'));
  }
});

test('legal footers link to both pages without removing the existing demo contact CTA', () => {
  for (const file of ['src/components/Footer.tsx', 'public/demos/index.html']) {
    for (const route of Object.keys(pages)) assert.ok(get(file).includes(`href="${route}"`));
  }
  assert.ok(get('public/demos/index.html').includes('href="/#formulario-contacto"'));
});

test('published copy reflects the approved billing criteria without unverified deletion promises', () => {
  assert.match(pages[terms], /transferencia bancaria/);
  assert.match(pages[terms], /en hasta 24 horas/);
  assert.match(pages[terms], /empieza el día en que Administración confirma el pago/);
  assert.match(pages[terms], /72 horas corridas/);
  for (const str of ['WhatsApp', 'Google Gemini', 'Conservación de datos']) assert.ok(pages[privacy].includes(str));
  assert.doesNotMatch(pages[privacy], /30 días|90 días|12 meses/);
});

test('Workbox excludes the legal documents, not similar store slugs', () => {
  const line = get('vite.config.ts').split('\n').find(l => l.includes('navigateFallbackDenylist:'));
  const rule = /^\/(?:terminos-y-condiciones|privacidad)\/?(?:\?|$)/;
  assert.ok(line?.includes(rule.toString()));
  for (const path of [terms, privacy]) {
    for (const suffix of ['', '?ref=home', '/', '/?ref=home']) assert.ok(rule.test(path + suffix));
    assert.ok(!rule.test(path + '-tienda'));
    assert.ok(!rule.test('/tienda' + path));
  }
});
