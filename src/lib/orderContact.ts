// El enlace solo admite un contacto público proporcionado por la tienda.
// Un número configurado se conserva aunque coincida con un antiguo ejemplo.
export function whatsappNumber(value: unknown): string {
  if (typeof value !== 'string') return '';
  const text = value.trim();
  if (!/^\+?[\d ().-]+$/.test(text)) return '';
  const international = text.startsWith('+') || text.startsWith('00');
  const digits = text.replace(/^00/, '').replace(/\D/g, '');
  if (!/^[1-9]\d{6,14}$/.test(digits)) return '';
  // Solo a un número local de ocho dígitos se le agrega el prefijo boliviano.
  if (!international && digits.length === 8) return '591' + digits;
  if (digits.startsWith('591')) return digits.length === 11 ? digits : '';
  if (!international && digits.length < 9) return '';
  if (digits.startsWith('1') && digits.length !== 11) return '';
  return digits;
}

// La respuesta del alta ya validó el comercio y tomó el destino de su perfil.
// Si llega una respuesta anterior sin estos campos, solo se ofrece copiar.
export function receiptContact(receipt: { storePhone?: unknown; storeWhatsapp?: unknown }) {
  const storePhone = typeof receipt.storePhone === 'string' ? receipt.storePhone.trim() : '';
  const whatsapp = typeof receipt.storeWhatsapp === 'string' ? receipt.storeWhatsapp.trim() : '';
  return { storePhone, storeWhatsapp: whatsapp || storePhone };
}
