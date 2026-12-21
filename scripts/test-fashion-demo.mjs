import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import test from 'node:test';
import { items, available, add, summarize } from '../public/demos/trama-urbana/model.mjs';
const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
test('Trama solo utiliza archivos locales y se abre desde Demos',()=>{
 const { rewrites }=JSON.parse(read('vercel.json'));
 assert.deepEqual(rewrites[3],{source:'/demos/trama-urbana',destination:'/demos/trama-urbana/index.html'});
 const gallery=read('public/demos/index.html');
 for(const slug of ['trama-urbana','filo-norte','la-plancha'])assert.ok(gallery.includes('href="/demos/'+slug+'"'));
 for (const file of ['index.html','app.mjs','model.mjs']) {
  const content=read('public/demos/trama-urbana/'+file);
  assert.doesNotMatch(content,/https?:\/\/|fetch\s*\(|XMLHttpRequest|\/api\/|sendBeacon|window\.open|localStorage|sessionStorage|wa\.me/i);
  for (const [,asset] of content.matchAll(/\/demos\/trama-urbana\/([\w.-]+)/g)) assert.ok(existsSync(new URL('../public/demos/trama-urbana/'+asset,import.meta.url)),asset);
 }
 assert.match(read('public/demos/trama-urbana/app.mjs'),/no se cambió inventario real/);
});
test('Las tallas y colores mantienen su propio stock ficticio y su línea en la bolsa',()=>{
 const ruta=items.find(x=>x.id==='ruta'),lines=[];
 assert.equal(add(lines,ruta,'oliva','L'),false);
 assert.equal(add(lines,ruta,'tabaco','L'),true);
 assert.equal(add(lines,ruta,'oliva','M'),true);
 assert.equal(available(lines,ruta,'oliva','M'),2);
 assert.equal(lines.length,2);
 assert.deepEqual(summarize(lines),{count:2,total:318});
});
