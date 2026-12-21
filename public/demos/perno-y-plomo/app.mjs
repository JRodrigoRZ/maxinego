import{categories,matches,setQty,summarize,paintKit}from'./model.mjs';
const $=id=>document.getElementById(id), d=$('dialog'),v=$('view'),list=new Map();
const defaults={stories:true,video:true,promo:true,location:true,social:true,promoTitle:'Tené lista tu próxima mano de pintura',address:'Santa Cruz de la Sierra · Referencia ficticia, sin dirección real.'}, quotes=[];
let cfg={...defaults}, category='Todos', slide=0;
const money=n=>'Bs '+n;
const btn=(id,t)=>'<button data-action="'+id+'">'+t+'</button>';
const head=t=>'<div class="modal row"><h2 id="title" tabindex="-1">'+t+'</h2><button aria-label="Cerrar" data-action="close">×</button></div>';
function open(t,body){v.innerHTML=head(t)+body;if(!d.open)d.showModal();$('title').focus()}
function count(){ $('count').textContent=list.size; }
const art={
paint:'<path fill="#ffce61" d="M24 36h72l-8 62H32z"/><ellipse cx="60" cy="36" rx="37" ry="10" fill="#fff"/><path d="M28 53c-25 37 80 39 64 0" fill="none"/><path d="M43 68h34"/>',
roller:'<rect x="16" y="19" width="81" height="25" rx="9" fill="#fff8dc"/><path d="M98 34h10v31H59v20" fill="none"/><rect x="51" y="77" width="16" height="28" rx="5" fill="#468876"/>',
tape:'<ellipse cx="59" cy="62" rx="42" ry="34" fill="#ffce61"/><ellipse cx="59" cy="60" rx="20" ry="15" fill="#fff"/><path d="M91 77l19 10-8 11-30-5" fill="#ffce61"/>',
bolt:'<path d="M58 32l32 43-14 10-32-43z" fill="#b6cdc2"/><path d="M54 53l12-9M60 62l12-9M67 71l12-9M73 80l12-9"/><path d="M26 32l23-18 16 9-3 18-23 17-16-7z" fill="#fff"/><path d="M77 85l14 12-2-20"/>',
pipe:'<path d="M26 72L75 27l28 21-51 47z" fill="#aed0c6"/><ellipse cx="38" cy="83" rx="18" ry="13" transform="rotate(42 38 83)" fill="#fff"/><ellipse cx="38" cy="83" rx="10" ry="7" transform="rotate(42 38 83)" fill="#407565"/>'
};
function products(){
 $('filters').innerHTML=categories.map(c=>'<button data-cat="'+c+'" aria-pressed="'+(c===category)+'">'+c+'</button>').join('');
 const filtered=matches(category,$('search').value);
 $('products').innerHTML=filtered.map(p=>'<article class="card"><div class="art" style="background:'+p.color+'"><svg viewBox="0 0 120 110" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round" aria-hidden="true">'+art[p.shape]+'</svg></div><div class="card-inner"><span class="tag">'+p.cat+' · '+p.sku+'</span><h3>'+p.name+'</h3><p>'+p.details+'</p><div class="row"><strong>'+money(p.price)+' / '+p.unit+'</strong><button data-product="'+p.id+'" aria-label="Agregar '+p.name+'">Agregar</button></div></div></article>').join('')||'<p>No hay materiales con ese filtro.</p>';
 $('feedback').textContent=filtered.length+' materiales';
}
$('search').addEventListener('input',products);
$('filters').addEventListener('click',e=>{const b=e.target.closest('[data-cat]');if(b){category=b.dataset.cat;products();[...$('filters').querySelectorAll('button')].find(x=>x.dataset.cat===category)?.focus()}});
$('products').addEventListener('click',e=>{const b=e.target.closest('[data-product]');if(!b)return;const id=b.dataset.product,n=list.get(id)??0;const done=setQty(list,id,n+1);count();$('feedback').textContent=done?'Agregado a tu lista · Cantidad: '+(n+1):'Máximo de ejemplo: 99 por material.'});
$('open-list').addEventListener('click',cart);
$('bundle').addEventListener('click',()=>{for(const[id,q]of paintKit)if(!list.has(id))setQty(list,id,q);count();cart()});
function cart(){
 const {lines,total}=summarize(list);
 const fields=lines.map(({p,qty})=>'<div class="line"><div><strong>'+p.name+'</strong><p class="soft">'+money(p.price)+' por '+p.unit+'</p></div><label>Cantidad <input type="number" min="0" max="99" step="1" data-qty="'+p.id+'" aria-label="Cantidad de '+p.name+'" value="'+qty+'"></label></div>').join('');
 open('Mi lista de materiales',lines.length?'<p class="soft">Poné 0 para quitar un material. Las cantidades son enteras.</p><div class="box">'+fields+'</div><p id="line-error" role="status"></p><div class="row amount"><strong>Estimado</strong><strong id="estimate">'+money(total)+'</strong></div><button class="primary full" data-action="review">Revisar cotización</button>':'<p class="box">Todavía no hay materiales en tu lista.</p>'+btn('close','Volver al catálogo'));
}
function editQuantities(){
 const inputs=[...v.querySelectorAll('input[data-qty]')];
 if(!inputs.length)return false;
 if(inputs.some(i=>!i.value||!Number.isInteger(i.valueAsNumber)||i.valueAsNumber<0||i.valueAsNumber>99)){ $('line-error').textContent='Indicá una cantidad entera entre 0 y 99.';return false}
 $('line-error').textContent='';
 for(const i of inputs)setQty(list,i.dataset.qty,i.valueAsNumber);
 $('estimate').textContent=money(summarize(list).total);count();return true
}
v.addEventListener('input',e=>{if(e.target.matches('input[data-qty]'))editQuantities()});
function receipt({lines,total,method}){
 return '<div class="box receipt">'+lines.map(({p,qty,amount})=>'<div class="line"><span>'+p.name+' · '+qty+' ('+p.unit+')</span><strong>'+money(amount)+'</strong></div>').join('')+'<div class="row amount"><strong>Estimado</strong><strong>'+money(total)+'</strong></div>'+(method?'<p class="soft">Modalidad: '+method+'</p>':'')+'</div>'
}
function review(){if(!editQuantities())return;const q=summarize(list);if(!q.lines.length){cart();return}open('Revisá tu cotización',receipt(q)+'<label class="fields">Modalidad de ejemplo <select id="method"><option>Retiro en tienda</option><option>Consultar entrega</option></select></label><p class="soft">No es un pedido. El flete no está incluido. No se piden datos personales ni se envían mensajes.</p><button class="primary full" data-action="submit">Simular solicitud</button><button class="full" data-action="back">Editar lista</button>')}
function submit(){const method=$('method')?.value;if(!['Retiro en tienda','Consultar entrega'].includes(method)||!list.size)return;const q={...summarize(list),method,id:'FER-DEMO-'+String(quotes.length+1).padStart(2,'0'),status:'Pendiente'};quotes.push(q);list.clear();count();open('Solicitud simulada', '<strong>'+q.id+' · '+q.status+'</strong>'+receipt(q)+'<p class="soft">La solicitud solo existe en esta pestaña. No se envió ningún mensaje.</p>'+btn('quotes','Ver en el panel'))}
function quotesView(){
 open('Cotizaciones de prueba','<p class="soft">No se sincronizan con comercios reales.</p>'+(quotes.length?quotes.map(q=>'<section><div class="row"><strong>'+q.id+' · '+q.status+'</strong>'+(q.status==='Pendiente'?'<button data-quote="'+q.id+'">Marcar revisada</button>':'')+'</div>'+receipt(q)+'</section>').join(''):'<p class="box">Todavía no hay solicitudes de prueba.</p>')+btn('panel','Volver al panel'));
}
function panel(){const fields=[['stories','Mostrar estados'],['video','Incluir estado de video'],['promo','Mostrar banners'],['location','Mostrar ubicación'],['social','Mostrar redes']];
 open('Panel de comercio · Demo','<p class="soft">Los cambios son temporales y solo se ven en esta pestaña.</p><form id="settings" class="fields box">'+fields.map(([k,t])=>'<label><input type="checkbox" name="'+k+'" '+(cfg[k]?'checked':'')+'> '+t+'</label>').join('')+'<label class="text">Título del banner<input name="promoTitle" type="text" maxlength="60" required></label><label class="text">Referencia del retiro<input name="address" type="text" maxlength="90" required></label><button class="primary full">Aplicar y ver vitrina</button></form>'+btn('quotes','Cotizaciones de prueba')+' '+btn('reset','Restaurar vitrina'));
 const f=$('settings');f.elements.promoTitle.value=cfg.promoTitle;f.elements.address.value=cfg.address;
 f.addEventListener('submit',e=>{e.preventDefault();for(const[k]of fields)cfg[k]=f.elements[k].checked;cfg.promoTitle=f.elements.promoTitle.value.trim()||defaults.promoTitle;cfg.address=f.elements.address.value.trim()||defaults.address;slide=0;render();d.close();$('updates').scrollIntoView()});
}
const replies={unit:'Cada material indica si se cotiza por balde, caja, rollo, unidad, bolsa o metro.',price:'El estimado suma materiales. La entrega se consulta por separado.',quote:'Armá tu lista, revisá las cantidades y simulá la solicitud. No necesitás dejar un teléfono.'};
$('agent').addEventListener('click',()=>open('Agente Max · Demo','<p class="soft">Respuestas de ejemplo, sin IA externa.</p><div class="actions"><button data-q="unit">¿Cómo se miden los materiales?</button><button data-q="price">¿Incluye entrega?</button><button data-q="quote">¿Cómo cotizo?</button></div><p id="reply" class="box" aria-live="polite">Elegí una pregunta.</p>'));
v.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.q){$('reply').textContent=replies[b.dataset.q];return}if(b.dataset.quote){const q=quotes.find(x=>x.id===b.dataset.quote);if(q)q.status='Revisada';quotesView();return}switch(b.dataset.action){case'close':d.close();break;case'back':cart();break;case'review':review();break;case'submit':submit();break;case'panel':panel();break;case'quotes':quotesView();break;case'reset':cfg={...defaults};slide=0;render();panel();break}});
function render(){
 for(const id of ['stories','promo','location','social'])$(id).hidden=!cfg[id];
 $('updates').hidden=!cfg.stories&&!cfg.promo;$('around').hidden=!cfg.location&&!cfg.social;$('stories').querySelector('[data-story="video"]').hidden=!cfg.video;
 $('address').textContent=cfg.address;$('slide').textContent=(slide+1)+' / 2';
 $('promo-title').textContent=slide?'Elegí las cantidades por material':cfg.promoTitle;
 $('promo-detail').textContent=slide?'Ejemplos por metro, caja y unidad.':'Probá el catálogo de pintura y armá un estimado.';
}
$('next-banner').addEventListener('click',()=>{slide=1-slide;render()});
$('promo-action').addEventListener('click',()=>{category=slide?'Todos':'Pintura';$('search').value='';products();$('catalogo').scrollIntoView()});
$('stories').addEventListener('click',e=>{const t=e.target.closest('[data-story]')?.dataset.story;if(!t)return;open(t==='video'?'Armá tu lista · Video':'Novedades · Imagen',t==='video'?'<video class="media" controls muted playsinline preload="metadata" poster="/demos/perno-y-plomo/workbench.svg"><source src="/demos/perno-y-plomo/obra-estado.mp4" type="video/mp4"></video><p class="soft">Revisá las cantidades antes de cotizar.</p>':'<img class="media" src="/demos/perno-y-plomo/workbench.svg" alt="Herramientas y materiales ilustrados"><p class="soft">Novedad de ejemplo: materiales para pintar.</p>')});
$('panel').addEventListener('click',panel);
$('map').addEventListener('click',()=>{open('Mapa de ejemplo','<img class="media" src="/demos/perno-y-plomo/map.svg" alt="Mapa esquemático sin calles ni direcciones reales"><p id="map-note" class="box"></p>');$('map-note').textContent=cfg.address});
$('networks').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;const content={Instagram:'Foto de ejemplo: materiales de pintura en el mostrador.',Facebook:'Aviso de ejemplo: cómo preparar tu lista.',TikTok:'Clip de ejemplo: tres pasos para armar una cotización.',YouTube:'Video de ejemplo: recorrido por la ferretería.'};open(b.textContent+' · Ejemplo','<p class="box">'+content[b.textContent]+'</p><p class="soft">No se abre ningún perfil real.</p>')});
d.addEventListener('close',()=>v.querySelector('video')?.pause());
products();render();count();
