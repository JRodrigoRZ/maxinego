export const SUSHIBILL_ID = 'b5acd910-fdbf-4b3e-aec6-7c8ffc65fb4f';

// Estas fichas conservan nombre, precio y descripción en el catálogo, pero
// son coberturas vendidas exclusivamente como modificador de una bandeja.
export function isSushiBillCoverage(tenantId:string|undefined,product:{attributes?:unknown}) {
  return tenantId===SUSHIBILL_ID&&!!product.attributes&&typeof product.attributes==='object'&&
    !Array.isArray(product.attributes)&&(product.attributes as Record<string,unknown>).sushiBillCoverage===true;
}
