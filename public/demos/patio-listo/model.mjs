export const items=[
{id:'silla',name:'Silla plegable',price:8,stock:40,paint:'#e9f0d8',desc:'Asiento para ceremonia o mesa.'},
{id:'mesa',name:'Mesa para 6 personas',price:45,stock:10,paint:'#ffecd0',desc:'Mesa rectangular para reuniones.'},
{id:'carpa',name:'Carpa de 3 × 3 m',price:160,stock:3,paint:'#dceadc',desc:'Sombra para un rincón del evento.'}
];
const DAY=86400000;
const local=new Intl.DateTimeFormat('en-CA',{timeZone:'America/La_Paz',year:'numeric',month:'2-digit',day:'2-digit'});
const df=new Intl.DateTimeFormat('es-BO',{timeZone:'UTC',weekday:'short',day:'numeric',month:'short'});
export function shift(id,n){return new Date(Date.parse(id+'T00:00:00Z')+n*DAY).toISOString().slice(0,10)}
export function dateLabel(id){return df.format(new Date(id+'T00:00:00Z'))}
export function horizon(now=new Date()){
 const p=Object.fromEntries(local.formatToParts(now).map(x=>[x.type,x.value]));
 const today=p.year+'-'+p.month+'-'+p.day;
 return {min:shift(today,1),max:shift(today,21)};
}
export function rangeDays(start,end,limit){
 const valid=id=>typeof id==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(id)&&Number.isFinite(Date.parse(id))&&new Date(id+'T00:00:00Z').toISOString().slice(0,10)===id;
 if(!valid(start)||!valid(end)||start>end||start<limit.min||end>limit.max)return [];
 const n=(Date.parse(end)-Date.parse(start))/DAY+1;
 if(n>7)return [];
 return Array.from({length:n},(_,i)=>shift(start,i))
}
export function availability(dates,orders){
 if(!dates.length)return {};
 return Object.fromEntries(items.map(p=>[p.id,Math.min(...dates.map(date=>Math.max(0,p.stock-orders.reduce((sum,o)=>sum+(o.status!=='Rechazado'&&o.start<=date&&date<=o.end?(o.qty[p.id]??0):0),0))))]));
}
export function quote(q,limit,orders){
 const days=rangeDays(q.start,q.end,limit);const available=availability(days,orders);
 const qtyOK=items.every(p=>Number.isInteger(q.qty[p.id])&&q.qty[p.id]>=0&&q.qty[p.id]<=200);
 const lines=qtyOK?items.filter(p=>q.qty[p.id]>0).map(p=>({p,qty:q.qty[p.id],sum:p.price*q.qty[p.id]*days.length})):[];
 const shortages=days.length?lines.filter(l=>l.qty>available[l.p.id]):[];
 return {days,available,lines,shortages,qtyOK,total:lines.reduce((n,l)=>n+l.sum,0),ok:!!days.length&&!!lines.length&&shortages.length===0};
}
