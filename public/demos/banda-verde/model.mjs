export const tables=[{id:'01',name:'Mesa 01',rate:25,description:'Pool clásico en el salón principal.'},{id:'02',name:'Mesa 02',rate:30,description:'Mesa con banca junto al lateral.'}];
export const OPEN=15*60,CLOSE=27*60,STEP=15,durations=[60,90];
const DAY=86400000;
const bol=new Intl.DateTimeFormat('en-CA',{timeZone:'America/La_Paz',year:'numeric',month:'2-digit',day:'2-digit'});
const label=new Intl.DateTimeFormat('es-BO',{timeZone:'UTC',weekday:'short',day:'numeric',month:'short'});
export function shift(id,n){return new Date(Date.parse(id+'T00:00:00Z')+n*DAY).toISOString().slice(0,10)}
export function nights(now=new Date()){
 const p=Object.fromEntries(bol.formatToParts(now).map(x=>[x.type,x.value])),t=p.year+'-'+p.month+'-'+p.day;
 return Array.from({length:5},(_,i)=>shift(t,i+1))
}
export const dayLabel=id=>label.format(new Date(id+'T00:00:00Z'));
export function clock(min){const h=Math.floor(min/60)%24,m=min%60;return String(h).padStart(2,'0')+':'+String(m).padStart(2,'0')}
export function stamp(day,minute){return dayLabel(shift(day,Math.floor(minute/1440)))+' · '+clock(minute)}
export function overlap(a,b,c,d){return a<d&&c<b}
export function slots(day,table,duration,orders){
 if(!tables.some(t=>t.id===table)||!durations.includes(duration))return [];
 const out=[];
 for(let start=OPEN;start+duration<=CLOSE;start+=STEP){
  const end=start+duration;
  const available=!orders.some(o=>o.day===day&&o.table===table&&o.status!=='Rechazada'&&overlap(start,end,o.start,o.end));
  out.push({start,end,available})
 }
 return out
}
export const estimate=(table,duration)=>tables.find(x=>x.id===table).rate*duration/60;
