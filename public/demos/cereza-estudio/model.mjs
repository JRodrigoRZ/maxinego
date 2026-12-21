export const services=[
 {id:'clasica',name:'Manicura clásica',price:45,duration:45,desc:'Limado, cuidado de cutícula y esmalte tradicional.',color:'#e85d86'},
 {id:'semi',name:'Esmaltado semipermanente',price:75,duration:60,desc:'Manicura y color semipermanente con acabado brillante.',color:'#a41636'},
 {id:'gel',name:'Refuerzo en gel',price:110,duration:75,desc:'Refuerzo sobre la uña natural y color a elección.',color:'#6e1641'}
];
export const products=[
 {id:'cherry',name:'Esmalte Rojo Cereza',price:32,stock:8,desc:'Esmalte tradicional · 12 ml',color:'#b31e42'},
 {id:'oil',name:'Aceite de cutículas',price:28,stock:5,desc:'Pincel aplicador · 5 ml',color:'#f9a1b6'},
 {id:'file',name:'Set de limas',price:18,stock:6,desc:'Dos limas para cuidado en casa',color:'#e76c93'},
 {id:'pink',name:'Esmalte Rosa Sorbete',price:32,stock:0,desc:'Esmalte tradicional · 12 ml',color:'#f67a9d'}
];
export const money=n=>'Bs '+n;
export const time=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
export function dates(now=new Date()){
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/La_Paz',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now).map(x=>[x.type,x.value]));
 const start=Date.parse(p.year+'-'+p.month+'-'+p.day+'T12:00:00Z');
 const label=new Intl.DateTimeFormat('es-BO',{timeZone:'UTC',weekday:'short',day:'numeric',month:'short'});
 return Array.from({length:7},(_,i)=>new Date(start+(i+1)*86400000)).filter(x=>x.getUTCDay()!==0).slice(0,5).map(x=>[x.toISOString().slice(0,10),label.format(x)]);
}
export function details(id,art){
 const s=services.find(s=>s.id===id);
 return s?{...s,price:s.price+(art?20:0),duration:s.duration+(art?15:0)}:null;
}
export function free(rows,day,start,duration){
 return Number.isInteger(start)&&start>=540&&start%30===0&&duration>0&&start+duration<=1080&&!rows.some(r=>r.day===day&&r.status!=='Rechazada'&&start<r.end&&r.start<start+duration);
}
export const plans=(rows,day,duration)=>Array.from({length:18},(_,i)=>540+30*i).filter(start=>start+duration<=1080).map(start=>({start,available:free(rows,day,start,duration)}));
export function order(bag,stock){
 const lines=products.filter(p=>bag[p.id]>0).map(p=>({...p,qty:bag[p.id],amount:bag[p.id]*p.price}));
 return {lines,total:lines.reduce((s,x)=>s+x.amount,0),valid:lines.length>0&&lines.every(l=>Number.isInteger(l.qty)&&l.qty<=stock[l.id])};
}
