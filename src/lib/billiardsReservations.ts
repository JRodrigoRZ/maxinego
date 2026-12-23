export const durations=[60,90,120] as const;
export type BillarSource='online'|'manual';
export type BillarStatus='pending'|'confirmed'|'arrived'|'rejected'|'cancelled'|'expired'|'no_show';
export type BillarAction='receipt'|'verify'|'arrive'|'reject'|'cancel';
export type BillarTable={id:string;name:string;rate_cents:number;enabled:boolean};
export type BillarReservation={id:string;revision:string;table_id:string;table_name:string;night:string;start_minute:number;duration:number;starts_at:string;ends_at:string;rate_cents:number;quoted_cents:number;source:BillarSource;status:BillarStatus;created_at:string;payment_due_at:string;arrival_due_at:string;receipt_at:string|null;deposit_verified_at:string|null;arrived_at:string|null;game_closed?:boolean};
export type BillarSlot={start_minute:number;starts_at:string;ends_at:string;available:boolean};
export type BillarCriteria={table_id:string;night:string;duration:number;source:BillarSource};
export type BillarRequest=BillarCriteria&{id:string;config_revision:string;rate_cents:number;start_minute:number;confirmed:true;deposit_verified?:true};
export type BillarAgenda={now:string;today:string;config_revision:string;tables:BillarTable[];reservations:BillarReservation[];slots:BillarSlot[]};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
const stamp=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const date=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'));
const int=(v:unknown,a:number,b:number):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=a&&v<=b;
const minute=(v:unknown):v is number=>int(v,0,2865)&&v%15===0;
const rate=(v:unknown):v is number=>int(v,100,100000);
const source=(v:unknown):v is BillarSource=>v==='online'||v==='manual';
const dur=(v:unknown)=>durations.includes(v as typeof durations[number]);
const validName=(v:unknown):v is string=>typeof v==='string'&&v.length>=2&&v.length<=40;
const nullableStamp=(v:unknown)=>v===null||stamp(v);
export const labels:Record<BillarStatus,string>={pending:'Pendiente de anticipo',confirmed:'Confirmada',arrived:'Llegada registrada',rejected:'Rechazada',cancelled:'Cancelada',expired:'Venció el pago',no_show:'No llegó'};
export const actionsFor=(r:BillarReservation,now:string):BillarAction[]=>r.status==='pending'?(r.receipt_at?['verify','reject']:['receipt','reject']):r.status==='confirmed'?(Date.parse(now)>=Date.parse(r.starts_at)?['arrive','cancel']:['cancel']):[];
export function validateCriteria(v:BillarCriteria){if(!uuid(v.table_id)||!date(v.night)||!dur(v.duration)||!source(v.source))throw Error('Seleccioná mesa, noche y duración válidas.');return {table_id:v.table_id,night:v.night,duration:v.duration,source:v.source}}
export function validateRequest(v:BillarRequest){if(!uuid(v.id)||!uuid(v.config_revision)||!rate(v.rate_cents)||!minute(v.start_minute)||v.confirmed!==true)throw Error('Revisá el turno antes de registrar.');return {...validateCriteria(v),id:v.id,config_revision:v.config_revision,rate_cents:v.rate_cents,start_minute:v.start_minute,confirmed:true,...(v.deposit_verified===true?{deposit_verified:true}:{})}}
export function verifyBillarAgenda(raw:unknown):BillarAgenda{
 const x=raw as BillarAgenda;
 if(!x||!stamp(x.now)||!date(x.today)||!uuid(x.config_revision)||!Array.isArray(x.tables)||x.tables.length>12||!Array.isArray(x.reservations)||!Array.isArray(x.slots)||x.slots.length>96)throw Error('Agenda no verificada.');
 const ids=new Set<string>(),refs=new Set<string>(),mins=new Set<number>();
 const tables=x.tables.map(t=>{if(!t||!uuid(t.id)||ids.has(t.id)||!validName(t.name)||!rate(t.rate_cents)||typeof t.enabled!=='boolean')throw Error('Mesa no válida.');ids.add(t.id);return{id:t.id,name:t.name,rate_cents:t.rate_cents,enabled:t.enabled}});
 const reservations=x.reservations.map(r=>{
  if(!r||!uuid(r.id)||refs.has(r.id)||!uuid(r.revision)||!ids.has(r.table_id)||!validName(r.table_name)||!date(r.night)||!minute(r.start_minute)||!dur(r.duration)||!stamp(r.starts_at)||!stamp(r.ends_at)||Date.parse(r.ends_at)-Date.parse(r.starts_at)!==r.duration*60000||!rate(r.rate_cents)||r.quoted_cents!==Math.round(r.rate_cents*r.duration/60)||!source(r.source)||!Object.hasOwn(labels,r.status)||!stamp(r.created_at)||!stamp(r.payment_due_at)||!stamp(r.arrival_due_at)||[r.receipt_at,r.deposit_verified_at,r.arrived_at].some(v=>!nullableStamp(v))||(r.game_closed!==undefined&&(typeof r.game_closed!=='boolean'||r.game_closed&&r.status!=='arrived'))||(['confirmed','arrived'].includes(r.status)&&!r.deposit_verified_at))throw Error('Reserva no válida.');
  refs.add(r.id);return {id:r.id,revision:r.revision,table_id:r.table_id,table_name:r.table_name,night:r.night,start_minute:r.start_minute,duration:r.duration,starts_at:r.starts_at,ends_at:r.ends_at,rate_cents:r.rate_cents,quoted_cents:r.quoted_cents,source:r.source,status:r.status,created_at:r.created_at,payment_due_at:r.payment_due_at,arrival_due_at:r.arrival_due_at,receipt_at:r.receipt_at,deposit_verified_at:r.deposit_verified_at,arrived_at:r.arrived_at,...(r.game_closed===undefined?{}:{game_closed:r.game_closed})}
 });
 const slots=x.slots.map(t=>{if(!t||!minute(t.start_minute)||mins.has(t.start_minute)||!stamp(t.starts_at)||!stamp(t.ends_at)||Date.parse(t.ends_at)<=Date.parse(t.starts_at)||typeof t.available!=='boolean')throw Error('Horario no válido.');mins.add(t.start_minute);return{start_minute:t.start_minute,starts_at:t.starts_at,ends_at:t.ends_at,available:t.available}});
 return {now:x.now,today:x.today,config_revision:x.config_revision,tables,reservations,slots};
}
export const billarDateTime=(v:string)=>new Intl.DateTimeFormat('es-BO',{timeZone:'America/La_Paz',dateStyle:'short',timeStyle:'short',hourCycle:'h23'}).format(new Date(v));
export const nextNight=(d:string,offset:number)=>new Date(Date.parse(d+'T00:00:00Z')+offset*86400000).toISOString().slice(0,10);
