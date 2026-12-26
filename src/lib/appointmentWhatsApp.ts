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
}, health=false): string | null {
  const number = whatsappNumber(contact);
  if (!number || !appointment.id || !['pending', 'pendiente'].includes(appointment.status)) return null;
  const reference = appointment.id.slice(-8).toUpperCase();
  const text = [
    'Hola, ya registré una solicitud de cita en MaxiNego.',
    ...(health?[]:['Profesional: ' + appointment.professionalName]),
    'Fecha solicitada: ' + bookingDateLabel(appointment.date) + ' a las ' + appointment.time + ' (hora de Bolivia).',
    'Referencia: ' + reference,
    '¿Podrían confirmarme la recepción y disponibilidad? Gracias.',
  ].join('\n');
  return 'https://wa.me/' + number + '?text=' + encodeURIComponent(text);
}

// Confirmation deliberately omits patient name, professional and requested consultation.
export function healthConfirmationWhatsApp(phone:string,appointment:{id:string;date:string;time:string;status:string}):string|null{
 const number=whatsappNumber(phone);
 if(!number||!appointment.id||!['confirmed','confirmada'].includes(appointment.status))return null;
 const text='Tu cita ha sido confirmada para '+bookingDateLabel(appointment.date)+' a las '+appointment.time+' (hora de Bolivia). Referencia: '+appointment.id.slice(-8).toUpperCase()+'.';
 return 'https://wa.me/'+number+'?text='+encodeURIComponent(text);
}
