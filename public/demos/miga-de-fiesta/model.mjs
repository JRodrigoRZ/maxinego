const zone='America/La_Paz';
const iso=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'});
const label=new Intl.DateTimeFormat('es-BO',{timeZone:'UTC',weekday:'short',day:'numeric',month:'short'});
export const designs=[
{id:'lazo',name:'Torta Lazo de Fiesta',base:115,look:'#f6d7df',filter:'none',detail:'Cobertura rosa y lazos ilustrados.'},
{id:'cacao',name:'Torta Cacao',base:130,look:'#ffe5c5',filter:'sepia(.53) saturate(.85)',detail:'Tonos cálidos y decoración de chocolate.'},
{id:'jardin',name:'Torta Jardín',base:145,look:'#e7e4f2',filter:'hue-rotate(285deg) saturate(.78)',detail:'Tonos lila y detalles para celebraciones.'}
];
export const portions=[{id:'8',label:'8 porciones',delta:0},{id:'12',label:'12 porciones',delta:35},{id:'18',label:'18 porciones',delta:75}];
export const flavors=[{id:'vanilla',label:'Vainilla',delta:0},{id:'chocolate',label:'Chocolate',delta:10},{id:'dulce',label:'Vainilla y dulce de leche',delta:15}];
export const decorations=[{id:'classic',label:'Clásica',delta:0},{id:'ribbon',label:'Con lazos',delta:20},{id:'party',label:'Fiesta con cerezas',delta:30}];
export const messages=[{id:'none',label:'Sin inscripción'},{id:'birthday',label:'¡Feliz cumpleaños!'},{id:'celebrate',label:'¡A celebrar!'}];
export const pickupLabel='17:00 (hora de Bolivia)';
export function dates(now=new Date()){
 const parts=Object.fromEntries(iso.formatToParts(now).map(x=>[x.type,x.value]));
 const start=new Date(parts.year+'-'+parts.month+'-'+parts.day+'T00:00:00Z');
 return Array.from({length:8},(_,i)=>{const day=new Date(start.getTime()+(i+1)*86400000),id=day.toISOString().slice(0,10);return {id,label:label.format(day),at:new Date(id+'T17:00:00-04:00').getTime(),closed:day.getUTCDay()===0}});
}
export const find=(arr,id)=>arr.find(x=>x.id===id);
export function availability(day,capacity,orders,now=new Date()){
 if(day.closed)return {ok:false,label:'Taller cerrado',left:0};
 if(day.at-now.getTime()<48*3600000)return {ok:false,label:'Requiere 48 h',left:0};
 const left=Math.max(0,(capacity[day.id]??2)-orders.filter(o=>o.date===day.id&&o.status!=='Rechazado').length);
 return left?{ok:true,label:left+' '+(left===1?'cupo':'cupos'),left}:{ok:false,label:'Completo',left};
}
export function breakdown(q){
 const cake=find(designs,q.cake),size=find(portions,q.size),flavor=find(flavors,q.flavor),decor=find(decorations,q.decor),message=find(messages,q.message);
 if(!cake||!size||!flavor||!decor||!message)return null;
 return {cake,size,flavor,decor,message,total:cake.base+size.delta+flavor.delta+decor.delta};
}
