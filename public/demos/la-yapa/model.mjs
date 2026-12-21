export const money = value => 'Bs '+value;
export function purchase(items, units, delivery) {
 const lines=items.flatMap(([n,pack,group,price,stock],i)=>units[i]?[{i,n,pack,q:units[i],amount:price*units[i],ok:units[i]<=stock}]:[]);
 const fee=delivery&&lines.length?8:0;
 return {lines,fee,total:lines.reduce((t,p)=>t+p.amount,fee),valid:!!lines.length&&lines.every(p=>p.ok)};
}
export function quote(service,size){return service[1]+(size==='Grande'?25:size==='Mediano'?12:0);}
export function days(now = new Date()){
 const iso=new Intl.DateTimeFormat('en-CA',{timeZone:'America/La_Paz',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
 return Array.from({length:8},(_,i)=>new Date(Date.parse(iso+'T12:00:00Z')+(i+1)*86400000)).filter(d=>d.getUTCDay()!==0).slice(0,5).map(d=>[d.toISOString().slice(0,10),new Intl.DateTimeFormat('es-BO',{timeZone:'UTC',weekday:'short',day:'numeric',month:'short'}).format(d)]);
}
export const freeSlot=(bookings,day,slot)=>!bookings.some(b=>b.day===day&&b.slot===slot&&b.status!=='Rechazada');
