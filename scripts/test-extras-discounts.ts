import test from 'node:test';
import assert from 'node:assert/strict';
import { couponDiscount, extraName, extrasError } from '../src/lib/productPricing';

process.env.VITE_SUPABASE_URL = 'https://catalog.invalid';
process.env.VITE_SUPABASE_ANON_KEY = 'test';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test';
const tenantId = '11111111-1111-4111-8111-111111111111';
const id = '22222222-2222-4222-8222-222222222222';
const orderId = '33333333-3333-4333-8333-333333333333';

test('Los nombres de extras deben distinguirse tras normalizar espacios y limitar a 100 caracteres', () => {
  const repeated = (left: string, right: string) => extrasError([{name:left,price:4}, {name:right,price:5}]);
  assert.match(repeated('Doble  Queso', ' doble queso ')!, /repetido/);
  assert.match(repeated('a'.repeat(100)+'1', 'a'.repeat(100)+'2')!, /repetido/);
  assert.equal(extraName('  Salsa  verde  '), 'Salsa verde');
  assert.equal(repeated('Queso', 'Queso doble'), null);
});

test('Los extras duplicados impiden el guardado. Al corregirlos se cobra únicamente Salsa', async t => {
  const { createStoreProduct, updateStoreProduct } = await import('../src/lib/storeAdminService');
  const { default: checkout } = await import('../api/checkout/create-order');
  const modifiers = [{name:'Queso',price:4},{name:'Queso',price:5},{name:'Salsa',price:2}];
  const product = { id, name:'Ejemplo', price:30, attributes:{modifiers} };
  let row: any = { ...product, tenant_id:tenantId, status:'activo', is_available:true };
  let saved: any;
  let writes = 0;
  t.mock.method(globalThis, 'fetch', async (input:string, init:RequestInit) => {
    const url = new URL(String(input));
    assert.equal(url.host, 'catalog.invalid');
    if (init.method !== 'GET') writes++;
    if (url.pathname.endsWith('/stores')) return Response.json({
      id:tenantId, status:'activo', name:'Ejemplo', store_type:'restaurante', payment_settings:{}, profile:{}, shipping:{},
    });
    if (url.pathname.endsWith('/products')) {
      if (init.method === 'POST') {
        row = JSON.parse(String(init.body));
        return Response.json(row);
      }
      return Response.json([row]);
    }
    assert.ok(url.pathname.endsWith('/rpc/create_order_atomic'));
    saved = JSON.parse(String(init.body));
    return Response.json({ id:orderId, tenant_id:tenantId, item_count:1, order_number:saved.p_checkout.orderNumber,
      total:saved.p_total, created_at:'2030-01-01T00:00:00Z', status:'pendiente' });
  });
  for (const attempt of [await createStoreProduct(tenantId, product), await updateStoreProduct(tenantId, id, product)]) {
    assert.equal(attempt.success,false);
    assert.match(attempt.error!, /repetido/);
  }
  const body = { orderId, tenantId, customerName:'Ejemplo',customerPhone:'00000000',deliveryMethod:'pickup',
    paymentMethod:'acordado', isScheduled:false, requiresAccount:false, items:[{productId:id,productName:'Ejemplo',
    quantity:1,unitPrice:32,basePrice:30,expectedOfferPrice:null,selectedModifiers:[modifiers[2]]}],
    total:32,subtotal:32,discountAmount:0,shippingCost:0,promoTerms:null,deliveryTerms:null };
  const send = () => checkout({method:'POST',headers:{},body}, {
    setHeader(){},status(code:number){return {json:(reply:any)=>({code,reply})}},
  });
  const conflict = await send();
  assert.equal(conflict.code,409);
  assert.match(conflict.reply.error,/extras/);
  assert.equal(writes,0);
  const corrected = [modifiers[0], {...modifiers[1],name:'Queso doble'}, modifiers[2]];
  assert.ok((await createStoreProduct(tenantId,{...product,attributes:{modifiers:corrected}})).success);
  assert.deepEqual(row.attributes.modifiers, corrected);
  assert.equal((await send()).code,200);
  assert.deepEqual(saved.p_items[0].selectedModifiers, [modifiers[2]]);
  assert.equal(saved.p_total,32);
  assert.equal(writes,2);
});

test('Porcentajes hasta 100 y descuentos fijos mayores a Bs 100 en altas y ediciones parciales', async t => {
  const {createStorePromotion,updateStorePromotion} = await import('../src/lib/storeAdminService');
  let writes = 0;
  let record:any;
  t.mock.method(globalThis,'fetch',async (input:string,init:RequestInit) => {
    const url = new URL(String(input));
    assert.equal(url.host,'catalog.invalid');
    if (init.method !== 'GET') {
      writes++;
      record = {id, ...record, ...JSON.parse(String(init.body))};
    }
    return Response.json(record);
  });
  const create = (discountValue:number, discountType:'percentage'|'fixed'='percentage') =>
    createStorePromotion(tenantId,{tenant_id:tenantId,code:'PRUEBA',discountType,discountValue,minPurchase:0,
      isActive:true,startDate:'2030-01-01',endDate:'2030-12-31'});
  for (const v of [0,-1,101,150,100.01]) {
    assert.equal((await create(v)).success,false);
    assert.equal(couponDiscount(50,'percentage',v),0);
  }
  assert.equal(writes,0);
  assert.ok((await create(100)).success);
  assert.equal(couponDiscount(50,'percentage',100),50);
  assert.equal((await updateStorePromotion(tenantId,id,{discountValue:101})).success,false);
  assert.ok((await create(150,'fixed')).success);
  assert.equal(couponDiscount(200,'fixed',150),150);
  assert.equal((await updateStorePromotion(tenantId,id,{discountType:'percentage'})).success,false);
  assert.equal(writes,2);
  assert.ok((await updateStorePromotion(tenantId,id,{discountType:'percentage',discountValue:100})).success);
  assert.equal(writes,3);
});
