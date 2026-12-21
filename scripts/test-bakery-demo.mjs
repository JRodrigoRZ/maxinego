import assert from 'node:assert/strict';
import { existsSync,readFileSync } from 'node:fs';
import test from 'node:test';
import {dates,availability,breakdown} from '../public/demos/miga-de-fiesta/model.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('La galería enlaza las seis demos y Miga no contacta servicios externos',()=>{
 const {rewrites}=JSON.parse(read('vercel.json'));
 assert.deepEqual(rewrites[6],{source:'/demos/miga-de-fiesta',destination:'/demos/miga-de-fiesta/index.html'});
 const gallery=read('public/demos/index.html');
 for(const slug of ['la-plancha','filo-norte','trama-urbana','petalo-de-barrio','perno-y-plomo','miga-de-fiesta'])assert.ok(gallery.includes('href="/demos/'+slug+'"'));
 for(const file of ['index.html','app.mjs','model.mjs','style.css']){
  const content=read('public/demos/miga-de-fiesta/'+file);
  assert.doesNotMatch(content,/https?:\/\/|fetch\s*\(|XMLHttpRequest|\/api\/|sendBeacon|window\.open|localStorage|sessionStorage|wa\.me|(?:src|href|poster)="\.\//i);
  for(const [,asset] of content.matchAll(/\/demos\/miga-de-fiesta\/([\w.-]+)/g))assert.ok(existsSync(new URL('../public/demos/miga-de-fiesta/'+asset,import.meta.url)),asset);
 }
});
test('Miga verifica 48 horas, cupos y precio en la simulación',()=>{
 const now=new Date('2030-01-01T21:00:00Z');
 const [tomorrow,edge,after]=dates(now);
 assert.equal(availability(tomorrow,{},[],now).label,'Requiere 48 h');
 assert.equal(availability(edge,{},[],now).ok,true);
 assert.equal(availability(edge,{},[],new Date(+now+1)).ok,false);
 const cap={[after.id]:1};
 assert.equal(availability(after,cap,[{date:after.id,status:'Pendiente'}],now).label,'Completo');
 assert.equal(availability(after,cap,[{date:after.id,status:'Rechazado'}],now).left,1);
 assert.equal(breakdown({cake:'lazo',size:'12',flavor:'chocolate',decor:'ribbon',message:'birthday'}).total,180);
});
