export const products=[
{id:'clasica',name:'La Clásica',group:'Burgers',price:28,desc:'Smash, cheddar, pepinillos y salsa de la casa.',color:'#f4be71'},
{id:'doble',name:'Doble Plancha',group:'Burgers',price:36,desc:'Doble smash, doble cheddar y cebolla a la plancha.',color:'#ef946c'},
{id:'bbq',name:'BBQ Crocante',group:'Burgers',price:34,desc:'Smash, salsa BBQ, cebolla crocante y cheddar.',color:'#ecc192'},
{id:'combo',name:'Combo Plancha',group:'Combos',price:46,desc:'La Clásica, papas crocantes y gaseosa.',color:'#efd38b'},
{id:'papas',name:'Papas de la casa',group:'Extras',price:12,desc:'Corte delgado, crocantes y con un toque de sal.',color:'#f4b368'},
{id:'gaseosa',name:'Gaseosa fría',group:'Extras',price:8,desc:'Una bebida de 350 ml para acompañar.',color:'#ed9f86'}
];
export const extras=[
{id:'queso',name:'Cheddar extra',price:4},
{id:'tocino',name:'Tocino crocante',price:6},
{id:'salsa',name:'Salsa de la casa extra',price:3}];
export const cash=n=>'Bs '+n;
export const getExtras=(p,ids)=> p.group==='Extras'?[]:extras.filter(e=>ids.includes(e.id));
export const lineTotal=(p,extra,qty)=>(p.price+extra.reduce((a,e)=>a+e.price,0))*qty;
export function summarize(lines,mode){const subtotal=lines.reduce((a,l)=>a+lineTotal(l.p,l.extra,l.qty),0);const shipping=mode==='delivery'&&lines.length?10:0;return {subtotal,shipping,total:subtotal+shipping}}
export function addLine(lines,p,ids){
const extra=getExtras(p,ids), key=p.id+':'+extra.map(e=>e.id).join(',');
const prev=lines.find(x=>x.key===key);if(prev)prev.qty=Math.min(20,prev.qty+1);else lines.push({key,p,extra,qty:1});return key;
}
