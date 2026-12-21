import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = p => readFileSync(new URL('../' + p, import.meta.url));
const base = 'https://www.maxinego.app';
const options = [
  ['/demos', 'demos-galeria-v1.jpg'],
  ['/demos/la-plancha', 'demo-la-plancha-v1.jpg'],
  ['/demos/cereza-estudio', 'demo-cereza-estudio-v1.jpg'],
  ['/demos/banda-verde', 'demo-banda-verde-v1.jpg']
];

test('the four pilot links have unique, self-contained Open Graph cards', () => {
  const images = new Set();
  for (const [route, asset] of options) {
    const page = read('public' + route + '/index.html').toString('utf8');
    const [head] = page.split('</head>');
    const img = base + '/assets/share/' + asset;
    const url = base + route;
    const data = Object.fromEntries([...head.matchAll(/<meta (?:name|property)="([^"]+)" content="([^"]+)">/g)].map(m => m.slice(1)));
    assert.equal(data['og:url'], url);
    assert.equal(data['og:image'], img);
    assert.equal(data['twitter:image'], img);
    assert.equal(data['twitter:card'], 'summary_large_image');
    assert.equal(data['og:image:type'], 'image/jpeg');
    assert.equal(data['og:image:width'], '1200');
    assert.equal(data['og:image:height'], '630');
    assert.match(data['og:title'], /demos?/i);
    assert(data['og:title'].length < 60);
    assert(data['og:description'].length < 150);
    assert(head.includes('<link rel="canonical" href="' + url + '">'));
    const image = read('public/assets/share/' + asset);
    assert(image.length < 300000);
    assert.equal(image.readUInt16BE(0), 0xffd8);
    assert.equal(image.readUInt16BE(image.length - 2), 0xffd9);
    images.add(img);
  }
  assert.equal(images.size, options.length);
});
