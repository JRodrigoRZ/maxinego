// El comercio ya permite buscar por número o por ID. Si falta el número,
// mostrar la terminación del ID sin guardarla como número de pedido.
export function orderReference(id: string, orderNumber?: string | null): string {
  const number = orderNumber?.trim();
  if (number) return number.startsWith('#') ? number : '#' + number;
  return '#' + id.trim().slice(-4).toUpperCase();
}
