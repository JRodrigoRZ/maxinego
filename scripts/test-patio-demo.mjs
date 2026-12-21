import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import test from 'node:test';
import {horizon,shift,rangeDays,availability,quote} from '../public/demos/patio-listo/model.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('Patio Listo está en Demos, sin llamadas externas ni persistencia',()=>{
 const slug='/demos/patio-listo';
 const {rewrites}=JSON.parse(read('vercel.json'));
 assert.deepEqual(rewrites[7],{source:slug,destination:slug+'/index.html'});
 const gallery=read('public/demos/index.html');
 for(const name of ['la-plancha','filo-norte','trama-urbana','petalo-de-barrio','perno-y-plomo','miga-de-fiesta','patio-listo'])assert.ok(gallery.includes('href="/demos/'+name+'"'));
 for(const file of ['index.html','model.mjs','app.mjs','style.css']){
  assert.doesNotMatch(read('public'+slug+'/'+file),/https?:\/\/|fetch\s*\(|XMLHttpRequest|\/api\/|sendBeacon|window\.open|localStorage|sessionStorage|wa\.me|(?:src|href|poster)="\.\//i);
 }
 for(const file of ['app.mjs','map.svg','model.mjs','patio-estado.mp4','patio.svg','style.css'])assert.ok(existsSync(new URL('../public'+slug+'/'+file,import.meta.url)));
});
test('El alquiler considera el inventario de cada día y libera unidades al rechazar',()=>{
 const lim=horizon(new Date('2030-01-05T03:00Z'));
 assert.equal(lim.min,'2030-01-05');
 const q={start:lim.min,end:shift(lim.min,1),qty:{silla:20,mesa:2,carpa:0}};
 const seed={start:q.start,end:q.end,qty:{silla:24},status:'Confirmado'};
 assert.equal(quote(q,lim,[seed]).available.silla,16);
 assert.equal(quote(q,lim,[seed]).ok,false);
 const later={...q,start:shift(q.start,2),end:shift(q.end,2)};
 assert.equal(quote(later,lim,[seed]).ok,true);
 assert.equal(quote(later,lim,[seed]).total,500);
 const smaller={...q,qty:{...q.qty,silla:12}};
 assert.equal(availability(rangeDays(q.start,q.end,lim),[seed,{...smaller,status:'Pendiente'}]).silla,4);
 assert.equal(availability(rangeDays(q.start,q.end,lim),[seed,{...smaller,status:'Rechazado'}]).silla,16);
 assert.equal(rangeDays(q.start,shift(q.start,7),lim).length,0);
});
