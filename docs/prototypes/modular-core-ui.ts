import {DEMO_WORKSPACES,evaluateModuleContract,PACKAGE_KEYS,type Workspace,type PackageKey} from './modular-core-1a';
const labels:Record<PackageKey,[string,string,string]> = {
 tienda:['Tienda digital','Catálogo, carrito, pedidos y escaparate propio.','T'],
 fideliza:['Fideliza','Tarjetas, sellos y recompensas; incluye Clientes.','F'],
 referidos:['Referidos','Beneficios por nuevas altas verificadas.','R'],
 crm:['CRM y Marketing','Cartera, segmentos y campañas autorizadas.','C'],
 conversa:['Conversa','Bandeja y mensajería comercial.','M'],
 connect:['Connect','Canales oficiales de Meta.','↔'],
 gastronomia:['Gastronomía Pro','Mesas QR, comandas y preparación.','G'],
 marketplace:['Marketplace','Descubrimiento de productos y comercios.','V'],
 envios:['Envíos y Driver','Gestión de entrega y repartidores.','E']
};
const demos=['Solo Fideliza','Solo Meta / Conversa','Tienda Pro completa'];
const descriptions=['Para un comercio con su propio sistema de ventas.','Para un negocio que quiere atención por Meta, sin catálogo público.','Para un negocio que administra y vende desde MaxiNego.'];
const initials=['FI','MC','TP'];
let index=0;
let w:Workspace=structuredClone(DEMO_WORKSPACES[index]);
const $=(id:string)=>document.getElementById(id)!;
function render(){
 const res=evaluateModuleContract(w,{workspaceId:w.id,role:'admin'});
 $('accountName').textContent=demos[index]; $('accountIcon').textContent=initials[index];
 $('accountDesc').textContent=descriptions[index];
 $('demoMode').textContent=w.mode==='modules_only'?'Cuenta independiente':'Cuenta con tienda';
 $('plan').textContent=w.mode==='modules_only'?'Sin Basic o Pro':'Plan '+(w.storePlan==='pro'?'Pro':'Basic');
 $('access').textContent=w.status==='suspended'?'Suspendida':'Activa (simulación)';
 $('visibility').textContent=res.publicStore?'Vitrina habilitada':'Sin vitrina pública';
 $('visibility').className=res.publicStore?'badge good':'badge neutral';
 $('modeSwitch').innerHTML= w.mode==='storefront'?'<label class="small-choice"><input type="checkbox" id="publicToggle" '+(w.storePublished?'checked':'')+'> Publicar vitrina</label><label class="small-choice">Plan <select id="planSelect"><option value="basic">Basic</option><option value="pro">Pro</option></select></label>':'<p class="muted">No se crea enlace de tienda y no necesita plan de tienda.</p>';
 if(w.mode==='storefront') {const p=$('planSelect') as HTMLSelectElement;p.value=w.storePlan??'basic';p.onchange=()=>{w={...w,storePlan:p.value as 'basic'|'pro'};render()};($('publicToggle') as HTMLInputElement).onchange=e=>{w={...w,storePublished:(e.target as HTMLInputElement).checked};render()};}
 $('moduleCount').textContent=String(w.entitlements.length);
 $('toolCount').textContent=String(res.tools.length);
 $('choose').innerHTML=demos.map((d,i)=>'<button type="button" class="choice '+(i===index?'sel':'')+'" data-index="'+i+'" aria-pressed="'+(i===index)+'"><b>'+d+'</b><span>'+descriptions[i]+'</span></button>').join('');
 $('choose').querySelectorAll<HTMLButtonElement>('button').forEach(b=>b.onclick=()=>{index=Number(b.dataset.index);w=structuredClone(DEMO_WORKSPACES[index]);render()});
 const available=PACKAGE_KEYS.filter(k=>k!=='tienda'||w.mode==='storefront');
 $('packages').innerHTML=available.map(k=>{const [title,desc,icon]=labels[k],on=w.entitlements.includes(k);const incompatible=w.mode==='modules_only'&&['gastronomia','marketplace','envios'].includes(k);const frozen=w.status==='suspended';const pending=['gastronomia','marketplace','envios'].includes(k);const status=incompatible?'Requiere tienda':pending?'Pendiente':on?'Seleccionado':'Disponible';return '<article class="package '+(on?'chosen':'')+'"><div class="ptop"><span class="icon" aria-hidden="true">'+icon+'</span><button class="toggle" type="button" data-key="'+k+'" role="switch" aria-label="Seleccionar '+title+'" aria-checked="'+on+'" '+(incompatible||frozen?'disabled':'')+'><span></span></button></div><h3>'+title+'</h3><p>'+desc+'</p><span class="module-state">'+status+'</span></article>'}).join('');
 $('packages').querySelectorAll<HTMLButtonElement>('[data-key]').forEach(b=>b.onclick=()=>{const k=b.dataset.key as PackageKey;const flags=new Set(w.entitlements);flags.has(k)?flags.delete(k):flags.add(k);w={...w,entitlements:[...flags]};render();$('packages').querySelector<HTMLButtonElement>('[data-key="'+k+'"]')?.focus()});
 $('tools').innerHTML=res.tools.map(t=>'<div class="tool"><span>'+t.label+'</span><span class="pill '+t.status+'">'+(t.status==='propuesta'?'Propuesto':t.status==='piloto'?'Piloto':'Pendiente')+'</span>'+(t.note?'<small>'+t.note+'</small>':'')+'</div>').join('');
 $('adminBtn').textContent=w.status==='suspended'?'Reactivar cuenta':'Suspender cuenta';
 $('adminBtn').onclick=()=>{w={...w,status:w.status==='suspended'?'active':'suspended'};render()};
 $('reset').onclick=()=>{w=structuredClone(DEMO_WORKSPACES[index]);render()};
}
render();
