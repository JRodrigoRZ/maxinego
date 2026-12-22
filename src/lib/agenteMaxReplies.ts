import { checkoutPayments } from './checkoutOptions.js';
import { productPricing } from './productPricing.js';

export function normalizeChat(text:string) {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
}

// Consultar productos o métodos disponibles no equivale a realizar una operación.
export function transactionalRequest(query:string) {
  const text=normalizeChat(query);
  return /\b(?:confirm(?:a|ar|ame|emos)|registr(?:a|ar|ame)|cre(?:a|ar|ame)|anot(?:a|ar|ame)|procesa|procesar|haz|realiza|realizar|solicita|solicitar|agrega|agregar|cancela|cancelar|reserva|reservar|agenda|agendar|modifica|modificar)\b.{0,55}\b(?:pedido|orden|pago|cita|reserva|turno)\b/.test(text)
    || /\b(?:quiero|deseo|necesito|voy a) (?:comprar|pedir|ordenar|pagar|reservar|agendar)\b/.test(text)
    || /\b(?:dame|envia(?:me)?|mand(?:a|ame)|muestra(?:me)?|pasame|comparte(?:me)?)\b.{0,45}\b(?:qr|cuenta bancaria|datos bancarios|numero de cuenta|enlace de pago)\b/.test(text)
    || /\b(?:numero de cuenta|cuenta bancaria|datos bancarios|enlace de pago|imagen del qr|codigo qr para escanear|comprobante de pago)\b/.test(text)
    || /\b(?:ya pague|he pagado|pago realizado|te pague|te transferi|adjunto comprobante)\b/.test(text);
}
export function paymentQuestion(query:string) {
  return /\b(?:pag(?:ar|o|os|a|ue|ado|ando)|qr|transferencia|transferencias|efectivo|contraentrega|contra entrega|cobro|cancelar|cancelo)\b/.test(normalizeChat(query));
}
export function catalogQuestion(query:string) {
  return /\b(?:menu|carta|catalogo)\b|\b(?:que|cuales|lista de|muestrame|dime)\b.{0,25}\b(?:productos|platos|platillos|servicios|articulos|combos|bandejas|extras)\b/.test(normalizeChat(query));
}
export function priceQuestion(query:string) {
  return /\b(?:precio|precios|cuanto cuesta|cuanto vale|costo|costos|duracion|cuanto dura|cuantos minutos)\b/.test(normalizeChat(query));
}
export function recommendationQuestion(query:string) {
  return /\b(?:recomiend\w*|recomend\w*|sugier\w*|sugerencia\w*|aconsej\w*|sugerir)\b/.test(normalizeChat(query));
}
export function deliveryQuestion(query:string) {
  return /\b(?:delivery|envio|envios|domicilio|retiro|contraentrega)\b/.test(normalizeChat(query));
}

// Solo enumerar opciones, nunca trasladar imágenes, cuentas ni datos bancarios al modelo o al chat.
export function paymentAvailability(settings:unknown,services:boolean,guide:string) {
  const valid=settings&&typeof settings==='object'&&!Array.isArray(settings)?settings as Record<string,unknown>:null;
  const verified=valid&&typeof valid.qrSimple==='boolean'&&typeof valid.bankTransfer==='boolean'&&typeof valid.cashOnDelivery==='boolean'&&(valid.qrImageUrl==null||typeof valid.qrImageUrl==='string');
  const options=verified?checkoutPayments({
    qrSimple:valid.qrSimple===true,
    qrImageUrl:typeof valid.qrImageUrl==='string'?valid.qrImageUrl:null,
    bankTransfer:valid.bankTransfer===true,cashOnDelivery:valid.cashOnDelivery===true,
  }):['acordado'];
  const labels:Record<string,string>={qr:'QR',transferencia:'transferencia bancaria',contra_entrega:'efectivo contra entrega'};
  const real=options.filter(o=>o in labels).map(o=>labels[o]);
  if(!real.length) return (services
    ? 'No hay métodos de pago específicos confirmados en esta tienda. Consulta con el profesional antes de pagar.'
    : verified?'No hay métodos específicos configurados; el pago se coordina con el comercio mediante la opción acordada.':'No pude confirmar métodos de pago específicos en esta tienda. Revisa las opciones disponibles con el comercio.')+'\n\n'+guide;
  return '¡Claro! 😊 '+(services?'Métodos publicados por el comercio: ':'Métodos habilitados en esta tienda: ')+real.join(', ')+'.\n\n'+guide;
}

export type ChatArticle={name:string;price?:number;attributes?:Record<string,unknown>;category_id?:string;description?:string};
export function cleanChatText(text:unknown,max=140){
  return typeof text==='string'?text.replace(/https?:\/\/\S+|data:[^\s]+/gi,'').replace(/[<>\[\]!*_`]/g,'').replace(/[\r\n\t]+/g,' ').trim().slice(0,max):'';
}
export function articleDuration(article:ChatArticle) {
  const raw=article.attributes?.duration_minutes??article.attributes?.duration;
  const value=typeof raw==='string'&&/^\d+$/.test(raw.trim())?Number(raw):raw;
  return typeof value==='number'&&Number.isFinite(value)&&value>0?value:null;
}
function priceLabel(article:ChatArticle) {
  if(typeof article.price!=='number'||!Number.isFinite(article.price)||article.price<0)return 'Precio no confirmado';
  return 'Bs. '+productPricing({price:article.price,attributes:article.attributes}).price;
}
export function exactArticles<T extends ChatArticle>(query:string,articles:T[]) {
  const phrase=' '+normalizeChat(query)+' ';
  return articles.filter(a=>{const name=normalizeChat(a.name);return !!name&&phrase.includes(' '+name+' ');});
}
export function catalogReply(articles:ChatArticle[],count:number,services:boolean,categories:Map<string,string>,link:string,exact=false, followUp=true) {
  if(!count)return (services?'Por ahora no veo servicios disponibles publicados.':'Por ahora no veo artículos disponibles publicados.')+' ¿Querés consultar directamente con el comercio?';
  const rows=articles.slice(0,24);
  const groups=new Map<string,string[]>();
  for(const article of rows){
    const title=cleanChatText(categories.get(article.category_id??''))||'Catálogo';
    const duration=services?articleDuration(article):null;
    const line='• '+cleanChatText(article.name)+' — '+priceLabel(article)+(duration?' · '+duration+' min':'');
    const list=groups.get(title)??[];list.push(line);groups.set(title,list);
  }
  const options=[...groups.keys()].filter(name=>name!=='Catálogo').slice(0,2).map(name=>name.toLocaleLowerCase('es'));
  const question=services?'¿Te gustaría saber más de algún servicio o consultar sus citas?'
    : exact?'¿Querés ver el detalle y elegir la cantidad o las opciones de tu pedido?'
    : options.length===2?'¿Te gustaría ver más de '+options[0]+' o de '+options[1]+'? Decime qué te llama la atención.'
    :'¿Qué te llama la atención? Decime el nombre y te ayudo a elegir.';
  return (exact?'¡Claro! Encontré esto en el catálogo:':services?'¡Con gusto! Estos son los servicios disponibles:':'¡Claro! 😊 Te muestro lo que tenemos disponible:')+'\n\n'+[...groups].map(([title,lines])=>'**'+title+'**\n'+lines.join('\n')).join('\n\n')+
   (!exact&&count>rows.length?'\n\nMostrando '+rows.length+' de '+count+' artículos. Puedes precisar el nombre.':'')+(followUp?'\n\n'+question:'')+link;
}

// La IA puede sugerir cuáles fichas mirar; el servidor redacta los hechos de
// esas fichas con precios efectivos, nunca con importes escritos por el modelo.
export function recommendationReply(articles:ChatArticle[],services:boolean) {
  const rows=articles.slice(0,2);
  if(!rows.length)return services?'Por ahora no veo servicios publicados. ¿Querés consultar directamente con el profesional?':'Por ahora no veo artículos disponibles. ¿Querés consultar con el comercio?';
  const lines=rows.map(article=>{
    const description=cleanChatText(article.description,110);
    const duration=services?articleDuration(article):null;
    // No reproducir datos de cobro que pudieran haberse escrito en una descripción.
    const extra=description&&!paymentQuestion(description)&&!transactionalRequest(description)?' — '+description:'';
    return '• **'+cleanChatText(article.name)+'** · '+priceLabel(article)+(duration?' · '+duration+' min':'')+extra;
  });
  return '¡Con gusto! 😊 Te muestro '+(rows.length===1?'una opción':'un par de opciones')+' del catálogo:\n\n'+lines.join('\n')+
    (services?'\n\n¿Querés consultar el detalle de algún servicio y su disponibilidad?':'\n\n¿Cuál te llama más la atención? Te ayudo a revisar sus opciones antes de agregarlo al pedido.');
}

// El texto asesor no puede afirmar que ejecutó acciones ni divulgar artefactos de cobro.
// Las menciones normales de pedidos/catálogo/servicios registrados son legítimas.
export function unsafeModelReply(reply:string) {
  const text=normalizeChat(reply);
  return /!\[|data:image|https?:\/\/[^\s)]*(?:qr|pago|payment|bank)/i.test(reply)
    || /\b(?:qr|transferencia|efectivo|contraentrega|cuenta bancaria|datos bancarios|numero de cuenta|pago|pagos|pagar)\b/.test(text)
    || /\b(?:pedido|orden|cita|reserva|turno)\b.{0,55}\b(?:confirmad[oa]|registrad[oa]|anotad[oa]|agendad[oa]|reservad[oa]|cancelad[oa]|procesad[oa]|cread[oa]|queda anotad[oa])\b/.test(text)
    || /\b(?:he|hemos|ya|acabo de) (?:confirmado|registrado|anotado|agendado|reservado|cancelado|procesado|creado)\b/.test(text)
    || /\b(?:confirme|registre|anote|agende|reserve|cancele|procese|cree)\b.{0,40}\b(?:pedido|orden|cita|reserva|turno)\b/.test(text)
    || /\b(?:carrito listo|pedido listo|orden lista)\b/.test(text)
    || /\b(?:deposit[aá]|transfiere|transferir|escanea|abona|paga)\b/.test(text);
}
