import { whatsappNumber } from './orderContact';
import { bookingDateLabel } from './bookingTime';

// Only the persisted schedule and a short reference are needed to coordinate.
// Never include consultation details, notes, a customer's phone or email.
export function appointmentWhatsApp(contact: string, appointment: {
  id: string;
  date: string;
  time: string;
  professionalName: string;
  status: string;
}): string | null {
  const number = whatsappNumber(contact);
  if (!number || !appointment.id || !['pending', 'pendiente'].includes(appointment.status)) return null;
  const reference = appointment.id.slice(-8).toUpperCase();
  const text = [
    'Hola, ya registré una solicitud de cita en MaxiNego.',
    'Profesional: ' + appointment.professionalName,
    'Fecha solicitada: ' + bookingDateLabel(appointment.date) + ' a las ' + appointment.time + ' (hora de Bolivia).',
    'Referencia: ' + reference,
    '¿Podrían confirmarme la recepción y disponibilidad? Gracias.',
  ].join('\n');
  return 'https://wa.me/' + number + '?text=' + encodeURIComponent(text);
}
