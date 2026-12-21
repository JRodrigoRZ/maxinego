import{designs,portions,flavors,decorations,messages,pickupLabel,dates,find,availability,breakdown}from'./model.mjs';
const $=id=>document.getElementById(id),d=$('dialog'),v=$('view'),days=dates(),orders=[],capacity={};
const full=days.filter(x=>availability(x,{},[]).ok)[1];if(full)capacity[full.id]=0;
const defaults={stories:true,video:true,promo:true,location:true,social:true,banner:'Tortas que se hacen para tu fecha',address:'Santa Cruz de la Sierra · Punto ficticio, sin dirección real.'};
let cfg={...defaults},q=null,slide=0;
const cash=n=>'Bs '+n, safe=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const button=(a,t)=>'<button data-action="'+a+'">'+t+'</button>';
const head=t=>'<div class="row modal"><h2 id="title" tabindex="-1">'+t+'</h2><button data-action="close" aria-label="Cerrar">×</button></div>';
function open(t,html,focus='#title'){v.innerHTML=head(t)+html;if(!d.open)d.showModal();(v.querySelector(focus)??$('title')).focus()}
const select=(k,title,options,value)=>'<label class="field">'+title+'<select name="'+k+'">'+options.map(o=>'<option value="'+o.id+'" '+(o.id===value?'selected':'')+'>'+o.label+(o.delta?' · +'+cash(o.delta):'')+'</option>').join('')+'</select></label>';
$('catalog').innerHTML=designs.map(p=>'<article class="card"><img src="/demos/miga-de-fiesta/torta.svg" alt="" width="640" height="510" style="background:'+p.look+';filter:'+p.filter+'"><section><p class="eyebrow">DESDE '+cash(p.base)+'</p><h3>'+p.name+'</h3><p>'+p.detail+'</p><button data-cake="'+p.id+'" aria-label="Personalizar '+p.name+'">Personalizar</button></section></article>').join('');
function start(id,peek=false){q={cake:id,size:'8',flavor:'vanilla',decor:'classic',message:'none',date:''};if(peek)chooseDate();else customize()}
function customize(){
 const p=breakdown(q);
 open('Personalizá tu torta','<p class="fine">'+p.cake.name+'</p><div id="choices" class="fields">'+select('size','Porciones',portions,q.size)+select('flavor','Sabor',flavors,q.flavor)+select('decor','Decoración',decorations,q.decor)+select('message','Inscripción de ejemplo',messages,q.message)+'</div><div class="box row amount"><strong>Estimado</strong><strong id="amount">'+cash(p.total)+'</strong></div><button class="primary full" data-action="dates">Elegir día de retiro</button>');
 $('choices').addEventListener('change',e=>{const k=e.target.name;if(!['size','flavor','decor','message'].includes(k))return;q[k]=e.target.value;$('amount').textContent=cash(breakdown(q).total)});
}
function chooseDate(focus){
 const picked=days.find(x=>x.id===q.date);
 const ok=!!picked&&availability(picked,capacity,orders).ok;
 open('Elegí cuándo retirar','<p class="fine">Retiro a las '+pickupLabel+'. El taller necesita 48 h como mínimo; el domingo no abre.</p><div class="stamps">'+days.map(day=>{const a=availability(day,capacity,orders);return '<button data-day="'+day.id+'" aria-pressed="'+(q.date===day.id)+'" '+(a.ok?'':'disabled')+'>'+day.label+'<small>'+a.label+'</small></button>'}).join('')+'</div><button class="primary full" data-action="review" '+(ok?'':'disabled')+'>Revisar encargo</button><button class="full" data-action="customize">Editar personalización</button>',focus);
}
const eligible=x=>{const day=days.find(y=>y.id===x.date);return day&&availability(day,capacity,orders).ok};
function line(a,b){return '<div class="summary-pair"><span>'+a+'</span><strong>'+b+'</strong></div>'}
function info(x){
 const b=breakdown(x),day=days.find(y=>y.id===x.date);
 return '<div class="box"><b>'+b.cake.name+'</b>'+line('Porciones',b.size.label)+line('Sabor',b.flavor.label)+line('Decoración',b.decor.label)+line('Inscripción',b.message.label)+line('Retiro',day.label+' · 17:00')+'<hr>'+line('Estimado',cash(b.total))+'</div>';
}
function review(){if(!eligible(q)){chooseDate();return}open('Revisá el encargo',info(q)+'<p class="fine">El comercio debe confirmarlo. No se pide teléfono ni se cobra.</p><button class="primary full" data-action="submit">Simular solicitud de encargo</button><button class="full" data-action="dates">Cambiar fecha</button>')}
function submit(){
 if(!q)return;if(!eligible(q)){chooseDate();return}
 const order={...q,id:'MIGA-DEMO-'+String(orders.length+1).padStart(2,'0'),status:'Pendiente'};orders.push(order);q=null;
 open('Encargo guardado en la demo','<span class="status">'+order.id+' · Pendiente</span>'+info(order)+'<p class="fine">No se creó ningún pedido real ni se envió un mensaje.</p>'+button('requests','Ver en el panel')+' <button data-wa="'+order.id+'">Ver resumen para WhatsApp</button>');
}
function requests(){
 open('Encargos de prueba','<p class="fine">Solo aparecen los encargos de esta pestaña. Rechazar uno devuelve su cupo.</p>'+(orders.length?orders.slice().reverse().map(o=>'<section class="box"><strong>'+o.id+' · '+o.status+'</strong>'+info(o)+'<div class="actions">'+(o.status==='Pendiente'?'<button data-status="Confirmado" data-order="'+o.id+'">Confirmar</button><button data-status="Rechazado" data-order="'+o.id+'">Rechazar y devolver cupo</button>':'')+'<button data-wa="'+o.id+'">Ver resumen para WhatsApp</button></div></section>').join(''):'<p class="box">Todavía no hay encargos de prueba.</p>')+button('panel','Ir al panel'));
}
function whats(o){
 const b=breakdown(o),day=days.find(y=>y.id===o.date);
 const msg=['DEMO · No enviar','Hola, quisiera confirmar este encargo de ejemplo:',b.cake.name+' · '+b.size.label,b.flavor.label+' · '+b.decor.label,b.message.label,'Retiro: '+day.label+' a las 17:00','Estimado: '+cash(b.total)].join('\n');
 open('Vista previa para WhatsApp','<p class="fine">Este texto es de ejemplo. No se abre WhatsApp ni se contacta a nadie.</p><pre class="copy box">'+safe(msg)+'</pre>'+button('requests','Volver a encargos'));
}
function panel(){
 const checks=[['stories','Mostrar estados'],['video','Incluir video'],['promo','Mostrar banners'],['location','Mostrar ubicación'],['social','Mostrar redes']];
 open('Panel de comercio · Demo','<p class="fine">Ajustes temporales, solo en esta pestaña.</p><form id="settings"><div class="checks box">'+checks.map(([k,t])=>'<label><input type="checkbox" name="'+k+'" '+(cfg[k]?'checked':'')+'> '+t+'</label>').join('')+'<div class="fields"><label class="field">Título del banner<input name="banner" maxlength="60" required></label><label class="field">Referencia de retiro<input name="address" maxlength="90" required></label></div></div><div class="box"><h3>Cupos de producción por día</h3><p class="fine">Elegí el total del día. Las solicitudes pendientes o confirmadas descuentan cupo.</p>'+days.filter(x=>!x.closed).map(day=>'<label class="capacity">'+day.label+'<select aria-label="Cupos '+day.label+'" data-cap="'+day.id+'">'+[0,1,2,3,4].map(n=>'<option '+(n===(capacity[day.id]??2)?'selected':'')+'>'+n+'</option>').join('')+'</select></label>').join('')+'</div><button class="primary full">Aplicar y volver a la tienda</button></form><div class="actions" style="margin-top:8px">'+button('requests','Encargos de prueba')+'</div>');
 const f=$('settings');f.elements.banner.value=cfg.banner;f.elements.address.value=cfg.address;
 f.addEventListener('submit',e=>{e.preventDefault();for(const[k]of checks)cfg[k]=f.elements[k].checked;cfg.banner=f.elements.banner.value.trim()||defaults.banner;cfg.address=f.elements.address.value.trim()||defaults.address;for(const el of f.querySelectorAll('[data-cap]'))capacity[el.dataset.cap]=Number(el.value);slide=0;render();d.close();$('updates').scrollIntoView()});
}
const replies={lead:'Pedí con al menos 48 horas de anticipación. Los retiros de ejemplo son a las 17:00.',price:'El estimado cambia al elegir las porciones, sabor y decoración.',capacity:'Las fechas completas se deshabilitan. Si el comercio rechaza un encargo, su cupo se libera.'};
$('agent').addEventListener('click',()=>open('Agente Max · Demo','<p class="fine">Respuestas predefinidas de ejemplo.</p><div class="actions"><button data-q="lead">¿Con cuánta anticipación?</button><button data-q="price">¿Cómo calculo el precio?</button><button data-q="capacity">¿Qué pasa si no hay cupo?</button></div><p id="answer" class="box" aria-live="polite">Elegí una pregunta.</p>'));
v.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.day){q.date=b.dataset.day;chooseDate('[data-day="'+q.date+'"]');return}if(b.dataset.q){$('answer').textContent=replies[b.dataset.q];return}if(b.dataset.wa){const o=orders.find(y=>y.id===b.dataset.wa);if(o)whats(o);return}if(b.dataset.order){const o=orders.find(y=>y.id===b.dataset.order);if(o?.status==='Pendiente')o.status=b.dataset.status;requests();return}switch(b.dataset.action){case'close':d.close();break;case'customize':customize();break;case'dates':chooseDate();break;case'review':review();break;case'submit':submit();break;case'panel':panel();break;case'requests':requests();break}});
$('catalog').addEventListener('click',e=>{const a=e.target.closest('[data-cake]');if(a)start(a.dataset.cake)});
$('featured').addEventListener('click',()=>start('lazo'));
$('peek').addEventListener('click',()=>start('lazo',true));
$('panel').addEventListener('click',panel);$('requests').addEventListener('click',requests);
function render(){for(const key of ['stories','promo','location','social'])$(key).hidden=!cfg[key];$('updates').hidden=!cfg.stories&&!cfg.promo;$('around').hidden=!cfg.location&&!cfg.social;$('stories').querySelector('[data-story="video"]').hidden=!cfg.video;$('bannerTitle').textContent=slide?'Un sabor para cada fiesta':cfg.banner;$('bannerDetail').textContent=slide?'Probá la Torta Cacao con una decoración a elección.':'Elegí tamaño, sabor y decoración. Revisá el cupo antes de pedir.';$('count').textContent=(slide+1)+' / 2';$('address').textContent=cfg.address;}
$('next').addEventListener('click',()=>{slide=1-slide;render()});$('promoCake').addEventListener('click',()=>start(slide?'cacao':'lazo'));
$('stories').addEventListener('click',e=>{const t=e.target.closest('[data-story]')?.dataset.story;if(!t)return;open(t==='video'?'De la idea a la torta · Video':'Inspiración · Imagen',t==='video'?'<video controls playsinline muted preload="metadata" class="media" poster="/demos/miga-de-fiesta/torta.svg"><source src="/demos/miga-de-fiesta/fiesta-estado.mp4" type="video/mp4"></video><p class="fine">Estado de ejemplo del taller.</p>':'<img src="/demos/miga-de-fiesta/torta.svg" class="media" alt="Ilustración de torta rosa de celebración"><p class="fine">Cobertura rosa con lazos y cerezas, en una ilustración del taller.</p>')});
$('map').addEventListener('click',()=>{open('Ubicación ficticia','<img src="/demos/miga-de-fiesta/map.svg" class="media" alt="Mapa esquemático del taller ficticio, no apto para navegación"><p id="loc-note" class="box"></p>');$('loc-note').textContent=cfg.address});
$('networks').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;const copy={Instagram:'Diseños de tortas de ejemplo.',Facebook:'Aviso de ejemplo sobre cupos del taller.',TikTok:'Detrás de escena: el armado de un encargo.',YouTube:'Recorrido de ejemplo por el taller.'};open(b.textContent+' · Demo','<p class="box">'+copy[b.textContent]+'</p><p class="fine">No se abre ningún perfil real.</p>')});
d.addEventListener('close',()=>v.querySelector('video')?.pause());
render();
