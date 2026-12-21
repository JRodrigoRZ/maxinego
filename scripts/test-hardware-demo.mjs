import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import test from 'node:test';
import {setQty,matches,summarize,paintKit} from '../public/demos/perno-y-plomo/model.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('Perno y Plomo carga por su propia ruta y no contacta servicios externos',()=>{
 const {rewrites}=JSON.parse(read('vercel.json'));
 assert.deepEqual(rewrites[5],{source:'/demos/perno-y-plomo',destination:'/demos/perno-y-plomo/index.html'});
 const gallery=read('public/demos/index.html');
 for(const slug of ['la-plancha','filo-norte','trama-urbana','petalo-de-barrio','perno-y-plomo']) assert.ok(gallery.includes('href="/demos/'+slug+'"'));
 for(const file of ['index.html','app.mjs','model.mjs','style.css']){
  const content=read('public/demos/perno-y-plomo/'+file);
  assert.doesNotMatch(content,/https?:\/\/|fetch\s*\(|XMLHttpRequest|\/api\/|sendBeacon|window\.open|localStorage|sessionStorage|wa\.me|(?:src|href|poster)="\.\//i);
  for(const [,asset] of content.matchAll(/\/demos\/perno-y-plomo\/([\w.-]+)/g)) assert.ok(existsSync(new URL('../public/demos/perno-y-plomo/'+asset,import.meta.url)),asset);
 }
});
test('La lista usa el precio por unidad, valida cantidades y permite filtrar',()=>{
 const list=new Map();for(const p of paintKit)assert.equal(setQty(list,...p),true);
 assert.equal(summarize(list).total,213);
 assert.equal(setQty(list,'latex',3),true);
 assert.equal(summarize(list).total,299);
 assert.equal(setQty(list,'pvc',3),true);
 assert.equal(summarize(list).total,347);
 for(const invalid of [1.5,-1,100])assert.equal(setQty(list,'pvc',invalid),false);
 assert.equal(setQty(list,'pvc',0),true);
 assert.equal(summarize(list).total,299);
 assert.equal(matches('Plomería','PVC').length,1);
 assert.equal(matches('Todos','latex').length,1);
 assert.equal(matches('Fijaciones','latex').length,0);
});
