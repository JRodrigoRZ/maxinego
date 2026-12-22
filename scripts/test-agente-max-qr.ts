import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {readQrImage} from '../src/lib/qrDownload';
import {OrderContactActions} from '../src/components/publicStore/OrderContactActions';

test('Descarga solo raster verificado, sin credenciales, redirecciones ni tipos ejecutables',async()=>{
 const fake='https://images.invalid/qr.png';
 const png=async(url:any,options:any)=>{
  assert.equal(url,fake);assert.equal(options.credentials,'omit');assert.equal(options.redirect,'error');assert.equal(options.cache,'no-store');
  return new Response(new Uint8Array([137,80,78,71]),{headers:{'Content-Type':'image/png'}});
 };
 const ok=await readQrImage(fake,png as any);assert.equal(ok.extension,'png');assert.equal(ok.blob.size,4);
 for(const url of ['javascript:alert(1)','http://images.invalid/qr.png','data:image/svg+xml;base64,abc'])await assert.rejects(readQrImage(url,png as any));
 for(const type of ['image/svg+xml','text/html','application/octet-stream'])await assert.rejects(readQrImage(fake,async()=>new Response('<html>',{headers:{'Content-Type':type}})));
 await assert.rejects(readQrImage(fake,async()=>new Response('',{headers:{'Content-Type':'image/png'}})));
 await assert.rejects(readQrImage(fake,async()=>new Response('abc',{headers:{'Content-Type':'image/png','Content-Length':'11000000'}})));
});
test('WhatsApp conserva referencia y total del pedido, sin afirmar pago verificado',()=>{
 const summary='Pedido #ORD-FICTICIO: 2x Producto. TOTAL A PAGAR: Bs 50';
 const html=renderToStaticMarkup(createElement(OrderContactActions,{storeName:'Ejemplo',storeWhatsapp:'+591 70000000',summary,onClose(){},paymentReceipt:true}));
 assert.match(html,/Enviar pedido y comprobante a Ejemplo por WhatsApp/);
 assert.match(html,/adjunta manualmente el comprobante/);assert.match(html,/no se confirma automáticamente/);
 assert.match(html,/wa\.me\/59170000000\?text=/);
 assert.ok(html.includes(encodeURIComponent(summary)));
});
