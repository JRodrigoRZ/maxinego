import type { Product } from '../types';
import type { CartItem } from '../components/publicStore/types';

const cents = (amount: number) => Math.round(amount * 100);

// El importe guardado por sí solo nunca activa una oferta. El anterior
// sirve únicamente de referencia visual cuando la oferta está activa.
export function productPricing(product: { price: number; attributes?: Record<string, unknown> }) {
  const regular = cents(product.price);
  const raw = product.attributes?.offer_price;
  const offer = typeof raw === 'number' && Number.isFinite(raw) ? cents(raw) : 0;
  const hasOffer = product.attributes?.offer_active === true && offer > 0 && offer < regular;
  const price = hasOffer ? offer : regular;
  const previous = product.attributes?.previous_price;
  const reference = typeof previous === 'number' && Number.isFinite(previous) && cents(previous) > price
    ? cents(previous) : regular;
  return {
    price: price / 100,
    hasOffer,
    previousPrice: hasOffer ? reference / 100 : null,
    discountPercent: hasOffer ? Math.round((reference - price) * 100 / reference) : 0,
    savingsAmount: hasOffer ? (reference - price) / 100 : 0,
  };
}

export function extraName(name: unknown) {
  return typeof name === 'string' ? name.trim().replace(/\s+/g, ' ').slice(0, 100).trim() : '';
}

// Nunca elegir un precio entre dos opciones que el comprador no puede distinguir.
export function extrasError(options: unknown): string | null {
  if (options == null) return null;
  if (!Array.isArray(options) || options.length > 30) return 'Configura hasta 30 extras por producto.';
  const seen = new Set<string>();
  for (const option of options) {
    const name = extraName(option?.name);
    if (!name) return 'Cada extra debe tener un nombre.';
    const key = name.normalize('NFC').toLocaleLowerCase('es');
    if (seen.has(key)) return 'El extra «' + name + '» está repetido. Cambia uno de los nombres antes de guardar.';
    seen.add(key);
    if (!Number.isFinite(option.price) || option.price < 0) return 'Revisa el precio de «' + name + '».';
  }
  return null;
}

export function unitWithExtras(price: number, extras: { price: number }[] = []) {
  return (cents(price) + extras.reduce((sum, extra) => sum + cents(extra.price), 0)) / 100;
}

export function priceCart(items: CartItem[], products: Product[]): CartItem[] {
  const byId = new Map(products.map(product => [product.id, product]));
  return items.map(item => {
    const product = byId.get(item.productId);
    if (!product) return item;
    const { price: basePrice, hasOffer } = productPricing(product);
    const options = Array.isArray(product.attributes?.modifiers) ? product.attributes.modifiers : [];
    if (item.selectedModifiers?.length && extrasError(options)) return item;
    const selectedModifiers = item.selectedModifiers?.map(selected => {
      const current = options.find(option => option?.name === selected.name);
      return Number.isFinite(current?.price) && current.price >= 0
        ? { ...selected, price: cents(current.price) / 100 } : selected;
    });
    return { ...item, basePrice, hasOffer, selectedModifiers, price: unitWithExtras(basePrice, selectedModifiers) };
  });
}

export function cartAmounts(items: { price: number; quantity: number; hasOffer?: boolean }[]) {
  let subtotal = 0;
  let eligible = 0;
  for (const item of items) {
    const line = cents(item.price) * item.quantity;
    subtotal += line;
    if (!item.hasOffer) eligible += line;
  }
  return { subtotal: subtotal / 100, eligible: eligible / 100 };
}

export function discountError(type: string, value: number) {
  if (type !== 'percentage' && type !== 'fixed') return 'Selecciona el tipo de descuento.';
  if (!Number.isFinite(value) || value < 0.01 || value > 99999999.99 ||
      (type === 'percentage' && value > 100)) {
    return type === 'percentage'
      ? 'El porcentaje debe ser mayor que 0 y como máximo 100 %.'
      : 'El descuento fijo debe ser un monto positivo en bolivianos dentro del límite admitido.';
  }
  return null;
}

// El mínimo corresponde al pedido. La rebaja solo alcanza líneas sin oferta.
export function couponDiscount(eligible: number, type: string, value: number) {
  if (discountError(type, value) || eligible <= 0) return 0;
  const limit = cents(eligible);
  const discount = type === 'percentage' ? Math.round(limit * cents(value) / 10000)
    : type === 'fixed' ? cents(value) : 0;
  return Math.min(limit, discount) / 100;
}
