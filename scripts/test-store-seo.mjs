import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import {
  fetchPublicStoreSeoMetadata, injectStoreSeoMetadata, injectStoreSeoFailureMetadata,
} from '../src/lib/storeSeoService.ts';
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const shell = read('index.html');
const origin = 'https://www.maxinego.app';
const fixtures = [
  { id:'b5acd910-fdbf-4b3e-aec6-7c8ffc65fb4f', slug:'sushibill', name:'SushiBill', logo_url:'/icon.svg', profile:{} },
  { id:'9e371582-a1a4-4bcf-bc8a-f389906c51a8', slug:'tirce', name:'Tirce', profile:{} },
  { id:'other', slug:'comercio-demo', name:'Tienda de ejemplo', logo_url:'/icon-192.png', profile:{description:'Descripción pública'} },
];
const load = row => fetchPublicStoreSeoMetadata(row.slug, {
  supabaseUrl:'https://fixture.invalid', supabaseAnonKey:'fixture',
  fetchImpl: async () => Response.json([row]),
});
const data = html => [...html.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)].map(m=>JSON.parse(m[1]));
const field = (html, key) => [...html.matchAll(/<meta\b[^>]*>/gi)].filter(m=>m[0].includes(`="${key}"`)).map(m=>m[0].match(/content="([^"]*)"/)?.[1]);
test('El mapa presenta siete URL públicas canónicas, no tiendas ficticias ni duplicados de dominio', () => {
  const urls=[...read('public/sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>m[1]);
  assert.deepEqual(new Set(urls),new Set(['/', '/demos','/tienda/tirce','/tienda/sushibill','/tienda/tienda-gloria','/privacidad','/terminos-y-condiciones'].map(p=>origin+p)));
  assert.equal(urls.length,7);
  assert.match(read('public/robots.txt'), /Sitemap: https:\/\/www\.maxinego\.app\/sitemap\.xml/);
});
test('La galería es indexable, las doce demos ficticias no se clasifican como negocios reales', () => {
  assert.match(read('public/demos/index.html'),/name="robots" content="index,follow"/);
  const slugs=readdirSync(new URL('../public/demos/',import.meta.url),{withFileTypes:true}).filter(d=>d.isDirectory()).map(d=>d.name);
  assert.equal(slugs.length,12);
  for(const slug of slugs) assert.match(read(`public/demos/${slug}/index.html`),/name="robots" content="noindex,nofollow"/,slug);
});
test('Los datos estructurados de cada comercio reemplazan ofertas de la plataforma y conservan el body', async () => {
  assert.equal(data(shell)[0]['@graph'][0]['@type'],'WebApplication');
  for(const row of fixtures){
    const html=injectStoreSeoMetadata(shell,await load(row));
    const schema=data(html);
    assert.equal(schema.length,1);assert.equal(schema[0]['@type'],'WebPage');
    assert.equal(schema[0].about.name,row.name);
    assert.equal(schema[0].url,origin+'/tienda/'+row.slug);
    assert.doesNotMatch(JSON.stringify(schema), /MAXINEGO BASIC|MAXINEGO PRO|priceSpecification|aggregateRating/);
    assert.equal(html.slice(html.indexOf('<body')),shell.slice(shell.indexOf('<body')));
  }
});
test('Los comercios sin tarjeta especial comparten imagen y títulos propios sin dimensiones inventadas',async()=>{
  const row=fixtures[2];const html=injectStoreSeoMetadata(shell,await load(row));
  assert.deepEqual(field(html,'og:image'),[origin+row.logo_url]);
  assert.deepEqual(field(html,'twitter:image'),[origin+row.logo_url]);
  assert.deepEqual(field(html,'twitter:title'),field(html,'og:title'));
  assert.deepEqual(field(html,'twitter:url'),[origin+'/tienda/'+row.slug]);
  assert.deepEqual(field(html,'og:image:height'),[]);
});
test('El texto del comercio no puede cerrar el script JSON-LD',async()=>{
  const name='Negocio </script><script>alert(1)</script>';
  const html=injectStoreSeoMetadata(shell,await load({...fixtures[2],name}));
  assert.equal(data(html)[0].about.name,name);
  assert(!html.includes('</script><script>alert(1)</script>'));
  assert.equal(data(html).length,1);
});
test('Las páginas no disponibles no heredan los datos de plataforma ni imágenes engañosas',()=>{
  for(const state of ['not_found','query_error']){
    const html=injectStoreSeoFailureMetadata(shell,state);
    assert.equal(data(html).length,0);
    assert.match(html,/name="robots" content="noindex, nofollow"/);
    assert.deepEqual(field(html,'og:image'),[]);
    assert.deepEqual(field(html,'twitter:image'),[]);
  }
});
