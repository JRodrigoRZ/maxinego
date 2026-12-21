import {services,products,money,time,dates,details,free,plans,order} from './model.mjs';
const $=id=>document.getElementById(id);
const datesList=dates(), labels=Object.fromEntries(datesList), orders=[], bag={};
const stock=Object.fromEntries(products.map(p=>[p.id,p.stock]));
const bookings=[{id:'Turno de muestra',name:'Manicura clásica',day:datesList[0][0],start:600,end:645,status:'Confirmada',fixture:true}];
let selected=null;
const modal=$('modal');
function open(title,markup){$('modal-title').textContent=title;$('modal-content').innerHTML=markup;if(!modal.open)modal.showModal()}
$('close').onclick=()=>modal.close();
$('services').innerHTML=services.map(s=>'<article class="card"><span class="swatch" style="--shade:'+s.color+'"></span><h3>'+s.name+'</h3><p>'+s.desc+'</p><p><strong>'+money(s.price)+'</strong> · '+s.duration+' min</p><button class="ghost" data-service="'+s.id+'" aria-label="Elegir '+s.name+'">Elegir servicio</button></article>').join('');
$('service').innerHTML=services.map(s=>'<option value="'+s.id+'">'+s.name+'</option>').join('');
$('day').innerHTML=datesList.map(([d,label])=>'<option value="'+d+'">'+label+'</option>').join('');
const chosen=()=>details($('service').value,$('art').checked);
function renderTimes(){
 const s=chosen(),d=$('day').value;
 $('estimate').textContent=money(s.price)+' · '+s.duration+' min'+($('art').checked?' · con nail art':'');
 $('times').innerHTML=plans(bookings,d,s.duration).map(x=>'<button class="ghost" data-time="'+x.start+'" aria-pressed="'+(x.start===selected)+'" '+(x.available?'':'disabled')+'>'+time(x.start)+(x.available?'':' · Ocupado')+'</button>').join('');
 $('review-slot').disabled=selected===null||!free(bookings,d,selected,s.duration);
}
for(const id of ['service','day','art'])$(id).onchange=()=>{selected=null;renderTimes()};
const enamel=(p)=>p.id==='file'?'<svg viewBox="0 0 68 78" aria-hidden="true"><rect x="19" y="5" width="12" height="68" rx="6" transform="rotate(-14 25 39)" fill="'+p.color+'"/><rect x="37" y="5" width="12" height="68" rx="6" transform="rotate(14 43 39)" fill="#9e2348"/></svg>':'<svg viewBox="0 0 68 78" aria-hidden="true"><rect x="23" y="4" width="22" height="28" rx="4" fill="#641936"/><rect x="12" y="28" width="44" height="44" rx="11" fill="'+p.color+'"/><path d="M19 41v19" stroke="#fff" stroke-opacity=".5" stroke-width="4" stroke-linecap="round"/><rect x="24" y="44" width="22" height="13" rx="3" fill="#fff3f7"/></svg>';
function renderShop(){
 $('catalog').innerHTML=products.map(p=>'<article class="card"><div class="product-art">'+enamel(p)+'</div><h3>'+p.name+'</h3><p>'+p.desc+'</p><p><strong>'+money(p.price)+'</strong> · '+(stock[p.id]?stock[p.id]+' disponibles':'Agotado')+'</p><button class="ghost" data-add="'+p.id+'" aria-label="Agregar '+p.name+'" '+((bag[p.id]||0)>=stock[p.id]?'disabled':'')+'>Agregar</button></article>').join('');
 const o=order(bag,stock);
 $('bag').innerHTML=o.lines.length?o.lines.map(l=>'<div class="line"><b>'+l.qty+' × '+l.name+'</b><p>'+money(l.amount)+'</p><button class="ghost" data-remove="'+l.id+'" aria-label="Quitar '+l.name+'">Quitar uno</button></div>').join('')+'<p><strong>Total: '+money(o.total)+'</strong></p>':'<p>Agregá productos para empezar.</p>';
 $('review-order').disabled=!o.valid;
}
function renderPanel(){
 $('panel-bookings').innerHTML=bookings.map((r,i)=>'<div class="line"><b>'+r.id+' · '+r.status+'</b><p>'+r.name+' · '+labels[r.day]+' · '+time(r.start)+'–'+time(r.end)+'</p>'+(r.status==='Pendiente'?'<div class="actions"><button data-book="'+i+'" data-result="Confirmada">Confirmar</button><button class="ghost" data-book="'+i+'" data-result="Rechazada">Rechazar</button></div>':'')+'</div>').join('');
 $('panel-orders').innerHTML=orders.map(r=>'<div class="line"><b>'+r.id+' · '+money(r.total)+'</b><p>'+r.lines.map(l=>l.qty+' × '+l.name).join(', ')+'</p></div>').join('')||'<p>Sin pedidos todavía.</p>';
}
$('review-slot').onclick=()=>{
 const s=chosen(),d=$('day').value,start=selected, art=$('art').checked;
 if(start===null||!free(bookings,d,start,s.duration))return;
 const name=s.name+(art?' + nail art':'');
 open('Revisá la cita','<p><b>'+name+'</b></p><p>Con Sofía · '+labels[d]+' · '+time(start)+'–'+time(start+s.duration)+'</p><p><b>'+money(s.price)+'</b> · '+s.duration+' min</p><p>No se enviará una cita real.</p><button id="confirm-booking">Simular solicitud</button>');
 $('confirm-booking').onclick=()=>{
  if(!free(bookings,d,start,s.duration))return;
  const id='CEREZA-CITA-'+String(bookings.length).padStart(2,'0');
  bookings.push({id,name,day:d,start,end:start+s.duration,status:'Pendiente'});
  selected=null;renderTimes();renderPanel();modal.close();$('booking-status').textContent=id+' · Pendiente en el panel demo.';
 };
};
$('review-order').onclick=()=>{
 const o=order(bag,stock);if(!o.valid)return;
 open('Pedido de ejemplo','<p>Así se vería el mensaje; no se abre ni se envía WhatsApp.</p><pre id="message"></pre><button id="confirm-order">Simular pedido</button>');
 $('message').textContent=['Hola, Cereza Estudio. Quisiera pedir:',...o.lines.map(l=>l.qty+' × '+l.name+' · '+money(l.amount)),'Retiro en el estudio (ejemplo)','Total: '+money(o.total)].join('\n');
 $('confirm-order').onclick=()=>{
  const reviewed=order(bag,stock);if(!reviewed.valid)return;
  for(const l of reviewed.lines){stock[l.id]-=l.qty;delete bag[l.id]}
  const id='CEREZA-PED-'+String(orders.length+1).padStart(2,'0');
  orders.push({id,...reviewed});renderShop();renderPanel();modal.close();$('order-status').textContent=id+' · Registrado solo en la demo.';
 };
};
$('save-display').onclick=()=>{
 $('promo-text').textContent=$('banner-input').value.trim()||'Novedades de Cereza';
 $('location-text').textContent=$('address-input').value.trim()||'Ubicación de ejemplo';
 for(const x of document.querySelectorAll('[data-toggle]'))$(x.dataset.toggle).hidden=!x.checked;
 $('display-status').textContent='Cambios de ejemplo aplicados.';
};
function view(focus=false){
 const panel=location.hash==='#panel';
 for(const id of ['inicio','nav','agent','to-panel'])$(id).hidden=panel;
 $('panel').hidden=$('to-store').hidden=!panel;
 if(focus&&(panel||location.hash==='#inicio')){
  const h=panel?$('panel-title'):$('inicio').querySelector('h1');h.tabIndex=-1;h.focus({preventScroll:true});window.scrollTo(0,0);
 }
}
addEventListener('hashchange',()=>view(true));
const answers={precio:'El esmaltado semipermanente cuesta Bs 75. Si agregás nail art simple, suma Bs 20 y 15 minutos.',turno:'Elegí el servicio, fecha y hora. La cita queda pendiente hasta que el comercio la confirme en el panel de ejemplo.',compra:'Podés armar tu bolsa sin pedir una cita. El pedido de prueba no envía WhatsApp.'};
document.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b||b.disabled)return;const d=b.dataset;
 if(d.service){$('service').value=d.service;selected=null;renderTimes();location.hash='#agenda';$('service').focus({preventScroll:true});}
 if(d.time){selected=+d.time;renderTimes();$('times').querySelector('[aria-pressed=true]')?.focus();}
 if(d.add||d.remove){const id=d.add||d.remove;bag[id]=Math.max(0,Math.min(stock[id],(bag[id]||0)+(d.add?1:-1)));renderShop();(document.querySelector('[data-'+(d.add?'add':'remove')+'="'+id+'"]:not([disabled])')??$('review-order')).focus();}
 if(d.book!==undefined){const row=bookings[+d.book];if(row?.status==='Pendiente'&&['Confirmada','Rechazada'].includes(d.result)){row.status=d.result;renderPanel();renderTimes();$('booking-status').textContent=row.id+' · '+row.status;}}
 if(d.media==='Video')open('Un toque de rojo cereza','<video controls playsinline preload="metadata" src="/demos/cereza-estudio/cereza-estado.mp4" poster="/demos/cereza-estudio/cereza.svg"></video><p>Estado de video ilustrado, sin audio.</p>');
 else if(d.media)open(d.media==='Foto'?'Color de la semana':d.media+' · Vista de ejemplo','<img src="/demos/cereza-estudio/cereza.svg" alt="Esmalte rojo cereza y diseños de uñas"><p>Rojo intenso y rosa suave. Publicación ficticia, sin perfiles externos.</p>');
 if(b.id==='agent')open('Agente Max · Demo','<p>Probá una consulta. Estas respuestas son de ejemplo.</p><div class="actions"><button class="ghost" data-question="precio">Precio del servicio</button><button class="ghost" data-question="turno">Cómo reservar</button><button class="ghost" data-question="compra">Comprar sin cita</button></div><p id="answer" role="status"></p>');
 if(d.question)$('answer').textContent=answers[d.question];
});
renderTimes();renderShop();renderPanel();view();
