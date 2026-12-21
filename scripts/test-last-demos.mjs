import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {purchase,freeSlot,quote} from '../public/demos/la-yapa/model.mjs';
import yapa from '../public/demos/la-yapa/config.mjs';
import patitas from '../public/demos/patitas-del-barrio/config.mjs';
import {days,free,request,transition} from '../public/demos/kilometro-cero/model.mjs';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const slugs=['la-yapa','patitas-del-barrio','kilometro-cero'];
test('three isolated stores, gallery links, local assets, and ordered routes',()=>{
 const gallery=read('../public/demos/index.html');
 const routes=JSON.parse(read('../vercel.json')).rewrites;
 assert.equal([...gallery.matchAll(/href="\/demos\/[a-z-]+"/g)].length,12);
 for(const slug of slugs){
  const path='../public/demos/'+slug;
  const idx=routes.findIndex(r=>r.source==='/demos/'+slug);
  assert(idx>=0&&idx<routes.findIndex(r=>r.source.startsWith('/tienda')));
  assert.equal(routes[idx].destination,'/demos/'+slug+'/index.html');
  assert(gallery.includes('href="/demos/'+slug+'"'));
  const files=readdirSync(new URL(path,import.meta.url));
  for(const f of files.filter(f=>/\.(html|mjs|css)$/.test(f))){
   const src=read(path+'/'+f);
   assert(!/(\bfetch\s*\(|XMLHttpRequest|localStorage|sessionStorage|sendBeacon|https?:\/\/wa\.me)/i.test(src));
   assert(!/(?:src|href|poster)="\.\//.test(src));
   for(const [,asset] of src.matchAll(new RegExp('(?:src|href|poster)="/demos/'+slug+'/([^"]+)"','g')))assert(files.includes(asset),asset);
  }
 }
});
test('approved effects and separate workshop screen',()=>{
 const y=read('../public/demos/la-yapa/style.css');
 assert.match(y,/yapa-aurora/);assert.doesNotMatch(y,/grano\.png/);
 assert.match(read('../public/demos/patitas-del-barrio/effects.css'),/patitas-mesh.*[\s\S]*patitas-aurora/);
 const html=read('../public/demos/kilometro-cero/index.html');
 assert.match(html,/<main id="panel"[^>]*hidden/);assert.match(html,/Volver a la tienda/);
 assert.match(read('../public/demos/kilometro-cero/effects.mjs'),/bayer/);
});
test('grocery total, grooming availability, and workshop quote',()=>{
 assert.equal(purchase(yapa.list,{0:2,1:1,3:2,4:1},false).total,76);
 assert.equal(purchase(yapa.list,{0:2,1:1,3:2,4:1},true).total,84);
 assert.equal(purchase(yapa.list,{5:1},false).valid,false);
 assert.equal(quote(patitas.services[1],'Grande'),125);
 const day='2030-01-05',o={day,slot:'10:30',status:'Pendiente'};
 assert(!freeSlot([o],day,'10:30'));o.status='Rechazada';assert(freeSlot([o],day,'10:30'));
 const valid=days();const ticket=request([],{type:'quote',bike:'Honda CB 125',service:'brakes'},valid);
 assert.equal(transition(ticket,'Preparar estimado').price,95);
 const booking=request([],{type:'inspection',bike:'Honda CB 125',date:valid[0],slot:'09:00'},valid);
 assert(!free([booking],valid[0],'09:00'));assert(free([transition(booking,'Rechazar')],valid[0],'09:00'));
});
