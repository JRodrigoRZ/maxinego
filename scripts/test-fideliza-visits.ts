import test from 'node:test';
import assert from 'node:assert/strict';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import {makeLinkedVisitAttempt,makeVisitAttempt,normalizeVisitRef,parseFidelizaQr,verifyVisitCard,verifyVisitSummary,visitError} from '../src/lib/fidelizaVisits';
const id='10000000-0000-4000-8000-000000000001',other='10000000-0000-4000-8000-000000000002';
const token='a'.repeat(64);
const card={card_id:id,profile_id:other,card_revision:other,goal:3,reward:'Premio de prueba',balance:3,available:1,last_id:'14',replayed:false};
test('credencial exclusiva MXF1 y referencias ficticias normalizadas',()=>{assert.equal(parseFidelizaQr('MXF1:'+token),token);for(const x of [token,id,'https://example.invalid','MXF1:'+'A'.repeat(64)])assert.throws(()=>parseFidelizaQr(x));assert.equal(normalizeVisitRef(' lab-001 '),'LAB-001');for(const x of ['REAL-001','LAB-','LAB- a','LAB-ñ'])assert.throws(()=>normalizeVisitRef(x))});
test('lectura local reconoce un QR real generado por el módulo 2A',()=>{const q=QRCode.create('MXF1:'+token,{errorCorrectionLevel:'M'});const scale=7,margin=4,n=(q.modules.size+margin*2)*scale;const rgba=new Uint8ClampedArray(n*n*4);for(let y=0;y<n;y++)for(let x=0;x<n;x++){const row=Math.floor(y/scale)-margin,col=Math.floor(x/scale)-margin,i=(y*n+x)*4;const black=row>=0&&col>=0&&row<q.modules.size&&col<q.modules.size&&q.modules.get(row,col);rgba[i]=rgba[i+1]=rgba[i+2]=black?0:255;rgba[i+3]=255;}assert.equal(parseFidelizaQr(jsQR(rgba,n,n)!.data),token)});
test('saldo del servidor debe ser exacto y no negativo',()=>{assert.equal(verifyVisitCard(card).available,1);for(const data of [{balance:-1},{available:2},{last_id:'0'},{reward:''}])assert.throws(()=>verifyVisitCard({...card,...data}))});
test('confirmación expresa y reintento conserva ID y revisión',()=>{assert.throws(()=>makeVisitAttempt(card,'stamp','LAB-1',false,true));assert.throws(()=>makeVisitAttempt(card,'redeem','',true,false));assert.throws(()=>makeVisitAttempt({...card,available:0},'redeem','',true,true));const a=makeVisitAttempt(card,'redeem','',true,true,id);assert.deepEqual(a,{action:'redeem',operation_id:id,card_revision:other,last_id:'14',reference:null,identity_checked:true,confirmed:true})});
test('historial privado y errores definitivos vs transporte ambiguo',()=>{const m={id:'1',card_id:id,kind:'stamp',delta:1,reference:'LAB-1',occurred_at:'2026-12-22T23:00:00Z'};const s={enabled:true,issued_stamps:1,redeemed:0,available:0,recent:[m]};assert.equal(verifyVisitSummary(s).recent.length,1);assert.throws(()=>verifyVisitSummary({...s,recent:[m,m]}));assert.throws(()=>verifyVisitSummary({...s,recent:[{...m,delta:2}]}));assert(visitError({message:'FID_DUPLICATE_REF'}).definitive);assert(!visitError({message:'NetworkError'}).definitive)});

test('intento vinculado identifica operación y exige verificación humana',()=>{
 const a=makeLinkedVisitAttempt(card,'appointment',id,true,true,other);
 assert.equal(a.action,'linked_stamp');assert.equal(a.source_id,id);assert.equal(a.attendance_confirmed,true);
 assert.throws(()=>makeLinkedVisitAttempt(card,'order',id,false,true,other));
 assert.throws(()=>makeLinkedVisitAttempt(card,'appointment',id,true,false,other));
 assert.throws(()=>normalizeVisitRef('LAB-OP-ORDER-'+id));
 assert.throws(()=>makeVisitAttempt({...card,needs_review:true},'redeem','',true,true,id));
});
