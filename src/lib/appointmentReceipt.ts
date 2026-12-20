// La RPC devuelve la fila de INSERT ... RETURNING *. Una copia de la solicitud
// no acredita el alta, aunque el transporte haya respondido con HTTP 201.
type AppointmentIdentity = {
  id: string;
  tenantId: string;
  professionalId?: string;
  serviceId?: string;
  date?: string;
  startTime?: string;
};

export const UNVERIFIED_APPOINTMENT =
  'No pudimos verificar el registro de tu solicitud. Consulta con el comercio antes de volver a enviarla.';

function sameId(value: unknown, expected?: string) {
  return typeof value === 'string' && !!expected && value === expected.trim().toLowerCase();
}

export function hasAppointmentReceipt(response: unknown, expected: AppointmentIdentity): boolean {
  if (!response || typeof response !== 'object') return false;
  const result = response as Record<string, unknown>;
  if (result.success !== true || result.warning || result.error) return false;
  if (!result.appointment || typeof result.appointment !== 'object') return false;
  const row = result.appointment as Record<string, unknown>;
  return (
    sameId(row.id, expected.id) &&
    sameId(row.tenant_id, expected.tenantId) &&
    sameId(row.service_id, expected.serviceId) &&
    sameId(row.professional_id, expected.professionalId) &&
    typeof row.date === 'string' && row.date === expected.date &&
    typeof row.start_time === 'string' && row.start_time === expected.startTime &&
    row.status === 'pending' &&
    typeof row.duration_minutes === 'number' && Number.isInteger(row.duration_minutes) && row.duration_minutes > 0 &&
    typeof row.created_at === 'string' && Number.isFinite(Date.parse(row.created_at))
  );
}

// Los formularios anteriores enviaban esta dirección cuando el cliente omitía el correo.
// El campo de la cita admite una cadena vacía y no se completa con el correo de la cuenta.
export function appointmentEmail(value: unknown): string {
  const email = typeof value === 'string' ? value.trim() : '';
  return email.toLowerCase() === 'cliente@maxinego.app' ? '' : email;
}
