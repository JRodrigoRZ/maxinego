export const slots=['09:00','10:30','14:00','16:30'];
export const bikes=['Honda CB 125','Yamaha FZ 150','Suzuki GN 125'];
export const services={maintenance:{name:'Mantenimiento',price:120},brakes:{name:'Frenos',price:95},drive:{name:'Transmisión',price:145}};
const bol=new Intl.DateTimeFormat('en-CA',{timeZone:'America/La_Paz',year:'numeric',month:'numeric',day:'numeric'});
export function days(now=new Date()){
 const p=Object.fromEntries(bol.formatToParts(now).map(x=>[x.type,x.value]));
 const d=new Date(Date.UTC(+p.year,+p.month-1,+p.day)); const result=[];
 while(result.length<5){d.setUTCDate(d.getUTCDate()+1); if(d.getUTCDay())result.push(d.toISOString().slice(0,10))}
 return result
}
export const dayLabel=d=>new Intl.DateTimeFormat('es-BO',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(d+'T00:00:00Z'));
export const free=(orders,date,slot)=>slots.includes(slot)&&!orders.some(o=>o.type==='inspection'&&o.date===date&&o.slot===slot&&o.status!=='Rechazada');
export function request(orders,draft,dates){
 if(!bikes.includes(draft.bike))return null;
 const id='K0-DEMO-'+String(orders.length+1).padStart(2,'0');
 if(draft.type==='inspection'&&dates.includes(draft.date)&&free(orders,draft.date,draft.slot))
   return {id,type:draft.type,bike:draft.bike,date:draft.date,slot:draft.slot,status:'Pendiente'};
 if(draft.type==='quote'&&Object.hasOwn(services,draft.service))
   return {id,type:draft.type,bike:draft.bike,service:draft.service,status:'Por cotizar'};
 return null
}
export function transition(order,action){
 if(order.type==='inspection'&&order.status==='Pendiente'&&['Confirmar','Rechazar'].includes(action))
   return {...order,status:action==='Confirmar'?'Confirmada':'Rechazada'};
 if(order.type==='quote'&&order.status==='Por cotizar'&&action==='Preparar estimado')
   return {...order,status:'Estimado listo',price:services[order.service].price};
 return order
}
