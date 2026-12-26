import { readAllPages } from '../../src/lib/readPages.js';
import { createClient } from '@supabase/supabase-js';

// Narrow public projection for the professional expressly presented by Tirce.
export const TENANT_ID = '9e371582-a1a4-4bcf-bc8a-f389906c51a8';
const PROFESSIONAL_ID = '1f301142-0ca8-4f3b-84b0-832f52c01259';
const CONFIRMED_NAME = 'Jacqueline Gutiérrez Quiroga';
const ALLOWED_SLOTS = ['dayOfWeek', 'isOpen', 'startTime', 'endTime'] as const;
type ScheduleField = typeof ALLOWED_SLOTS[number];

export function publicSchedule(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const row = item as Record<ScheduleField, unknown>;
    const { dayOfWeek, isOpen, startTime, endTime } = row;
    const time = /^([01]\d|2[0-3]):[0-5]\d$/;
    if (typeof dayOfWeek !== 'number' || !Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6 ||
        typeof isOpen !== 'boolean' || typeof startTime !== 'string' || typeof endTime !== 'string' ||
        !time.test(startTime) || !time.test(endTime)) return [];
    return [{ dayOfWeek, isOpen, startTime, endTime }];
  });
}

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ success: false });
  }

  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || 'https://wuerdwkcpurbtcwyqjep.supabase.co';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
  if (!key) return res.status(503).json({ success: false });

  try {
    const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const [store, professional, services] = await Promise.all([
      db.from('stores').select('id,store_type,status').eq('id', TENANT_ID).eq('slug', 'tirce')
        .in('store_type', ['servicios','salud']).in('status', ['activo', 'prueba']).maybeSingle(),
      db.from('professionals').select('id,name,service_ids,schedule')
        .eq('tenant_id', TENANT_ID).eq('id', PROFESSIONAL_ID).eq('is_active', true).maybeSingle(),
      readAllPages((from, to) => db.from('products')
        .select('id,tenant_id,is_service:attributes->is_service', { count: 'exact' }).eq('tenant_id', TENANT_ID)
        .eq('status', 'activo').eq('is_available', true).order('id').range(from, to)),
    ]);

    if (store.error || professional.error) return res.status(503).json({ success: false });
    if (store.data?.id !== TENANT_ID || !['servicios','salud'].includes(store.data.store_type) ||
        (store.data.store_type === 'salud' && store.data.status !== 'activo') ||
        professional.data?.name !== CONFIRMED_NAME) {
      return res.status(200).json({ success: true, professionals: [] });
    }

    const isHealth = store.data.store_type === 'salud';
    const published = new Set(services.filter(p => p.tenant_id === TENANT_ID && (isHealth ? p.is_service === true : p.is_service !== false)).map(p => p.id));
    const serviceIds = (Array.isArray(professional.data.service_ids) ? professional.data.service_ids : [])
      .filter((id: unknown): id is string => typeof id === 'string' && published.has(id));
    const schedule = publicSchedule(professional.data.schedule);
    if (serviceIds.length === 0 || new Set(schedule.map((day) => day.dayOfWeek)).size !== 7 || schedule.length !== 7) {
      return res.status(200).json({ success: true, professionals: [] });
    }

    // No contact fields, patient data, notes, database errors, or arbitrary tenant lookups.
    return res.status(200).json({
      success: true,
      professionals: [{
        id: PROFESSIONAL_ID,
        name: CONFIRMED_NAME,
        specialty: 'Nutrición',
        tenant_id: TENANT_ID,
        is_active: true,
        service_ids: serviceIds,
        schedule,
      }],
    });
  } catch {
    return res.status(503).json({ success: false });
  }
}
