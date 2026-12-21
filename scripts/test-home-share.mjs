import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { renderHomeShareHtml } from './home-share.mjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('homepage social copy is early, unique, and leaves the app shell unchanged', () => {
  const shell = read('index.html');
  const page = renderHomeShareHtml(shell);
  const title = page.match(/<title>([^<]+)<\/title>/)[1];
  const desc = page.match(/name="description" content="([^"]+)"/)[1];
  assert(title.length < 60 && desc.length < 150);
  assert.match(shell, /og:image" content="https:\/\/www\.maxinego\.app\/pwa-512x512\.png"/);
  for (const name of ['title', 'description', 'url', 'type', 'image']) {
    const tag = 'property="og:' + name + '"';
    assert.equal(page.split(tag).length, 2);
    assert(page.indexOf(tag) < page.indexOf('name="keywords"'));
  }
  assert.match(page, /property="og:image" content="https:\/\/www\.maxinego\.app\/assets\/share\/maxinego-portada-v1\.jpg"/);
  assert.match(page, /name="twitter:card" content="summary_large_image"/);
  assert.equal(page.split('</head>')[1], shell.split('</head>')[1]);
});

test('only the root rewrite serves the new social copy and preserves other routes', () => {
  const { rewrites } = JSON.parse(read('vercel.json'));
  const root = rewrites.find(r => r.source === '/');
  assert.equal(root.destination, '/assets/share/home.html');
  assert.deepEqual(root.missing.map(x => x.key), ['pwa_slug', 'tienda', 'pwa_admin']);
  assert.equal(rewrites.find(r => r.source === '/tienda/:slug').destination, '/api/store-page?slug=:slug');
  assert.equal(rewrites.find(r => r.source === '/demos').destination, '/demos/index.html');
  assert.equal(rewrites.at(-1).destination, '/index.html');
});
