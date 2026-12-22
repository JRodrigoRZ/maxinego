import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  fetchPublicStoreSeoMetadata,
  injectStoreSeoMetadata,
  injectStoreSeoFailureMetadata,
} from '../src/lib/storeSeoService.ts';

const shell = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const store = {
  id: 'b5acd910-fdbf-4b3e-aec6-7c8ffc65fb4f',
  slug: 'sushibill',
  name: 'SushiBill',
  profile: { description: 'Descripción del comercio' },
  logo_url: '/assets/stores/sushibill-logo.webp',
};
const image = 'https://www.maxinego.app/assets/share/sushibill-v1.jpg';
const canonical = 'https://www.maxinego.app/tienda/sushibill';

const load = (row, slug = row.slug) => fetchPublicStoreSeoMetadata(slug, {
  supabaseUrl: 'https://example.test',
  supabaseAnonKey: 'test-key',
  fetchImpl: async (url) => {
    assert.equal(url.searchParams.get('slug'), 'eq.' + slug);
    assert.equal(url.searchParams.get('status'), 'in.(activo,prueba)');
    assert.ok(url.searchParams.get('select').split(',').includes('id'));
    return Response.json([row]);
  },
});

function field(html, key) {
  const actual = [...html.matchAll(/<meta\b[^>]*>/gi)].filter(m => m[0].includes(`="${key}"`));
  assert.equal(actual.length, 1, key);
  return actual[0][0].match(/content="([^"]*)"/)?.[1];
}

test('SushiBill has one coherent branded card in the initial head', async () => {
  const html = injectStoreSeoMetadata(shell, await load(store));
  assert.ok(html.includes(`<link rel="canonical" href="${canonical}" />`));
  const head = html.split('</head>')[0];
  for (const [og, twitter, expected] of [
    ['og:url', 'twitter:url', canonical],
    ['og:title', 'twitter:title', 'SushiBill | Bandejas y combos de sushi'],
    ['og:image', 'twitter:image', image],
  ]) {
    assert.equal(field(head, og), expected);
    assert.equal(field(head, twitter), expected);
  }
  assert.equal(field(head, 'og:type'), 'website');
  assert.equal(field(head, 'og:image:type'), 'image/jpeg');
  assert.equal(field(head, 'og:image:width'), '1200');
  assert.equal(field(head, 'og:image:height'), '630');
  assert.equal(field(head, 'twitter:card'), 'summary_large_image');
  assert.equal(field(head, 'og:description'), field(head, 'twitter:description'));
  assert.ok(field(head, 'og:description').length < 150);
  assert.equal(html.slice(html.indexOf('<body')), shell.slice(shell.indexOf('<body')));
  assert.ok(head.includes('<title>SushiBill — MAXINEGO</title>'));
});

test('similar slugs, other merchant identities, inactive or unavailable pages never get the card', async () => {
  for (const row of [{ ...store, id: 'other' }, { ...store, slug: 'otra' }, { ...store, slug: 'tirce', name: 'Tirce' }]) {
    const metadata = await load(row);
    assert.equal(metadata.socialCard, undefined);
    const html = injectStoreSeoMetadata(shell, metadata);
    assert.equal(field(html, 'og:image'), 'https://www.maxinego.app/assets/stores/sushibill-logo.webp');
    assert.equal(field(html, 'twitter:image'), 'https://www.maxinego.app/assets/stores/sushibill-logo.webp');
  }
  for (const kind of ['not_found', 'query_error']) {
    const html = injectStoreSeoFailureMetadata(shell, kind);
    assert.ok(html.includes('noindex, nofollow'));
    assert.ok(!html.includes(image));
  }
});

test('SushiBill image is a lightweight JPEG', () => {
  const bytes = readFileSync(new URL('../public/assets/share/sushibill-v1.jpg', import.meta.url));
  assert.equal(bytes.readUInt16BE(0), 0xffd8);
  assert.ok(bytes.length > 1000 && bytes.length < 300_000);
});
