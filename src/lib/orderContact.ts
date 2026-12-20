// El enlace solo admite un contacto público proporcionado por la tienda.
// Un número configurado se conserva aunque coincida con un antiguo ejemplo.
export function whatsappNumber(value: unknown): string {
  if (typeof value !== 'string') return '';
  const text = value.trim();
  if (!/^\+?[\d ().-]+$/.test(text)) return '';
  const digits = text.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15 || /^0+$/.test(digits)) return '';
  if (text.startsWith('+') || digits.startsWith('591')) return digits;
  return digits.length <= 8 ? '591' + digits : digits;
}

// La respuesta del alta ya validó el comercio y tomó el destino de su perfil.
// Si llega una respuesta anterior sin estos campos, solo se ofrece copiar.
export function receiptContact(receipt: { storePhone?: unknown; storeWhatsapp?: unknown }) {
  const storePhone = typeof receipt.storePhone === 'string' ? receipt.storePhone.trim() : '';
  const whatsapp = typeof receipt.storeWhatsapp === 'string' ? receipt.storeWhatsapp.trim() : '';
  return { storePhone, storeWhatsapp: whatsapp || storePhone };
}
