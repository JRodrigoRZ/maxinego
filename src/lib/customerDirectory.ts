// Clientes: proyección de solo lectura de las operaciones persistidas.
// No crea identidades, no cambia customer_id y nunca acredita recompensas.
import { bookingClock, validBookingDate, validBookingTime } from './bookingTime';
import { whatsappNumber } from './orderContact';
import type { AuthenticatedUser } from '../types';

export type CustomerOperation = {
  id: string; tenant_id: string; customer_id: string | null;
  customer_name: string | null; customer_phone: string | null; customer_email: string | null;
  created_at: string; status: string;
} & ({ kind: 'order'; total: number; reference: string | null } |
  { kind: 'appointment'; date: string; start_time: string });

export type CustomerEntry = {
  key: string; name: string; phone: string; email: string; identity: 'account' | 'declared' | 'unmatched' | 'manual';
  profile?: import('./customerProfiles').CustomerProfile;
  operations: CustomerOperation[]; firstDay: string; lastDay: string; completedOrders: number;
  orderAmount: number; confirmedAppointments: number; repeated: boolean; inactive: boolean;
  activity: CustomerActivity;
};
export type CustomerActivity = {
  // Ventana civil de 90 días incluyendo hoy. Pedidos por fecha de solicitud;
  // citas por fecha y hora programadas, nunca como asistencia o pago.
  recentCompletedOrders: number;
  recentPastConfirmedAppointments: number;
  upcomingConfirmedAppointments: number;
  nextAppointment: { date: string; time: string } | null;
  daysSinceLastRequest: number | null;
};
export const emptyCustomerActivity = ():CustomerActivity => ({
  recentCompletedOrders:0, recentPastConfirmedAppointments:0,
  upcomingConfirmedAppointments:0, nextAppointment:null, daysSinceLastRequest:null,
});
const civilDayNumber = (day:string) => Date.parse(day+'T00:00:00Z')/86400000;
export function summarizeCustomerActivity(operations:readonly CustomerOperation[],now=Date.now()):CustomerActivity {
  const clock=bookingClock(now), today=civilDayNumber(clock.today);
  const result=emptyCustomerActivity();
  for(const row of operations) {
    const created=Date.parse(row.created_at);
    if(created>now) continue; // Una solicitud futura no constituye actividad observada.
    const requestDay=civilDayNumber(bookingClock(created).today);
    const age=today-requestDay;
    if(result.daysSinceLastRequest===null||age<result.daysSinceLastRequest)result.daysSinceLastRequest=age;
    if(row.kind==='order'&&row.status==='completado'&&age>=0&&age<90)result.recentCompletedOrders++;
    if(row.kind==='appointment'&&row.status==='confirmed'){
      const slot={date:row.date,time:row.start_time.slice(0,5)};
      const slotAge=today-civilDayNumber(slot.date);
      if(slot.date>clock.today||(slot.date===clock.today&&slot.time>=clock.time)){
        result.upcomingConfirmedAppointments++;
        if(!result.nextAppointment||slot.date+'T'+slot.time<result.nextAppointment.date+'T'+result.nextAppointment.time)result.nextAppointment=slot;
      }else if(slotAge>=0&&slotAge<90)result.recentPastConfirmedAppointments++;
    }
  }
  return result;
}
export function activityIsRepeated(a:CustomerActivity) {
  return a.recentCompletedOrders>=2||a.recentPastConfirmedAppointments>=2;
}
export function activityIsInactive(a:CustomerActivity) {
  return a.daysSinceLastRequest!==null&&a.daysSinceLastRequest>=30&&a.upcomingConfirmedAppointments===0;
}
const orderStatuses = new Set(['pendiente','recibido','pagado','en_preparacion','despachado','completado','cancelado']);
const appointmentStatuses = new Set(['pending','confirmed','rejected']);
const uuid = (x: unknown): x is string => typeof x === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
const clean = (s: unknown) => typeof s === 'string' ? s.trim().replace(/\s+/g, ' ') : '';
const identityName = (s: unknown) => clean(s).normalize('NFC').toLocaleLowerCase('es');
const normalizedEmail = (s: unknown) => clean(s).toLowerCase();
// El piloto autorizado se identifica por su UUID, no por un slug editable.
export const CUSTOMER_DIRECTORY_PILOT_ID = '87ca8cfb-2597-4cd3-9bd2-b75530c2ca12';
export const isCustomerDirectoryPilot = (tenantId:string) => tenantId === CUSTOMER_DIRECTORY_PILOT_ID;
export function canViewCustomerDirectory(user: AuthenticatedUser | null, tenantId: string, enabled = isCustomerDirectoryPilot(tenantId)) {
  return enabled === true && !!user && (user.profile === 'superadmin' ||
    (user.profile === 'store_admin' && user.tenantId === tenantId && user.storeRole === 'admin'));
}
export function membershipAllowsDirectory(rows: readonly {user_id:string;tenant_id:string;role:string;is_active:boolean}[], userId:string, tenantId:string) {
  return rows.some(r => r.user_id === userId && r.is_active === true &&
    (r.role === 'superadmin' || (r.role === 'admin' && r.tenant_id === tenantId)));
}
export function declaredContactKey(phone: string, name: string, email: string) {
  return 'declared:' + JSON.stringify([whatsappNumber(phone),identityName(name),normalizedEmail(email)]);
}
function keyFor(row: CustomerOperation) {
  if (uuid(row.customer_id)) return ['account', row.customer_id] as const;
  const phone = whatsappNumber(row.customer_phone);
  const name = identityName(row.customer_name);
  // Conservador: nombre + teléfono + correo declarado exacto (o ambos sin correo).
  // No fusionar con cuentas, ni consolidar personas por un teléfono compartido.
  if (phone && name.length >= 2) return ['declared', JSON.stringify([phone,name,normalizedEmail(row.customer_email)])] as const;
  return ['unmatched', row.kind + ':' + row.id] as const;
}
export function buildCustomerDirectory(tenantId: string, rows: readonly CustomerOperation[], now = Date.now()): CustomerEntry[] {
  if (!uuid(tenantId)) throw new Error('Comercio no válido.');
  const groups = new Map<string,CustomerEntry>();
  const seen = new Set<string>();
  for (const row of rows) {
    if (row.tenant_id !== tenantId || !uuid(row.id) || !Number.isFinite(Date.parse(row.created_at)) ||
        (row.customer_id !== null && !uuid(row.customer_id)) ||
        (row.kind === 'order' ? !orderStatuses.has(row.status) || !Number.isFinite(row.total) || row.total < 0 :
         row.kind !== 'appointment' || !appointmentStatuses.has(row.status) || !validBookingDate(row.date) || !/^\d{2}:\d{2}(?::[0-5]\d)?$/.test(row.start_time) || !validBookingTime(row.start_time.slice(0,5)))) {
      throw new Error('No se pudo verificar el historial del comercio.');
    }
    const operationKey = row.kind + ':' + row.id;
    if (seen.has(operationKey)) throw new Error('Historial duplicado.');
    seen.add(operationKey);
    const [identity,value] = keyFor(row);
    const key = identity + ':' + value;
    let c = groups.get(key);
    if (!c) {
      c = {key,name:'',phone:'',email:'',identity,operations:[],firstDay:'',lastDay:'',
        completedOrders:0,orderAmount:0,confirmedAppointments:0,repeated:false,inactive:false,activity:emptyCustomerActivity()};
      groups.set(key,c);
    }
    c.operations.push(row);
  }
  for (const c of groups.values()) {
    c.operations.sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at) || a.id.localeCompare(b.id));
    const latest = c.operations[0], earliest = c.operations[c.operations.length-1];
    // Mostrar el contacto como fue registrado en la operación más reciente.
    // No completar campos desde otras identidades ni usar el correo como autorización.
    c.name = clean(latest.customer_name) || 'Cliente sin nombre';
    c.phone = clean(latest.customer_phone); c.email = clean(latest.customer_email);
    c.firstDay = bookingClock(Date.parse(earliest.created_at)).today;
    c.lastDay = bookingClock(Date.parse(latest.created_at)).today;
    let cents=0;
    for (const row of c.operations) {
      if (row.kind === 'order' && row.status === 'completado') { c.completedOrders++; cents+=Math.round(row.total*100); }
      if (row.kind === 'appointment' && row.status === 'confirmed') c.confirmedAppointments++;
    }
    c.orderAmount=cents/100;
    c.activity=summarizeCustomerActivity(c.operations,now);
    c.repeated=activityIsRepeated(c.activity);
    c.inactive=activityIsInactive(c.activity);
  }
  return [...groups.values()].sort((a,b) => Date.parse(b.operations[0].created_at)-Date.parse(a.operations[0].created_at) || a.key.localeCompare(b.key));
}

export type CustomerFilter = 'all'|'new'|'repeated'|'inactive'|'upcoming'|'no_operations';
const searchKey = (s:string) => s.normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('es');
export function matchesCustomer(c: CustomerEntry, filter:CustomerFilter, search:string, now=Date.now()) {
  if (filter==='new' && !c.firstDay.startsWith(bookingClock(now).today.slice(0,7))) return false;
  if (filter==='repeated' && !c.repeated) return false;
  if (filter==='inactive' && !c.inactive) return false;
  if (filter==='upcoming' && !c.activity.upcomingConfirmedAppointments) return false;
  if (filter==='no_operations' && c.operations.length!==0) return false;
  const q=searchKey(search.trim());
  return !q || searchKey(c.name+' '+c.phone).includes(q) ||
    (/^\+?[\d ().-]+$/.test(q) && q.replace(/\D/g,'').length>0 && c.phone.replace(/\D/g,'').includes(q.replace(/\D/g,'')));
}
