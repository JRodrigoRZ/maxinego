import type { Product, ProfessionalItem } from '../types';
import { validBookingTime } from './bookingTime';

export type AssignmentChange = { id: string; updated_at: string; assigned: boolean };

export function fitsService(person: ProfessionalItem, service: Partial<Product>) {
  const raw = Number(service.attributes?.duration_minutes);
  const duration = Number.isFinite(raw) && raw > 0 ? raw : 60;
  const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  return person.isActive && person.schedule?.some(day =>
    day.isOpen && validBookingTime(day.startTime) && validBookingTime(day.endTime) &&
    minutes(day.endTime) - minutes(day.startTime) >= duration
  );
}

// El nombre y el ID históricos de la ficha no habilitan reservas.
export function staffForService(service: Partial<Product>, people: ProfessionalItem[]) {
  const id = service.id;
  if (!id || !service.tenant_id || service.attributes?.is_service === false) return [];
  return people.filter(person => person.tenant_id === service.tenant_id &&
    person.serviceIds.includes(id) && fitsService(person, service));
}

// Solo enviar las casillas modificadas. Nunca sobrescribir los demás servicios de la agenda.
export function assignmentChanges(
  service: Partial<Product>, people: ProfessionalItem[], choices: Record<string, boolean>
): AssignmentChange[] {
  if (service.attributes?.is_service === false) return [];
  return people.flatMap(person => {
    const assigned = choices[person.id];
    if (person.tenant_id !== service.tenant_id || assigned === undefined ||
        assigned === person.serviceIds.includes(service.id ?? '')) return [];
    if (!person.updated_at || (assigned && !person.isActive)) {
      throw new Error('Actualiza la agenda antes de asignar profesionales.');
    }
    return [{ id: person.id, updated_at: person.updated_at, assigned }];
  });
}
