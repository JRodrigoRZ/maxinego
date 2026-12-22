import type { AppointmentRequest } from '../types';

export type AppointmentFilter = 'pending' | 'confirmed' | 'rejected' | 'all';
export type AgendaView = 'requests' | 'daily' | 'staff' | 'blocks';

export function appointmentGroup(status: AppointmentRequest['status']): Exclude<AppointmentFilter,'all'> {
  if (status === 'confirmed' || status === 'confirmada') return 'confirmed';
  if (status === 'rejected' || status === 'rechazada') return 'rejected';
  return 'pending';
}

export function agendaRequestCounts(appointments: readonly AppointmentRequest[], day: string) {
  return appointments.reduce((counts, appointment) => {
    const status=appointmentGroup(appointment.status);
    counts[status]++;
    if (status === 'confirmed' && appointment.date === day) counts.today++;
    return counts;
  }, {pending:0,confirmed:0,rejected:0,today:0});
}

// Presentation only: never modify or drop a record in the agenda data source.
export function filterAgendaRequests(appointments: readonly AppointmentRequest[], filter: AppointmentFilter) {
  const chronological=(a:AppointmentRequest,b:AppointmentRequest)=>
    a.date.localeCompare(b.date) || a.time.localeCompare(b.time) || a.id.localeCompare(b.id);
  return appointments.filter(a=>filter==='all' || appointmentGroup(a.status)===filter)
    .sort((a,b)=>{
      const pa=appointmentGroup(a.status)==='pending', pb=appointmentGroup(b.status)==='pending';
      if(pa!==pb) return pa?-1:1;
      return pa ? chronological(a,b) : chronological(b,a);
    });
}
