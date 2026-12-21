import {slots,services,days,dayLabel,free,request,transition} from './model.mjs';
const q=s=>document.querySelector(s);
const qa=s=>[...document.querySelectorAll(s)];
const dates=days();
const orders=[{id:'K0-EJEMPLO',type:'inspection',bike:'Yamaha FZ 150',date:dates[0],slot:'09:00',status:'Confirmada'}];
let type='inspection', ready=null;
const option=(value,text)=>new Option(text,value);
const endTime=s=>{const [h,m]=s.split(':');return m==='30'?String(+h+1).padStart(2,'0')+':00':h+':30'};
const what=o=>o.type==='inspection'?'Revisión general':services[o.service].name;
const plan=o=>o.type==='inspection'?dayLabel(o.date)+' · '+o.slot+' a '+endTime(o.slot)+' · Bs 45':'Precio por confirmar';
dates.forEach(d=>q('#day').add(option(d,dayLabel(d))));
function showSlots(){
 const found=q('#slot').value;
 const list=slots.map(s=>{const o=option(s,s+(free(orders,q('#day').value,s)?'':' · ocupado'));o.disabled=!free(orders,q('#day').value,s);return o});
 q('#slot').replaceChildren(...list);
 if(list.some(o=>o.value===found&&!o.disabled))q('#slot').value=found;
 q('#review').disabled=type==='inspection'&&!q('#slot').value;
}
function reset(){
 ready=null;q('#submit').hidden=true;q('#feedback').textContent='';q('#summary').textContent='Elegí una opción para ver el detalle antes de enviarla al panel de prueba.';
}
function choose(t){
 type=t;
 qa('[data-select]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.select===t?'true':'false'));
 q('#inspection').hidden=t!=='inspection';q('#quote').hidden=t!=='quote';
 showSlots();reset();
}
function draft(){return {type,bike:q('#bike').value,date:q('#day').value,slot:q('#slot').value,service:q('#service').value}}
function render(){
 const rows=orders.slice().reverse().map(o=>{
  const line=document.createElement('article');
  line.className='request';
  const name=document.createElement('strong');
  name.textContent=o.id+' · '+what(o);
  const detail=document.createElement('p');
  detail.textContent=o.bike+' · '+(o.price?'Estimado de ejemplo: Bs '+o.price:plan(o));
  const status=document.createElement('p');
  status.className='status';status.textContent=o.status;
  line.append(name,detail,status);
  const buttons=o.status==='Pendiente'?['Confirmar','Rechazar']:o.status==='Por cotizar'?['Preparar estimado']:[];
  buttons.forEach(action=>{
   const b=document.createElement('button');
   b.type='button';b.textContent=action;b.className='outline';
   b.onclick=()=>{orders[orders.indexOf(o)]=transition(o,action);showSlots();reset();render()};
   line.append(b);
  });
  return line;
 });
 q('#inbox').replaceChildren(...rows);
}
qa('[data-mode],[data-select]').forEach(b=>b.onclick=()=>choose(b.dataset.mode||b.dataset.select));
q('#request').onchange=()=>{showSlots();reset()};
q('#request').onsubmit=e=>{
 e.preventDefault();
 ready=request(orders,draft(),dates);
 if(!ready){q('#feedback').textContent='Elegí otro turno disponible.';return}
 q('#summary').textContent=what(ready)+' · '+ready.bike+' · '+plan(ready);
 q('#submit').hidden=false;
};
q('#submit').onclick=()=>{
 if(!ready)return;
 const verified=request(orders,ready,dates);
 if(!verified){reset();q('#feedback').textContent='Elegí otro turno disponible.';return}
 orders.push(verified);q('#submit').hidden=true;ready=null;
 showSlots();render();q('#feedback').textContent=verified.id+' · Recibida en el panel de ejemplo. No se envió ningún mensaje.';
};
q('#bannerInput').oninput=e=>q('#bannerText').textContent=e.target.value||'Revisión de motos';
q('#addressInput').oninput=e=>q('#addressText').textContent=e.target.value||'Ubicación de ejemplo';
qa('[data-toggle]').forEach(b=>b.onchange=()=>qa('[data-visible="'+b.dataset.toggle+'"]').forEach(s=>s.hidden=!b.checked));
qa('.socials button').forEach(b=>b.onclick=()=>q('#socialText').textContent='Vista de '+b.textContent+': Kilómetro 0 · Novedades y turnos. Perfil ficticio.');
q('#maxButton').onclick=()=>{
 q('#maxBox').hidden=!q('#maxBox').hidden;
 q('#maxButton').setAttribute('aria-expanded',String(!q('#maxBox').hidden));
};
const replies={price:'La revisión dura 30 minutos y cuesta Bs 45 en esta demo. Para otros trabajos podés pedir un estimado.',time:'El horario de ejemplo es de lunes a sábado, de 09:00 a 18:00.',flow:'Elegí Revisión o Cotización. Después de revisar y simular, mirá tu solicitud en el Panel del taller.'};
qa('[data-faq]').forEach(b=>b.onclick=()=>q('#answer').textContent=replies[b.dataset.faq]);
choose('inspection');render();
function showView(focus=false){
 const panel=location.hash==='#panel';
 q('#inicio').hidden=panel;
 q('#panel').hidden=!panel;
 q('#storeNav').hidden=panel;
 q('#storeAssistant').hidden=panel;
 q('#openPanel').hidden=panel;
 q('#backToStore').hidden=!panel;
 if(panel){
  q('#maxBox').hidden=true;
  q('#maxButton').setAttribute('aria-expanded','false');
 }
 if(focus&&panel){
  q('#panelHeading').focus({preventScroll:true});
  window.scrollTo(0,0);
 }else if(focus&&location.hash==='#inicio'){
  q('#inicio h1').setAttribute('tabindex','-1');
  q('#inicio h1').focus({preventScroll:true});
  window.scrollTo(0,0);
 }
}
window.addEventListener('hashchange',()=>showView(true));
showView();
