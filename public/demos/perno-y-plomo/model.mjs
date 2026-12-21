export const categories=['Todos','Pintura','Fijaciones','Plomería'];
export const catalog=[
{id:'latex',name:'Látex blanco interior',cat:'Pintura',sku:'PIN-04',unit:'balde',details:'Presentación de 4 L.',price:86,color:'#e8ebe3',shape:'paint'},
{id:'rodillo',name:'Rodillo de 9 pulgadas',cat:'Pintura',sku:'PIN-09',unit:'unidad',details:'Mango reutilizable.',price:29,color:'#fbe4a5',shape:'roller'},
{id:'cinta',name:'Cinta de enmascarar',cat:'Pintura',sku:'PIN-25',unit:'rollo',details:'Ancho de 25 mm.',price:12,color:'#f0ebe0',shape:'tape'},
{id:'tornillos',name:'Tornillos para madera',cat:'Fijaciones',sku:'FIJ-50',unit:'caja',details:'Caja de 50 piezas.',price:20,color:'#dfe9dc',shape:'bolt'},
{id:'tarugos',name:'Tarugos de 8 mm',cat:'Fijaciones',sku:'FIJ-08',unit:'bolsa',details:'Bolsa de 10 piezas.',price:9,color:'#fbe4a5',shape:'tape'},
{id:'pvc',name:'Tubo de PVC de ½ pulgada',cat:'Plomería',sku:'PLO-12',unit:'metro',details:'Precio por metro lineal.',price:16,color:'#d5e7e2',shape:'pipe'}
];
export const find=id=>catalog.find(p=>p.id===id);
export const normalize=s=>s.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().trim();
export function matches(category,search){const q=normalize(search);return catalog.filter(p=>(category==='Todos'||p.cat===category)&&normalize([p.name,p.sku,p.cat,p.details].join(' ')).includes(q))}
export function setQty(list,id,n){if(!find(id)||!Number.isInteger(n)||n<0||n>99)return false;if(n===0)list.delete(id);else list.set(id,n);return true}
export function summarize(list){const lines=[...list].map(([id,qty])=>({p:find(id),qty})).filter(x=>x.p).map(x=>({...x,amount:x.p.price*x.qty}));return {lines,total:lines.reduce((n,x)=>n+x.amount,0)}}
export const paintKit=[['latex',2],['rodillo',1],['cinta',1]];
