import {billarDateTime} from './billiardsReservations';
export type RoomProduct={sku:string;label:string;unit_cents:number};
export type RoomLine=RoomProduct&{id:string;quantity:number};
export type RoomTable={id:string;name:string;enabled:boolean;rate_cents:number;free_until:string|null;arrived:{id:string;revision:string;rate_cents:number;ends_at:string}|null};
export type RoomGame={id:string;revision:string;table_id:string;table_name:string;mode:'free'|'reserved';rate_cents:number;advance_cents:number;started_at:string;limit_at:string;ended_at:string|null;closed_at:string|null;settled_at:string|null;play_cents:number;items_cents:number;items:RoomLine[]};
export type RoomState={now:string;config_revision:string;closing:string|null;catalog:RoomProduct[];tables:RoomTable[];sessions:RoomGame[]};
export type RoomAction='read'|'start'|'extend'|'consume'|'close'|'settle';
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
const stamp=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const nullable=(v:unknown)=>v===null||stamp(v);
const int=(v:unknown,a=0,b=Number.MAX_SAFE_INTEGER):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=a&&v<=b;
const rate=(v:unknown)=>int(v,100,100000);
const text=(v:unknown)=>typeof v==='string'&&v.length>0&&v.length<=80;
const product=(v:RoomProduct)=>v&&text(v.sku)&&typeof v.label==='string'&&v.label.trim().length>0&&v.label.length<=255&&int(v.unit_cents,0,100000);
export function verifyRoom(raw:unknown):RoomState{
 const s=raw as RoomState;
 if(!s||!stamp(s.now)||!uuid(s.config_revision)||!nullable(s.closing)||!Array.isArray(s.catalog)||!s.catalog.every(product)||!Array.isArray(s.tables)||s.tables.length>12||!Array.isArray(s.sessions))throw Error('Sala no verificada.');
 const tables=new Set<string>(),games=new Set<string>(),active=new Set<string>();
 if(new Set(s.catalog.map(p=>p.sku)).size!==s.catalog.length)throw Error('Catálogo no verificado.');
 for(const t of s.tables){if(!t||!uuid(t.id)||tables.has(t.id)||!text(t.name)||typeof t.enabled!=='boolean'||!rate(t.rate_cents)||!nullable(t.free_until)||!(t.arrived===null||t.arrived&&uuid(t.arrived.id)&&uuid(t.arrived.revision)&&rate(t.arrived.rate_cents)&&stamp(t.arrived.ends_at)))throw Error('Mesa no verificada.');tables.add(t.id)}
 for(const g of s.sessions){
  if(!g||!uuid(g.id)||games.has(g.id)||!uuid(g.revision)||!tables.has(g.table_id)||!text(g.table_name)||!['free','reserved'].includes(g.mode)||!rate(g.rate_cents)||g.advance_cents!==(g.mode==='reserved'?g.rate_cents:0)||!stamp(g.started_at)||!stamp(g.limit_at)||Date.parse(g.limit_at)<=Date.parse(g.started_at)||Date.parse(g.limit_at)-Date.parse(g.started_at)>86400000||!nullable(g.ended_at)||!nullable(g.closed_at)||!nullable(g.settled_at)||!int(g.play_cents,0,2400000)||!int(g.items_cents)||!Array.isArray(g.items)||g.items.length>100)throw Error('Partida no verificada.');
  const ids=new Set<string>();let sum=0;for(const l of g.items){if(!product(l)||!uuid(l.id)||ids.has(l.id)||!int(l.quantity,1,20))throw Error('Consumo no verificado.');ids.add(l.id);sum+=l.unit_cents*l.quantity}
  if(sum!==g.items_cents||(!g.closed_at&&(g.ended_at||g.settled_at||active.has(g.table_id)))||(g.closed_at&&(!g.ended_at||Date.parse(g.ended_at)<Date.parse(g.started_at)||Date.parse(g.ended_at)>Date.parse(g.limit_at)||Date.parse(g.closed_at)<Date.parse(g.ended_at))))throw Error('Cuenta no verificada.');
  games.add(g.id);if(!g.closed_at)active.add(g.table_id)
 }
 return s;
}
export function gameClock(g:RoomGame,now:number){const end=g.ended_at?Date.parse(g.ended_at):Math.min(now,Date.parse(g.limit_at));return Math.max(0,Math.floor((end-Date.parse(g.started_at))/1000))}
export const timerText=(seconds:number)=>[Math.floor(seconds/3600),Math.floor(seconds%3600/60),seconds%60].map(n=>String(n).padStart(2,'0')).join(':');
export function gameBill(g:RoomGame){
 const total=g.play_cents+g.items_cents, applied=Math.min(total,g.advance_cents), balance=total-applied;
 return {total,applied,balance,due:g.settled_at?0:balance,excess:g.advance_cents-applied}
}
export const roomDate=billarDateTime;
export const money=(cents:number)=>'Bs '+(cents/100).toFixed(2);
export const canFree=(s:RoomState,t:RoomTable)=>t.enabled&&!!s.closing&&!!t.free_until&&Date.parse(t.free_until)>Date.parse(s.now)&&!s.sessions.some(g=>g.table_id===t.id&&!g.closed_at);
export const startGameInput=(s:RoomState,t:RoomTable,mode:'free'|'reserved',id:string)=>({id,table_id:t.id,mode,config_revision:s.config_revision,rate_cents:mode==='reserved'?t.arrived?.rate_cents:t.rate_cents,reservation_id:mode==='reserved'?t.arrived?.id:null,reservation_revision:mode==='reserved'?t.arrived?.revision:null,confirmed:true});
