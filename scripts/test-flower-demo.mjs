import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { products, nextDays, windows, totals } from '../public/demos/petalo-de-barrio/model.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('Pétalo está en la galería y sus interacciones no utilizan servicios externos',()=>{
 const {rewrites}=JSON.parse(read('vercel.json'));
 assert.deepEqual(rewrites[4],{source:'/demos/petalo-de-barrio',destination:'/demos/petalo-de-barrio/index.html'});
 const gallery=read('public/demos/index.html');
 for(const slug of ['la-plancha','filo-norte','trama-urbana','petalo-de-barrio']) assert.ok(gallery.includes('href="/demos/'+slug+'"'));
 for(const file of ['index.html','app.mjs','model.mjs','style.css']){
  const content=read('public/demos/petalo-de-barrio/'+file);
  assert.doesNotMatch(content,/https?:\/\/|fetch\s*\(|XMLHttpRequest|\/api\/|sendBeacon|window\.open|localStorage|sessionStorage|wa\.me|(?:src|href|poster)="\.\//i);
  for(const [,asset] of content.matchAll(/\/demos\/petalo-de-barrio\/([\w.-]+)/g)) assert.ok(existsSync(new URL('../public/demos/petalo-de-barrio/'+asset,import.meta.url)),asset);
 }
});
test('Pétalo simula entrega, franjas y pedido sin afectar el retiro',()=>{
 const [sat,mon]=nextDays(new Date('2030-01-05T03:00:00Z'));
 assert.equal(sat.id,'2030-01-05');
 assert.equal(mon.id,'2030-01-07');
 assert.equal(windows('delivery',sat,[])[0].disabled,true);
 const existing=[{mode:'delivery',date:sat.id,window:'midday'}];
 assert.equal(windows('delivery',sat,existing)[1].disabled,true);
 assert.equal(windows('pickup',sat,existing)[1].disabled,false);
 assert.deepEqual(totals(products[0],'delivery'),{subtotal:89,delivery:15,total:104});
});
