import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appointmentWhatsApp,healthConfirmationWhatsApp } from '../src/lib/appointmentWhatsApp';
const saved = {
  id: '4f000000-0000-4000-8000-123456789abc',
  date: '2030-01-05',
  time: '10:30',
  professionalName: 'Profesional ficticio',
  status: 'pendiente',
  serviceName: 'DATO CLINICO FICTICIO',
  notes: 'NOTA PRIVADA FICTICIA',
  customerName: 'CLIENTE FICTICIO',
  customerPhone: 'TELEFONO PRIVADO',
  customerEmail: 'EMAIL PRIVADO',
};
test('WhatsApp uses the store public contact and includes only coordination data', () => {
  const link = new URL(appointmentWhatsApp('+591 70012345', saved)!);
  assert.equal(link.origin, 'https://wa.me');
  assert.equal(link.pathname, '/59170012345');
  const message = link.searchParams.get('text')!;
  assert.match(message, /ya registré una solicitud/);
  assert.match(message, /10:30/);
  assert.match(message, /56789ABC/);
  assert(!message.includes('PRIVAD') && !message.includes('CLINICO') && !message.includes('CLIENTE FICTICIO'));
});
test('no link for missing or malformed numbers or non-pending appointment', () => {
  assert.equal(appointmentWhatsApp('', saved), null);
  assert.equal(appointmentWhatsApp('https://example.org', saved), null);
  assert.equal(appointmentWhatsApp('70012345', {...saved,status:'rejected'}), null);
});

test('Salud WhatsApp en ambas direcciones omite especialidad, profesional, paciente y notas',()=>{
 const requestText=new URL(appointmentWhatsApp('+591 70012345',saved,true)!).searchParams.get('text')!;
 assert.match(requestText,/56789ABC/);assert.doesNotMatch(requestText,/Profesional ficticio|CLINICO|PRIVAD|CLIENTE/);
 const confirmText=new URL(healthConfirmationWhatsApp('+591 70012345',{...saved,status:'confirmed'})!).searchParams.get('text')!;
 assert.match(confirmText,/confirmada.*10:30/);assert.doesNotMatch(confirmText,/Profesional ficticio|CLINICO|PRIVAD|CLIENTE/);
 assert.equal(healthConfirmationWhatsApp('+591 70012345',saved),null);
});
