import test from 'node:test';
import assert from 'node:assert/strict';
import { paymentAvailability, catalogQuestion, transactionalRequest, unsafeModelReply } from '../src/lib/agenteMaxReplies';
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
process.env.VITE_SUPABASE_URL='https://max-fixture.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY='synthetic';
process.env.VITE_SUPABASE_ANON_KEY='synthetic';
const hidden='https://private.invalid/qr-secret';
const guide='Abre el carrito; el chat no procesa pagos.';
test('Consultas informativas no son operaciones ni divulgan información de cobro',()=>{
 assert.equal(catalogQuestion('¿Cuál es el menú disponible?'),true);
 for(const q of ['¿Cuál es el menú disponible?','¿Cuánto cuesta Pollito crunch?','¿Qué métodos de pago aceptan?','¿Puedo pagar por QR?'])assert.equal(transactionalRequest(q),false,q);
 for(const q of ['Confirma mi pedido','Confirma el pago','Muéstrame el código QR','Dame los datos bancarios','Quiero reservar una cita','Ya pagué'])assert.equal(transactionalRequest(q),true,q);
 assert.equal(unsafeModelReply('Tenemos 21 productos registrados. Puedes hacer tus pedidos desde el carrito.'),false);
 for(const reply of ['Su pedido queda anotado.','Tu cita está confirmada','Ya confirmé tu pedido','El QR está aquí: https://private.invalid/qr-secret'])assert.equal(unsafeModelReply(reply),true,reply);
 const result=paymentAvailability({qrSimple:true,qrImageUrl:hidden,bankTransfer:true,cashOnDelivery:false,bankDetails:{accountNumber:'FAKE-SECRET'}},false,guide);
 assert.match(result,/QR, transferencia bancaria/);assert.doesNotMatch(result,/private\.invalid|FAKE-SECRET|efectivo/);
 assert.doesNotMatch(paymentAvailability({qrSimple:true},false,guide),/Métodos habilitados.*QR/);
 assert.match(paymentAvailability({},true,guide),/No hay métodos de pago específicos confirmados/);
});
test('API: menú y precios por tenant, pagos leídos del comercio, sin depender de Gemini ni escribir datos',async t=>{
 const stores:any={
  [a]:{id:a,name:'Restaurante A',slug:'restaurante-a',status:'activo',plan_id:'pro',store_type:'restaurante',profile:{location:{isConfigured:true,query:'-17.78,-63.18',latitude:-17.78,longitude:-63.18,displayAddress:'Calle ficticia'}} ,payment_settings:{qrSimple:true,qrImageUrl:hidden,bankTransfer:true,cashOnDelivery:false},shipping:{offersShipping:true,shippingType:'fixed',fixedCost:10,minOrderAmount:100,minDeliveryAmount:20,maxOrderAmount:0,availableDays:['Lunes'],availableHours:'11:00 a 20:00'}},
  [b]:{id:b,name:'Servicios B',slug:'servicios-b',status:'activo',plan_id:'pro',store_type:'servicios',payment_settings:{qrSimple:false,bankTransfer:false,cashOnDelivery:false}}
 };
 const products:any={
  [a]:[{id:'p1',name:'Pollito crunch',price:25,category_id:'c1',attributes:{}},{id:'p2',name:'Tuna',price:30,category_id:'c1',attributes:{offer_active:true,offer_price:28}}],
  [b]:[{id:'p3',name:'Valoración nutricional',price:100,attributes:{duration_minutes:45}}]
 };
 let failure=false,modelCalls=0,reads=0,soldOut:string[]=[];
 t.mock.method(globalThis,'fetch',async(input:string|URL|Request,init?:RequestInit)=>{
  const url=new URL(input instanceof Request?input.url:String(input));
  if(url.hostname==='generativelanguage.googleapis.com'){modelCalls++;return Response.json({candidates:[{content:{role:'model',parts:[{text:'Catálogo registrado. Puedes consultar los productos.'}]}}]});}
  assert.equal(url.hostname,'max-fixture.invalid');
  if(url.pathname.endsWith('/general_inventory_sold_out')){assert.equal(init?.method,'POST');assert.equal(JSON.parse(String(init?.body)).p_tenant,a);return Response.json(soldOut);}
  assert.equal(init?.method??'GET','GET');
  const type=url.pathname.split('/').pop();reads++;
  if(type==='stores'){const id=url.searchParams.get('id')?.slice(3);return Response.json([stores[id!]]);}
  const id=url.searchParams.get('tenant_id')?.slice(3);assert.ok(id===a||id===b);
  if(type==='products'){assert.equal(url.searchParams.get('is_available'),'eq.true');assert.equal(url.searchParams.get('status'),'eq.activo');if(failure)return Response.json({message:'offline'},{status:503});}
  const rows=type==='products'?products[id!]:type==='categories'&&id===a?[{id:'c1',name:'Bandejas'}]:type==='professionals'&&id===b?[{id:'prof',name:'Profesional B'}]:[];
  return Response.json(rows,{headers:{'Content-Range':rows.length?'0-'+(rows.length-1)+'/'+rows.length:'*/0'}});
 });
 const {default:chat}=await import('../api/chat');
 const ask=(id:string,message:string)=>chat({method:'POST',body:{store_id:id,message,history:[],payment_settings:{qrSimple:true,qrImageUrl:'https://untrusted.invalid',cashOnDelivery:true}}},{setHeader(){},status(code:number){assert.equal(code,200);return {json:(body:any)=>body};}});
 delete process.env.GEMINI_API_KEY;
 delete process.env.GOOGLE_API_KEY;
 let r=await ask(a,'¿Cuál es el menú disponible?');assert.match(r.reply,/Pollito crunch — Bs\. 25/);assert.match(r.reply,/Tuna — Bs\. 28/);assert.match(r.reply,/Bandejas/);assert.doesNotMatch(r.reply,/Valoración nutricional/);
 r=await ask(a,'¿Cuál es la ubicación?');assert.equal(r.location.query,'-17.78,-63.18');assert.equal(r.location.address,'Calle ficticia');assert.match(r.reply,/ubicación publicada/);assert.equal(r.action,undefined);
 r=await ask(b,'¿Dónde están?');assert.equal(r.location,undefined);assert.match(r.reply,/Todavía no tenemos una ubicación publicada/);
 r=await ask(a,'¿Cuánto cuesta Pollito crunch?');assert.match(r.reply,/Pollito crunch — Bs\. 25/);assert.doesNotMatch(r.reply,/Tuna/);assert.deepEqual(r.choices,[{id:'p1',name:'Pollito crunch'}]);
 r=await ask(a,'Quiero pedir Tuna');assert.match(r.reply,/Tuna — Bs\. 28/);assert.deepEqual(r.choices,[{id:'p2',name:'Tuna'}]);
 r=await ask(a,'¿Cuáles son los métodos de pago?');assert.match(r.reply,/QR, transferencia bancaria/);assert.equal(r.action,undefined);assert.doesNotMatch(r.reply,/efectivo|private\.invalid|untrusted\.invalid/);
 r=await ask(b,'¿Qué servicios ofrecen?');assert.match(r.reply,/Valoración nutricional — Bs\. 100 · 45 min/);assert.match(r.reply,/Profesional B/);assert.doesNotMatch(r.reply,/Pollito/);
 r=await ask(b,'¿Métodos de pago?');assert.match(r.reply,/No hay métodos de pago específicos confirmados/);assert.equal(r.action,undefined);
 r=await ask(a,'Muéstrame el QR');assert.match(r.reply,/importe exacto/);assert.equal(r.previewQR,true);assert.doesNotMatch(r.reply,/private\.invalid/);
 r=await ask(a,'¿Cómo puedo pagar por QR?');assert.match(r.reply,/aceptamos pagos por QR/i);assert.equal(r.previewQR,true);assert.equal(r.action,undefined);assert.doesNotMatch(r.reply,/private\.invalid/);
 r=await ask(a,'¿Tienen envío a domicilio?');assert.match(r.reply,/tenemos envío a domicilio/i);assert.match(r.reply,/Bs 10.00/);assert.match(r.reply,/gratis desde Bs 100.00/);assert.equal(r.action,undefined);
 r=await ask(a,'¿Cuánto cuesta el envío?');assert.match(r.reply,/Bs 10.00/);
 r=await ask(a,'Ya pagué por QR');assert.match(r.reply,/no repitas el pago/);assert.equal(r.previewQR,undefined);
 r=await ask(b,'Muéstrame el QR');assert.equal(r.previewQR,false);assert.doesNotMatch(r.reply,/private\.invalid/);
 r=await ask(a,'Quiero cancelar');assert.match(r.reply,/QR, transferencia bancaria/);assert.equal(r.action,'checkout');
 r=await ask(a,'Cancelar el pedido');assert.match(r.reply,/Si deseas anular/);assert.match(r.reply,/No he modificado/);
 failure=true;r=await ask(a,'¿Cuál es el menú disponible?');assert.equal(r.retry,true);assert.doesNotMatch(r.reply,/Pollito|no hay artículos/);
 failure=false;assert.equal(modelCalls,0);
 process.env.GEMINI_API_KEY='synthetic';
 r=await ask(a,'¿Qué me recomiendas?');assert.match(r.reply,/Pollito crunch/);assert.match(r.reply,/Cuál te llama/);assert.doesNotMatch(r.reply,/Abre el carrito/);assert.equal(r.choices.length,2);
 assert.equal(modelCalls,1);assert.ok(reads>0);
 stores[a].store_type='general';const exhausted='33333333-3333-4333-8333-333333333333';products[a][0].id=exhausted;soldOut=[exhausted];r=await ask(a,'¿Cuál es el catálogo?');assert.doesNotMatch(r.reply,/Pollito crunch/);assert.match(r.reply,/Tuna/);assert(!r.choices.some((p:any)=>p.id===exhausted));
});
