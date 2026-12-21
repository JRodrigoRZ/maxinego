/**
 * Validate the contact number's format. This does not verify the number
 * exists or is registered with WhatsApp.
 *
 * ATT: Bolivia uses country code 591 and eight national digits for
 * geographic, mobile and public VoIP lines (initial digits 2–7).
 * For other countries accept international E.164-shaped numbers only.
 */
export function isValidCommercialContactPhone(input: string): boolean {
  const value = input.trim().replace(/[\s().-]/g, '');
  if (!/^(?:\+|00)?\d+$/.test(value)) return false;

  const boliviaNumber = /^[2-7]\d{7}$/;
  if (/^\d{8}$/.test(value)) return boliviaNumber.test(value);
  if (/^591\d{8}$/.test(value)) return boliviaNumber.test(value.slice(3));
  if (!value.startsWith('+') && !value.startsWith('00')) return false;

  const international = value.startsWith('+') ? value.slice(1) : value.slice(2);
  if (international.startsWith('591')) return boliviaNumber.test(international.slice(3));
  return /^[1-9]\d{6,14}$/.test(international);
}
