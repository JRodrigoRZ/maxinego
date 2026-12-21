export const items=[
{id:'remera',name:'Remera Base',group:'Remeras',shape:'tee',price:69,bg:'#e8dfcf',desc:'Corte recto y bolsillo al pecho.',sizes:['S','M','L','XL'],variants:[{id:'arena',name:'Arena',hex:'#c6ad81',stock:[4,4,2,1]},{id:'negro',name:'Negro',hex:'#353730',stock:[3,4,0,2]}]},
{id:'ruta',name:'Sobrecamisa Ruta',group:'Sobrecamisas',shape:'jacket',price:159,bg:'#dce4cc',desc:'Una capa liviana con dos bolsillos.',sizes:['S','M','L'],variants:[{id:'oliva',name:'Oliva',hex:'#607552',stock:[1,3,0]},{id:'tabaco',name:'Tabaco',hex:'#a27a57',stock:[2,1,3]}]},
{id:'gorra',name:'Gorra Barrio',group:'Accesorios',shape:'cap',price:55,bg:'#e7deca',desc:'Visera curva con ajuste trasero.',sizes:['Única'],variants:[{id:'oliva',name:'Oliva',hex:'#617454',stock:[3]},{id:'arena',name:'Arena',hex:'#c6ad81',stock:[4]}]}
];
export function stock(p,c,s){return p?.variants.find(v=>v.id===c)?.stock[p.sizes.indexOf(s)]??0;}
export function keyOf(p,c,s){return [p.id,c,s].join(':')}
export function available(lines,p,c,s){return Math.max(0,stock(p,c,s)-(lines.find(l=>l.key===keyOf(p,c,s))?.qty??0))}
export function add(lines,p,c,s) {
 if(available(lines,p,c,s)<=0)return false;const key=keyOf(p,c,s),old=lines.find(l=>l.key===key);
 if(old)old.qty++;else lines.push({p,c,s,key,qty:1});return true;
}
export function summarize(lines){return lines.reduce((a,x)=>({count:a.count+x.qty,total:a.total+x.qty*x.p.price}),{count:0,total:0})}
