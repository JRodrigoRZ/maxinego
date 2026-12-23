import test from 'node:test';
import assert from 'node:assert/strict';
import {makeReconcileAttempt,verifyFidelizaReport,verifyReconciliation} from '../src/lib/fidelizaReports';
import {verifyVisitCard} from '../src/lib/fidelizaVisits';
const id='10000000-0000-4000-8000-000000000001';
const movement={movement_id:'9',card_id:id,profile_id:id,reference:'LAB-OP-ORDER-'+id,occurred_at:'2026-12-22T23:00:00Z',card_revision:id,last_id:'10',net_balance:0,revoked:false};
const report={enabled:true,active_cards:1,revoked_cards:0,orders:1,services:0,simulations:0,adjustments:0,redeemed:1,available:0,compensation_due:0,pending_reviews:1,reviews:[movement],recent_adjustments:[]};
test('reporte conserva totales y rechaza casos duplicados o cantidades inválidas',()=>{
 assert.equal(verifyFidelizaReport(report).reviews.length,1);
 for(const d of [{adjustments:2},{pending_reviews:0},{reviews:[movement,movement]},{reviews:[{...movement,reference:'LAB-001'}]},{available:-1},{recent_adjustments:[movement],adjustments:1}])assert.throws(()=>verifyFidelizaReport({...report,...d}));
});
test('ajuste requiere confirmación y preserva intento idempotente',()=>{
 assert.throws(()=>makeReconcileAttempt(movement,false,id));const a=makeReconcileAttempt(movement,true,id);
 assert.deepEqual(a,{confirmed:true,movement_id:'9',operation_id:id,card_revision:id,last_id:'10'});
 assert.equal(verifyReconciliation({movement_id:'9',replayed:true},a).replayed,true);
 assert.throws(()=>verifyReconciliation({movement_id:'8',replayed:false},a));
});
test('saldo visible nunca negativo y la compensación no es recompensa',()=>{
 const c={card_id:id,profile_id:id,card_revision:id,goal:3,reward:'Premio de prueba',balance:0,available:0,last_id:'10',replayed:false,compensation_due:2};
 assert.equal(verifyVisitCard(c).compensation_due,2);
 assert.throws(()=>verifyVisitCard({...c,balance:1}));assert.throws(()=>verifyVisitCard({...c,compensation_due:-1}));
});
