import c from './config.mjs';
import {money,purchase,quote,days,freeSlot} from './model.mjs';
const $=id=>document.getElementById(id), key=document.body.dataset.demo, isY=key==='yapa', isP=key==='patitas';
const cart={}, records=[], agenda=[], dates=days(); let filter='Todo', delivery=false, selected='', seq=0;
const jump=c.list?'#tienda':'#agenda';
const box=(id,title,body)=>'<section id="'+id+'" class="box"><h2>'+title+'</h2>'+body+'</section>';
const toggles=[['states','Estados'],['promo','Banner'],['location','Ubicación'],['social','Redes']];
const brands=['Instagram','Facebook','TikTok','YouTube'];
const shop=c.list?'<section id="tienda"><p class="tag">CATÁLOGO · STOCK DE EJEMPLO</p><h2>'+(isY?'Comprá por categoría':'Favoritos de cuatro patas')+'</h2><div class="row" id="filters"></div><div class="grid" id="catalog"></div><article class="box"><h3>'+(isY?'Tu canasta':'Tu bolsa de prueba')+'</h3><div id="cart" aria-live="polite"></div>'+(isY?'<label for="receive">Cómo recibir la compra</label><select id="receive"><option value="0">Retiro sin costo</option><option value="1">Entrega · Bs 8</option></select>':'')+'<button id="review-order" class="primary" disabled>Ver pedido de ejemplo</button> <span id="order-result" role="status"></span></article></section>':'';
const slots=['09:00','10:30','12:00','14:30','16:00'];
const schedule=c.services?'<section id="agenda"><p class="tag">TURNOS DE EJEMPLO</p><h2>'+(isP?'Un ratito para su cuidado':'Elegí el turno de revisión')+'</h2><div class="split"><article class="box"><label for="service">Servicio</label><select id="service">'+c.services.map(([n],i)=>'<option value="'+i+'">'+n+'</option>').join('')+'</select>'+(isP?'<label for="size">Tamaño de la mascota</label><select id="size"><option>Pequeño</option><option>Mediano</option><option>Grande</option></select>':'<label for="bike">Tipo de moto</label><select id="bike"><option>Urbana</option><option>Scooter</option><option>Doble propósito</option></select><button id="quote">Solicitar cotización de prueba</button>')+'<p id="estimate"></p></article><article class="box"><label for="day">Día</label><select id="day">'+dates.map(([id,label])=>'<option value="'+id+'">'+label+'</option>').join('')+'</select><div id="slots" class="row"></div><br><button class="primary" id="review-slot" disabled>Revisar turno</button><p id="booking-result" role="status"></p></article></div></section>':'';
$('root').innerHTML='<header><div class="wrap row"><a class="brand" href="#inicio"><b>✦</b> '+c.name+'</a><nav aria-label="Secciones">'+(c.list?'<a href="#tienda">Catálogo</a>':'')+(c.services?'<a href="#agenda">Turnos</a>':'')+'<a href="#panel" id="panel-link">Panel demo</a></nav></div></header><main class="wrap" id="inicio"><section class="hero"><div><p class="tag">'+c.kind+' · DEMO MAXINEGO</p><h1>'+c.title+'</h1><p>'+c.lead+'</p><div class="row">'+(isY?'<button class="primary" id="weekly">Sumar compra semanal</button>':'')+'<a class="button '+(isY?'':'primary')+'" href="'+jump+'">'+(c.list?'Ver catálogo':'Ver turnos')+'</a>'+(isP?'<a class="button" href="#agenda">Probar peluquería</a>':'')+'</div><p id="notice" role="status"></p></div><img src="/demos/patitas-del-barrio/hero.svg" width="640" height="455" alt="Ilustración de '+c.name+'"></section>'+box('states','Estados de la tienda','<div class="row"><button data-media="Foto">Ver estado con imagen</button><button data-media="Video">Ver estado con video</button></div>')+'<section id="promo" class="banner row"><b id="promo-text">'+c.banner+'</b><a href="'+jump+'">Ver destacado</a></section>'+shop+schedule+'<div class="split">'+box('location','Cómo llegar','<img class="media" src="/demos/patitas-del-barrio/map.svg" alt="Mapa ficticio de Santa Cruz"><p id="address-text">'+c.address+'</p><small>Santa Cruz de la Sierra · Sin dirección real.</small>')+box('social','Redes de ejemplo','<p>Estas vistas no enlazan a perfiles reales.</p><div class="row">'+brands.map(x=>'<button data-media="'+x+'">'+x+'</button>').join('')+'</div>')+'</div><section><details id="panel"><summary>Panel del comercio · Simulación</summary><div class="split"><div><label for="promo-input">Texto del banner</label><input type="text" id="promo-input" maxlength="90"><label for="address-input">Referencia de ubicación</label><input type="text" id="address-input" maxlength="90">'+toggles.map(([id,name])=>'<label><input type="checkbox" data-toggle="'+id+'" checked> Mostrar '+name.toLowerCase()+'</label>').join('')+'<button id="save">Aplicar a esta pestaña</button><p id="saved" role="status"></p>'+(isY?'<button id="restock">Reponer avena (+6)</button><p id="stock-status" role="status"></p>':'')+'</div><div><h3>Actividad de ejemplo</h3><div id="records"></div></div></div></details></section></main><footer><div class="wrap row"><span>'+c.name+' · Negocio ficticio. Sin pedidos, mensajes, cobros ni citas reales.</span><a href="/">MaxiNego · Crea tu tienda</a><a href="/demos">Todas las demos</a></div></footer><button class="agent" id="agent">✳ Agente Max · Demo</button><dialog id="modal" aria-labelledby="dialog-title"><div class="row line"><h2 id="dialog-title"></h2><button id="close" aria-label="Cerrar">×</button></div><div id="content"></div></dialog>';
const modal=$('modal');
function open(title,html){$('dialog-title').textContent=title;$('content').innerHTML=html;if(!modal.open)modal.showModal();}
function renderShop(){
 const filters=['Todo',...new Set(c.list.map(p=>p[2]))];
 $('filters').innerHTML=filters.map(x=>'<button data-filter="'+x+'" aria-pressed="'+(x===filter)+'">'+x+'</button>').join('');
 $('catalog').innerHTML=c.list.map(([n,pack,g,p,s,art],i)=>filter==='Todo'||filter===g?'<article class="card"><span class="tile" aria-hidden="true">'+art+'</span><h3>'+n+'</h3><p>'+pack+' · '+g+'</p><p>'+money(p)+' · '+(s?s+' disponibles':'Agotado')+'</p><button data-add="'+i+'" aria-label="Agregar '+n+'" '+((cart[i]||0)>=s?'disabled':'')+'>Agregar</button></article>':'').join('');
 const o=purchase(c.list,cart,delivery);
 $('cart').innerHTML=o.lines.length?o.lines.map(l=>'<div class="row line"><span>'+l.q+' × '+l.n+' · '+money(l.amount)+'</span><button data-remove="'+l.i+'" aria-label="Quitar '+l.n+'">Quitar uno</button></div>').join('')+'<p class="money">Total: '+money(o.total)+(o.fee?' (incluye Bs 8 de entrega)':'')+'</p>':'<p>Agregá productos para empezar.</p>';
 $('review-order').disabled=!o.valid;
}
function renderRecords(){
 $('records').innerHTML=[...records,...agenda].map((x,i)=>'<div class="line"><b>'+x.id+' · '+x.status+'</b><p>'+x.text+'</p>'+(x.slot&&x.status==='Pendiente'?'<button data-resolve="'+agenda.indexOf(x)+':Confirmada">Confirmar</button> <button data-resolve="'+agenda.indexOf(x)+':Rechazada">Rechazar</button>':'')+'</div>').join('')||'<p>Sin actividad todavía.</p>';
}
const readService=()=>c.services[+$('service').value];
const size=()=>isP?$('size').value:'';
const cost=()=>quote(readService(),size());
if(c.services)agenda.push({id:'Turno de muestra',status:'Confirmada',day:dates[0][0],slot:'10:30',text:dates[0][1]+' · 10:30'});
function renderSlots(){
 const s=readService(), d=$('day').value;
 $('estimate').textContent=(isP?'Total: ':'Valor orientativo de revisión: ')+money(cost())+' · '+s[2]+' min';
 $('slots').innerHTML=slots.map(t=>{const ok=freeSlot(agenda,d,t);return '<button data-slot="'+t+'" aria-pressed="'+(selected===t)+'" '+(ok?'':'disabled')+'>'+t+(ok?'':' · Ocupado')+'</button>'}).join('');
 $('review-slot').disabled=!selected||!freeSlot(agenda,d,selected);
}
function addRecord(prefix,text,status='Pendiente'){const id=prefix+'-DEMO-'+String(++seq).padStart(2,'0');records.push({id,text,status});renderRecords();return id;}
if(c.list)renderShop();
if(c.services){renderSlots();for(const id of ['service','day',isP?'size':'bike'])$(id).onchange=()=>{selected='';renderSlots();};}
renderRecords();
$('promo-input').value=c.banner;$('address-input').value=c.address;
$('panel-link').onclick=()=>{$('panel').open=true};
$('close').onclick=()=>modal.close();
$('save').onclick=()=>{for(const [id,fallback] of [['promo',c.banner],['address',c.address]])$(id+'-text').textContent=$(id+'-input').value.trim()||fallback;document.querySelectorAll('[data-toggle]').forEach(i=>$(i.dataset.toggle).hidden=!i.checked);$('saved').textContent='Cambios aplicados solo en esta pestaña.'};
if(isY){$('receive').onchange=()=>{delivery=$('receive').value==='1';renderShop();};$('weekly').onclick=()=>{for(const [i,q] of [[0,2],[1,1],[3,2],[4,1]])cart[i]=Math.min((cart[i]||0)+q,c.list[i][4]);renderShop();$('notice').textContent='Compra semanal sumada según el stock.';};$('restock').onclick=()=>{c.list[5][4]+=6;renderShop();$('stock-status').textContent='Avena repuesta: '+c.list[5][4]+' unidades.';};}
document.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b||b.disabled)return;const d=b.dataset;
 if(d.filter){filter=d.filter;renderShop();document.querySelector('[data-filter][aria-pressed=true]')?.focus();}
 if(d.add!==undefined||d.remove!==undefined){const i=+(d.add??d.remove), a=d.add!==undefined;cart[i]=Math.min(c.list[i][4],Math.max(0,(cart[i]||0)+(a?1:-1)));renderShop();(document.querySelector('[data-'+(a?'add':'remove')+'="'+i+'"]:not([disabled])')??$('review-order')).focus();}
 if(d.media){open(d.media==='Video'?c.story:d.media==='Foto'?'Estado con imagen':d.media+' · Vista ficticia',d.media==='Video'?'<video controls playsinline preload="metadata" src="/demos/patitas-del-barrio/estado.mp4" poster="/demos/patitas-del-barrio/poster.svg"></video><p>Video ilustrado, sin audio.</p>':'<img class="media" src="/demos/patitas-del-barrio/hero.svg" alt="Ilustración de '+c.name+'"><p>'+c.banner+'. Contenido de ejemplo.</p>');}
 if(b.id==='review-order'){
  const o=purchase(c.list,cart,delivery);if(!o.valid)return;
  open('Revisá tu pedido','<p>Así se vería el mensaje. WhatsApp no se abre ni se envía.</p><pre id="wa"></pre><button class="primary" id="submit-order">Simular pedido</button>');
  $('wa').textContent=['Hola, '+c.name+'. Este es mi pedido de ejemplo:',...o.lines.map(l=>l.q+' × '+l.n+' · '+money(l.amount)),delivery?'Entrega · '+money(o.fee):'Retiro en tienda','Total: '+money(o.total)].join('\n');
  $('submit-order').onclick=()=>{const k=purchase(c.list,cart,delivery);if(!k.valid)return;for(const l of k.lines){c.list[l.i][4]-=l.q;delete cart[l.i];}const id=addRecord(isY?'YAPA':'PAT',money(k.total)+' · '+(delivery?'Entrega':'Retiro'),'Simulado');renderShop();$('order-result').textContent=id+' en el panel demo.';modal.close();};
 }
 if(d.slot){selected=d.slot;renderSlots();document.querySelector('[data-slot][aria-pressed=true]')?.focus();}
 if(b.id==='review-slot'){
  const day=$('day').value,slot=selected, s=readService();if(!slot||!freeSlot(agenda,day,slot))return;
  const label=dates.find(x=>x[0]===day)[1];
  const msg=s[0]+' · '+label+' a las '+slot+' · '+money(cost())+' · '+s[2]+' min';
  open('Revisá el turno','<p>'+msg+'</p><p>No se envía una cita real.</p><button id="send-slot" class="primary">Simular solicitud</button>');
  $('send-slot').onclick=()=>{if(!freeSlot(agenda,day,slot))return;const id=(isP?'PAT':'KM')+'-TURNO-'+String(++seq).padStart(2,'0');agenda.push({day,slot,id,status:'Pendiente',text:msg});selected='';renderSlots();renderRecords();$('booking-result').textContent=id+' · Pendiente. Revisalo en el panel.';modal.close();};
 }
 if(d.resolve){const [i,status]=d.resolve.split(':');const row=agenda[+i];if(row?.status==='Pendiente'){row.status=status;renderSlots();renderRecords();$('booking-result').textContent=row.id+' · '+status;}}
 if(b.id==='quote'){
  const msg=readService()[0]+' · Moto '+$('bike').value+' · '+money(cost())+' por la revisión de ejemplo. La reparación se cotiza después de revisar.';
  open('Cotización de ejemplo','<p>'+msg+'</p><button id="send-quote" class="primary">Simular cotización</button>');
  $('send-quote').onclick=()=>{const id=addRecord('KM-COT',msg);open('Cotización simulada','<p>'+id+' aparece en el panel demo. No se envió ningún mensaje.</p>');};
 }
 if(b.id==='agent'){
  open('Agente Max · Demo','<p>Elegí una consulta. Son respuestas de ejemplo.</p><div class="row"><button data-answer="one">'+(isY?'Compra semanal':isP?'Tienda y peluquería':'Revisión y cotización')+'</button><button data-answer="two">Ubicación</button></div><p id="answer" role="status"></p>');
 }
 if(d.answer)$('answer').textContent=d.answer==='two'?$('address-text').textContent+' (referencia ficticia).':isY?'La canasta semanal cuesta Bs 76 con retiro o Bs 84 con entrega, antes de cambios de stock.':isP?'Podés comprar sin reservar. El baño y cepillado cuesta desde Bs 65 según el tamaño.':'El turno es para revisar la moto. La reparación se cotiza después del diagnóstico.';
});
