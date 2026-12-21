import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import test from 'node:test';
import { services, professionals, slots, dates } from '../public/demos/filo-norte/booking.mjs';
const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
test('La barbería se abre desde Demos y nunca envía una cita ni datos', () => {
 const { rewrites }=JSON.parse(read('vercel.json'));
 assert.deepEqual(rewrites[2],{ source:'/demos/filo-norte',destination:'/demos/filo-norte/index.html' });
 const gallery=read('public/demos/index.html');
 assert.match(gallery,/href="\/demos\/filo-norte"/);
 assert.match(gallery,/href="\/demos\/la-plancha"/);
 for (const file of ['index.html','app.mjs','booking.mjs']) {
  const content=read('public/demos/filo-norte/'+file);
  assert.doesNotMatch(content,/https?:\/\/|fetch\s*\(|XMLHttpRequest|\/api\/|navigator\.sendBeacon|window\.open|localStorage|sessionStorage/i);
  for (const [,asset] of content.matchAll(/\/demos\/filo-norte\/([\w.-]+)/g)) assert.ok(existsSync(new URL('../public/demos/filo-norte/'+asset,import.meta.url)),asset);
 }
});
test('Citas ficticias bloquean el intervalo del profesional y se liberan al rechazar',()=>{
 const [lucas,mateo]=professionals, combo=services[2], d=dates(new Date('2026-12-19T00:17:00Z'))[0].id;
 assert.equal(d,'2026-12-19');
 const entry={pro:'lucas',time:600,duration:60,status:'pendiente',date:d};
 for (const status of ['pendiente','confirmada','rechazada']) {
  entry.status=status;
  assert.equal(slots(lucas,combo,d,[entry])[0].busy,status!=='rechazada');
  assert.equal(slots(lucas,combo,d,[entry])[2].busy,false);
  assert.equal(slots(mateo,combo,d,[entry])[0].busy,false);
 }
});
