export const products=[
{id:'amanecer',name:'Ramo Amanecer',price:89,desc:'Flores en tonos rosados y papel natural.',bg:'#f4dadd',filter:'none'},
{id:'jardin',name:'Ramo Jardín',price:119,desc:'Flores mixtas con follaje y cinta.',bg:'#dfebd8',filter:'hue-rotate(17deg)'},
{id:'celebrar',name:'Ramo Para Celebrar',price:149,desc:'Ramo grande con acabado en tonos cálidos.',bg:'#f4e3c9',filter:'hue-rotate(38deg)'}
];
export const notes={none:'Sin tarjeta',birthday:'¡Feliz cumpleaños!',thanks:'Gracias por todo',forYou:'Pensé en vos'};
const format=new Intl.DateTimeFormat('en-CA',{timeZone:'America/La_Paz',year:'numeric',month:'2-digit',day:'2-digit'});
const label=new Intl.DateTimeFormat('es-BO',{timeZone:'UTC',weekday:'short',day:'numeric',month:'short'});
export function nextDays(now=new Date()){
 const p=Object.fromEntries(format.formatToParts(now).map(x=>[x.type,x.value]));
 const d=new Date(p.year+'-'+p.month+'-'+p.day+'T00:00:00Z'),out=[];
 while(out.length<3){d.setUTCDate(d.getUTCDate()+1);if(d.getUTCDay()!==0)out.push({id:d.toISOString().slice(0,10),label:label.format(d),weekDay:d.getUTCDay()});}
 return out;
}
export const names={morning:'09:00 a 11:00',midday:'12:00 a 14:00',aft:'15:00 a 17:00'};
export function windows(mode,day,existing){
 if(!day||!['pickup','delivery'].includes(mode))return [];
 return ['morning','midday','aft'].map(x=>({id:x,name:names[x],disabled:(mode==='delivery'&&x==='morning'&&day.weekDay===6)||existing.some(e=>e.mode===mode&&e.date===day.id&&e.window===x)}));
}
export function totals(p,mode){const delivery=mode==='delivery'?15:0;return {subtotal:p.price,delivery,total:p.price+delivery}}
