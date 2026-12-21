export const services=[
  {id:'corte',name:'Corte clásico',price:35,duration:30,desc:'Corte a tijera o máquina, contornos y peinado.'},
  {id:'barba',name:'Perfilado de barba',price:30,duration:30,desc:'Definición de líneas, recorte a medida y acabado.'},
  {id:'combo',name:'Corte + barba',price:65,duration:60,desc:'Corte completo y perfilado en un solo turno.'}
];
export const professionals=[
  {id:'lucas',name:'Lucas',ids:['corte','combo'],from:600,to:840},
  {id:'mateo',name:'Mateo',ids:['corte','barba','combo'],from:660,to:900}
];
export const cash=x=>'Bs '+x;
export function timeOf(min){return String(Math.floor(min/60)).padStart(2,'0')+':'+String(min%60).padStart(2,'0')}
const dayFormat=new Intl.DateTimeFormat('en-CA',{timeZone:'America/La_Paz',year:'numeric',month:'2-digit',day:'2-digit'});
const labelFormat=new Intl.DateTimeFormat('es-BO',{timeZone:'UTC',weekday:'short',day:'numeric',month:'short'});
export function dates(now=new Date()){
  const p=Object.fromEntries(dayFormat.formatToParts(now).map(x=>[x.type,x.value]));
  const date=new Date(p.year+'-'+p.month+'-'+p.day+'T00:00:00Z');
  const result=[];
  while(result.length<3){
    date.setUTCDate(date.getUTCDate()+1);
    if(date.getUTCDay()!==0)result.push({id:date.toISOString().slice(0,10),label:labelFormat.format(date)});
  }
  return result;
}
export function slots(pro,service,date,entries){
  if(!pro?.ids.includes(service?.id))return [];
  const out=[];
  for(let start=pro.from;start+service.duration<=pro.to;start+=30){
    const busy=entries.some(e=>e.date===date&&e.pro===pro.id&&e.status!=='rechazada'&&start<e.time+e.duration&&start+service.duration>e.time);
    out.push({start,busy});
  }
  return out;
}
