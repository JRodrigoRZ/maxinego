import {products,extras,cash,getExtras,lineTotal,summarize,addLine} from './model.mjs';
const $=id=>document.getElementById(id), drawer=$('drawer'), body=$('dialog-body'), lines=[];
let mode='pickup', toastTimer, selected, snapshot=null;
const head=title=>'<header class="drawer-head"><h2 id="dialog-title">'+title+'</h2><button type="button" aria-label="Cerrar" class="close" data-action="close">×</button></header>';
const svg=(id)=>(id==='papas'
? '<svg viewBox="0 0 120 120" aria-hidden="true"><g stroke="#673223" stroke-width="3"><path fill="#ffd45c" d="m33 57-5-38 10-2 9 39m1 1-3-43 10-1 5 43m2 1 3-43 10 1-2 44m1-1 11-38 10 3-9 39"/><path fill="#a92324" d="M24 52q36 15 72 0l-9 52H33Z"/><path fill="#ffe197" d="M54 75h12v13H54z"/></g></svg>'
: '<svg viewBox="0 0 120 120" aria-hidden="true"><g stroke="#673223" stroke-width="3"><path fill="#ffe197" d="m70 27 7-19 15 3"/><path fill="#a92324" d="M33 29h54l-8 77H41Z"/><path fill="#ffe197" d="M35 49h50l-3 24H38Z"/><path fill="#fff4db" d="M30 25h60v12H30Z"/></g></svg>');
function catalog(filter='Todo'){
  $('products').innerHTML=products.filter(p=>filter==='Todo'||p.group===filter).map(p=>
  '<article class="product"><div class="product-art" style="--card:'+p.color+'">'+(p.group==='Extras'?svg(p.id):'<img src="/demos/la-plancha/burger.svg" alt="" width="190" height="153" loading="lazy">')+'</div><div class="product-content"><h3>'+p.name+'</h3><p>'+p.desc+'</p><div class="product-bottom"><strong class="price">'+cash(p.price)+'</strong><button data-product="'+p.id+'" aria-label="Elegir '+p.name+'">Elegir</button></div></div></article>').join('');
}
function open(html){body.innerHTML=html;if(!drawer.open)drawer.showModal()}
function toast(text){clearTimeout(toastTimer);$('toast').textContent=text;toastTimer=setTimeout(()=>$('toast').textContent='',2600)}
function updateCount(){$('cart-count').textContent=lines.reduce((a,l)=>a+l.qty,0)}
function pick(id){
  selected=products.find(p=>p.id===id);if(!selected)return;
  open(head(selected.name)+'<p>'+selected.desc+'</p>'+(selected.group==='Extras'?'':'<fieldset class="group"><legend>Sumale un extra</legend>'+extras.map(e=>'<label class="pick"><input type="checkbox" value="'+e.id+'"> '+e.name+'<b>+'+cash(e.price)+'</b></label>').join('')+'</fieldset>')+'<button class="solid full" data-action="add" id="add">Agregar · '+cash(selected.price)+'</button>');
}
function selections(){return Array.from(body.querySelectorAll('input[type=checkbox]:checked')).map(e=>e.value)}
function cart(){
  const totals=summarize(lines,mode);
  open(head('Tu carrito de prueba')+
    (lines.length===0?'<p>Todavía no elegiste nada.</p><button class="solid full" data-action="menu">Ver la carta</button>':
    '<ul class="lines">'+lines.map((l,i)=>'<li class="line"><div><strong>'+l.p.name+'</strong>'+(l.extra.length?'<div class="subtle">'+l.extra.map(e=>e.name).join(', ')+'</div>':'')+'<b>'+cash(lineTotal(l.p,l.extra,l.qty))+'</b></div><div class="qty"><button data-action="minus" data-i="'+i+'" aria-label="Quitar una unidad de '+l.p.name+'">−</button><span>'+l.qty+'</span><button data-action="plus" data-i="'+i+'" aria-label="Añadir una unidad de '+l.p.name+'">+</button></div></li>').join('')+'</ul>'+
    '<fieldset class="group"><legend>Entrega simulada</legend><label class="pick"><input type="radio" name="mode" value="pickup" '+(mode==='pickup'?'checked':'')+'> Retiro <b>Gratis</b></label><label class="pick"><input type="radio" name="mode" value="delivery" '+(mode==='delivery'?'checked':'')+'> Delivery <b>+Bs 10</b></label></fieldset><div class="total"><strong>Total</strong><strong>'+cash(totals.total)+'</strong></div><p class="subtle">No se enviará nada al comercio.</p><button class="solid full" data-action="review">Revisar pedido de ejemplo</button>'));
}
function review(){
  const t=summarize(lines,mode);snapshot=t;
  open(head('Revisá tu pedido de ejemplo')+'<div class="review"><ul class="lines">'+lines.map(l=>'<li class="line"><span>'+l.qty+' × '+l.p.name+(l.extra.length?'<span class="subtle"> · '+l.extra.map(e=>e.name).join(', ')+'</span>':'')+'</span><b>'+cash(lineTotal(l.p,l.extra,l.qty))+'</b></li>').join('')+'</ul><p>Subtotal: '+cash(t.subtotal)+'</p><p>Entrega: '+cash(t.shipping)+'</p><div class="total"><strong>Total simulado</strong><strong>'+cash(t.total)+'</strong></div></div><button class="solid full" data-action="confirm">Simular confirmación</button><button class="secondary full" data-action="cart">Volver al carrito</button>');
}
const responses={cheese:'La Doble Plancha viene con doble cheddar y cuesta Bs 36. Podés sumar cheddar extra por Bs 4.',combo:'El Combo Plancha trae La Clásica, papas crocantes y gaseosa por Bs 46.',delivery:'En esta demo, el retiro es gratis y el delivery simulado cuesta Bs 10. No se solicitan datos ni sale ningún pedido.'};
function assistant(){open(head('Agente Max · Demo')+'<p>Elegí una consulta para probar cómo un asistente orienta al cliente en el menú.</p><div class="assist-options"><button data-question="cheese">¿Cuál tiene doble queso?</button><button data-question="combo">¿Qué incluye el combo?</button><button data-question="delivery">¿Cuánto cuesta el delivery?</button></div><p class="answer" id="answer" aria-live="polite">Las respuestas de esta demo están predefinidas.</p>')}
$('filters').addEventListener('click',e=>{const b=e.target.closest('[data-filter]');if(!b)return;for(const x of $('filters').querySelectorAll('button'))x.setAttribute('aria-pressed',x===b);catalog(b.dataset.filter)});
$('products').addEventListener('click',e=>{const b=e.target.closest('[data-product]');if(b)pick(b.dataset.product)});
$('open-cart').addEventListener('click',cart);
$('assistant-button').addEventListener('click',assistant);
body.addEventListener('change',e=>{
  if(e.target.matches('input[type=checkbox]'))$('add').textContent='Agregar · '+cash(lineTotal(selected,getExtras(selected,selections()),1));
  if(e.target.name==='mode'){mode=e.target.value;cart();body.querySelector('input:checked')?.focus()}
});
body.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.question){$('answer').textContent=responses[b.dataset.question];return}
  switch(b.dataset.action){
    case 'close':drawer.close();break;
    case 'menu':drawer.close();$('menu').scrollIntoView();break;
    case 'add':addLine(lines,selected,selections());updateCount();cart();body.querySelector('.close')?.focus();break;
    case 'minus':case 'plus':{
      const i=Number(b.dataset.i),l=lines[i],a=b.dataset.action;if(!l)return;
      l.qty=Math.min(20,l.qty+(a==='plus'?1:-1));if(l.qty===0)lines.splice(i,1);
      updateCount();cart();(body.querySelector('[data-action="'+a+'"][data-i="'+i+'"]')??body.querySelector('.close'))?.focus();break}
    case 'cart':cart();body.querySelector('.close')?.focus();break;
    case 'review':review();body.querySelector('.close')?.focus();break;
    case 'confirm':{
      if(!snapshot||!lines.length)return;
      const total=snapshot.total; lines.length=0;mode='pickup';updateCount();snapshot=null;
      open(head('Simulación completada')+'<div class="review"><strong>Total de ejemplo: '+cash(total)+'</strong><p>No se guardó ni se envió ningún pedido. Tampoco se abrió WhatsApp.</p></div><button class="solid full" data-action="menu">Volver al menú</button>');body.querySelector('.close')?.focus();break}
  }
});
drawer.addEventListener('click',e=>{if(e.target===drawer){const b=drawer.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)drawer.close()}});
catalog();

const initialShowcase=Object.freeze({
  stories:true,video:true,banners:true,location:true,social:true,
  message:'Combo Plancha · Bs 46',
  address:'Santa Cruz de la Sierra · Punto de retiro de ejemplo',
});
let settings={...initialShowcase}, banner=0;
const notices=[
  {label:'BANNER DE EJEMPLO',detail:'La Clásica, papas crocantes y gaseosa. Encontralo en Combos.',action:'Ver combos',filter:'Combos',color:'#ffd35e'},
  {label:'BANNER DE EJEMPLO',title:'Armá tu burger a tu gusto',detail:'Sumá cheddar, tocino o salsa de la casa.',action:'Ver burgers',filter:'Burgers',color:'#f3b89e'}
];
function showBanner(){
  const item=notices[banner], container=$('banner-slide');
  container.innerHTML='<div><p class="eyebrow">'+item.label+'</p><h3></h3><p>'+item.detail+'</p></div><button class="secondary" type="button">'+item.action+'</button>';
  container.querySelector('h3').textContent=item.title??settings.message;
  $('banner-section').style.backgroundColor=item.color;
  $('banner-count').textContent=(banner+1)+' / '+notices.length;
  container.querySelector('button').addEventListener('click',()=>{
    $('filters').querySelector('[data-filter="'+item.filter+'"]').click();
    $('menu').scrollIntoView();
  });
}
function applySettings(){
  for(const [key,id] of Object.entries({stories:'updates-section',banners:'banner-section',location:'location-section',social:'social-section'}))$(id).hidden=!settings[key];
  $('stories').querySelector('[data-story="1"]').hidden=!settings.video;
  $('location-label').textContent=settings.address;
  showBanner();
}
function story(index){
  const video=index===1;
  open(head(video?'En la plancha · Video':'Recién salido · Foto')+
    (video?'<video class="story-video" controls muted playsinline preload="metadata" poster="/demos/la-plancha/video-portada.webp"><source src="/demos/la-plancha/la-plancha.mp4" type="video/mp4">Tu navegador no reconoce este video.</video>':'<img class="story-art" src="/demos/la-plancha/burger.svg" alt="Doble hamburguesa ilustrada sobre papel a cuadros" width="620" height="500">')+
    '<p class="subtle">Estado de ejemplo · '+(video?'Video de 6 segundos':'Imagen de la tienda')+'</p>'+
    (settings.video?'<div class="story-nav"><button class="secondary" data-story-inside="'+(video?0:1)+'">'+(video?'Ver la foto':'Ver el video')+'</button></div>':''));
  body.querySelector('.close')?.focus();
}
function panelDemo(){
  const toggles=[['stories','Mostrar estados con foto'],['video','Incluir el estado con video en la vitrina'],['banners','Mostrar carrusel de banners'],['location','Mostrar ubicación y retiro'],['social','Mostrar redes sociales']];
  open(head('Panel de comercio · Demo')+'<p class="panel-help">Probá los controles y mirá el resultado en la vitrina. Son cambios temporales y no modifican el panel de MaxiNego.</p><form id="showcase-form"><fieldset class="group"><legend>Mi tienda · Apariencia y contacto</legend>'+toggles.map(([id,name])=>'<label class="pick"><input type="checkbox" name="'+id+'" '+(settings[id]?'checked':'')+'> '+name+(id==='stories'?'<b class="panel-badge">PRO</b>':'')+'</label>').join('')+'</fieldset><label class="panel-field">Texto del primer banner<input type="text" name="message" maxlength="64" required></label><label class="panel-field">Referencia de retiro (ficticia)<input type="text" name="address" maxlength="90" required></label><button type="submit" class="solid full">Aplicar y ver vitrina</button><button type="button" class="secondary full" id="panel-reset">Restaurar ejemplos</button></form>');
  const form=$('showcase-form');form.elements.message.value=settings.message;form.elements.address.value=settings.address;
  form.addEventListener('submit',e=>{
    e.preventDefault();for(const [id] of toggles)settings[id]=form.elements[id].checked;
    settings.message=form.elements.message.value.trim()||initialShowcase.message;
    settings.address=form.elements.address.value.trim()||initialShowcase.address;
    banner=0;applySettings();drawer.close();toast('Cambios de ejemplo aplicados');
    document.querySelector('.showroom').scrollIntoView();
  });
  $('panel-reset').addEventListener('click',()=>{settings={...initialShowcase};banner=0;applySettings();panelDemo();toast('Vitrina restaurada')});
}
$('open-panel').addEventListener('click',panelDemo);
$('stories').addEventListener('click',e=>{const b=e.target.closest('[data-story]');if(b)story(Number(b.dataset.story))});
body.addEventListener('click',e=>{const b=e.target.closest('[data-story-inside]');if(b)story(Number(b.dataset.storyInside))});
$('banner-prev').addEventListener('click',()=>{banner=(banner+notices.length-1)%notices.length;showBanner()});
$('banner-next').addEventListener('click',()=>{banner=(banner+1)%notices.length;showBanner()});
$('open-map').addEventListener('click',()=>{
  open(head('Mapa de ejemplo')+'<img class="map-img" src="/demos/la-plancha/map.svg" alt="Mapa ilustrado con un punto de retiro ficticio" width="480" height="260"><p class="review" id="location-detail"></p><p class="subtle">En una tienda real, el comercio configura su ubicación en el panel. Este mapa no abre rutas.</p>');
  $('location-detail').textContent=settings.address;
});
const socialSamples={Instagram:'Una foto de la Doble Plancha en el feed.',Facebook:'Una publicación sobre el Combo Plancha.',TikTok:'Un clip de preparación de la hamburguesa.',YouTube:'Video corto de presentación de la tienda.'};
$('socials').addEventListener('click',e=>{
  const b=e.target.closest('[data-social]');if(!b||!Object.hasOwn(socialSamples,b.dataset.social))return;
  open(head(b.dataset.social+' · Vista de ejemplo')+'<p><strong>La Plancha Burger</strong></p><div class="review">'+socialSamples[b.dataset.social]+'</div><p class="subtle">No se abre ni se contacta una cuenta externa.</p>');
});
drawer.addEventListener('close',()=>{body.querySelector('video')?.pause()});
applySettings();
