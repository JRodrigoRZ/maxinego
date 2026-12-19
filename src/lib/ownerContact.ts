// El teléfono del alta es un dato de contacto. No acredita identidad ni permisos.
export function isExamplePhone(value: unknown) {
  return typeof value === 'string' && /^(?:591)?70000000$/.test(value.replace(/\D/g, ''));
}

export function registrationPhone(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  const digits = text.replace(/\D/g, '');
  if (!/^\+?[0-9() .-]{7,40}$/.test(text) || digits.length < 7 || digits.length > 15 ||
      /^(?:591)?0+$/.test(digits) || isExamplePhone(text)) return null;
  return text;
}

export type OwnerContact = { tenantId: string; userId: string; phone: string | null };

export function indexContacts(rows: unknown) {
  if (!Array.isArray(rows)) throw new Error('Contactos no disponibles.');
  const phones = new Map<string, string | null>();
  for (const row of rows) {
    if (!row?.tenantId || !row.userId || (row.phone !== null && !registrationPhone(row.phone))) {
      throw new Error('Contacto incompleto.');
    }
    const key = row.tenantId + '/' + row.userId;
    if (phones.has(key)) throw new Error('Contacto repetido.');
    phones.set(key, row.phone);
  }
  return phones;
}

export function ownerPhoneLabel(phones: ReturnType<typeof indexContacts> | null, tenantId: string,
  userId: string | null | undefined, loading: boolean, synced: boolean) {
  if (loading) return 'Consultando teléfono…';
  if (!synced || !phones || userId === undefined) return 'Teléfono no disponible';
  if (!userId) return 'Sin teléfono registrado';
  const phone = phones.get(tenantId + '/' + userId);
  if (phone === undefined) return 'Teléfono no disponible';
  return phone || 'Sin teléfono registrado';
}
