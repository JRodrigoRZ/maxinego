import type { StoreShippingSettings } from '../types';

type Promotion = { code: string; discountType: string; discountValue: number; minPurchase: number };
type Line = {
  productId: string;
  productName: string;
  quantity: number;
  basePrice: number;
  unitPrice: number;
  expectedOfferPrice: number | null;
  selectedModifiers: { name: string; price: number }[];
};

export type OrderQuote = {
  items: Line[];
  subtotal: number;
  discountAmount: number;
  shippingCost: number;
  total: number;
  promoTerms: Promotion | null;
  deliveryTerms: ReturnType<typeof deliveryTerms>;
};

export function deliveryTerms(method: string, shipping: StoreShippingSettings) {
  if (method !== 'delivery') return null;
  return {
    fixedCost: shipping.shippingType === 'fixed' ? shipping.fixedCost : 0,
    freeFrom: shipping.shippingType === 'fixed' ? shipping.minOrderAmount : 0,
    minimum: shipping.minDeliveryAmount ?? 0,
    maximum: shipping.maxOrderAmount,
  };
}

export function promoTerms(promo?: Promotion | null): Promotion | null {
  if (!promo) return null;
  return { code: promo.code.trim().toUpperCase(), discountType: promo.discountType,
    discountValue: promo.discountValue, minPurchase: promo.minPurchase || 0 };
}

function money(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 &&
    Number.isSafeInteger(Math.round(value * 100)) && Number(value.toFixed(2)) === value;
}

// Solo se comparan valores. Ni un indicador de aceptación ni una cotización
// previa pueden sustituir los precios y las condiciones vigentes del servidor.
export function matchesQuote(input: any, current: OrderQuote) {
  if (!input || !Array.isArray(input.items) || input.items.length !== current.items.length ||
      input.total !== current.total || input.shippingCost !== current.shippingCost) return false;
  // Las versiones anteriores enviaban el total, envío y precios unitarios.
  // El nuevo formulario envía también el desglose y las condiciones completas.
  const detailed = input.subtotal !== undefined || input.discountAmount !== undefined ||
    input.promoTerms !== undefined || input.deliveryTerms !== undefined;
  if (detailed) {
    if (input.subtotal !== current.subtotal || input.discountAmount !== current.discountAmount) return false;
    for (const key of ['promoTerms', 'deliveryTerms'] as const) {
      const expected = current[key];
      if (expected === null ? input[key] !== null :
          Object.entries(expected).some(([k, v]) => input[key]?.[k] !== v)) return false;
    }
  }
  return current.items.every((line, i) => {
    const item = input.items[i];
    if (!item || (item.productId ?? item.product_id) !== line.productId ||
        item.quantity !== line.quantity || item.unitPrice !== line.unitPrice) return false;
    if ((detailed || item.expectedOfferPrice !== undefined) && item.expectedOfferPrice !== line.expectedOfferPrice) return false;
    if ((detailed || item.basePrice !== undefined) && item.basePrice !== line.basePrice) return false;
    if ((detailed || item.productName !== undefined) && item.productName !== line.productName) return false;
    const extras = item.selectedModifiers ?? [];
    return Array.isArray(extras) && extras.length === line.selectedModifiers.length &&
      line.selectedModifiers.every((extra, j) => extras[j]?.name === extra.name &&
        ((!detailed && extras[j]?.price === undefined) || extras[j]?.price === extra.price));
  });
}

// El navegador solo ofrece confirmar una respuesta coherente del mismo pedido.
export function validRevision(next: any, before: OrderQuote): next is OrderQuote {
  if (!next || !Array.isArray(next.items) || next.items.length !== before.items.length ||
      ![next.subtotal, next.discountAmount, next.shippingCost, next.total].every(money) ||
      next.discountAmount > next.subtotal ||
      next.total !== Number((next.subtotal - next.discountAmount + next.shippingCost).toFixed(2))) return false;
  if (before.promoTerms ? next.promoTerms?.code !== before.promoTerms.code ||
      !['fixed', 'percentage'].includes(next.promoTerms.discountType) ||
      !money(next.promoTerms.discountValue) || !money(next.promoTerms.minPurchase)
    : next.promoTerms !== null || next.discountAmount !== 0) return false;
  if (before.deliveryTerms ? !next.deliveryTerms ||
      ![next.deliveryTerms.fixedCost, next.deliveryTerms.freeFrom, next.deliveryTerms.minimum, next.deliveryTerms.maximum].every(money)
    : next.deliveryTerms !== null || next.shippingCost !== 0) return false;
  let cents = 0;
  for (let i = 0; i < before.items.length; i++) {
    const line = next.items[i];
    const original = before.items[i];
    if (line?.productId !== original.productId || line.quantity !== original.quantity ||
        typeof line.productName !== 'string' || !line.productName.trim() ||
        !money(line.unitPrice) || !money(line.basePrice) ||
        (line.expectedOfferPrice !== null && line.expectedOfferPrice !== line.basePrice) ||
        !Array.isArray(line.selectedModifiers) || line.selectedModifiers.length !== original.selectedModifiers.length) return false;
    let unit = Math.round(line.basePrice * 100);
    for (const [j, extra] of original.selectedModifiers.entries()) {
      const quoted = line.selectedModifiers[j];
      if (quoted?.name !== extra.name || !money(quoted.price)) return false;
      unit += Math.round(quoted.price * 100);
    }
    if (unit !== Math.round(line.unitPrice * 100)) return false;
    cents += unit * line.quantity;
  }
  return cents === Math.round(next.subtotal * 100) && !matchesQuote(before, next);
}
