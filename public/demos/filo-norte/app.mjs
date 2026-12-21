import {services,professionals,cash,timeOf,dates,slots} from './booking.mjs';
const $=id=>document.getElementById(id),view=$('view'),modal=$('modal');
const days=dates(), entries=[];
let selection=null,sequence=0;
const labels={pendiente:'Pendiente',confirmada:'Confirmada',rechazada:'Rechazada'};
const head=t=>'<header class="modal-head"><h2 id="title">'+t+'</h2><button type="button" class="close" data-action="close" aria-label="Cerrar">×</button></header>';
const svc=id=>services.find(s=>s.id===id);
const stylist=id=>professionals.find(s=>s.id===id);
const day=id=>days.find(x=>x.id===id)?.label??id;
const labelFor=s=>'<span class="label '+s+'">'+labels[s]+'</span>';
const headline=(el)=>el.querySelector('#title');
function open(content,focus){
  view.innerHTML=content;if(!modal.open)modal.showModal();
  if(focus){const target=view.querySelector(focus)??headline(view);if(target){if(target.tagName==='H2')target.setAttribute('tabindex','-1');target.focus()}}
}
$('cards').innerHTML=services.map(s=>'<article class="card"><h3>'+s.name+'</h3><p>'+s.desc+'</p><div class="meta"><span>'+s.duration+' min</span><strong>'+cash(s.price)+'</strong></div><button class="outline" data-book="'+s.id+'" aria-label="Elegir '+s.name+'">Elegir servicio</button></article>').join('');
function begin(id='corte'){
  const first=professionals.find(p=>p.ids.includes(id));
  selection={service:id,pro:first.id,date:days[0].id,time:null};
  booking('select[name=service]');
}
function booking(focus){
  const q=selection,s=svc(q.service),p=stylist(q.pro),hours=slots(p,s,q.date,entries);
  open(head('Reservar cita de prueba')+'<p class="subtle">No se solicitan datos personales ni se envía una cita real.</p><label class="field">Servicio<select name="service">'+services.map(x=>'<option value="'+x.id+'" '+(x.id===s.id?'selected':'')+'>'+x.name+' · '+cash(x.price)+' · '+x.duration+' min</option>').join('')+'</select></label><label class="field">Profesional<select name="pro">'+professionals.filter(x=>x.ids.includes(s.id)).map(x=>'<option value="'+x.id+'" '+(x.id===p.id?'selected':'')+'>'+x.name+'</option>').join('')+'</select></label><p class="caption" id="date-label">Elegí un día</p><div class="choices" role="group" aria-labelledby="date-label">'+days.map(x=>'<button class="date" data-day="'+x.id+'" aria-pressed="'+(x.id===q.date)+'">'+x.label+'</button>').join('')+'</div><p class="caption" id="time-label">Horarios de '+p.name+' · hora de Bolivia</p><div class="choices" role="group" aria-labelledby="time-label">'+hours.map(h=>'<button class="time" data-time="'+h.start+'" aria-pressed="'+(h.start===q.time)+'" '+(h.busy?'disabled aria-label="'+timeOf(h.start)+' no disponible"':'')+'>'+timeOf(h.start)+'</button>').join('')+'</div>'+(hours.every(x=>x.busy)?'<p class="subtle">No quedan horarios en este día. Probá otra fecha.</p>':'<p class="subtle">Los horarios tachados ya están ocupados en la demo.</p>')+'<button class="solid full" data-action="review" '+(q.time===null?'disabled':'')+'>Revisar cita de prueba</button>',focus);
}
function summary(q){const s=svc(q.service);return '<div class="box"><strong>'+s.name+' · '+cash(s.price)+'</strong><p>Con '+stylist(q.pro).name+' · '+day(q.date)+' · '+timeOf(q.time)+' a '+timeOf(q.time+s.duration)+'</p><p>'+s.duration+' minutos · hora de Bolivia</p></div>'}
function review(){
 const q=selection;
 if(q?.time===null)return;
 open(head('Revisá tu solicitud')+summary(q)+'<p>La cita queda <strong>pendiente</strong> hasta que el comercio la confirme, incluso en esta simulación.</p><button class="solid full" data-action="submit">Simular solicitud de cita</button><button class="outline full" data-action="back-book">Cambiar horario</button>','#title');
}
function submit(){
 const q=selection,s=svc(q.service);
 if(!slots(stylist(q.pro),s,q.date,entries).some(h=>h.start===q.time&&!h.busy)){q.time=null;booking('#title');return}
 const r={...q,id:'DEMO-'+String(++sequence).padStart(3,'0'),duration:s.duration,status:'pendiente'};
 entries.push(r);
 open(head('Solicitud simulada')+labelFor(r.status)+summary(r)+'<p><strong>'+r.id+'</strong> · No se envió ninguna notificación ni se creó una cita real.</p><button class="solid full" data-action="panel">Ver en la agenda de comercio</button><button class="outline full" data-action="close">Volver a la vitrina</button>','#title');
}
function panel(message=''){
 open(head('Agenda de comercio · Demo')+'<p class="subtle">Esta agenda solo muestra las solicitudes simuladas de esta pestaña. Se borra al recargar.</p><p id="panel-status" class="status" aria-live="polite">'+message+'</p>'+
 (entries.length?entries.slice().reverse().map(r=>'<article class="appointment">'+labelFor(r.status)+'<h3>'+svc(r.service).name+'</h3><p>'+r.id+' · '+stylist(r.pro).name+' · '+day(r.date)+' · '+timeOf(r.time)+'</p>'+
 (r.status==='pendiente'?'<div class="actions"><button class="solid" data-action="confirm" data-id="'+r.id+'">Confirmar '+r.id+'</button><button class="outline" data-action="reject" data-id="'+r.id+'">Rechazar '+r.id+'</button></div>':'')+'</article>').join(''):'<div class="box"><strong>No hay solicitudes todavía.</strong><p>Probá el flujo como cliente para ver cómo aparece acá.</p></div>')+
 '<button class="outline full" data-action="new">Probar otra cita</button>'+(entries.length?'<button class="outline full" data-action="clear">Reiniciar agenda ficticia</button>':''),'#title');
}
const answers={
 prices:'El corte clásico cuesta Bs 35, la barba Bs 30 y el combo Bs 65. Son precios de ejemplo.',
 when:'Los horarios que aparecen están en hora de Bolivia. Elegí el servicio y el profesional para ver los turnos.',
 status:'La solicitud primero queda pendiente. Podés abrir la agenda de ejemplo para confirmarla o rechazarla y ver el cambio.'
};
$('hero-book').addEventListener('click',()=>begin());
$('merchant').addEventListener('click',()=>panel());
$('merchant-bottom').addEventListener('click',()=>panel());
$('agent').addEventListener('click',()=>open(head('Agente Max · Demo')+'<p class="subtle">Probá una respuesta de ejemplo. No hay un chat conectado.</p><div class="actions"><button class="outline" data-question="prices">¿Cuánto cuesta un corte?</button><button class="outline" data-question="when">¿Cómo veo los horarios?</button><button class="outline" data-question="status">¿Mi turno ya está confirmado?</button></div><p class="box" id="answer" aria-live="polite">Elegí una pregunta.</p>','#title'));
document.querySelector('main').addEventListener('click',e=>{const b=e.target.closest('[data-book]');if(b)begin(b.dataset.book)});
view.addEventListener('change',e=>{if(e.target.name==='service'){selection.service=e.target.value;if(!stylist(selection.pro).ids.includes(selection.service))selection.pro=professionals.find(p=>p.ids.includes(selection.service)).id;selection.time=null;booking('select[name=service]')}if(e.target.name==='pro'){selection.pro=e.target.value;selection.time=null;booking('select[name=pro]')}});
view.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b)return;
 if(b.dataset.day){selection.date=b.dataset.day;selection.time=null;booking('[data-day="'+b.dataset.day+'"]');return}
 if(b.dataset.time){selection.time=Number(b.dataset.time);booking('[data-time="'+b.dataset.time+'"]');return}
 if(b.dataset.question){$('answer').textContent=answers[b.dataset.question];return}
 switch(b.dataset.action){
 case 'close':modal.close();break;
 case 'review':review();break;
 case 'submit':submit();break;
 case 'new':begin();break;
 case 'back-book':booking('#title');break;
 case 'panel':panel();break;
 case 'clear':entries.length=0;sequence=0;panel('Agenda reiniciada. Los turnos de ejemplo están libres.');break;
 case 'confirm':case 'reject':{
 const r=entries.find(x=>x.id===b.dataset.id&&x.status==='pendiente');
 if(r){r.status=b.dataset.action==='confirm'?'confirmada':'rechazada';panel(r.status==='confirmada'?'Cita de prueba confirmada.':'Cita de prueba rechazada. El turno volvió a quedar libre.')}
 break}
 }
});
