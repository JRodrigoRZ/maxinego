import assert from 'node:assert/strict';
import test from 'node:test';
import { isValidCommercialContactPhone } from '../src/lib/commercialContactPhone';

test('Acepta números bolivianos móviles, fijos y VoIP con formatos habituales', () => {
  for (const n of ['71234567', '6 123-4567', '+591 71234567', '591 (3) 123 4567', '00591 51234567', '2.123.4567', '+591 41234567']) {
    assert.equal(isValidCommercialContactPhone(n), true, n);
  }
});

test('Rechaza teléfonos vacíos, texto, números incompletos y prefijos bolivianos inválidos', () => {
  for (const n of ['', 'abc', 'WhatsApp 71234567', '+591 12345678', '7123456', '+591 712345678', '+591 59171234567', '01234567', '00000000', '12-34', '++591 71234567', '71234567x123', '5612345678']) {
    assert.equal(isValidCommercialContactPhone(n), false, n);
  }
});

test('Acepta formato internacional explícito sin afirmar disponibilidad en WhatsApp', () => {
  for (const n of ['+1 (202) 555-0123', '0054 9 11 1234-5678']) {
    assert.equal(isValidCommercialContactPhone(n), true, n);
  }
  for (const n of ['12025550123', '+00 12345678', '+123456', '+1234567890123456']) {
    assert.equal(isValidCommercialContactPhone(n), false, n);
  }
});
