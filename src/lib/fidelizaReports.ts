// Reporte del libro Fideliza. Sin QR, datos de pago ni información clínica.
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const id=(v:unknown):v is string=>typeof v==='string'&&/^[1-9][0-9]{0,17}$/.test(v);
const reference=(v:unknown):v is string=>typeof v==='string'&&/^LAB-OP-(ORDER|APPT)-[0-9A-F]{8}(?:-[0-9A-F]{4}){3}-[0-9A-F]{12}$/.test(v);
export type ReportMovement={movement_id:string;card_id:string;profile_id:string;reference:string;occurred_at:string};
export type ReviewMovement=ReportMovement&{card_revision:string;last_id:string;net_balance:number;revoked:boolean};
const fields=['active_cards','revoked_cards','orders','services','simulations','adjustments','redeemed','available','compensation_due','pending_reviews'] as const;
export type FidelizaReport=Record<typeof fields[number],number>&{enabled:boolean;reviews:ReviewMovement[];recent_adjustments:ReportMovement[]};
export type ReconcileAttempt={confirmed:true;movement_id:string;operation_id:string;card_revision:string;last_id:string};
const num=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v);
function checkMovement(m:ReportMovement){
 return m&&id(m.movement_id)&&uuid.test(m.card_id)&&uuid.test(m.profile_id)&&reference(m.reference)&&typeof m.occurred_at==='string'&&Number.isFinite(Date.parse(m.occurred_at));
}
export function verifyFidelizaReport(data:unknown):FidelizaReport{
 const r=data as FidelizaReport;
 if(!r||typeof r.enabled!=='boolean'||fields.some(f=>!num(r[f])||r[f]<0)||!Array.isArray(r.reviews)||!Array.isArray(r.recent_adjustments)||
 r.reviews.length>50||r.recent_adjustments.length>50||r.pending_reviews<r.reviews.length||r.adjustments<r.recent_adjustments.length||r.adjustments>r.orders+r.services||
 r.reviews.some(m=>!checkMovement(m)||!uuid.test(m.card_revision)||!id(m.last_id)||!num(m.net_balance)||typeof m.revoked!=='boolean')||
 r.recent_adjustments.some(m=>!checkMovement(m))||
 new Set([...r.reviews,...r.recent_adjustments].map(m=>m.movement_id)).size!==r.reviews.length+r.recent_adjustments.length)throw Error('No se pudo verificar el reporte.');
 return r;
}
export function makeReconcileAttempt(m:ReviewMovement,confirmed:boolean,operationId=crypto.randomUUID()):ReconcileAttempt{
 if(!confirmed||!checkMovement(m)||!uuid.test(m.card_revision)||!id(m.last_id)||!uuid.test(operationId))throw Error('Confirmá el ajuste antes de continuar.');
 return {confirmed:true,movement_id:m.movement_id,operation_id:operationId,card_revision:m.card_revision,last_id:m.last_id};
}
export function verifyReconciliation(data:unknown,attempt:ReconcileAttempt){
 const r=data as {movement_id:string;replayed:boolean};
 if(!r||r.movement_id!==attempt.movement_id||typeof r.replayed!=='boolean')throw Error('No se pudo confirmar el ajuste; revisá el historial.');
 return r;
}
