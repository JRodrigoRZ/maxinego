import test from 'node:test';
import assert from 'node:assert/strict';
import { cartAmounts, couponDiscount, priceCart, productPricing } from '../src/lib/productPricing';
import type { Product } from '../src/types';
import type { CartItem } from '../src/components/publicStore/types';

const attributes = { offer_price: 15, previous_price: 30, offer_active: true };
const product: Product = {
  id: 'abc', price: 25, name: 'Prueba', tenant_id: 'demo', category_id: null, description: null,
  is_available: true, image_url: null, status: 'activo', created_at: '', updated_at: '', attributes,
};

test('El precio anterior y la oferta guardada no activan un descuento', () => {
  for (const offer_active of [undefined, false, 'true', 1, null]) {
    const result = productPricing({ price: 25, attributes: { ...attributes, offer_active } });
    assert.equal(result.price, 25);
    assert.equal(result.hasOffer, false);
    assert.equal(result.discountPercent, 0);
    assert.equal(result.previousPrice, null);
  }
});

test('Una oferta válida necesita activación, importe positivo y rebaja efectiva', () => {
  assert.deepEqual(productPricing(product), {
    price: 15, hasOffer: true, previousPrice: 30, discountPercent: 50, savingsAmount: 15,
  });
  const regular = productPricing({ price: 25, attributes: { ...attributes, previous_price: null } });
  assert.equal(regular.previousPrice, 25);
  assert.equal(regular.discountPercent, 40);
  for (const offer_price of [0, -1, 25, 45, NaN, Infinity, null, '15', 0.001]) {
    const price = productPricing({ price: 25, attributes: { ...attributes, offer_price } });
    assert.equal(price.price, 25);
    assert.equal(price.hasOffer, false);
  }
});

test('La canasta se actualiza al activar y retirar la oferta, sin alterar lo guardado', () => {
  const cart: CartItem[] = [{
    id: 'item', productId: 'abc', name: 'Prueba', quantity: 2, price: 27, basePrice: 25,
    storeType: 'restaurante', imageUrl: null, selectedModifiers: [{ name: 'Extra', price: 2 }],
  }];
  const before = JSON.stringify(cart);
  const active = priceCart(cart, [product]);
  assert.equal(active[0].price, 17);
  assert.deepEqual(cartAmounts(active), { subtotal: 34, eligible: 0 });
  const removed = priceCart(active, [{ ...product, attributes: { ...attributes, offer_active: false } }]);
  assert.equal(removed[0].basePrice, 25);
  assert.deepEqual(cartAmounts(removed), { subtotal: 54, eligible: 54 });
  assert.equal(JSON.stringify(cart), before);
  assert.equal(active[0].price, 17);
  const refreshed = priceCart(cart, [{ ...product, attributes: {
    ...attributes, modifiers: [{ name: 'Extra', price: 3.75 }],
  } }]);
  assert.equal(refreshed[0].price, 18.75);
  assert.equal(refreshed[0].selectedModifiers?.[0].price, 3.75);
  assert.equal(JSON.stringify(cart), before);
});

test('Los cupones porcentuales y fijos solo descuentan líneas sin oferta', () => {
  const { subtotal, eligible } = cartAmounts([
    { price: 15, quantity: 2, hasOffer: true }, { price: 5.55, quantity: 3 },
  ]);
  assert.equal(subtotal, 46.65);
  assert.equal(eligible, 16.65);
  assert.equal(couponDiscount(eligible, 'percentage', 10), 1.67);
  assert.equal(couponDiscount(eligible, 'fixed', 25), 16.65);
  assert.equal(couponDiscount(eligible, 'fixed', 5), 5);
  assert.equal(couponDiscount(0, 'fixed', 5), 0);
});
