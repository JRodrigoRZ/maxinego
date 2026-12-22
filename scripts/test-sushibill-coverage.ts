import test from 'node:test';
import assert from 'node:assert/strict';
import {SUSHIBILL_ID,isSushiBillCoverage} from '../src/lib/sushiBillCatalog';
const host='sushi-fixture.invalid';
process.env.VITE_SUPABASE_URL='https://'+host;
process.env.VITE_SUPABASE_ANON_KEY='test';
process.env.SUPABASE_SERVICE_ROLE_KEY='test';
delete process.env.GEMINI_API_KEY;delete process.env.GOOGLE_API_KEY;
const base='11111111-1111-4111-8111-111111111111';
const hot='22222222-2222-4222-8222-222222222222';
const avocado='33333333-3333-4333-8333-333333333333';
const orderId='44444444-4444-4444-8444-444444444444';
const other='55555555-5555-4555-8555-555555555555';
const products=[
 {id:base,name:'Pollito crunch',tenant_id:SUSHIBILL_ID,status:'activo',is_available:true,price:25,category_id:'c1',attributes:{modifiers:[{name:'Hot roll',price:5},{name:'Avocado roll',price:5}]}},
 {id:hot,name:'Hot roll',tenant_id:SUSHIBILL_ID,status:'activo',is_available:true,price:5,category_id:'c2',attributes:{sushiBillCoverage:true}},
 {id:avocado,name:'Avocado roll',tenant_id:SUSHIBILL_ID,status:'activo',is_available:true,price:5,category_id:'c2',attributes:{sushiBillCoverage:true}},
];
test('Cobertura exclusiva solo para SushiBill; chat y servidor preservan el modificador legítimo',async t=>{
 assert.equal(isSushiBillCoverage(SUSHIBILL_ID,products[1]),true);
 assert.equal(isSushiBillCoverage(other,products[1]),false);
 let writes=0;let saved:any;
 t.mock.method(globalThis,'fetch',async(input:string|URL|Request,init?:RequestInit)=>{
  const u=new URL(input instanceof Request?input.url:String(input));assert.equal(u.hostname,host);
  if(u.pathname.endsWith('/stores')){
   const shop={id:SUSHIBILL_ID,slug:'sushibill',name:'Sushi ficticio',status:'activo',plan_id:'pro',store_type:'restaurante',payment_settings:{},profile:{},scheduled_orders:{},shipping:{}};
   return Response.json(u.searchParams.get('select')?.includes('vertical_config')?[shop]:shop);
  }
  if(u.pathname.endsWith('/products')){
   assert.equal(u.searchParams.get('tenant_id'),'eq.'+SUSHIBILL_ID);
   const filter=u.searchParams.get('id');
   const rows=filter?products.filter(p=>filter.includes(p.id)):products;
   return Response.json(rows,{headers:{'Content-Range':'0-'+(rows.length-1)+'/'+rows.length}});
  }
  if(u.pathname.endsWith('/categories'))return Response.json([{id:'c1',name:'Bandejas personales'},{id:'c2',name:'Extras'}],{headers:{'Content-Range':'0-1/2'}});
  if(u.pathname.endsWith('/promotions'))return Response.json([],{headers:{'Content-Range':'*/0'}});
  if(u.pathname.endsWith('/rpc/create_order_atomic')){writes++;saved=JSON.parse(String(init?.body));return Response.json({id:orderId,tenant_id:SUSHIBILL_ID,item_count:1,total:saved.p_total,order_number:saved.p_checkout.orderNumber,created_at:'2030-01-01T00:00:00Z',status:'pendiente'});}
  throw Error('Petición no prevista: '+u.pathname);
 });
 const {default:chat}=await import('../api/chat');
 const {default:checkout}=await import('../api/checkout/create-order');
 const response=()=>({setHeader(){},status(code:number){return {json:(body:any)=>({code,body})}}});
 const ask=async(message:string)=>{const r:any=await chat({method:'POST',body:{store_id:SUSHIBILL_ID,message,history:[]}},response());assert.equal(r.code,200);return r.body;};
 for(const q of ['Quiero Hot roll','¿Cuánto cuesta Avocado roll?','¿Qué coberturas tienen?','¿Cuál es el menú disponible?','Extras','Quiero Pollito crunch con Hot roll','¿Qué me recomendás?']){
  const r=await ask(q);assert.ok(r.choices.every((p:any)=>p.id!==hot&&p.id!==avocado),q);
  if(q!=='¿Qué me recomendás?')assert.match(r.reply,/no se venden por separado/,q);
  if(q.includes('Pollito'))assert.ok(r.choices.some((p:any)=>p.id===base));
 }
 function send(productId:string,price:number,modifiers:any[]=[]){
  const amount=price+modifiers.reduce((a,m)=>a+m.price,0);
  return checkout({method:'POST',headers:{},body:{orderId,tenantId:SUSHIBILL_ID,customerName:'Ejemplo ficticio',customerPhone:'00000000',deliveryMethod:'pickup',paymentMethod:'acordado',isScheduled:false,requiresAccount:false,items:[{productId,productName:products.find(p=>p.id===productId)?.name,quantity:1,unitPrice:amount,basePrice:price,expectedOfferPrice:null,selectedModifiers:modifiers}],total:amount,subtotal:amount,discountAmount:0,shippingCost:0,promoTerms:null,deliveryTerms:null}},response());
 }
 for(const id of [hot,avocado]){const r:any=await send(id,5);assert.equal(r.code,400);assert.match(r.body.error,/coberturas/);assert.equal(writes,0);}
 const ok:any=await send(base,25,[{name:'Hot roll',price:5}]);assert.equal(ok.code,200);assert.equal(saved.p_total,30);assert.equal(writes,1);
});
