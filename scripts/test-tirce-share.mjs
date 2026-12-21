import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fetchPublicStoreSeoMetadata, injectStoreSeoMetadata, injectStoreSeoFailureMetadata } from '../src/lib/storeSeoService.ts';

const shell = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const origin = 'https://www.maxinego.app';
const url = origin + '/tienda/tirce';
const img = origin + '/assets/share/tirce-v1.jpg';
const merchant = { id: '9e371582-a1a4-4bcf-bc8a-f389906c51a8', slug: 'tirce', name: 'Tirce', profile: {} };
const load = (rows, slug = 'tirce') => fetchPublicStoreSeoMetadata(slug, {
  supabaseUrl: 'https://example.test', supabaseAnonKey: 'test',
  fetchImpl: async endpoint => {
    assert.equal(endpoint.searchParams.get('slug'), 'eq.' + slug);
    assert.equal(endpoint.searchParams.get('status'), 'in.(activo,prueba)');
    return Response.json(rows);
  },
});
const field = (html, name) => {
  const tags = html.match(/<meta\b[^>]*>/gi).filter(tag => tag.includes(`="${name}"`));
  assert.equal(tags.length, 1, name);
  return tags[0].match(/content="([^"]*)"/)[1];
};

test('Tirce publica imagen, título y descripción en el HTML inicial sin tocar la vitrina', async () => {
  const html = injectStoreSeoMetadata(shell, await load([merchant]));
  const [head] = html.split('</head>');
  assert.ok(head.includes(`<link rel="canonical" href="${url}" />`));
  for (const [name, expected] of [['url', url], ['image', img], ['title', 'Tirce | Valoración y seguimiento nutricional']]) {
    assert.equal(field(head, 'og:' + name), expected);
    assert.equal(field(head, 'twitter:' + name), expected);
  }
  assert.equal(field(head, 'og:description'), field(head, 'twitter:description'));
  assert.ok(field(head, 'og:description').length < 150);
  assert.equal(field(head, 'og:type'), 'website');
  assert.equal(field(head, 'og:image:type'), 'image/jpeg');
  assert.equal(field(head, 'og:image:width'), '1200');
  assert.equal(field(head, 'og:image:height'), '630');
  assert.equal(field(head, 'twitter:card'), 'summary_large_image');
  assert.equal(html.slice(html.indexOf('<body')), shell.slice(shell.indexOf('<body')));
});

test('La tarjeta se limita al comercio exacto; sin resultados o errores no se anuncia', async () => {
  for (const [row, slug] of [
    [{ ...merchant, id: 'different-tenant' }, 'tirce'],
    [{ ...merchant, slug: 'tirce-demo' }, 'tirce-demo'],
    [merchant, 'tirce-demo'],
  ]) assert.equal((await load([row], slug)).socialCard, undefined);
  assert.equal(await load([]), null);
  for (const kind of ['not_found', 'query_error']) assert.ok(!injectStoreSeoFailureMetadata(shell, kind).includes(img));
});

test('La imagen es un JPG de menos de 300 KB', () => {
  const bytes = readFileSync(new URL('../public/assets/share/tirce-v1.jpg', import.meta.url));
  assert.equal(bytes.readUInt16BE(0), 0xffd8);
  assert.ok(bytes.length > 1000 && bytes.length < 300_000);
});
