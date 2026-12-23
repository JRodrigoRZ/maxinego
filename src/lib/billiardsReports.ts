import {gameBill,type RoomState} from './billiardsSessions';
import {nextNight,type BillarAgenda} from './billiardsReservations';
export type BillarPeriod=1|7|30;
export type BillarReportInput={room:RoomState;agenda:BillarAgenda};
const ms=(value:string)=>Date.parse(value);
const dayFormatter=new Intl.DateTimeFormat('en-CA',{timeZone:'America/La_Paz',year:'numeric',month:'2-digit',day:'2-digit'});
const rangeDate=(value:string)=>{const p=dayFormatter.formatToParts(new Date(value));return ['year','month','day'].map(k=>p.find(v=>v.type===k)?.value).join('-')};
const dayStart=(d:string)=>Date.parse(d+'T00:00:00-04:00');
const inRange=(v:string|null,start:number,end:number)=>!!v&&ms(v)>=start&&ms(v)<end;
export function reconcileBillarSnapshots(room:RoomState,agenda:BillarAgenda):BillarReportInput{
 const latest=Math.max(ms(room.now),ms(agenda.now)),earliest=Math.min(ms(room.now),ms(agenda.now));
 if(!Number.isFinite(latest)||latest-earliest>30000||rangeDate(room.now)!==rangeDate(agenda.now)||room.config_revision!==agenda.config_revision||
 room.tables.length!==agenda.tables.length||room.tables.some(t=>!agenda.tables.some(x=>x.id===t.id&&x.enabled===t.enabled&&x.rate_cents===t.rate_cents&&x.name===t.name))||
 agenda.reservations.some(r=>typeof r.game_closed!=='boolean')||
 room.sessions.filter(g=>g.mode==='reserved'&&g.closed_at).length!==agenda.reservations.filter(r=>r.game_closed).length){
  throw Error('La sala cambió durante la consulta. Actualizá los reportes.');
 }
 return {room,agenda};
}
export function billarReport(input:BillarReportInput,period:BillarPeriod){
 const {room,agenda}=reconcileBillarSnapshots(input.room,input.agenda);
 if(![1,7,30].includes(period))throw Error('Período no válido.');
 // Bolivia UTC-4; las reservas futuras de hoy se cuentan como agenda, no como juego realizado.
 const today=rangeDate(room.now),startDate=nextNight(today,1-period),endDate=nextNight(today,1);
 const start=dayStart(startDate),end=dayStart(endDate),asOf=ms(room.now);
 const closed=room.sessions.filter(g=>inRange(g.closed_at,start,end)),reservations=agenda.reservations.filter(r=>inRange(r.starts_at,start,end));
 const tables=room.tables.map(t=>{
  const games=room.sessions.filter(g=>g.table_id===t.id);
  let seconds=0;let played=0;
  for(const g of games){
   const actualEnd=g.ended_at?ms(g.ended_at):Math.min(asOf,ms(g.limit_at));
   const elapsed=Math.max(0,Math.min(end,actualEnd)-Math.max(start,ms(g.started_at)));
   if(elapsed>0){seconds+=elapsed/1000;played++}
  }
  const settlements=closed.filter(g=>g.table_id===t.id);
  return{id:t.id,name:t.name,enabled:t.enabled,seconds:Math.round(seconds),played,closed: settlements.length,total: settlements.reduce((n,g)=>n+gameBill(g).total,0)}
 }).sort((a,b)=>b.seconds-a.seconds||a.name.localeCompare(b.name));
 const money={play:0,items:0,total:0,advanceApplied:0,settledBalance:0,pending:0,excess:0,unpaidAccounts:0};
 const items=new Map<string,{sku:string;label:string;qty:number;cents:number}>();
 for(const g of closed){
  const b=gameBill(g);money.play+=g.play_cents;money.items+=g.items_cents;money.total+=b.total;money.advanceApplied+=b.applied;money.settledBalance+=g.settled_at?b.balance:0;money.pending+=b.due;money.excess+=b.excess;if(b.due>0)money.unpaidAccounts++;
  for(const l of g.items){const old=items.get(l.sku)??{sku:l.sku,label:l.label,qty:0,cents:0};old.qty+=l.quantity;old.cents+=l.unit_cents*l.quantity;items.set(l.sku,old)}
 }
 const reservationCounts={pending:0,confirmed:0,arrived:0,finished:0,expired:0,no_show:0,cancelled:0,rejected:0};
 let cancellationReview=0;
 for(const r of reservations){
  reservationCounts[r.game_closed?'finished':r.status]++;
  if(r.deposit_verified_at&&['cancelled','no_show','rejected'].includes(r.status))cancellationReview+=r.rate_cents;
 }
 // Flujos del período por instante de registro, no por fecha de cierre. Nunca sumar el anticipo aplicado otra vez.
 const deposits=agenda.reservations.filter(r=>inRange(r.deposit_verified_at,start,end)).reduce((n,r)=>n+r.rate_cents,0);
 const collectedBalances=room.sessions.filter(g=>inRange(g.settled_at,start,end)).reduce((n,g)=>n+gameBill(g).balance,0);
 const active=room.sessions.filter(g=>!g.closed_at);
 return {startDate,endDate:today,asOf:room.now,agendaAsOf:agenda.now,period,tables,occupiedSeconds:tables.reduce((n,t)=>n+t.seconds,0),
  played:tables.reduce((n,t)=>n+t.played,0),closedCount:closed.length,reservationCount:reservations.length,reservationCounts,activeCount:active.length,
  activeDue:active.reduce((n,g)=>n+gameBill(g).due,0),money,deposits,collectedBalances,recorded:deposits+collectedBalances,cancellationReview,
  products:[...items.values()].sort((a,b)=>b.qty-a.qty||a.label.localeCompare(b.label)),recent:closed.slice().sort((a,b)=>ms(b.closed_at!)-ms(a.closed_at!)).slice(0,10)};
}
export function hoursPlayed(seconds:number){const mins=Math.floor(seconds/60),secs=seconds%60;return (mins>=60?Math.floor(mins/60)+' h '+String(mins%60).padStart(2,'0')+' min':mins+' min')+(secs?' '+secs+' s':'')}
