import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogReply, recommendationReply, paymentAvailability, recommendationQuestion} from '../src/lib/agenteMaxReplies';
const rows=[
{name:'Pollito ficticio',price:25,description:'Pollo crocante',category_id:'a',attributes:{}},
{name:'Combo ficticio',price:50,description:'Dos bandejas',category_id:'b',attributes:{offer_active:true,offer_price:45}},
];
test('Tono de venta cercano, hechos del catálogo y pregunta útil',()=>{
 const menu=catalogReply(rows,2,false,new Map([['a','Bandejas'],['b','Combos']]),'');
 assert.match(menu,/¡Claro!/);assert.match(menu,/bandejas o de combos/);
 assert.match(menu,/Pollito ficticio — Bs\. 25/);assert.match(menu,/Combo ficticio — Bs\. 45/);
 const exact=catalogReply([rows[0]],2,false,new Map([['a','Bandejas']]),'',true);
 assert.match(exact,/¿Querés ver el detalle/);assert.doesNotMatch(exact,/Combo ficticio/);
 const suggestion=recommendationReply(rows,false);assert.match(suggestion,/¡Con gusto!/);assert.match(suggestion,/Pollo crocante/);assert.match(suggestion,/Bs\. 45/);assert.match(suggestion,/Cuál te llama/);
 assert.match(recommendationReply([{...rows[0],description:'Paga con QR a la cuenta bancaria 123456'}],false),/Pollito ficticio/);
 assert.doesNotMatch(recommendationReply([{...rows[0],description:'Paga con QR a la cuenta bancaria 123456'}],false),/123456/);
 assert.equal(recommendationQuestion('¿Qué me recomendás?'),true);
});
test('Métodos vigentes sin enlaces ni destinos antes de un pedido',()=>{
 const result=paymentAvailability({qrSimple:true,qrImageUrl:'https://private.invalid/qr.png',bankTransfer:false,cashOnDelivery:true},false,'Al confirmar tu pedido podrás descargar el código vigente.');
 assert.match(result,/QR, efectivo contra entrega/);assert.match(result,/Al confirmar tu pedido/);assert.doesNotMatch(result,/private.invalid/);
});

test('Envíos afirmados solo según datos publicados; QR de otro origen no es una instrucción',async()=>{
 const {deliveryAvailability,canPreviewQR,qrImageTarget,paymentAvailability}=await import('../src/lib/agenteMaxReplies');
 assert.match(deliveryAvailability({offersShipping:false},false),/no tenemos envío/);
 assert.match(deliveryAvailability({},false),/no tenemos envío/);
 assert.match(deliveryAvailability({offersShipping:true},false),/No pude confirmar/);
 assert.match(deliveryAvailability({offersShipping:true},true),/consultá directamente/);
 const p={qrSimple:true,bankTransfer:false,cashOnDelivery:false,qrImageUrl:'https://images.invalid/qr.png'};
 assert.equal(canPreviewQR(p,'Muéstrame el QR'),true);
 assert.equal(canPreviewQR(p,'Ya pagué por QR'),false);
 assert.equal(canPreviewQR({...p,qrSimple:false},'QR'),false);
 for(const value of ['http://bad.invalid/qr','javascript:alert(1)','data:image/svg+xml;base64,abcd'])assert.equal(qrImageTarget({...p,qrImageUrl:value}),'');
 assert.match(paymentAvailability({...p,qrSimple:false,bankTransfer:true},false,'','¿Puedo pagar con QR?'),/no hay un QR habilitado/);
 assert.doesNotMatch(paymentAvailability(p,false,'','¿Cómo puedo pagar con QR?'),/images.invalid/);
});
