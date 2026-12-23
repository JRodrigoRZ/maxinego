const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid=(v:unknown):v is string=>typeof v==='string'&&uuid.test(v);
const isNum=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const ledgerId=(v:unknown):v is string=>typeof v==='string'&&/^[1-9][0-9]{0,18}$/.test(v);
const isDate=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v));
export type VisitCard={card_id:string;profile_id:string;goal:number;reward:string;card_revision:string;balance:number;available:number;last_id:string|null;replayed:boolean;needs_review?:boolean;compensation_due?:number;stamp_mode?:'linked'|'manual'|null;credited_refs?:string[]};
export type VisitMovement={id:string;card_id:string;kind:'stamp'|'redeem';delta:number;reference:string|null;occurred_at:string};
export type VisitSummary={enabled:boolean;issued_stamps:number;redeemed:number;available:number;recent:VisitMovement[]};
export type VisitAttempt={action:'stamp'|'redeem'|'linked_stamp';source_id?:string;source_kind?:'order'|'appointment';attendance_confirmed?:true;operation_id:string;card_revision:string;last_id:string|null;reference:string|null;confirmed:true;identity_checked:true};
export function parseFidelizaQr(value:string):string{
 const m=value.trim().match(/^MXF1:([0-9a-f]{64})$/);
 if(!m)throw Error('No es un QR válido de MaxiNego Fideliza.');
 return m[1];
}
export function normalizeVisitRef(value:string):string{
 const ref=value.trim().toUpperCase();
 if(ref.startsWith('LAB-OP-')||!/^LAB-[A-Z0-9][A-Z0-9_-]{0,55}$/.test(ref))throw Error('Usá una referencia ficticia que empiece por LAB-, por ejemplo LAB-001.');
 return ref;
}
export function verifyVisitCard(value:unknown):VisitCard{
 const r=value as VisitCard;
 if(!r||!isUuid(r.card_id)||!isUuid(r.profile_id)||!isUuid(r.card_revision)||!Number.isInteger(r.goal)||r.goal<2||r.goal>10||
 typeof r.reward!=='string'||r.reward.length<3||r.reward.length>100||!isNum(r.balance)||!isNum(r.available)||r.available!==Math.floor(r.balance/r.goal)||
 (r.last_id!==null&&!ledgerId(r.last_id))||typeof r.replayed!=='boolean'||(r.needs_review!==undefined&&typeof r.needs_review!=='boolean')||(r.compensation_due!==undefined&&(!isNum(r.compensation_due)||r.compensation_due>0&&r.balance!==0))||
 (r.stamp_mode!==undefined&&r.stamp_mode!==null&&!['linked','manual'].includes(r.stamp_mode))||
 (r.credited_refs!==undefined&&(!Array.isArray(r.credited_refs)||r.credited_refs.some(v=>typeof v!=='string'||!/^LAB-OP-(ORDER|APPT)-[0-9A-F]{8}(?:-[0-9A-F]{4}){3}-[0-9A-F]{12}$/.test(v)))))throw Error('No se pudo verificar el estado de la tarjeta.');
 return {card_id:r.card_id,profile_id:r.profile_id,goal:r.goal,reward:r.reward,card_revision:r.card_revision,balance:r.balance,available:r.available,last_id:r.last_id,replayed:r.replayed,...(r.needs_review!==undefined?{needs_review:r.needs_review}:{}),...(r.compensation_due!==undefined?{compensation_due:r.compensation_due}:{}),...(r.stamp_mode!==undefined?{stamp_mode:r.stamp_mode}:{}),...(r.credited_refs!==undefined?{credited_refs:r.credited_refs}:{})};
}
export function verifyVisitSummary(value:unknown):VisitSummary{
 const r=value as VisitSummary;
 if(!r||typeof r.enabled!=='boolean'||!isNum(r.issued_stamps)||!isNum(r.redeemed)||!isNum(r.available)||!Array.isArray(r.recent)||r.recent.length>50)throw Error('No se pudo verificar el historial.');
 const ids=new Set<string>();
 for(const m of r.recent){
   if(!m||!ledgerId(m.id)||ids.has(m.id)||!isUuid(m.card_id)||!isDate(m.occurred_at)||!(
     m.kind==='stamp'&&m.delta===1&&typeof m.reference==='string'&&/^LAB-[A-Z0-9][A-Z0-9_-]{0,55}$/.test(m.reference)||
     m.kind==='redeem'&&Number.isInteger(m.delta)&&m.delta<=-2&&m.delta>=-10&&m.reference===null))throw Error('No se pudo verificar el movimiento.');
   ids.add(m.id);
 }
 return r;
}
export function makeVisitAttempt(card:VisitCard,action:'stamp'|'redeem',ref:string,confirmed:boolean,identity:boolean,operationId=crypto.randomUUID()):VisitAttempt{
 if(!confirmed||!identity)throw Error('Confirmá la identidad y la operación de prueba.');
 if(action==='redeem'&&card.needs_review)throw Error('Hay una operación modificada o anulada. Revisá el saldo antes de canjear.');
 if(action==='redeem'&&card.available<1)throw Error('No hay una recompensa disponible.');
 if(!isUuid(operationId))throw Error('Intento inválido.');
 return {action,operation_id:operationId,card_revision:card.card_revision,last_id:card.last_id,reference:action==='stamp'?normalizeVisitRef(ref):null,confirmed:true,identity_checked:true};
}

export function makeLinkedVisitAttempt(card:VisitCard,kind:'order'|'appointment',sourceId:string,confirmed:boolean,identity:boolean,operationId=crypto.randomUUID()):VisitAttempt{
 if(!confirmed||!identity)throw Error('Confirmá el titular y que la operación se realizó.');
 if(!isUuid(sourceId)||!isUuid(operationId)||!['order','appointment'].includes(kind))throw Error('Operación no válida.');
 return {action:'linked_stamp',source_kind:kind,source_id:sourceId,...(kind==='appointment'?{attendance_confirmed:true as const}:{}),operation_id:operationId,card_revision:card.card_revision,last_id:card.last_id,reference:null,confirmed:true,identity_checked:true};
}
export function linkedVisitReference(kind:'order'|'appointment',id:string){
 return 'LAB-OP-'+(kind==='order'?'ORDER-':'APPT-')+id.toUpperCase();
}

export class VisitRpcError extends Error{
 constructor(message:string,public definitive:boolean){super(message)}
}
const messages:Record<string,string>={
 FID_FORBIDDEN:'Fideliza no está autorizado para este comercio.',
 FID_PAUSED:'El programa está pausado o sin configurar.',
 FID_QR_INVALID:'QR no disponible, revocado o reemplazado.',
 FID_CONFIRM:'Confirmá la verificación y la operación.',
 FID_REF_INVALID:'La referencia de prueba debe comenzar por LAB-.',
 FID_DUPLICATE_REF:'Esa referencia ya recibió un sello. No se sumó otro.',
 FID_STALE:'El saldo o la tarjeta cambió. Identificá nuevamente y revisá el historial.',
 FID_INSUFFICIENT:'No hay sellos suficientes.',
 FID_REQUEST_CONFLICT:'El identificador de intento ya corresponde a otra operación.',
 FID_MODE_CONFLICT:'No mezcles referencias ficticias con operaciones registradas en una misma tarjeta. Usá otra tarjeta de prueba.',
 FID_ALREADY_ADJUSTED:'Ese sello ya fue ajustado. Actualizá el reporte.',
 FID_SOURCE_VALID:'La operación volvió a ser válida. No se registró ningún ajuste.',
 FID_SOURCE_INVALID:'La operación no está completada, no coincide con el titular o todavía no terminó.',
 FID_ATTENDANCE:'Confirmá que el servicio fue efectivamente realizado.',
 FID_SOURCE_REVIEW:'Una operación acreditada cambió o fue anulada. El canje está bloqueado hasta revisar el saldo.',
 FID_INVALID:'Los datos no son válidos.'
};
export function visitError(error:unknown){
 const message=(error as {message?:string})?.message??'';
 if(Object.prototype.hasOwnProperty.call(messages,message))return new VisitRpcError(messages[message],true);
 return new VisitRpcError('No se confirmó la operación. No repitas con otra referencia: verificá el historial o reintentá el mismo intento.',false);
}
