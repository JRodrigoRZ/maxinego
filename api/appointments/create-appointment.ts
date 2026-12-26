import { verifyBuyer } from '../../src/server/buyerSession.js';
import { createClient } from '@supabase/supabase-js';
import { appointmentEmail, hasAppointmentReceipt, UNVERIFIED_APPOINTMENT } from '../../src/lib/appointmentReceipt.js';
import { isFutureSlot, validBookingDate, validBookingTime } from '../../src/lib/bookingTime.js';

const supabaseUrl =
  process.env.VITE_SUPABASE_URL ||
  process.env.SUPABASE_URL ||
  'https://wuerdwkcpurbtcwyqjep.supabase.co';
const supabaseServiceRoleKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;

const SERVICE_UNAVAILABLE = 'Este servicio ya no está disponible para reservas. Actualiza el catálogo y elige otro servicio.';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isValidUUID(str: unknown): boolean {
  return typeof str === 'string' && UUID_REGEX.test(str.trim());
}

function timeToMinutes(timeStr: string): number {
  if (!timeStr || typeof timeStr !== 'string') return 0;
  const [h, m] = timeStr.split(':').map(Number);
  return (isNaN(h) ? 0 : h) * 60 + (isNaN(m) ? 0 : m);
}

function minutesToTime(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization'
  );

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({
      success: false,
      error: 'Método no permitido. Solo se admite POST.',
    });
  }

  if (!supabaseServiceRoleKey) {
    console.error('[CentralBo Appointments API] Error crítico: SUPABASE_SERVICE_ROLE_KEY no está configurada.');
    return res.status(500).json({
      success: false,
      error: 'Error de configuración del servidor. No se pueden procesar citas en este momento.',
    });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      return res.status(400).json({
        success: false,
        error: 'Cuerpo de solicitud inválido. Se requiere formato JSON válido.',
      });
    }
  }
  body = body || {};

  const {
    id: inputId,
    tenantId,
    serviceId,
    professionalId,
    customerName,
    customerPhone,
    customerEmail,
    date,
    startTime,
    time,
    notes,
  } = body;

  const rawTime = startTime || time;
  const actualStartTime = typeof rawTime === 'string' && /^\d:\d{2}$/.test(rawTime) ? '0' + rawTime : rawTime;

  // 1. Validar formato de identificadores
  if (!tenantId || !isValidUUID(tenantId)) {
    return res.status(400).json({
      success: false,
      error: 'Identificador de comercio (tenantId) no válido.',
    });
  }

  if (!serviceId || !isValidUUID(serviceId)) {
    return res.status(400).json({
      success: false,
      error: 'Identificador de servicio (serviceId) no válido.',
    });
  }

  if (!professionalId || !isValidUUID(professionalId)) {
    return res.status(400).json({
      success: false,
      error: 'Identificador de profesional no válido.',
    });
  }

  if (!validBookingDate(date)) {
    return res.status(400).json({
      success: false,
      error: 'Fecha no válida. Debe tener formato YYYY-MM-DD.',
    });
  }

  if (!validBookingTime(actualStartTime)) {
    return res.status(400).json({
      success: false,
      error: 'Hora de inicio no válida. Debe tener formato HH:mm.',
    });
  }
  if (!isFutureSlot(date, actualStartTime)) {
    return res.status(400).json({ success: false, error: 'Elige un horario futuro según la hora de Bolivia.' });
  }

  const trimmedCustName = typeof customerName === 'string' ? customerName.trim() : '';
  if (!trimmedCustName || trimmedCustName.length < 2) {
    return res.status(400).json({
      success: false,
      error: 'El nombre del cliente es obligatorio (mínimo 2 caracteres).',
    });
  }

  const trimmedCustPhone = typeof customerPhone === 'string' ? customerPhone.trim() : '';
  const digitsOnly = trimmedCustPhone.replace(/\D/g, '');
  if (!trimmedCustPhone || digitsOnly.length < 7) {
    return res.status(400).json({
      success: false,
      error: 'El teléfono del cliente es obligatorio y debe contener al menos 7 dígitos válidos.',
    });
  }

  const supabase = createClient(supabaseUrl, supabaseServiceRoleKey);

  try {
    const buyer = await verifyBuyer(supabase, req.headers?.authorization, body.requiresAccount === true);
    if (!buyer.ok) return res.status(401).json({ success: false, error: buyer.error });

    // 2. Validar que la tienda exista en public.stores y esté activa o en prueba
    const { data: storeData, error: storeErr } = await supabase
      .from('stores')
      .select('id, name, status, store_type')
      .eq('id', tenantId)
      .maybeSingle();

    if (storeErr || !storeData) {
      return res.status(404).json({
        success: false,
        error: 'El comercio especificado no existe.',
      });
    }

    if (!['activo', 'prueba'].includes(storeData.status)) {
      return res.status(403).json({
        success: false,
        error: 'El comercio no se encuentra habilitado para recibir citas.',
      });
    }

    const health=storeData.store_type==='salud';
    if (health && (storeData.status!=='activo' || buyer.id || body.healthConsentVersion!=='SALUD-AGENDA-1' || appointmentEmail(customerEmail)!=='' || (typeof notes==='string'&&notes.trim()!==''))) return res.status(400).json({success:false,error:'La agenda Salud solicita solo nombre, teléfono y consentimiento, sin cuenta ni información clínica.'});

    // 3. Validar que el servicio exista en public.products, pertenezca al tenant y obtener su duración canónica
    const { data: productData, error: prodErr } = await supabase
      .from('products')
      .select('id, tenant_id, name, status, is_available, attributes')
      .eq('id', serviceId)
      .eq('tenant_id', tenantId)
      .maybeSingle();

    if (prodErr || !productData) {
      return res.status(404).json({
        success: false,
        error: 'El servicio solicitado no existe o no pertenece a este comercio.',
      });
    }

    if (productData.status !== 'activo') {
      return res.status(400).json({
        success: false,
        error: 'El servicio solicitado no se encuentra activo actualmente.',
      });
    }

    if (productData.is_available !== true) {
      return res.status(409).json({ success: false, error: SERVICE_UNAVAILABLE });
    }

    const prodAttributes = productData.attributes || {};
    if (prodAttributes.is_service === false || (health && prodAttributes.is_service !== true)) {
      return res.status(400).json({
        success: false,
        error: 'El producto seleccionado no corresponde a un servicio agendable.',
      });
    }

    // Extraer duración canónica desde el servicio (NO confiar en lo enviado por el cliente)
    const rawDur = Number(prodAttributes.duration_minutes);
    const serviceDuration = Number.isFinite(rawDur) && rawDur > 0 ? rawDur : 60;
    const serviceName = productData.name;

    // 4. Validar profesional en public.professionals
    const { data: profData, error: profErr } = await supabase
      .from('professionals')
      .select('id, tenant_id, name, is_active, service_ids, schedule')
      .eq('id', professionalId)
      .eq('tenant_id', tenantId)
      .maybeSingle();

    if (profErr || !profData) {
      return res.status(404).json({
        success: false,
        error: 'El profesional seleccionado no existe o no pertenece a este comercio.',
      });
    }

    if (!profData.is_active) {
      return res.status(400).json({
        success: false,
        error: 'El profesional seleccionado no se encuentra activo actualmente.',
      });
    }

    // 5. VALIDACIÓN CRÍTICA: Servicio ↔ Profesional
    // El profesional debe tener asignado el serviceId en su arreglo service_ids
    const profServiceIds = Array.isArray(profData.service_ids) ? profData.service_ids : [];
    if (!profServiceIds.includes(serviceId)) {
      return res.status(400).json({
        success: false,
        error: `El profesional ${profData.name} no atiende el servicio solicitado (${serviceName}).`,
      });
    }

    // 6. Verificar día de la semana y jornada laboral del profesional
    const dayOfWeek = new Date(date + 'T00:00:00Z').getUTCDay();
    const scheduleList = Array.isArray(profData.schedule) ? profData.schedule : [];
    const daySchedule = scheduleList.find((s: any) => s.dayOfWeek === dayOfWeek);

    if (!daySchedule || !daySchedule.isOpen) {
      return res.status(400).json({
        success: false,
        error: `El profesional ${profData.name} no atiende el día seleccionado (${date}).`,
      });
    }

    const workStart = timeToMinutes(daySchedule.startTime || '09:00');
    const workEnd = timeToMinutes(daySchedule.endTime || '18:00');
    const reqStart = timeToMinutes(actualStartTime);
    const reqEnd = reqStart + serviceDuration;

    if (reqStart < workStart || reqEnd > workEnd) {
      return res.status(400).json({
        success: false,
        error: `El horario solicitado (${actualStartTime} a ${minutesToTime(reqEnd)}) excede la jornada laboral de ${profData.name} (${daySchedule.startTime} a ${daySchedule.endTime}).`,
      });
    }

    const appointmentId = inputId && isValidUUID(inputId) ? inputId : crypto.randomUUID();
    const cleanEmail = appointmentEmail(customerEmail).slice(0, 150);
    const cleanNotes = (typeof notes === 'string' ? notes.trim() : '').slice(0, 500);

    // La consulta de disponibilidad puede cruzar el inicio del turno.
    if (!isFutureSlot(date, actualStartTime)) {
      return res.status(400).json({ success: false, error: 'Elige un horario futuro según la hora de Bolivia.' });
    }

    // 7. PROTECCIÓN CONTRA DOBLE RESERVA Y CONCURRENCIA
    // La comprobación del turno y el alta se hacen en una sola transacción.
    const { data: atomicResult, error: atomicErr } = await supabase.rpc(
      health ? 'create_salud_agenda_appointment' : buyer.id ? 'create_buyer_appointment' : 'create_appointment_atomic',
      {
        ...(buyer.id ? { p_customer_id: buyer.id } : {}),
        p_id: appointmentId,
        p_tenant_id: tenantId,
        p_service_id: serviceId,
        p_service_name: serviceName,
        p_professional_id: professionalId,
        p_professional_name: profData.name,
        p_customer_name: trimmedCustName.slice(0, 150),
        p_customer_phone: trimmedCustPhone.slice(0, 50),
        ...(health?{}:{p_customer_email:cleanEmail}),
        p_date: date,
        p_start_time: actualStartTime,
        p_duration_minutes: serviceDuration,
        ...(health?{p_consent_version:'SALUD-AGENDA-1'}:{p_notes:cleanNotes}),
      }
    );

    // Solo informar de la regla. Nunca devolver datos de las otras citas.
    if (!atomicErr && atomicResult?.success === false && atomicResult.error === 'PENDING_APPOINTMENT_LIMIT') {
      return res.status(409).json({
        success: false,
        code: 'PENDING_APPOINTMENT_LIMIT',
        error: 'Solo puedes tener 3 solicitudes pendientes por teléfono en este comercio. Cuando el comercio confirme o rechace una, podrás solicitar otra cita.',
      });
    }

    if (atomicErr?.code === '23514' && atomicErr.message === 'APPOINTMENT_SCHEDULE_CHANGED') {
      return res.status(409).json({ success: false, code: 'APPOINTMENT_SCHEDULE_CHANGED',
        error: 'Cambió la disponibilidad del profesional. Actualiza la agenda y vuelve a elegir el servicio y el turno.' });
    }
    if (atomicErr?.code === '23P01') {
      return res.status(409).json({ success:false, error:'El turno ya no está disponible. Elige otro horario.' });
    }

    // El comercio puede pausar el servicio después de la lectura inicial.
    if (atomicErr?.code === '23514' && atomicErr.message === 'APPOINTMENT_SERVICE_UNAVAILABLE') {
      return res.status(409).json({ success: false, error: SERVICE_UNAVAILABLE });
    }

    if (!atomicErr && atomicResult?.success === false && (
      atomicResult.error === 'OVERLAP_CONFLICT_APPOINTMENT' ||
      atomicResult.error === 'OVERLAP_CONFLICT_BLOCK'
    )) {
      return res.status(409).json({
        success: false,
        error: atomicResult.message || 'El horario seleccionado ya no está disponible. Selecciona otro horario.',
      });
    }

    // Una respuesta ambigua puede llegar después del commit. No repetir la
    // escritura fuera del bloqueo de la RPC ni devolver el formulario como cita.
    if (
      atomicErr || (atomicResult?.appointment?.customer_id ?? null) !== buyer.id ||
      !hasAppointmentReceipt(atomicResult, {
        id: appointmentId, tenantId, serviceId, professionalId, date, startTime: actualStartTime,
      }) ||
      atomicResult.appointment.duration_minutes !== serviceDuration
    ) {
      console.error('[Maxinego] Alta de cita sin verificar:', atomicErr?.code || 'INVALID_RECEIPT');
      return res.status(503).json({ success: false, error: UNVERIFIED_APPOINTMENT });
    }

    if (health) res.setHeader('Cache-Control','no-store');
    return res.status(201).json({ success: true, appointment: atomicResult.appointment });
  } catch {
    console.error('[Maxinego] No se pudo verificar el alta de la cita.');
    return res.status(503).json({ success: false, error: UNVERIFIED_APPOINTMENT });
  }
}
