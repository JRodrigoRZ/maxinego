import {products,notes,nextDays,names,windows,totals} from './model.mjs';
const $=id=>document.getElementById(id),v=$('view'),d=$('dialog'),days=nextDays(),orders=[];
const base={stories:true,video:true,banner:true,location:true,social:true,delivery:true,title:'Dejá listo el regalo de mañana',address:'Santa Cruz de la Sierra · Taller de ejemplo'};
let cfg={...base},current=null,slide=0;
const money=n=>'Bs '+n;
const head=t=>'<header class="modal-head"><h2 id="title" tabindex="-1">'+t+'</h2><button class="close" aria-label="Cerrar" data-act="close">×</button></header>';
const bouquet=id=>products.find(p=>p.id===id);
const getDay=id=>days.find(x=>x.id===id);
function open(html,focus='#title'){v.innerHTML=html;if(!d.open)d.showModal();(v.querySelector(focus)??v.querySelector('#title'))?.focus()}
function start(id){
 current={product:id,mode:cfg.delivery?'delivery':'pickup',date:days[0].id,window:'',note:'none'};
 orderForm();
}
$('products').innerHTML=products.map(p=>'<article class="card"><img class="card-art" src="/demos/petalo-de-barrio/flores.svg" alt="" width="500" height="480" style="--back:'+p.bg+';filter:'+p.filter+'"><div class="card-content"><h3>'+p.name+'</h3><p>'+p.desc+'</p><div class="row"><strong>'+money(p.price)+'</strong><button data-product="'+p.id+'" aria-label="Elegir '+p.name+'">Elegir</button></div></div></article>').join('');
function orderForm(focus){
 const q=current,p=bouquet(q.product),t=totals(p,q.mode),w=windows(q.mode,getDay(q.date),orders);
 const radio=cfg.delivery?'<button data-mode="delivery" aria-pressed="'+(q.mode==='delivery')+'">Entrega · Bs 15</button>':'';
 open(head('Programá tu regalo')+'<div class="box"><strong>'+p.name+'</strong> · '+money(p.price)+'</div><p class="caption" id="mode-label">Entrega o retiro</p><div class="choices" role="group" aria-labelledby="mode-label">'+radio+'<button data-mode="pickup" aria-pressed="'+(q.mode==='pickup')+'">Retiro · Gratis</button></div><p class="caption" id="date-label">Fecha de ejemplo</p><div class="choices" role="group" aria-labelledby="date-label">'+days.map(x=>'<button data-date="'+x.id+'" aria-pressed="'+(q.date===x.id)+'">'+x.label+'</button>').join('')+'</div><p id="window-label" class="caption">Franja · hora de Bolivia</p><div class="choices" role="group" aria-labelledby="window-label">'+w.map(x=>'<button data-window="'+x.id+'" aria-pressed="'+(x.id===q.window)+'" '+(x.disabled?'disabled aria-label="'+x.name+' no disponible"':'')+'>'+x.name+'</button>').join('')+'</div>'+(w.every(x=>x.disabled)?'<p class="muted">No hay franjas de ejemplo para ese día.</p>':'')+'<label class="field">Dedicatoria de ejemplo<select name="note">'+Object.entries(notes).map(([id,t])=>'<option value="'+id+'" '+(q.note===id?'selected':'')+'>'+t+'</option>').join('')+'</select></label><p class="total"><strong>Total simulado</strong><strong>'+money(t.total)+'</strong></p><button class="solid full" data-act="review" '+(q.window?'':'disabled')+'>Revisar pedido programado</button>',focus);
}
const deliveryLabel=mode=>mode==='delivery'?'Entrega programada':'Retiro programado';
function summary(q){
 const p=bouquet(q.product),t=totals(p,q.mode);
 return '<div class="box"><strong>'+p.name+'</strong><p>'+deliveryLabel(q.mode)+' · '+getDay(q.date).label+' · '+names[q.window]+'</p><p>Tarjeta: '+notes[q.note]+'</p><p>Ramo: '+money(t.subtotal)+' · Entrega: '+money(t.delivery)+'</p><p class="total"><strong>Total simulado</strong><strong>'+money(t.total)+'</strong></p></div>';
}
function review(){if(!current?.window)return;open(head('Revisá la programación')+summary(current)+'<p>No se pide dirección, no se cobra y no se envía ningún mensaje.</p><button class="solid full" data-act="submit">Simular pedido programado</button><button class="full" data-act="back">Cambiar fecha o franja</button>')}
function submit(){
 const q=current;if(!q||!windows(q.mode,getDay(q.date),orders).some(x=>x.id===q.window&&!x.disabled))return;
 const r={...q,id:'FLOR-DEMO-'+String(orders.length+1).padStart(2,'0')};orders.push(r);current=null;
 open(head('Programación simulada')+'<span class="label">'+r.id+' · Ejemplo</span>'+summary(r)+'<p>No se creó un pedido real ni se envió una notificación.</p><button class="solid full" data-act="orders">Ver pedidos de prueba</button><button class="full" data-act="close">Volver a la floristería</button>');
}
function ordersView(){
 open(head('Pedidos programados · Demo')+'<p class="muted">Solo aparecen los pedidos de esta pestaña. No se sincronizan con MaxiNego.</p>'+(orders.length?orders.slice().reverse().map(q=>'<span class="label">'+q.id+'</span>'+summary(q)).join(''):'<p class="box">Todavía no hay pedidos programados de ejemplo.</p>')+(orders.length?'<button class="full" data-act="clear">Borrar pedidos ficticios</button>':''));
}
$('products').addEventListener('click',e=>{const b=e.target.closest('[data-product]');if(b)start(b.dataset.product)});
$('orders').addEventListener('click',ordersView);
v.addEventListener('change',e=>{if(current&&e.target.name==='note')current.note=e.target.value});
const responses={days:'Podés elegir una fecha futura y una franja en hora de Bolivia.',prices:'La entrega de ejemplo cuesta Bs 15 y retirar es gratis.',cards:'Podés seleccionar una dedicatoria de ejemplo antes de revisar el pedido.'};
$('agent').addEventListener('click',()=>open(head('Agente Max · Demo')+'<p>Respuestas predefinidas de ejemplo.</p><div class="actions"><button data-q="days">¿Cómo programo un regalo?</button><button data-q="prices">¿Cuánto cuesta la entrega?</button><button data-q="cards">¿Puedo dedicar el ramo?</button></div><p class="box" id="answer" aria-live="polite">Elegí una pregunta.</p>'));
v.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b)return;
 if(b.dataset.mode){current.mode=b.dataset.mode;current.window='';orderForm('[data-mode="'+b.dataset.mode+'"]');return}
 if(b.dataset.date){current.date=b.dataset.date;current.window='';orderForm('[data-date="'+b.dataset.date+'"]');return}
 if(b.dataset.window){current.window=b.dataset.window;orderForm('[data-window="'+b.dataset.window+'"]');return}
 if(b.dataset.q){$('answer').textContent=responses[b.dataset.q];return}
 switch(b.dataset.act){case 'close':d.close();break;case 'review':review();break;case 'submit':submit();break;case 'back':orderForm();break;case 'orders':ordersView();break;case 'clear':orders.length=0;ordersView();break;case 'feature':start('amanecer');break}
});
const banners=[{detail:'Elegí una fecha y revisá la franja antes de simular el pedido.',id:'amanecer'},{title:'Una tarjeta cambia el regalo',detail:'Sumá una dedicatoria a tu Ramo Jardín.',id:'jardin'}];
function banner(){
 const b=banners[slide],el=$('banner-copy');el.innerHTML='<p class="eyebrow">BANNER DE EJEMPLO</p><h3></h3><p>'+b.detail+'</p><button>Ver ramo</button>';
 el.querySelector('h3').textContent=b.title??cfg.title;el.querySelector('button').addEventListener('click',()=>start(b.id));$('page').textContent=(slide+1)+' / 2';
}
function render(){
 for(const id of ['stories','banner','location','social'])$(id).hidden=!cfg[id];
 $('stories').querySelector('[data-story=video]').hidden=!cfg.video;$('address').textContent=cfg.address;banner();
}
$('prev').addEventListener('click',()=>{slide=1-slide;banner()});$('next').addEventListener('click',()=>{slide=1-slide;banner()});
$('stories').addEventListener('click',e=>{
 const b=e.target.closest('[data-story]');if(!b)return;const video=b.dataset.story==='video';
 open(head(video?'Del ramo al regalo · Video':'Flores de estación · Imagen')+(video?'<video class="media" controls muted playsinline preload="metadata" poster="/demos/petalo-de-barrio/petalo-poster.webp"><source src="/demos/petalo-de-barrio/petalo-estado.mp4" type="video/mp4"></video>':'<img class="media" src="/demos/petalo-de-barrio/flores.svg" alt="Ilustración de un ramo en tonos rosados">')+'<p>Estado de ejemplo del taller.</p><button class="solid full" data-act="feature">Probar Ramo Amanecer</button>');
});
const accounts={Instagram:'Vista previa de un ramo de estación.',Facebook:'Vista previa de una novedad del taller.',TikTok:'Ejemplo de video del armado de un regalo.',YouTube:'Ejemplo de presentación de la floristería.'};
$('social-buttons').addEventListener('click',e=>{const b=e.target.closest('[data-network]');if(b&&Object.hasOwn(accounts,b.dataset.network))open(head(b.dataset.network+' · Vista de ejemplo')+'<p class="box">'+accounts[b.dataset.network]+'</p><p>No se abre ningún perfil real.</p>')});
$('map').addEventListener('click',()=>{open(head('Mapa de retiro · Demo')+'<img class="map" src="/demos/petalo-de-barrio/map.svg" alt="Mapa ilustrado de un punto ficticio"><p id="point" class="box"></p><p>Sin indicaciones de ruta reales.</p>');$('point').textContent=cfg.address});
function panel(){
 const toggles=[['stories','Mostrar estados'],['video','Incluir video'],['banner','Mostrar banners'],['location','Mostrar ubicación'],['social','Mostrar redes'],['delivery','Ofrecer entrega programada']];
 open(head('Panel de comercio · Demo')+'<p class="muted">Los cambios son temporales. Podés volver a la vitrina y comprobar qué ve un cliente.</p><form id="panel-form"><div class="box">'+toggles.map(([k,t])=>'<label class="panel-toggle"><input type="checkbox" name="'+k+'" '+(cfg[k]?'checked':'')+'> '+t+'</label>').join('')+'<label class="panel-field">Título del primer banner<input name="bannerText" type="text" required maxlength="60"></label><label class="panel-field">Referencia de retiro<input name="pointText" type="text" required maxlength="90"></label></div><button class="solid full">Aplicar y ver vitrina</button><button type="button" class="full" id="restore">Restaurar ejemplos</button></form>');
 const f=$('panel-form');f.elements.bannerText.value=cfg.title;f.elements.pointText.value=cfg.address;
 f.addEventListener('submit',e=>{e.preventDefault();for(const [k] of toggles)cfg[k]=f.elements[k].checked;cfg.title=f.elements.bannerText.value.trim()||base.title;cfg.address=f.elements.pointText.value.trim()||base.address;slide=0;render();d.close();document.querySelector('.updates').scrollIntoView()});
 $('restore').addEventListener('click',()=>{cfg={...base};slide=0;render();panel()});
}
$('panel-button').addEventListener('click',panel);
d.addEventListener('close',()=>v.querySelector('video')?.pause());
render();
