import {items,stock,available,add,summarize} from './model.mjs';
const $=id=>document.getElementById(id),v=$('view'),d=$('dialog'),lines=[];
const money=n=>'Bs '+n, variant=(p,c)=>p.variants.find(x=>x.id===c), cats=['Todo','Remeras','Sobrecamisas','Accesorios'];let picked=null,filter='Todo',guideReturns=false;
const head=t=>'<header class="modal-head"><h2 id="title" tabindex="-1">'+t+'</h2><button class="close" aria-label="Cerrar" data-act="close">×</button></header>';
function open(html,focus){v.innerHTML=html;if(!d.open)d.showModal();if(focus)(v.querySelector(focus)??v.querySelector('#title'))?.focus()}
const art=(p,c,mod=false)=>'<div class="card-image '+(mod?'modal-art':'')+'" style="--bg:'+p.bg+';color:'+variant(p,c).hex+'"><svg viewBox="0 0 360 310" role="img" aria-label="'+p.name+' en '+variant(p,c).name+'"><use href="/demos/trama-urbana/garments.svg#'+p.shape+'"/></svg></div>';
const dot=x=>'<span class="dot" aria-hidden="true" style="--swatch:'+x.hex+'"></span>';
const refresh=()=>$('count').textContent=summarize(lines).count;
function catalog(){
 $('filters').innerHTML=cats.map(c=>'<button data-filter="'+c+'" aria-pressed="'+(filter===c)+'">'+c+'</button>').join('');
 $('products').innerHTML=items.filter(p=>filter==='Todo'||p.group===filter).map(p=>'<article class="card">'+art(p,p.variants[0].id)+'<div class="card-content"><h3>'+p.name+'</h3><p>'+p.desc+'</p><span class="dots" aria-label="'+p.variants.map(x=>x.name).join(', ')+'">'+p.variants.map(dot).join('')+'</span><div class="bar"><strong class="price">'+money(p.price)+'</strong><button data-item="'+p.id+'" aria-label="Ver '+p.name+'">Ver opciones</button></div></div></article>').join('');
}
function options(focus='#title'){
 const {p,c,s}=picked,n=s?available(lines,p,c,s):null;
 open(head(p.name)+art(p,c,true)+'<p><strong>'+money(p.price)+'</strong> · '+p.desc+'</p><p class="caption" id="color-label">Color: '+variant(p,c).name+'</p><div class="choices" role="group" aria-labelledby="color-label">'+p.variants.map(x=>'<button data-color="'+x.id+'" aria-pressed="'+(c===x.id)+'">'+dot(x)+x.name+'</button>').join('')+'</div><p class="caption" id="size-label">Talla</p><div class="choices" role="group" aria-labelledby="size-label">'+p.sizes.map((x,i)=>{const n=available(lines,p,c,x);return '<button data-sx="'+i+'" aria-label="'+x+(n?'':' agotada')+'" aria-pressed="'+(s===x)+'" '+(n?'':'disabled')+'>'+x+'</button>'}).join('')+'</div>'+(p.sizes.length>1?'<button class="outline" data-act="guide">Guía de tallas</button>':'')+'<p class="caption availability '+(n===0?'off':'')+'" aria-live="polite">'+(n===null?'Elegí una talla disponible.':n===0?'Esta combinación ya no está disponible.':n+' '+(n===1?'unidad disponible':'unidades disponibles')+' en esta simulación.')+'</p><p class="muted">El stock por combinación es ilustrativo; no consulta inventario real.</p><button class="solid full" data-act="add" '+(n>0?'':'disabled')+'>Agregar a la bolsa · '+money(p.price)+'</button>',focus);
}
function guide(from){
 guideReturns=from;
 open(head('Guía de tallas')+'<p>Medí una prenda similar en plano, de axila a axila. Estas medidas son de ejemplo, no corresponden a un comercio real.</p><table><thead><tr><th>Talla</th><th>Ancho de pecho</th><th>Largo</th></tr></thead><tbody><tr><th>S</th><td>48 cm</td><td>64 cm</td></tr><tr><th>M</th><td>51 cm</td><td>67 cm</td></tr><tr><th>L</th><td>54 cm</td><td>70 cm</td></tr><tr><th>XL</th><td>58 cm</td><td>73 cm</td></tr></tbody></table><button class="outline full" data-act="back-guide">'+(from?'Volver a la prenda':'Cerrar guía')+'</button>','#title');
}
const rowText=l=>l.p.name+' · talla '+l.s+' · '+variant(l.p,l.c).name;
function bag(focus='#title') {
 const t=summarize(lines);
 open(head('Tu bolsa de prueba')+(lines.length?'<ul class="lines">'+lines.map((l,i)=>'<li class="line"><div><strong>'+rowText(l)+'</strong><p>'+money(l.qty*l.p.price)+'</p></div><div class="qty"><button data-act="minus" data-i="'+i+'" aria-label="Quitar una unidad de '+l.p.name+'">−</button>'+l.qty+'<button data-act="plus" data-i="'+i+'" aria-label="Agregar una unidad de '+l.p.name+'" '+(stock(l.p,l.c,l.s)>l.qty?'':'disabled')+'>+</button></div></li>').join('')+'</ul><p class="totals"><strong>Subtotal simulado</strong><strong>'+money(t.total)+'</strong></p><button class="solid full" data-act="review">Revisar pedido de ejemplo</button>':'<p>La bolsa está vacía.</p><button class="outline full" data-act="close">Volver a la colección</button>'),focus);
}
function review(){
 const t=summarize(lines);
 open(head('Revisá tu pedido de ejemplo')+'<div class="box">'+lines.map(l=>'<p>'+l.qty+' × '+rowText(l)+' · '+money(l.qty*l.p.price)+'</p>').join('')+'</div><p class="totals"><strong>Total simulado</strong><strong>'+money(t.total)+'</strong></p><p>No se solicitan datos ni se envía una compra real.</p><button class="solid full" data-act="confirm">Simular compra</button><button class="outline full" data-act="bag">Volver a la bolsa</button>','#title');
}
$('filters').addEventListener('click',e=>{const b=e.target.closest('[data-filter]');if(b){filter=b.dataset.filter;catalog();$('filters').querySelector('[aria-pressed=true]').focus()}});
$('products').addEventListener('click',e=>{const b=e.target.closest('[data-item]');if(!b)return;const p=items.find(x=>x.id===b.dataset.item);picked={p,c:p.variants[0].id,s:p.sizes.length===1?p.sizes[0]:null};options()});
$('cart').addEventListener('click',()=>bag());
$('size-guide').addEventListener('click',()=>guide(false));
const replies={medir:'Medí una prenda que te quede bien, de axila a axila. Comparala con la guía ficticia de la tienda.',colores:'La Sobrecamisa Ruta viene en Oliva y Tabaco. Elegí el color para actualizar la vista.',compra:'Podés armar una bolsa y simular una compra sin datos personales ni mensajes.'};
$('agent').addEventListener('click',()=>open(head('Agente Max · Demo')+'<p>Estas respuestas son de ejemplo.</p><div class="actions"><button data-q="medir">¿Cómo mido mi talla?</button><button data-q="colores">¿Qué colores tiene Ruta?</button><button data-q="compra">¿El pedido es real?</button></div><p class="box" id="answer" aria-live="polite">Elegí una pregunta.</p>','#title'));
v.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b)return;
 if(b.dataset.color){picked.c=b.dataset.color;options('[data-color="'+picked.c+'"]');return}
 if(b.dataset.sx){picked.s=picked.p.sizes[Number(b.dataset.sx)];options('[data-sx="'+b.dataset.sx+'"]');return}
 if(b.dataset.q){$('answer').textContent=replies[b.dataset.q];return}
 switch(b.dataset.act){
 case 'close':d.close();break;
 case 'guide':guide(true);break;
 case 'back-guide':if(guideReturns)options();else d.close();break;
 case 'add':if(add(lines,picked.p,picked.c,picked.s)){refresh();bag()}break;
 case 'bag':bag();break;
 case 'review':if(lines.length)review();break;
 case 'minus':case 'plus':{const i=Number(b.dataset.i),l=lines[i];if(!l)return;if(b.dataset.act==='plus'&&l.qty<stock(l.p,l.c,l.s))l.qty++;if(b.dataset.act==='minus'&&--l.qty===0)lines.splice(i,1);refresh();bag('[data-act="'+b.dataset.act+'"][data-i="'+i+'"]:not(:disabled)');break;}
 case 'confirm':{const t=summarize(lines);lines.length=0;refresh();open(head('Compra simulada')+'<div class="box"><strong>'+money(t.total)+'</strong><p>No se creó un pedido, no se enviaron mensajes y no se cambió inventario real.</p></div><button class="solid full" data-act="close">Volver a la colección</button>','#title');break;}
 }
});
catalog();

const defaultShow={stories:true,video:true,banners:true,location:true,social:true,
 title:'Sobrecamisa Ruta · Bs 159',address:'Santa Cruz de la Sierra · Punto de retiro de ejemplo'};
let show={...defaultShow}, adIndex=0;
const banners=[
 {detail:'Oliva o Tabaco. Probá cómo cambia la prenda al elegir el color.',button:'Ver sobrecamisas',cat:'Sobrecamisas'},
 {title:'Básicos para todos los días',detail:'Remeras con guía de tallas y opciones de color.',button:'Ver remeras',cat:'Remeras'}
];
function displayBanner(){
 const b=banners[adIndex], root=$('ad');
 root.innerHTML='<p class="eyebrow">BANNER DE COLECCIÓN</p><h3></h3><p>'+b.detail+'</p><button type="button">'+b.button+'</button>';
 root.querySelector('h3').textContent=b.title??show.title;
 $('ad-count').textContent=(adIndex+1)+' / '+banners.length;
 root.querySelector('button').addEventListener('click',()=>{filter=b.cat;catalog();$('coleccion').scrollIntoView()});
}
function renderShow(){
 for(const id of ['stories','banners','location','social'])$(id).hidden=!show[id];
 $('stories').querySelector('[data-story=video]').hidden=!show.video;
 $('address').textContent=show.address;displayBanner();
}
function state(kind){
 const video=kind==='video';
 open(head(video?'Dos tonos de Ruta · Video':'Base en Arena · Estado')+(video
 ?'<video class="media" controls playsinline muted preload="metadata" poster="/demos/trama-urbana/ruta-portada.webp"><source src="/demos/trama-urbana/ruta-look.mp4" type="video/mp4"></video><p>Clip animado de ejemplo: Oliva y Tabaco.</p>'
 : art(items[0],'arena',true)+'<p>Remera Base en Arena · Bs 69</p>')+'<button class="outline full" id="state-item">'+(video?'Ver la Sobrecamisa Ruta':'Ver la Remera Base')+'</button>','#title');
 $('state-item').addEventListener('click',()=>{
 const item=items[video?1:0];picked={p:item,c:item.variants[0].id,s:null};options();
 });
}
const networks={Instagram:'Una foto de la Remera Base en Arena.',Facebook:'Un anuncio de la colección de ejemplo.',TikTok:'Un clip corto combinando dos colores.',YouTube:'Vista previa del video de presentación.'};
$('stories').addEventListener('click',e=>{const b=e.target.closest('[data-story]');if(b)state(b.dataset.story)});
$('ad-prev').addEventListener('click',()=>{adIndex=(adIndex+banners.length-1)%banners.length;displayBanner()});
$('ad-next').addEventListener('click',()=>{adIndex=(adIndex+1)%banners.length;displayBanner()});
$('map').addEventListener('click',()=>{
 open(head('Mapa de retiro · Demo')+'<img class="map" src="/demos/trama-urbana/map.svg" alt="Mapa ilustrado con un punto de retiro ficticio"><p id="where" class="box"></p><p class="muted">No se abre una ubicación real.</p>','#title');
 $('where').textContent=show.address;
});
$('social-buttons').addEventListener('click',e=>{const b=e.target.closest('[data-network]');if(b&&Object.hasOwn(networks,b.dataset.network))open(head(b.dataset.network+' · Vista de ejemplo')+'<p>Trama Urbana</p><p class="box">'+networks[b.dataset.network]+'</p><p class="muted">No se abre ningún perfil externo.</p>','#title')});
function showPanel(){
 const fields=[['stories','Mostrar estados'],['video','Incluir estado en video'],['banners','Mostrar banners'],['location','Mostrar ubicación'],['social','Mostrar redes']];
 open(head('Panel de comercio · Demo')+'<p>Probá cómo se reflejan estos cambios en la vitrina. No se guardan en MaxiNego.</p><form id="store-show"><div class="box">'+fields.map(([k,t])=>'<label class="panel-toggle"><input name="'+k+'" type="checkbox" '+(show[k]?'checked':'')+'> '+t+'</label>').join('')+'<label class="panel-field">Título del primer banner<input name="bannerTitle" type="text" maxlength="60" required></label><label class="panel-field">Ubicación de ejemplo<input name="demoAddress" type="text" maxlength="90" required></label></div><button class="solid full">Aplicar y ver vitrina</button><button type="button" class="outline full" id="reset-show">Restaurar ejemplos</button></form>','#title');
 const form=$('store-show');form.elements.bannerTitle.value=show.title;form.elements.demoAddress.value=show.address;
 form.addEventListener('submit',e=>{e.preventDefault();for(const [k] of fields)show[k]=form.elements[k].checked;show.title=form.elements.bannerTitle.value.trim()||defaultShow.title;show.address=form.elements.demoAddress.value.trim()||defaultShow.address;adIndex=0;renderShow();d.close();document.querySelector('.mood').scrollIntoView()});
 $('reset-show').addEventListener('click',()=>{show={...defaultShow};adIndex=0;renderShow();showPanel()});
}
$('panel-trigger').addEventListener('click',showPanel);
d.addEventListener('close',()=>v.querySelector('video')?.pause());
renderShow();
