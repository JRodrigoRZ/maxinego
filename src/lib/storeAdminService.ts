import { discountError, extraName, extrasError } from './productPricing';
import type { AssignmentChange } from './serviceAssignments';
import { DEFAULT_STORE_SHIPPING, readShipping, shippingSettingsError } from './shipping';
import { retireProductPhotos } from './productImages';
import type { QueryData } from '@supabase/supabase-js';
import { readPages } from './readPages';
import { buyerHeaders } from './buyerHistory';
import { defaultPromotionDates, promotionDay, promotionPeriod } from './promotionDates';
/**
 * CentralBo — Servicio del Panel Admin de Tienda
 * Módulo 4 — Panel Admin de Tienda
 * 
 * Reglas de Seguridad & Aislamiento:
 * 1. Todos los métodos exigen y filtran estrictamente por tenant_id.
 * 2. Un administrador solo puede leer y alterar los datos de su propio comercio.
 * 3. Se respeta la discriminación de capacidades según el plan (Basic vs Pro).
 * 4. Persiste en almacenamiento local del tenant y sincroniza con Supabase.
 */

import { bookingClock, validBookingDate, validBookingTime } from './bookingTime';
import {
  Category,
  CategoryStatus,
  Product,
  ProductStatus,
  Order,
  StoreProfileSettings,
  StoreAppearanceSettings,
  StoreScheduleDay,
  StoreShippingSettings,
  StoreScheduledOrdersSettings,
  StorePaymentSettings,
  RestaurantSettings,
  FashionSettings,
  GeneralSettings,
  ServiceItem,
  ProfessionalItem,
  ProfessionalDaySchedule,
  ProfessionalAgendaSlot,
  AgendaSlotStatus,
  ReservedTimeSlot,
  AppointmentRequest,
  PromotionCode,
  StoreStatistics,
  OrderStatus,
  OrderItemDetail,
  OrderCheckoutDetails,
  StoreType,
  StoreHighlightItem,
  StoreHighlightsLayout,
  StoreBannerItem,
  StoreStoryItem,
  StoreLocationSettings,
  Store,
} from '../types';
import { SUPERADMIN_STORES } from './superadminService';
import { supabase } from './supabase';
import { hasAppointmentReceipt, UNVERIFIED_APPOINTMENT } from './appointmentReceipt';

import { getStorePlan, normalizePlanId } from './storePlan';
import { getIndustryFromStore, isTemplateAllowedForPlan } from '../components/publicStore/storeTemplateSystem';

export { getStorePlan };

export function isStorePaidPlan(store?: Store | null): boolean {
  return !!store && getStorePlan(store) !== 'free';
}

export function isStoreProPlan(store?: Store | null): boolean {
  return !!store && getStorePlan(store) === 'pro';
}

// ----------------------------------------------------------------------------
// DATOS SEMILLA POR TENANT (Módulo 4)
// ----------------------------------------------------------------------------

const TENANT_STORAGE_PREFIX = 'maxinego_store_data_v4_';
const LEGACY_TENANT_STORAGE_PREFIX = 'centralbo_store_data_v4_';

function isValidTenantId(tenantId: string | undefined | null): boolean {
  return (
    typeof tenantId === 'string' &&
    tenantId.trim().length > 0 &&
    tenantId !== 'undefined' &&
    tenantId !== 'null'
  );
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUUID(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  return UUID_REGEX.test(value.trim());
}

function getStorageKey(tenantId: string, section: string): string {
  return `${TENANT_STORAGE_PREFIX}${tenantId.trim()}_${section.trim()}`;
}

function getLegacyStorageKey(tenantId: string, section: string): string {
  return `${LEGACY_TENANT_STORAGE_PREFIX}${tenantId.trim()}_${section.trim()}`;
}

export const CANONICAL_ORDER_STATUSES: readonly string[] = [
  'pendiente',
  'recibido',
  'pagado',
  'en_preparacion',
  'despachado',
  'completado',
  'cancelado',
];

function cloneFallback<T>(fallback: T): T {
  if (typeof fallback === 'object' && fallback !== null) {
    try {
      return JSON.parse(JSON.stringify(fallback)) as T;
    } catch {
      return fallback;
    }
  }
  return fallback;
}

export function sanitizeProductItem(item: any, tenantId: string): Product | null {
  if (
    !item ||
    typeof item !== 'object' ||
    typeof item.name !== 'string' ||
    !item.name.trim()
  ) {
    return null;
  }

  const numPrice = Number(item.price);
  if (isNaN(numPrice) || !Number.isFinite(numPrice) || numPrice < 0) {
    return null;
  }

  // Si el item tiene ID existente, debe ser un UUID canónico válido (elimina IDs demo legacy como prod-rest-1)
  const rawId = item.id ? String(item.id).trim() : '';
  if (rawId && !isValidUUID(rawId)) {
    return null;
  }

  // Sanear atributos preservando todas las propiedades de las verticales soportadas
  const rawAttrs = (item.attributes && typeof item.attributes === 'object' && !Array.isArray(item.attributes))
    ? item.attributes
    : {};
  
  const cleanAttrs: Record<string, unknown> = { ...rawAttrs };

  // 1. Destacado y precios promocionales
  if (typeof rawAttrs.is_featured === 'boolean') {
    cleanAttrs.is_featured = rawAttrs.is_featured;
  } else {
    cleanAttrs.is_featured = false;
  }

  if (
    typeof rawAttrs.previous_price === 'number' &&
    Number.isFinite(rawAttrs.previous_price) &&
    rawAttrs.previous_price >= 0
  ) {
    cleanAttrs.previous_price = rawAttrs.previous_price;
  } else if (rawAttrs.previous_price !== undefined) {
    cleanAttrs.previous_price = null;
  }

  if (
    typeof rawAttrs.offer_price === 'number' &&
    Number.isFinite(rawAttrs.offer_price) &&
    rawAttrs.offer_price >= 0
  ) {
    cleanAttrs.offer_price = rawAttrs.offer_price;
  } else if (rawAttrs.offer_price !== undefined) {
    cleanAttrs.offer_price = null;
  }

  // 2. Inventario y SKU
  if (typeof rawAttrs.sku === 'string') {
    cleanAttrs.sku = rawAttrs.sku.slice(0, 100);
  }
  if (typeof rawAttrs.stock_units === 'number' && Number.isFinite(rawAttrs.stock_units) && rawAttrs.stock_units >= 0) {
    cleanAttrs.stock_units = rawAttrs.stock_units;
  }

  // 3. Gastronomía (Restaurante)
  if (Array.isArray(rawAttrs.modifiers)) {
    cleanAttrs.modifiers = rawAttrs.modifiers
      .filter((m: any) => m && typeof m === 'object' && typeof m.name === 'string')
      .map((m: any) => ({
        name: extraName(m.name),
        price: typeof m.price === 'number' && Number.isFinite(m.price) ? Math.max(0, m.price) : 0,
      }))
      .slice(0, 30);
  }
  if (typeof rawAttrs.is_combo === 'boolean') cleanAttrs.is_combo = rawAttrs.is_combo;
  if (Array.isArray(rawAttrs.combo_items)) {
    cleanAttrs.combo_items = rawAttrs.combo_items
      .filter((ci: unknown) => typeof ci === 'string')
      .map((ci: string) => ci.slice(0, 150))
      .slice(0, 30);
  }
  if (typeof rawAttrs.kitchen_notes_allowed === 'boolean') {
    cleanAttrs.kitchen_notes_allowed = rawAttrs.kitchen_notes_allowed;
  }
  if (typeof rawAttrs.allow_pickup === 'boolean') cleanAttrs.allow_pickup = rawAttrs.allow_pickup;
  if (typeof rawAttrs.allow_delivery === 'boolean') cleanAttrs.allow_delivery = rawAttrs.allow_delivery;

  // 4. Moda
  if (Array.isArray(rawAttrs.sizes)) {
    cleanAttrs.sizes = rawAttrs.sizes.filter((s: unknown) => typeof s === 'string').slice(0, 20);
  }
  if (Array.isArray(rawAttrs.colors)) {
    cleanAttrs.colors = rawAttrs.colors
      .filter((c: any) => c && typeof c === 'object' && typeof c.name === 'string')
      .slice(0, 20);
  }
  if (Array.isArray(rawAttrs.gallery_images)) {
    cleanAttrs.gallery_images = rawAttrs.gallery_images
      .filter((img: unknown) => typeof img === 'string')
      .slice(0, 20);
  }
  if (typeof rawAttrs.size_guide === 'string') cleanAttrs.size_guide = rawAttrs.size_guide.slice(0, 500);
  if (typeof rawAttrs.exchange_policy === 'string') cleanAttrs.exchange_policy = rawAttrs.exchange_policy.slice(0, 500);

  // 4.1 Galería de imágenes (Módulo 3: hasta 3 fotografías por producto para planes BASIC y PRO)
  let productImages: string[] = [];
  if (Array.isArray(item.images)) {
    productImages = item.images.filter((img: unknown) => typeof img === 'string' && (img as string).trim()).slice(0, 3);
  } else if (Array.isArray(rawAttrs.images)) {
    productImages = rawAttrs.images.filter((img: unknown) => typeof img === 'string' && (img as string).trim()).slice(0, 3);
  } else if (Array.isArray(rawAttrs.gallery_images)) {
    productImages = rawAttrs.gallery_images.filter((img: unknown) => typeof img === 'string' && (img as string).trim()).slice(0, 3);
  }

  const primaryImage = typeof item.image_url === 'string' && item.image_url.trim() ? item.image_url.trim() : (productImages[0] || null);
  if (primaryImage && !productImages.includes(primaryImage)) {
    productImages = [primaryImage, ...productImages].slice(0, 3);
  } else if (!primaryImage && productImages.length > 0) {
    // La primera imagen se convierte en la principal
  }
  cleanAttrs.images = productImages;

  // 5. Servicios y Citas
  if (typeof rawAttrs.is_service === 'boolean') cleanAttrs.is_service = rawAttrs.is_service;
  if (
    typeof rawAttrs.duration_minutes === 'number' &&
    Number.isFinite(rawAttrs.duration_minutes) &&
    rawAttrs.duration_minutes > 0
  ) {
    cleanAttrs.duration_minutes = rawAttrs.duration_minutes;
  }
  if (typeof rawAttrs.specialty === 'string') cleanAttrs.specialty = rawAttrs.specialty.slice(0, 100);
  if (typeof rawAttrs.professional_name === 'string') cleanAttrs.professional_name = rawAttrs.professional_name.slice(0, 100);
  if (typeof rawAttrs.professional_id === 'string') cleanAttrs.professional_id = rawAttrs.professional_id;

  // Validar categoría: únicamente UUID canónico válido o null
  const validCategoryId =
    typeof item.category_id === 'string' && isValidUUID(item.category_id)
      ? item.category_id.trim()
      : null;

  return {
    id: rawId,
    tenant_id: typeof item.tenant_id === 'string' && item.tenant_id.trim() ? item.tenant_id.trim() : tenantId,
    category_id: validCategoryId,
    name: String(item.name).trim().slice(0, 150),
    description: typeof item.description === 'string' ? item.description.slice(0, 1000) : null,
    price: numPrice,
    is_available: item.is_available !== undefined ? Boolean(item.is_available) : true,
    image_url: primaryImage,
    images: productImages.length > 0 ? productImages : (primaryImage ? [primaryImage] : []),
    status: (item.status === 'inactivo' || item.status === 'borrador') ? item.status : 'activo',
    attributes: cleanAttrs,
    created_at: typeof item.created_at === 'string' ? item.created_at : new Date().toISOString(),
    updated_at: typeof item.updated_at === 'string' ? item.updated_at : new Date().toISOString(),
  };
}

function sanitizeOrderItem(item: any, tenantId: string): Order | null {
  if (
    !item ||
    typeof item !== 'object' ||
    typeof item.id !== 'string' ||
    !item.id.trim() ||
    typeof item.total !== 'number' ||
    !Number.isFinite(item.total) ||
    item.total < 0
  ) {
    return null;
  }

  const validStatus = (typeof item.status === 'string' && CANONICAL_ORDER_STATUSES.includes(item.status))
    ? (item.status as OrderStatus)
    : 'pendiente';

  return {
    id: String(item.id).trim(),
    tenant_id: typeof item.tenant_id === 'string' && item.tenant_id.trim() ? item.tenant_id.trim() : tenantId,
    order_number: typeof item.order_number === 'string' ? item.order_number : null,
    customer_id: typeof item.customer_id === 'string' ? item.customer_id : null,
    customer_name: typeof item.customer_name === 'string' ? item.customer_name.slice(0, 100) : null,
    customer_email: typeof item.customer_email === 'string' ? item.customer_email.slice(0, 120) : null,
    customer_phone: typeof item.customer_phone === 'string' ? item.customer_phone.slice(0, 25) : null,
    status: validStatus,
    total: Number(item.total),
    created_at: typeof item.created_at === 'string' ? item.created_at : new Date().toISOString(),
    updated_at: typeof item.updated_at === 'string' ? item.updated_at : new Date().toISOString(),
  };
}

function sanitizeCategoryItem(item: any, tenantId: string): Category | null {
  if (
    !item ||
    typeof item !== 'object' ||
    typeof item.id !== 'string' ||
    !item.id.trim() ||
    typeof item.name !== 'string' ||
    !item.name.trim()
  ) {
    return null;
  }

  return {
    id: String(item.id).trim(),
    tenant_id: typeof item.tenant_id === 'string' && item.tenant_id.trim() ? item.tenant_id.trim() : tenantId,
    name: String(item.name).trim().slice(0, 100),
    status: item.status === 'inactivo' ? 'inactivo' : 'activo',
    created_at: typeof item.created_at === 'string' ? item.created_at : new Date().toISOString(),
    updated_at: typeof item.updated_at === 'string' ? item.updated_at : new Date().toISOString(),
  };
}

function loadFromStorage<T>(tenantId: string, section: string, fallback: T): T {
  if (typeof window === 'undefined') {
    return cloneFallback(fallback);
  }
  if (!isValidTenantId(tenantId)) {
    console.warn(`[StoreAdmin] Intento de acceso a sección "${section}" con tenantId inválido: "${tenantId}"`);
    return cloneFallback(fallback);
  }
  try {
    let raw = localStorage.getItem(getStorageKey(tenantId, section));
    let isFromLegacy = false;
    if (!raw) {
      raw = localStorage.getItem(getLegacyStorageKey(tenantId, section));
      if (raw) {
        isFromLegacy = true;
      }
    }
    if (raw) {
      const parsed = JSON.parse(raw);

      // Si el fallback esperado es un Array, validar que parsed sea Array y descartar corruptos
      if (Array.isArray(fallback)) {
        if (!Array.isArray(parsed)) {
          console.warn(`[StoreAdmin] Se esperaba un array para "${section}", recibido:`, typeof parsed);
          return cloneFallback(fallback);
        }

        let cleanList: any[] = [];
        if (section === 'products' || section === 'public_products') {
          cleanList = parsed
            .map((item) => sanitizeProductItem(item, tenantId))
            .filter((p): p is Product => p !== null);
        } else if (section === 'orders') {
          cleanList = parsed
            .map((item) => sanitizeOrderItem(item, tenantId))
            .filter((o): o is Order => o !== null);
        } else if (section === 'categories' || section === 'public_categories') {
          cleanList = parsed
            .map((item) => sanitizeCategoryItem(item, tenantId))
            .filter((c): c is Category => c !== null);
        } else {
          // Para otras colecciones (schedule, promotions, professionals, appointments):
          // descartar elementos que no sean objetos válidos
          cleanList = parsed.filter(
            (item) => item !== null && typeof item === 'object' && !Array.isArray(item)
          );
        }

        // Migración suave si se leyó de la clave heredada
        if (isFromLegacy) {
          try {
            localStorage.setItem(getStorageKey(tenantId, section), JSON.stringify(cleanList));
          } catch {}
        }
        return cleanList as unknown as T;
      }

      // Si el fallback es un objeto individual, validar tipo objeto no nulo y no array
      if (typeof fallback === 'object' && fallback !== null) {
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
          console.warn(`[StoreAdmin] Se esperaba un objeto para "${section}", recibido:`, typeof parsed);
          return cloneFallback(fallback);
        }
        if (isFromLegacy) {
          try {
            localStorage.setItem(getStorageKey(tenantId, section), JSON.stringify(parsed));
          } catch {}
        }
        return parsed as T;
      }

      if (isFromLegacy) {
        try {
          localStorage.setItem(getStorageKey(tenantId, section), JSON.stringify(parsed));
        } catch {}
      }
      return parsed as T;
    }
  } catch (e) {
    console.warn(`[StoreAdmin] Error al cargar ${section} (JSON inválido o corrupto):`, e);
  }
  return cloneFallback(fallback);
}

function saveToStorage<T>(tenantId: string, section: string, data: T): void {
  if (typeof window === 'undefined') {
    return;
  }
  if (!isValidTenantId(tenantId)) {
    console.warn(`[CentralBo StoreAdmin] Intento de persistir sección "${section}" con tenantId inválido: "${tenantId}"`);
    return;
  }
  try {
    localStorage.setItem(getStorageKey(tenantId, section), JSON.stringify(data));
  } catch (e) {
    console.warn(`[CentralBo StoreAdmin] Error al guardar ${section}:`, e);
  }
}

// ----------------------------------------------------------------------------
// 1. HORARIOS SEMILLA (Lunes a Domingo con múltiples períodos)
// ----------------------------------------------------------------------------
export const DEFAULT_WEEK_SCHEDULE: StoreScheduleDay[] = [
  {
    dayOfWeek: 1,
    dayName: 'Lunes',
    isOpen: true,
    periods: [
      { open: '08:30', close: '13:00' },
      { open: '15:30', close: '20:30' },
    ],
  },
  {
    dayOfWeek: 2,
    dayName: 'Martes',
    isOpen: true,
    periods: [
      { open: '08:30', close: '13:00' },
      { open: '15:30', close: '20:30' },
    ],
  },
  {
    dayOfWeek: 3,
    dayName: 'Miércoles',
    isOpen: true,
    periods: [
      { open: '08:30', close: '13:00' },
      { open: '15:30', close: '20:30' },
    ],
  },
  {
    dayOfWeek: 4,
    dayName: 'Jueves',
    isOpen: true,
    periods: [
      { open: '08:30', close: '13:00' },
      { open: '15:30', close: '20:30' },
    ],
  },
  {
    dayOfWeek: 5,
    dayName: 'Viernes',
    isOpen: true,
    periods: [
      { open: '08:30', close: '13:00' },
      { open: '15:30', close: '21:30' },
    ],
  },
  {
    dayOfWeek: 6,
    dayName: 'Sábado',
    isOpen: true,
    periods: [{ open: '09:00', close: '18:00' }],
  },
  {
    dayOfWeek: 0,
    dayName: 'Domingo',
    isOpen: false,
    periods: [{ open: '10:00', close: '14:00' }],
  },
];

// Cálculo de estado en vivo del comercio: "Abierto ahora", "Cerrado", "Próxima apertura"
export function calculateScheduleStatus(schedule: StoreScheduleDay[]): {
  isOpenNow: boolean;
  statusLabel: 'Abierto ahora' | 'Cerrado';
  nextOpeningInfo: string;
} {
  const now = new Date();
  // Hora de Bolivia GMT-4 aproximada
  const currentDayOfWeek = now.getDay(); // 0 a 6
  const currentHours = String(now.getHours()).padStart(2, '0');
  const currentMinutes = String(now.getMinutes()).padStart(2, '0');
  const currentTimeStr = `${currentHours}:${currentMinutes}`;

  const todayConfig = schedule.find((s) => s.dayOfWeek === currentDayOfWeek);

  if (todayConfig && todayConfig.isOpen) {
    for (const period of todayConfig.periods) {
      if (currentTimeStr >= period.open && currentTimeStr <= period.close) {
        return {
          isOpenNow: true,
          statusLabel: 'Abierto ahora',
          nextOpeningInfo: `Cierra hoy a las ${period.close}`,
        };
      }
    }
  }

  // Buscar próxima apertura
  // Revisar si hoy tiene un período posterior
  if (todayConfig && todayConfig.isOpen) {
    for (const period of todayConfig.periods) {
      if (currentTimeStr < period.open) {
        return {
          isOpenNow: false,
          statusLabel: 'Cerrado',
          nextOpeningInfo: `Abre hoy a las ${period.open}`,
        };
      }
    }
  }

  // Buscar en los siguientes días
  for (let offset = 1; offset <= 7; offset++) {
    const nextDayIndex = (currentDayOfWeek + offset) % 7;
    const nextDayConfig = schedule.find((s) => s.dayOfWeek === nextDayIndex);
    if (nextDayConfig && nextDayConfig.isOpen && nextDayConfig.periods.length > 0) {
      const firstPeriod = nextDayConfig.periods[0];
      const prefix = offset === 1 ? 'mañana' : `el ${nextDayConfig.dayName}`;
      return {
        isOpenNow: false,
        statusLabel: 'Cerrado',
        nextOpeningInfo: `Próxima apertura: ${prefix} a las ${firstPeriod.open}`,
      };
    }
  }

  return {
    isOpenNow: false,
    statusLabel: 'Cerrado',
    nextOpeningInfo: 'Sin horario próximo definido',
  };
}

// ----------------------------------------------------------------------------
// 2. PERFIL DE TIENDA
// ----------------------------------------------------------------------------
export function getStoreProfile(tenantId: string): StoreProfileSettings {
  const adminRecord = SUPERADMIN_STORES.find((s) => s.id === tenantId);

  const defaultProfile: StoreProfileSettings = {
    logoUrl: adminRecord?.logo_url || '',
    name: adminRecord?.name || 'Mi Comercio',
    description: 'Comercio registrado en la plataforma MAXINEGO.',
    address: 'Bolivia',
    // El número de administración es privado. La tienda publica sus propios contactos.
    phone: '',
    whatsapp: '',
    email: adminRecord?.owner.email || 'contacto@comercio.bo',
    attentionInfo: 'Atención presencial y pedidos online.',
    socials: {
      whatsapp: '',
      instagram: adminRecord?.owner.socials?.instagram || '@comercio_bo',
      facebook: adminRecord?.owner.socials?.facebook || 'ComercioBolivia',
      tiktok: '@comercio.bolivia',
      youtube: 'https://youtube.com/@comerciobo',
    },
  };

  return loadFromStorage<StoreProfileSettings>(tenantId, 'profile', defaultProfile);
}

// Hasta que responda la tienda, el catálogo puede usar la caché, pero no
// sus destinos de contacto. Una copia antigua puede incluir datos de ejemplo.
export function getStorefrontPreview(tenantId: string): StoreProfileSettings {
  const profile = getStoreProfile(tenantId);
  return { ...profile, phone: '', whatsapp: '', socials: { ...profile.socials, whatsapp: '' } };
}

// Una consulta por apertura de vitrina. No se reutiliza entre sesiones ni entre tiendas.
export function loadStorefrontSettings(tenantId: string) {
  const pending = Promise.resolve(supabase.from('stores')
    .select('id,name,logo_url,profile,appearance,plan_id,schedule,shipping,scheduled_orders,payment_settings,vertical_config')
    .eq('id', tenantId).maybeSingle());
  return { tenantId, pending };
}
type StorefrontSettings = ReturnType<typeof loadStorefrontSettings>;

// React puede pedir dos veces el catálogo durante el mismo render.
// Compartir solo la lectura en curso y descartar la referencia cuando termine.
function shareRead<T>(load: (tenantId: string, signal?: AbortSignal) => Promise<T>) {
  const pending = new Map<string, Promise<T>>();
  return (tenantId: string, signal?: AbortSignal) => {
    // Una cancelación solo debe afectar a la pantalla que la solicitó.
    if (signal) return load(tenantId, signal);
    const previous = pending.get(tenantId);
    if (previous) return previous;
    const request = load(tenantId).finally(() => pending.delete(tenantId));
    pending.set(tenantId, request);
    return request;
  };
}

/**
 * Consulta la información oficial del comercio desde Supabase (tabla 'stores').
 * Extrae name y logo_url desde sus columnas nativas, y el resto desde stores.profile.
 * Mantiene sincronizada la caché local del tenant.
 */
export async function fetchStoreProfile(tenantId: string, settingsRead?: StorefrontSettings): Promise<StoreProfileSettings> {
  if (!tenantId) {
    return getStoreProfile(tenantId);
  }

  const cachedProfile = settingsRead ? getStorefrontPreview(tenantId) : getStoreProfile(tenantId);

  try {
    // 1. Intentar consultar stores con columna profile
    const { data, error } = settingsRead && settingsRead.tenantId === tenantId
      ? await settingsRead.pending
      : await supabase
      .from('stores')
      .select('id, name, logo_url, profile')
      .eq('id', tenantId)
      .maybeSingle();

    if (!error && data && data.id === tenantId) {
      const rawProfile = (data.profile && typeof data.profile === 'object') ? data.profile : {};
      const remoteProfile: StoreProfileSettings = {
        name: data.name !== undefined && data.name !== null ? String(data.name) : cachedProfile.name,
        logoUrl: data.logo_url !== undefined && data.logo_url !== null ? String(data.logo_url) : cachedProfile.logoUrl,
        description: rawProfile.description !== undefined ? String(rawProfile.description) : cachedProfile.description,
        address: rawProfile.address !== undefined ? String(rawProfile.address) : cachedProfile.address,
        phone: typeof rawProfile.phone === 'string' && rawProfile.phone.trim() ? rawProfile.phone : '',
        whatsapp: typeof rawProfile.whatsapp === 'string' && rawProfile.whatsapp.trim() ? rawProfile.whatsapp : '',
        email: rawProfile.email !== undefined ? String(rawProfile.email) : cachedProfile.email,
        attentionInfo: rawProfile.attentionInfo !== undefined ? String(rawProfile.attentionInfo) : cachedProfile.attentionInfo,
        socials: {
          instagram: rawProfile.socials?.instagram !== undefined ? String(rawProfile.socials.instagram) : (cachedProfile.socials?.instagram || ''),
          facebook: rawProfile.socials?.facebook !== undefined ? String(rawProfile.socials.facebook) : (cachedProfile.socials?.facebook || ''),
          tiktok: rawProfile.socials?.tiktok !== undefined ? String(rawProfile.socials.tiktok) : (cachedProfile.socials?.tiktok || ''),
          youtube: rawProfile.socials?.youtube !== undefined ? String(rawProfile.socials.youtube) : (cachedProfile.socials?.youtube || ''),
          whatsapp: typeof rawProfile.socials?.whatsapp === 'string' && rawProfile.socials.whatsapp.trim()
            ? rawProfile.socials.whatsapp : '',
        },
        location: (rawProfile.location && typeof rawProfile.location === 'object' && rawProfile.location.isConfigured)
          ? rawProfile.location
          : cachedProfile.location,
      };

      saveToStorage(tenantId, 'profile', remoteProfile);
      return remoteProfile;
    }

    // Si falla la lectura pública, no copiar teléfonos antiguos al catálogo ni
    // sobrescribir los datos del editor con una vista previa incompleta.
    if (settingsRead) return cachedProfile;

    // 2. Si la columna 'profile' no existe aún en el esquema (PGRST204 o 42703), consultar columnas nativas
    if (error && (error.code === '42703' || error.code === 'PGRST204' || error.message?.includes('profile'))) {
      const { data: baseData, error: baseErr } = await supabase
        .from('stores')
        .select('id, name, logo_url')
        .eq('id', tenantId)
        .maybeSingle();

      if (!baseErr && baseData) {
        const merged: StoreProfileSettings = {
          ...cachedProfile,
          name: baseData.name !== undefined && baseData.name !== null ? String(baseData.name) : cachedProfile.name,
          logoUrl: baseData.logo_url !== undefined && baseData.logo_url !== null ? String(baseData.logo_url) : cachedProfile.logoUrl,
        };
        saveToStorage(tenantId, 'profile', merged);
        return merged;
      }
    }

    if (error) {
      console.warn('[CentralBo StoreAdmin] Error al consultar perfil en Supabase:', error.message);
    }
  } catch (err) {
    console.warn('[CentralBo StoreAdmin] Excepción al consultar perfil en Supabase:', err);
  }

  return cachedProfile;
}

/**
 * Normaliza y construye la configuración de ubicación en Google Maps a partir de:
 * - Coordenadas ("-16.5321, -68.0865")
 * - Enlace directo de Google Maps (maps.google.com, goo.gl, maps.app.goo.gl)
 * - Dirección física o punto de referencia ("Av. Ballivián #1234, Calacoto, La Paz")
 * Genera la URL oficial externa y la URL segura de iframe embed.
 */
export function buildGoogleMapsLocation(
  queryInput: string,
  referenceNotes?: string
): StoreLocationSettings | null {
  if (!queryInput || !queryInput.trim()) return null;
  const raw = queryInput.trim();

  let cleanQuery = raw;
  let lat: number | undefined = undefined;
  let lng: number | undefined = undefined;

  // 1. Detectar si son coordenadas puras: "-16.5321, -68.0865" o "-16.5321,-68.0865"
  const coordsRegex = /^[-+]?([1-8]?\d(\.\d+)?|90(\.0+)?),\s*[-+]?(180(\.0+)?|((1[0-7]\d)|([1-9]?\d))(\.\d+)?)$/;
  if (coordsRegex.test(raw)) {
    const parts = raw.split(',').map((p) => p.trim());
    lat = parseFloat(parts[0]);
    lng = parseFloat(parts[1]);
    cleanQuery = `${lat},${lng}`;
  } else if (raw.includes('@') && raw.includes(',')) {
    // 2. Extraer de URL tipo google.com/maps/@-16.5321,-68.0865,17z
    const match = raw.match(/@([-+]?\d+\.\d+),([-+]?\d+\.\d+)/);
    if (match) {
      lat = parseFloat(match[1]);
      lng = parseFloat(match[2]);
      cleanQuery = `${lat},${lng}`;
    }
  } else if (raw.includes('q=') || raw.includes('query=')) {
    // 3. Extraer de URL tipo google.com/maps?q=...
    try {
      const parsedUrl = new URL(raw);
      const q = parsedUrl.searchParams.get('q') || parsedUrl.searchParams.get('query');
      if (q) {
        cleanQuery = q;
        const subMatch = q.match(/^[-+]?([1-8]?\d(\.\d+)?|90(\.0+)?),\s*[-+]?(180(\.0+)?|((1[0-7]\d)|([1-9]?\d))(\.\d+)?)$/);
        if (subMatch) {
          const parts = q.split(',').map((p) => p.trim());
          lat = parseFloat(parts[0]);
          lng = parseFloat(parts[1]);
        }
      }
    } catch {}
  }

  // URL canónica externa para abrir en Google Maps
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(cleanQuery)}`;
  // URL de iframe seguro para embed visual con zoom 16
  const embedUrl = `https://maps.google.com/maps?q=${encodeURIComponent(cleanQuery)}&z=16&output=embed`;

  return {
    isConfigured: true,
    query: cleanQuery,
    latitude: lat,
    longitude: lng,
    displayAddress: cleanQuery,
    referenceNotes: referenceNotes?.trim() || undefined,
    mapsUrl,
    embedUrl,
    confirmedAt: new Date().toISOString(),
  };
}

/**
 * Persiste los datos del perfil de forma centralizada en Supabase:
 * - name -> stores.name
 * - logoUrl -> stores.logo_url
 * - resto de campos -> stores.profile (JSONB)
 * La actualización queda estrictamente aislada por tenantId (store.id).
 */
export async function saveStoreProfile(
  tenantId: string,
  settings: StoreProfileSettings
): Promise<{ success: boolean; error?: string }> {
  if (!tenantId || typeof tenantId !== 'string') {
    return { success: false, error: 'Identificador de comercio (tenantId) no válido.' };
  }

  if (!settings.name || !settings.name.trim()) {
    return { success: false, error: 'El nombre del comercio es obligatorio.' };
  }

  const cleanName = settings.name.trim();
  const cleanLogo = settings.logoUrl && settings.logoUrl.trim() ? settings.logoUrl.trim() : null;

  const profilePayload = {
    description: settings.description || '',
    address: settings.address || '',
    phone: settings.phone || '',
    whatsapp: settings.whatsapp || '',
    email: settings.email || '',
    attentionInfo: settings.attentionInfo || '',
    socials: {
      instagram: settings.socials?.instagram || '',
      facebook: settings.socials?.facebook || '',
      tiktok: settings.socials?.tiktok || '',
      youtube: settings.socials?.youtube || '',
      whatsapp: settings.socials?.whatsapp || settings.whatsapp || '',
    },
    location: settings.location || undefined,
  };

  const now = new Date().toISOString();

  try {
    // 1. Intentar actualizar stores con profile JSONB + name + logo_url
    const { error: fullUpdateError } = await supabase
      .from('stores')
      .update({
        name: cleanName,
        logo_url: cleanLogo,
        profile: profilePayload,
        updated_at: now,
      })
      .eq('id', tenantId);

    if (!fullUpdateError) {
      // Guardado exitoso en Supabase: actualizar caché local
      saveToStorage(tenantId, 'profile', settings);
      return { success: true };
    }

    // 2. Si la columna 'profile' no existe en el esquema remoto (PGRST204 o 42703)
    if (
      fullUpdateError.code === 'PGRST204' ||
      fullUpdateError.code === '42703' ||
      fullUpdateError.message?.includes('profile')
    ) {
      // Guardar name y logo_url en las columnas existentes en Supabase
      const { error: baseUpdateError } = await supabase
        .from('stores')
        .update({
          name: cleanName,
          logo_url: cleanLogo,
          updated_at: now,
        })
        .eq('id', tenantId);

      if (baseUpdateError) {
        return {
          success: false,
          error: `Error al actualizar stores en Supabase: ${baseUpdateError.message}`,
        };
      }

      // Guardar en almacenamiento local
      saveToStorage(tenantId, 'profile', settings);

      return {
        success: false,
        error: "Columna 'profile' no detectada en la base de datos de Supabase. Ejecuta en el SQL Editor: ALTER TABLE stores ADD COLUMN IF NOT EXISTS profile JSONB DEFAULT '{}'::jsonb;",
      };
    }

    return {
      success: false,
      error: fullUpdateError.message || 'Error desconocido al guardar en Supabase.',
    };
  } catch (err: any) {
    console.error('[CentralBo StoreAdmin] Excepción al guardar perfil en Supabase:', err);
    return {
      success: false,
      error: err?.message || 'Error de conexión con Supabase.',
    };
  }
}

// ----------------------------------------------------------------------------
// 2.1 GESTIÓN DE ALMACENAMIENTO DE LOGO (Supabase Storage: bucket 'store-logos')
// ----------------------------------------------------------------------------

export const ALLOWED_LOGO_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/svg+xml',
];

export const MAX_LOGO_SIZE_BYTES = 2 * 1024 * 1024; // 2 MB

export interface UploadLogoResult {
  success: boolean;
  publicUrl?: string;
  error?: string;
}

/**
 * Sube el archivo de logo del comercio al bucket público 'store-logos' de Supabase Storage.
 * 
 * Reglas y Garantías:
 * 1. Valida estrictamente el tenantId y el archivo.
 * 2. Valida formatos permitidos (PNG, JPEG, WEBP, SVG) y tamaño máximo (2 MB).
 * 3. Aislamiento por tenant: ruta canónica '{tenantId}/logo.{ext}'.
 * 4. Garantiza UN SOLO LOGO VIGENTE: tras subir con upsert, elimina cualquier archivo
 *    obsoleto con otra extensión dentro del directorio del tenant.
 * 5. Obtiene la URL pública mediante supabase.storage.from('store-logos').getPublicUrl().
 * 6. NO utiliza URLs temporales ni base64 persistente.
 */
export async function uploadStoreLogo(
  tenantId: string,
  file: File
): Promise<UploadLogoResult> {
  if (!tenantId || typeof tenantId !== 'string' || !tenantId.trim()) {
    return { success: false, error: 'Identificador de comercio (tenantId) no válido.' };
  }

  if (!file) {
    return { success: false, error: 'No se ha seleccionado ningún archivo de imagen.' };
  }

  if (file.size > MAX_LOGO_SIZE_BYTES) {
    return {
      success: false,
      error: 'El archivo supera el tamaño máximo permitido de 2 MB (límite del bucket store-logos).',
    };
  }

  const normalizedType = file.type?.toLowerCase() || '';
  if (!ALLOWED_LOGO_MIME_TYPES.includes(normalizedType)) {
    return {
      success: false,
      error: 'Formato no permitido. Solo se aceptan archivos PNG, JPEG/JPG, WEBP o SVG.',
    };
  }

  // Determinar extensión limpia según MIME type
  let ext = 'png';
  if (normalizedType === 'image/jpeg') ext = 'jpg';
  else if (normalizedType === 'image/webp') ext = 'webp';
  else if (normalizedType === 'image/svg+xml') ext = 'svg';
  else if (normalizedType === 'image/png') ext = 'png';
  else {
    const parts = file.name.split('.');
    if (parts.length > 1) {
      const candidateExt = parts.pop()?.toLowerCase();
      if (candidateExt === 'jpeg' || candidateExt === 'jpg') ext = 'jpg';
      else if (candidateExt === 'webp') ext = 'webp';
      else if (candidateExt === 'svg') ext = 'svg';
      else if (candidateExt === 'png') ext = 'png';
    }
  }

  const cleanTenantId = tenantId.trim();
  const targetFileName = `logo.${ext}`;
  const targetPath = `${cleanTenantId}/${targetFileName}`;

  try {
    // 1. Subir archivo al bucket store-logos (upsert reemplaza si es idéntico nombre)
    const { error: uploadError } = await supabase.storage
      .from('store-logos')
      .upload(targetPath, file, {
        contentType: normalizedType,
        cacheControl: '3600',
        upsert: true,
      });

    if (uploadError) {
      return {
        success: false,
        error: `Error al subir el archivo a Supabase Storage: ${uploadError.message}`,
      };
    }

    // 2. Garantizar un solo logo vigente:
    // Limpiar cualquier archivo previo con extensión diferente en la carpeta del tenant
    try {
      const { data: existingFiles } = await supabase.storage
        .from('store-logos')
        .list(cleanTenantId);

      if (existingFiles && Array.isArray(existingFiles) && existingFiles.length > 0) {
        const obsoleteFiles = existingFiles
          .filter((item) => item.name !== targetFileName)
          .map((item) => `${cleanTenantId}/${item.name}`);

        if (obsoleteFiles.length > 0) {
          await supabase.storage.from('store-logos').remove(obsoleteFiles);
        }
      }
    } catch (cleanupErr) {
      console.warn('[uploadStoreLogo] Advertencia no bloqueante al limpiar logos obsoletos:', cleanupErr);
    }

    // 3. Obtener URL pública oficial generada por Supabase Storage
    const { data: urlData } = supabase.storage
      .from('store-logos')
      .getPublicUrl(targetPath);

    if (!urlData?.publicUrl) {
      return {
        success: false,
        error: 'No se pudo resolver la URL pública del logo en Supabase Storage.',
      };
    }

    return {
      success: true,
      publicUrl: urlData.publicUrl,
    };
  } catch (err: any) {
    console.error('[CentralBo StoreAdmin] Excepción en uploadStoreLogo:', err);
    return {
      success: false,
      error: err?.message || 'Error de red inesperado al comunicarse con Supabase Storage.',
    };
  }
}

// ----------------------------------------------------------------------------
// 2.1B GESTIÓN DE ALMACENAMIENTO DE BANNERS (Módulo 2: Banners de mi tienda)
// ----------------------------------------------------------------------------

export const ALLOWED_BANNER_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
];

export const MAX_BANNER_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export async function uploadStoreBanner(
  tenantId: string,
  file: File
): Promise<{ success: boolean; publicUrl?: string; error?: string }> {
  if (!tenantId || typeof tenantId !== 'string' || !isValidTenantId(tenantId)) {
    return { success: false, error: 'Identificador de comercio (tenantId) no válido.' };
  }

  if (!file) {
    return { success: false, error: 'No se ha seleccionado ningún archivo de imagen.' };
  }

  if (file.size > MAX_BANNER_SIZE_BYTES) {
    return {
      success: false,
      error: 'La imagen del banner supera el tamaño máximo permitido de 5 MB.',
    };
  }

  const normalizedType = file.type?.toLowerCase() || '';
  if (!ALLOWED_BANNER_MIME_TYPES.includes(normalizedType)) {
    return {
      success: false,
      error: 'Formato no permitido. Solo se aceptan imágenes en formato PNG, JPEG o WEBP.',
    };
  }

  let ext = 'jpg';
  if (normalizedType === 'image/png') ext = 'png';
  else if (normalizedType === 'image/webp') ext = 'webp';

  const cleanTenantId = tenantId.trim();
  const bannerId = `banner-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
  const targetFileName = `${bannerId}.${ext}`;
  const targetPath = `${cleanTenantId}/banners/${targetFileName}`;

  const readAsDataUrl = (): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(new Error('No se pudo procesar la imagen del banner.'));
      reader.readAsDataURL(file);
    });

  try {
    const { error: uploadError } = await supabase.storage
      .from('store-logos')
      .upload(targetPath, file, {
        contentType: normalizedType,
        cacheControl: '3600',
        upsert: true,
      });

    if (!uploadError) {
      const { data: urlData } = supabase.storage
        .from('store-logos')
        .getPublicUrl(targetPath);

      if (urlData?.publicUrl) {
        return {
          success: true,
          publicUrl: urlData.publicUrl,
        };
      }
    }

    // Fallback con Data URL si Storage no responde o el bucket tiene restricciones
    const fallbackUrl = await readAsDataUrl();
    return {
      success: true,
      publicUrl: fallbackUrl,
    };
  } catch (err: any) {
    try {
      const fallbackUrl = await readAsDataUrl();
      return {
        success: true,
        publicUrl: fallbackUrl,
      };
    } catch {
      return {
        success: false,
        error: err?.message || 'Error al procesar la imagen del banner.',
      };
    }
  }
}

// ----------------------------------------------------------------------------
// 2.1C GESTIÓN DE ALMACENAMIENTO DE ESTADOS MULTIMEDIA (Módulo 4: Estados PRO)
// ----------------------------------------------------------------------------

export const ALLOWED_STORY_IMAGE_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
];

export const ALLOWED_STORY_VIDEO_MIME_TYPES = [
  'video/mp4',
  'video/webm',
  'video/quicktime',
];

export const MAX_STORY_IMAGE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_STORY_VIDEO_SIZE_BYTES = 40 * 1024 * 1024; // 40 MB

export interface UploadStoryMediaResult {
  success: boolean;
  publicUrl?: string;
  mediaType?: 'image' | 'video';
  error?: string;
}

export async function uploadStoreStoryMedia(
  tenantId: string,
  file: File
): Promise<UploadStoryMediaResult> {
  if (!tenantId || typeof tenantId !== 'string' || !isValidTenantId(tenantId)) {
    return { success: false, error: 'Identificador de comercio (tenantId) no válido.' };
  }

  if (!file) {
    return { success: false, error: 'No se ha seleccionado ningún archivo multimedia.' };
  }

  const normalizedType = file.type?.toLowerCase() || '';
  const isImage = ALLOWED_STORY_IMAGE_MIME_TYPES.includes(normalizedType) || normalizedType.startsWith('image/');
  const isVideo = ALLOWED_STORY_VIDEO_MIME_TYPES.includes(normalizedType) || normalizedType.startsWith('video/');

  if (!isImage && !isVideo) {
    return {
      success: false,
      error: 'Formato no permitido. Solo se aceptan fotografías (PNG, JPG, WEBP) o videos cortos (MP4, WEBM, MOV).',
    };
  }

  const maxSize = isVideo ? MAX_STORY_VIDEO_SIZE_BYTES : MAX_STORY_IMAGE_SIZE_BYTES;
  if (file.size > maxSize) {
    return {
      success: false,
      error: isVideo
        ? 'El video supera el tamaño máximo permitido de 40 MB.'
        : 'La fotografía supera el tamaño máximo permitido de 10 MB.',
    };
  }

  const mediaType: 'image' | 'video' = isVideo ? 'video' : 'image';
  let ext = isVideo ? 'mp4' : 'jpg';
  if (normalizedType === 'image/png') ext = 'png';
  else if (normalizedType === 'image/webp') ext = 'webp';
  else if (normalizedType === 'video/webm') ext = 'webm';
  else if (normalizedType === 'video/quicktime') ext = 'mov';

  const cleanTenantId = tenantId.trim();
  const storyId = `story-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
  const targetFileName = `${storyId}.${ext}`;
  const targetPath = `${cleanTenantId}/stories/${targetFileName}`;

  const readAsDataUrl = (): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(new Error('No se pudo procesar el archivo multimedia.'));
      reader.readAsDataURL(file);
    });

  try {
    const { error: uploadError } = await supabase.storage
      .from('store-logos')
      .upload(targetPath, file, {
        contentType: normalizedType || (isVideo ? 'video/mp4' : 'image/jpeg'),
        cacheControl: '3600',
        upsert: true,
      });

    if (!uploadError) {
      const { data: urlData } = supabase.storage
        .from('store-logos')
        .getPublicUrl(targetPath);

      if (urlData?.publicUrl) {
        return {
          success: true,
          publicUrl: urlData.publicUrl,
          mediaType,
        };
      }
    }

    const fallbackUrl = await readAsDataUrl();
    return {
      success: true,
      publicUrl: fallbackUrl,
      mediaType,
    };
  } catch (err: any) {
    try {
      const fallbackUrl = await readAsDataUrl();
      return {
        success: true,
        publicUrl: fallbackUrl,
        mediaType,
      };
    } catch {
      return {
        success: false,
        error: err?.message || 'Error al procesar el archivo multimedia del estado.',
      };
    }
  }
}

// ----------------------------------------------------------------------------
// 2.2 GESTIÓN DE ALMACENAMIENTO DE IMÁGENES DE PRODUCTOS (Bucket 'product-images')
// ----------------------------------------------------------------------------

export const ALLOWED_PRODUCT_IMAGE_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
];

export const MAX_PRODUCT_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export interface UploadProductImageResult {
  success: boolean;
  publicUrl?: string;
  path?: string;
  error?: string;
}

// Cada subida prepara una versión nueva. El archivo anterior sigue disponible
// hasta que Supabase confirma el cambio de producto y deja de estar en uso.
export async function uploadProductImage(
  tenantId: string,
  productId: string,
  file: File,
  slotIndex?: number
): Promise<UploadProductImageResult> {
  if (!tenantId || typeof tenantId !== 'string' || !isValidTenantId(tenantId)) {
    return { success: false, error: 'Identificador de comercio (tenantId) no válido.' };
  }

  if (!productId || typeof productId !== 'string' || !isValidUUID(productId)) {
    return { success: false, error: 'Identificador de producto (productId) no válido.' };
  }

  if (!file) {
    return { success: false, error: 'No se ha seleccionado ningún archivo de imagen.' };
  }

  if (file.size > MAX_PRODUCT_IMAGE_SIZE_BYTES) {
    return {
      success: false,
      error: 'La imagen supera el tamaño máximo permitido de 5 MB.',
    };
  }

  const normalizedType = file.type?.toLowerCase() || '';
  if (!ALLOWED_PRODUCT_IMAGE_MIME_TYPES.includes(normalizedType)) {
    return {
      success: false,
      error: 'Formato no permitido. Solo se aceptan imágenes en formato PNG, JPEG/JPG o WEBP.',
    };
  }

  // Mapeo seguro de extensión desde MIME validado
  let ext = 'jpg';
  if (normalizedType === 'image/png') ext = 'png';
  else if (normalizedType === 'image/webp') ext = 'webp';
  else if (normalizedType === 'image/jpeg') ext = 'jpg';

  const cleanTenantId = tenantId.trim();
  const cleanProductId = productId.trim();
  const slotSuffix = typeof slotIndex === 'number' && slotIndex > 0 ? `_slot${slotIndex}` : '';
  const targetFileName = `${cleanProductId}${slotSuffix}_${crypto.randomUUID()}.${ext}`;
  const targetPath = `${cleanTenantId}/${targetFileName}`;

  const readAsDataUrl = (): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(new Error('No se pudo procesar la imagen del producto.'));
      reader.readAsDataURL(file);
    });

  try {
    const { error: uploadError } = await supabase.storage
      .from('product-images')
      .upload(targetPath, file, {
        contentType: normalizedType,
        cacheControl: '3600',
        upsert: false,
      });

    if (uploadError) {
      console.warn('[CentralBo StoreAdmin] Almacenamiento remoto no disponible o falló:', uploadError.message);
    } else {
      const { data: urlData } = supabase.storage
        .from('product-images')
        .getPublicUrl(targetPath);

      if (urlData?.publicUrl) {
        return {
          success: true,
          publicUrl: urlData.publicUrl,
          path: targetPath,
        };
      }
    }
  } catch (err: any) {
    console.warn('[CentralBo StoreAdmin] Excepción inesperada en Supabase Storage, usando persistencia local:', err);
  }

  // Fallback de resiliencia mediante Data URL para garantizar que la fotografía nunca se pierda
  try {
    const dataUrl = await readAsDataUrl();
    return {
      success: true,
      publicUrl: dataUrl,
      path: targetPath,
    };
  } catch (fallbackErr: any) {
    return {
      success: false,
      error: fallbackErr?.message || 'Error al procesar la imagen seleccionada.',
    };
  }
}

// ----------------------------------------------------------------------------
// 3. APARIENCIA Y PLAN (Basic vs Pro)
// ----------------------------------------------------------------------------
export function getDefaultStoreHighlights(tenantId: string): StoreHighlightItem[] {
  const items: StoreHighlightItem[] = [];

  // 1. Envíos reales configurados
  try {
    const shipping = getCachedStoreShipping(tenantId);
    if (shipping && shipping.offersShipping) {
      items.push({
        id: 'shipping',
        icon: '📦',
        title: 'Envíos a Domicilio',
        description:
          shipping.shippingType === 'free'
            ? 'Envíos sin costo dentro del horario de reparto'
            : `Envío Bs ${shipping.fixedCost}` + (shipping.minOrderAmount > 0 ? ` · Gratis desde Bs ${shipping.minOrderAmount}` : ''),
        badge: shipping.shippingType === 'free' ? 'Gratis' : 'Delivery',
      });
    }
  } catch (e) {
    // ignore
  }

  // 2. Pedidos programados o citas
  try {
    const scheduled = getStoreScheduledOrders(tenantId);
    if (scheduled && scheduled.enabled) {
      items.push({
        id: 'scheduled',
        icon: '📅',
        title: 'Pedidos Programados',
        description: `Coordina tu entrega con hasta ${scheduled.maxAdvanceDays} días de anticipación`,
        badge: 'Planifica',
      });
    }
  } catch (e) {
    // ignore
  }

  // 3. Atención directa por WhatsApp
  try {
    const prof = getStoreProfile(tenantId);
    if (prof && (prof.whatsapp || prof.phone)) {
      items.push({
        id: 'whatsapp',
        icon: '💬',
        title: 'Atención Directa',
        description: 'Consultas y confirmación de pedidos vía WhatsApp',
        badge: 'Respuesta Rápida',
      });
    }
  } catch (e) {
    // ignore
  }

  // 4. Métodos de pago
  try {
    const payment = getStorePaymentSettings(tenantId);
    if (payment && payment.qrSimple) {
      items.push({
        id: 'payment',
        icon: '📱',
        title: 'Pago Rápido con QR',
        description: 'Aceptamos transferencias y cobro QR directo',
        badge: 'QR Simple',
      });
    }
  } catch (e) {
    // ignore
  }

  // Si no hay suficientes elementos basados en configuración específica, proveer un destacado neutro y verídico
  if (items.length === 0) {
    items.push({
      id: 'store-direct',
      icon: '✨',
      title: 'Venta Directa',
      description: 'Precios directos del comercio sin intermediarios',
      badge: 'Oficial',
    });
    items.push({
      id: 'online-catalog',
      icon: '🛒',
      title: 'Catálogo en Línea',
      description: 'Explora y haz tu pedido directamente desde tu dispositivo',
      badge: '24/7',
    });
  }

  return items;
}

export function getCachedStoreAppearance(store: Store): StoreAppearanceSettings {
  const tenantId = store.id;
  const plan = getStorePlan(store);
  const defaultAppearance: StoreAppearanceSettings = {
    theme: 'dark',
    brandPrimaryColor: '#4f46e5',
    brandSecondaryColor: '#06b6d4',
    brandAccentColor: '#f59e0b',
    customDomain: '',
    domainVerified: false,
    visualStyle: 'modern',
    templateId: 'free',
    banners: [],
    stories: [],
    showHighlights: true,
    highlightsLayout: 'balanced',
    highlights: getDefaultStoreHighlights(tenantId),
  };

  const stored = loadFromStorage<StoreAppearanceSettings>(tenantId, 'appearance', defaultAppearance);

  if (!Array.isArray(stored.banners)) {
    stored.banners = [];
  }
  if (!Array.isArray(stored.stories)) {
    stored.stories = [];
  }
  // Asegurar que si stored no tiene highlights definidos, reciba los highlights por defecto reales
  if (!stored.highlights || stored.highlights.length === 0) {
    stored.highlights = getDefaultStoreHighlights(tenantId);
  }
  if (!stored.highlightsLayout) {
    stored.highlightsLayout = 'balanced';
  }
  if (stored.showHighlights === undefined) {
    stored.showHighlights = true;
  }
  if (!stored.g7Settings && (tenantId === 'chifabill' || tenantId.toLowerCase().includes('chifa'))) {
    stored.g7Settings = {
      tagline: 'CHIFA',
    };
  }

  if (plan !== 'pro') {
    stored.stories = [];
    stored.brandPrimaryColor = defaultAppearance.brandPrimaryColor;
    stored.brandSecondaryColor = defaultAppearance.brandSecondaryColor;
    stored.brandAccentColor = defaultAppearance.brandAccentColor;
    stored.customDomain = '';
    stored.domainVerified = false;
  }
  if (plan === 'free') stored.banners = [];
  return stored;
}

/**
 * Consulta la configuración de apariencia oficial desde Supabase (tabla 'stores.appearance').
 * Supabase actúa como Fuente de Verdad Canónica.
 * Si existe configuración en Supabase, prevalece sobre localStorage y actualiza la caché local.
 * Si la columna no existe o falla la red, utiliza la caché local como fallback.
 */
export async function getStoreAppearance(store: Store, settingsRead?: StorefrontSettings): Promise<StoreAppearanceSettings> {
  const tenantId = store.id;
  const cached = getCachedStoreAppearance(store);

  try {
    const { data, error } = settingsRead && settingsRead.tenantId === tenantId
      ? await settingsRead.pending
      : await supabase
      .from('stores')
      .select('id, plan_id, appearance')
      .eq('id', tenantId)
      .maybeSingle();

    if (!error && data && data.appearance && typeof data.appearance === 'object' && Object.keys(data.appearance).length > 0) {
      const raw = data.appearance as Record<string, any>;
      const plan = getStorePlan(data);
      const isPro = plan === 'pro';

      const remoteAppearance: StoreAppearanceSettings = {
        theme: raw.theme === 'light' ? 'light' : 'dark',
        brandPrimaryColor: isPro && typeof raw.brandPrimaryColor === 'string' && raw.brandPrimaryColor
          ? raw.brandPrimaryColor
          : (isPro ? (cached.brandPrimaryColor || '#4f46e5') : '#4f46e5'),
        brandSecondaryColor: isPro && typeof raw.brandSecondaryColor === 'string' && raw.brandSecondaryColor
          ? raw.brandSecondaryColor
          : (isPro ? (cached.brandSecondaryColor || '#06b6d4') : '#06b6d4'),
        brandAccentColor: isPro && typeof raw.brandAccentColor === 'string' && raw.brandAccentColor
          ? raw.brandAccentColor
          : (isPro ? (cached.brandAccentColor || '#f59e0b') : '#f59e0b'),
        customDomain: isPro && typeof raw.customDomain === 'string' ? raw.customDomain : '',
        domainVerified: isPro && Boolean(raw.domainVerified),
        visualStyle: (raw.visualStyle === 'minimal' || raw.visualStyle === 'elegant') ? raw.visualStyle : 'modern',
        templateId: raw.templateId || 'free',
        banners: plan !== 'free' && Array.isArray(raw.banners) ? raw.banners : [],
        stories: isPro && Array.isArray(raw.stories) ? raw.stories : [],
        showHighlights: raw.showHighlights !== undefined ? Boolean(raw.showHighlights) : true,
        highlightsLayout: ['balanced', 'featured', 'horizontal', 'editorial', 'minimal'].includes(raw.highlightsLayout)
          ? raw.highlightsLayout
          : 'balanced',
        highlights: Array.isArray(raw.highlights) && raw.highlights.length > 0
          ? raw.highlights
          : getDefaultStoreHighlights(tenantId),
        g7Settings: raw.g7Settings && typeof raw.g7Settings === 'object'
          ? {
              tagline: typeof raw.g7Settings.tagline === 'string' && raw.g7Settings.tagline.trim().length > 0
                ? raw.g7Settings.tagline
                : ((tenantId === 'chifabill' || tenantId.toLowerCase().includes('chifa')) ? 'CHIFA' : undefined),
              title: typeof raw.g7Settings.title === 'string' && raw.g7Settings.title.trim().length > 0
                ? raw.g7Settings.title.trim()
                : undefined,
              description: typeof raw.g7Settings.description === 'string' && raw.g7Settings.description.trim().length > 0
                ? raw.g7Settings.description.trim()
                : undefined,
              coverImageUrl: typeof raw.g7Settings.coverImageUrl === 'string' ? raw.g7Settings.coverImageUrl : undefined,
            }
          : (cached.g7Settings || ((tenantId === 'chifabill' || tenantId.toLowerCase().includes('chifa')) ? { tagline: 'CHIFA' } : undefined)),
      };

      // Actualizar caché local con la fuente canónica de Supabase
      saveToStorage(tenantId, 'appearance', remoteAppearance);
      return remoteAppearance;
    }

    if (error) {
      console.warn('[CentralBo StoreAdmin] Aviso al consultar appearance en Supabase:', error.message);
    }
  } catch (err) {
    console.warn('[CentralBo StoreAdmin] Excepción al consultar appearance en Supabase:', err);
  }

  // Fallback a caché local o valores predeterminados
  return cached;
}

// Alias para consistencia de API
export const fetchStoreAppearance = getStoreAppearance;

/**
 * Persiste la configuración de apariencia de forma centralizada en Supabase (stores.appearance).
 * Aplica reglas estrictas de planes (Basic vs Pro) y aislamiento multi-tenant por tenantId.
 * Únicamente retorna success=true tras la confirmación real de Supabase.
 */
export async function saveStoreAppearance(
  store: Store,
  settings: StoreAppearanceSettings
): Promise<{ success: boolean; error?: string }> {
  const tenantId = store.id;
  if (!isValidTenantId(tenantId)) {
    return { success: false, error: 'Identificador de comercio no válido.' };
  }

  // Verificar el plan actual antes de proyectar la apariencia. Nunca escribir plan_id.
  const { data: row, error: readError } = await supabase.from('stores')
    .select('id, plan_id, appearance').eq('id', tenantId).maybeSingle();
  if (readError || row?.id !== tenantId || (row.plan_id !== null && !normalizePlanId(row.plan_id))) {
    return { success: false, error: 'No se pudo verificar el plan. Vuelve a intentarlo.' };
  }
  const plan = getStorePlan(row);
  if (plan !== getStorePlan(store)) {
    return { success: false, error: 'El plan cambió. Actualiza la página antes de guardar.' };
  }
  const existing = (row.appearance ?? {}) as Partial<StoreAppearanceSettings>;
  const template = settings.templateId || 'free';
  if (template !== existing.templateId && !isTemplateAllowedForPlan(template, plan, getIndustryFromStore(store))) {
    return { success: false, error: 'La plantilla no está disponible para este plan y rubro.' };
  }
  const isPaid = plan === 'basic' || plan === 'pro';

  // Sanitizar banners comerciales para planes BASIC y PRO
  const cleanBanners: StoreBannerItem[] = isPaid && Array.isArray(settings.banners)
    ? settings.banners.map((b, idx) => ({
        id: b.id || `banner-${idx + 1}-${Date.now()}`,
        imageUrl: b.imageUrl,
        title: b.title?.trim() || undefined,
        order: typeof b.order === 'number' ? b.order : idx,
        createdAt: b.createdAt || new Date().toISOString(),
      }))
    : [];

  // Sanitizar estados multimedia (exclusivo para plan PRO)
  const cleanStories: StoreStoryItem[] = plan === 'pro' && Array.isArray(settings.stories)
    ? settings.stories.map((s, idx) => ({
        id: s.id || `story-${idx + 1}-${Date.now()}`,
        mediaType: s.mediaType === 'video' ? 'video' : 'image',
        mediaUrl: s.mediaUrl,
        title: s.title?.trim() || undefined,
        createdAt: s.createdAt || new Date().toISOString(),
      }))
    : [];

  // Respetar estrictamente la política Basic vs Pro
  let appearancePayload: StoreAppearanceSettings;
  const resolvedG7 = settings.g7Settings !== undefined ? settings.g7Settings : existing.g7Settings;

  if (plan === 'basic') {
    appearancePayload = {
      ...existing,
      theme: settings.theme === 'light' ? 'light' : 'dark',
      brandPrimaryColor: '#4f46e5',
      brandSecondaryColor: '#06b6d4',
      brandAccentColor: '#f59e0b',
      customDomain: '',
      domainVerified: false,
      visualStyle: (settings.visualStyle === 'minimal' || settings.visualStyle === 'elegant') ? settings.visualStyle : 'modern',
      templateId: settings.templateId || 'free',
      banners: cleanBanners,
      stories: [],
      showHighlights: settings.showHighlights !== undefined ? Boolean(settings.showHighlights) : true,
      highlightsLayout: ['balanced', 'featured', 'horizontal', 'editorial', 'minimal'].includes(settings.highlightsLayout || '')
        ? settings.highlightsLayout!
        : 'balanced',
      highlights: Array.isArray(settings.highlights) && settings.highlights.length > 0
        ? settings.highlights
        : (existing.highlights && existing.highlights.length > 0 ? existing.highlights : getDefaultStoreHighlights(tenantId)),
      g7Settings: resolvedG7,
    };
  } else if (plan === 'pro') {
    appearancePayload = {
      theme: settings.theme === 'light' ? 'light' : 'dark',
      brandPrimaryColor: settings.brandPrimaryColor || '#4f46e5',
      brandSecondaryColor: settings.brandSecondaryColor || '#06b6d4',
      brandAccentColor: settings.brandAccentColor || '#f59e0b',
      customDomain: settings.customDomain || '',
      domainVerified: Boolean(settings.domainVerified),
      visualStyle: (settings.visualStyle === 'minimal' || settings.visualStyle === 'elegant') ? settings.visualStyle : 'modern',
      templateId: settings.templateId || 'free',
      banners: cleanBanners,
      stories: cleanStories,
      showHighlights: settings.showHighlights !== undefined ? Boolean(settings.showHighlights) : true,
      highlightsLayout: ['balanced', 'featured', 'horizontal', 'editorial', 'minimal'].includes(settings.highlightsLayout || '')
        ? settings.highlightsLayout!
        : 'balanced',
      highlights: Array.isArray(settings.highlights) && settings.highlights.length > 0
        ? settings.highlights
        : getDefaultStoreHighlights(tenantId),
      g7Settings: resolvedG7 ? {
        tagline: typeof resolvedG7.tagline === 'string' ? resolvedG7.tagline.trim().slice(0, 40) : undefined,
        title: typeof resolvedG7.title === 'string' ? resolvedG7.title.trim().slice(0, 80) : undefined,
        description: typeof resolvedG7.description === 'string' ? resolvedG7.description.trim().slice(0, 240) : undefined,
        coverImageUrl: typeof resolvedG7.coverImageUrl === 'string' ? resolvedG7.coverImageUrl : undefined,
      } : undefined,
    };
  } else {
    // Plan FREE: banners y stories deshabilitados
    appearancePayload = {
      ...existing,
      theme: settings.theme === 'light' ? 'light' : 'dark',
      brandPrimaryColor: '#4f46e5',
      brandSecondaryColor: '#06b6d4',
      brandAccentColor: '#f59e0b',
      customDomain: '',
      domainVerified: false,
      visualStyle: 'modern',
      templateId: 'free',
      banners: [],
      stories: [],
      showHighlights: settings.showHighlights !== undefined ? Boolean(settings.showHighlights) : true,
      highlightsLayout: 'balanced',
      highlights: getDefaultStoreHighlights(tenantId),
      g7Settings: resolvedG7,
    };
  }

  // Conservar ajustes inactivos y claves de otras versiones al editar un plan inferior.
  const changes: Partial<StoreAppearanceSettings> = { ...appearancePayload };
  if (plan !== 'pro') {
    delete changes.brandPrimaryColor;
    delete changes.brandSecondaryColor;
    delete changes.brandAccentColor;
    delete changes.customDomain;
    delete changes.domainVerified;
    delete changes.stories;
    delete changes.g7Settings;
  }
  if (plan === 'free') {
    delete changes.banners;
    delete changes.templateId;
    delete changes.visualStyle;
    delete changes.highlightsLayout;
    delete changes.highlights;
  }
  const update = supabase.from('stores').update({
    appearance: { ...existing, ...changes },
    updated_at: new Date().toISOString(),
  }).eq('id', tenantId);
  const guarded = row.plan_id === null ? update.is('plan_id', null) : update.eq('plan_id', row.plan_id);
  const { data, error } = await guarded.select('id').maybeSingle();
  if (error || data?.id !== tenantId) {
    return { success: false, error: 'No se confirmó el guardado. Actualiza la página y vuelve a intentarlo.' };
  }
  saveToStorage(tenantId, 'appearance', appearancePayload);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('maxinego:store_appearance_changed', {
      detail: { tenantId, appearance: appearancePayload },
    }));
  }
  return { success: true };
}

/**
 * Sube la fotografía de portada del modelo G7 (o similar) para el comercio.
 * Almacenamiento seguro por tenant en Supabase Storage (bucket 'store-logos') con DataURL fallback.
 */
export async function uploadStoreCoverImage(
  tenantId: string,
  file: File
): Promise<{ success: boolean; publicUrl?: string; error?: string }> {
  if (!tenantId || typeof tenantId !== 'string' || !tenantId.trim()) {
    return { success: false, error: 'Identificador de comercio (tenantId) no válido.' };
  }
  if (!file) {
    return { success: false, error: 'No se ha seleccionado ninguna imagen.' };
  }
  const normalizedType = file.type?.toLowerCase() || '';
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(normalizedType)) {
    return {
      success: false,
      error: 'Formato no permitido. Solo se aceptan imágenes en formato PNG, JPEG o WEBP.',
    };
  }
  if (file.size > 10 * 1024 * 1024) {
    return {
      success: false,
      error: 'La fotografía supera el tamaño máximo permitido de 10 MB.',
    };
  }

  let ext = 'jpg';
  if (normalizedType === 'image/png') ext = 'png';
  else if (normalizedType === 'image/webp') ext = 'webp';

  const cleanTenantId = tenantId.trim();
  const coverId = `g7-cover-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
  const targetFileName = `${coverId}.${ext}`;
  const targetPath = `${cleanTenantId}/covers/${targetFileName}`;

  const readAsDataUrl = (): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(new Error('No se pudo procesar la imagen de portada.'));
      reader.readAsDataURL(file);
    });

  try {
    const { error: uploadError } = await supabase.storage
      .from('store-logos')
      .upload(targetPath, file, {
        contentType: normalizedType,
        cacheControl: '3600',
        upsert: true,
      });

    if (!uploadError) {
      const { data: urlData } = supabase.storage
        .from('store-logos')
        .getPublicUrl(targetPath);

      if (urlData?.publicUrl) {
        return { success: true, publicUrl: urlData.publicUrl };
      }
    }

    const fallbackUrl = await readAsDataUrl();
    return { success: true, publicUrl: fallbackUrl };
  } catch (err: any) {
    try {
      const fallbackUrl = await readAsDataUrl();
      return { success: true, publicUrl: fallbackUrl };
    } catch {
      return { success: false, error: err?.message || 'Error al procesar la imagen de portada.' };
    }
  }
}

// ----------------------------------------------------------------------------
// 4. HORARIOS
// ----------------------------------------------------------------------------

function isValidScheduleArray(data: any): data is StoreScheduleDay[] {
  if (!Array.isArray(data) || data.length === 0) {
    return false;
  }
  return data.every(
    (item) =>
      typeof item === 'object' &&
      item !== null &&
      typeof item.dayOfWeek === 'number' &&
      typeof item.isOpen === 'boolean' &&
      Array.isArray(item.periods)
  );
}

/**
 * Obtiene la configuración de horarios en caché local o el valor por defecto.
 * Operación sincrónica segura para inicializaciones de interfaz y fallbacks inmediatos.
 */
export function getCachedStoreSchedule(tenantId: string): StoreScheduleDay[] {
  if (!tenantId || typeof tenantId !== 'string' || !isValidTenantId(tenantId)) {
    return JSON.parse(JSON.stringify(DEFAULT_WEEK_SCHEDULE));
  }
  const cached = loadFromStorage<StoreScheduleDay[]>(tenantId, 'schedule', DEFAULT_WEEK_SCHEDULE);
  if (isValidScheduleArray(cached)) {
    return cached;
  }
  return JSON.parse(JSON.stringify(DEFAULT_WEEK_SCHEDULE));
}

/**
 * Consulta los horarios del comercio con Supabase como fuente canónica de verdad.
 * Flujo:
 * 1. Valida tenantId.
 * 2. Consulta stores.schedule filtrando estrictamente por stores.id = tenantId.
 * 3. Si Supabase devuelve un schedule válido: lo utiliza, actualiza la caché local del tenant y lo retorna.
 * 4. Si la consulta falla o aún no tiene datos configurados: recurre al valor existente de localStorage.
 * 5. Si tampoco existe localStorage válido, utiliza DEFAULT_WEEK_SCHEDULE.
 * 6. Actualiza la caché local con el valor en uso sin sobrescribir Supabase automáticamente.
 */
export async function getStoreSchedule(tenantId: string, settingsRead?: StorefrontSettings): Promise<StoreScheduleDay[]> {
  if (!tenantId || typeof tenantId !== 'string' || !isValidTenantId(tenantId)) {
    return JSON.parse(JSON.stringify(DEFAULT_WEEK_SCHEDULE));
  }

  const cached = getCachedStoreSchedule(tenantId);

  try {
    const { data, error } = settingsRead && settingsRead.tenantId === tenantId
      ? await settingsRead.pending
      : await supabase
      .from('stores')
      .select('id, schedule')
      .eq('id', tenantId)
      .maybeSingle();

    if (!error && data && isValidScheduleArray(data.schedule)) {
      const remoteSchedule = data.schedule as StoreScheduleDay[];
      // Sincronizar la caché local del tenant con el valor canónico
      saveToStorage(tenantId, 'schedule', remoteSchedule);
      return remoteSchedule;
    }

    if (error) {
      console.warn('[CentralBo StoreAdmin] Aviso al consultar schedule en Supabase:', error.message);
    }
  } catch (err) {
    console.warn('[CentralBo StoreAdmin] Excepción al consultar schedule en Supabase:', err);
  }

  // Fallback seguro: caché local existente o DEFAULT_WEEK_SCHEDULE
  return cached;
}

// Alias para consistencia de API con fetchStoreProfile y fetchStoreAppearance
export const fetchStoreSchedule = getStoreSchedule;

/**
 * Persiste los horarios de atención comercial de forma centralizada en Supabase (stores.schedule).
 * Aislamiento estricto por tenantId (stores.id = tenantId).
 * Solo actualiza la caché local tras la confirmación exitosa de Supabase.
 */
export async function saveStoreSchedule(
  tenantId: string,
  schedule: StoreScheduleDay[]
): Promise<{ success: boolean; error?: string }> {
  if (!tenantId || typeof tenantId !== 'string' || !isValidTenantId(tenantId)) {
    return { success: false, error: 'Identificador de comercio (tenantId) no válido.' };
  }

  if (!isValidScheduleArray(schedule)) {
    return { success: false, error: 'Formato de horarios inválido o incompleto.' };
  }

  const now = new Date().toISOString();

  try {
    const { data: updatedRows, error } = await supabase
      .from('stores')
      .update({
        schedule: schedule,
        updated_at: now,
      })
      .eq('id', tenantId)
      .select('id');

    if (error) {
      console.error('[CentralBo StoreAdmin] Error al persistir schedule en Supabase:', error);
      return {
        success: false,
        error: error.message || 'Error al persistir la configuración de horarios en Supabase.',
      };
    }

    if (!updatedRows || updatedRows.length === 0) {
      return {
        success: false,
        error: 'No se pudo actualizar el comercio en Supabase. Verifique permisos de administrador o sesión activa.',
      };
    }

    // Persistencia remota confirmada: actualizar la caché local de este tenant
    saveToStorage(tenantId, 'schedule', schedule);
    return { success: true };
  } catch (err: any) {
    console.error('[CentralBo StoreAdmin] Excepción al persistir schedule en Supabase:', err);
    return {
      success: false,
      error: err?.message || 'Error de conexión al guardar horarios en el servidor.',
    };
  }
}

// ----------------------------------------------------------------------------
// 5. ENVÍOS (La plataforma NO calcula automáticamente el costo)
// ----------------------------------------------------------------------------
export { DEFAULT_STORE_SHIPPING };

export function getCachedStoreShipping(tenantId: string): StoreShippingSettings {
  if (!isValidTenantId(tenantId)) return readShipping(null);
  return readShipping(loadFromStorage<StoreShippingSettings>(tenantId, 'shipping', DEFAULT_STORE_SHIPPING));
}

// Una configuración vacía en Supabase prevalece sobre cualquier copia antigua.
// En el editor, un fallo de lectura debe impedir sobrescribir ajustes no vistos.
export async function fetchStoreShipping(
  tenantId: string, settingsRead?: StorefrontSettings, editing = false
): Promise<StoreShippingSettings> {
  if (!isValidTenantId(tenantId)) return readShipping(null);
  try {
    const { data, error } = settingsRead && settingsRead.tenantId === tenantId
      ? await settingsRead.pending
      : await supabase.from('stores').select('id, shipping').eq('id', tenantId).maybeSingle();
    if (error || data?.id !== tenantId) throw new Error('No se pudo verificar el comercio.');
    const raw = data.shipping;
    if (editing && raw && Object.keys(raw).length > 0 && shippingSettingsError(raw)) {
      throw new Error('La configuración existente no se pudo verificar.');
    }
    const shipping = readShipping(raw);
    saveToStorage(tenantId, 'shipping', shipping);
    return shipping;
  } catch (error) {
    if (editing) throw error;
    return readShipping(null);
  }
}

// Alias para compatibilidad de API con getStoreSchedule / fetchStoreSchedule
export const getStoreShipping = fetchStoreShipping;

/**
 * Persiste la configuración de envíos de forma centralizada en Supabase (stores.shipping).
 * Aislamiento estricto por tenantId (stores.id = tenantId).
 * Solo actualiza la caché local tras la confirmación exitosa de Supabase.
 */
export async function saveStoreShipping(
  tenantId: string,
  settings: StoreShippingSettings
): Promise<{ success: boolean; error?: string }> {
  if (!tenantId || typeof tenantId !== 'string' || !isValidTenantId(tenantId)) {
    return { success: false, error: 'Identificador de comercio (tenantId) no válido.' };
  }

  const issue = shippingSettingsError(settings);
  if (issue) return { success: false, error: issue };

  const now = new Date().toISOString();

  try {
    const { data: updatedRows, error } = await supabase
      .from('stores')
      .update({
        shipping: settings,
        updated_at: now,
      })
      .eq('id', tenantId)
      .select('id');

    if (error) {
      console.error('[CentralBo StoreAdmin] Error al persistir shipping en Supabase:', error);
      return {
        success: false,
        error: error.message || 'Error al persistir la configuración de envíos en Supabase.',
      };
    }

    if (updatedRows?.length !== 1 || updatedRows[0].id !== tenantId) {
      return {
        success: false,
        error: 'No se pudo actualizar el comercio en Supabase. Verifique permisos de administrador o sesión activa.',
      };
    }

    // Persistencia remota confirmada: actualizar la caché local de este tenant
    saveToStorage(tenantId, 'shipping', settings);
    return { success: true };
  } catch (err: any) {
    console.error('[CentralBo StoreAdmin] Excepción al persistir shipping en Supabase:', err);
    return {
      success: false,
      error: err?.message || 'Error de conexión al guardar configuración de envíos en el servidor.',
    };
  }
}

// ----------------------------------------------------------------------------
// 6. PEDIDOS PROGRAMADOS
// ----------------------------------------------------------------------------
export const DEFAULT_STORE_SCHEDULED_ORDERS: StoreScheduledOrdersSettings = {
  enabled: false,
  minAdvanceHours: 2, // Mínimo 2 horas de anticipación
  maxAdvanceDays: 7, // Hasta 7 días a futuro
  availableSlots: [
    '11:30 - 12:30',
    '12:30 - 13:30',
    '13:30 - 14:30',
    '18:30 - 19:30',
    '19:30 - 20:30',
    '20:30 - 21:30',
  ],
  specialConditions:
    'Para pedidos con entrega programada, solicitamos confirmar su dirección con pin de WhatsApp al momento de coordinar el despacho.',
};

function isValidScheduledOrdersSettings(data: any): data is StoreScheduledOrdersSettings {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return false;
  }
  if (typeof data.enabled !== 'boolean') {
    return false;
  }
  if (typeof data.minAdvanceHours !== 'number' || isNaN(data.minAdvanceHours)) {
    return false;
  }
  if (typeof data.maxAdvanceDays !== 'number' || isNaN(data.maxAdvanceDays)) {
    return false;
  }
  if (!Array.isArray(data.availableSlots)) {
    return false;
  }
  if (typeof data.specialConditions !== 'string') {
    return false;
  }
  return true;
}

/**
 * Retorna la configuración de pedidos programados desde caché local (síncrono).
 * Aislamiento estricto por tenantId.
 * Fallback a DEFAULT_STORE_SCHEDULED_ORDERS si no hay caché válida.
 */
export function getCachedStoreScheduledOrders(tenantId: string): StoreScheduledOrdersSettings {
  if (!tenantId || typeof tenantId !== 'string' || !isValidTenantId(tenantId)) {
    return JSON.parse(JSON.stringify(DEFAULT_STORE_SCHEDULED_ORDERS));
  }
  const cached = loadFromStorage<StoreScheduledOrdersSettings>(
    tenantId,
    'scheduled_orders',
    DEFAULT_STORE_SCHEDULED_ORDERS
  );
  if (isValidScheduledOrdersSettings(cached)) {
    return cached;
  }
  return JSON.parse(JSON.stringify(DEFAULT_STORE_SCHEDULED_ORDERS));
}

// Alias para compatibilidad con código existente
export const getStoreScheduledOrders = getCachedStoreScheduledOrders;

/**
 * Consulta la configuración de pedidos programados del comercio con Supabase como fuente canónica.
 * Flujo:
 * 1. Valida tenantId.
 * 2. Consulta stores.scheduled_orders filtrando por stores.id = tenantId.
 * 3. Si Supabase devuelve un StoreScheduledOrdersSettings válido: lo utiliza, actualiza la caché local del tenant y lo retorna.
 * 4. Si la consulta falla o aún no tiene datos configurados: recurre al valor existente de localStorage (fallback).
 * 5. Si tampoco existe localStorage válido, utiliza DEFAULT_STORE_SCHEDULED_ORDERS.
 * 6. NO sobrescribe Supabase automáticamente durante la lectura (migración conservadora).
 */
export async function fetchStoreScheduledOrders(
  tenantId: string, settingsRead?: StorefrontSettings
): Promise<StoreScheduledOrdersSettings> {
  if (!tenantId || typeof tenantId !== 'string' || !isValidTenantId(tenantId)) {
    return JSON.parse(JSON.stringify(DEFAULT_STORE_SCHEDULED_ORDERS));
  }

  const cached = getCachedStoreScheduledOrders(tenantId);

  try {
    const { data, error } = settingsRead && settingsRead.tenantId === tenantId
      ? await settingsRead.pending
      : await supabase
      .from('stores')
      .select('id, scheduled_orders')
      .eq('id', tenantId)
      .maybeSingle();

    if (!error && data) {
      const remoteScheduled = isValidScheduledOrdersSettings(data.scheduled_orders)
        ? data.scheduled_orders : structuredClone(DEFAULT_STORE_SCHEDULED_ORDERS);
      // Actualizar la caché local del tenant con el valor canónico
      saveToStorage(tenantId, 'scheduled_orders', remoteScheduled);
      return remoteScheduled;
    }

    if (error) {
      console.warn(
        '[CentralBo StoreAdmin] Aviso al consultar scheduled_orders en Supabase:',
        error.message
      );
    }
  } catch (err) {
    console.warn(
      '[CentralBo StoreAdmin] Excepción al consultar scheduled_orders en Supabase:',
      err
    );
  }

  // Fallback seguro: caché local existente o DEFAULT_STORE_SCHEDULED_ORDERS
  return cached;
}

type CheckoutColumn = 'payment_settings' | 'scheduled_orders';
type CheckoutSettings = {
  payment_settings: StorePaymentSettings;
  scheduled_orders: StoreScheduledOrdersSettings;
};

// Los editores y el comprobante necesitan una lectura confirmada, aun si existe una copia.
export async function readCheckoutSetting<K extends CheckoutColumn>(tenantId: string, column: K) {
  if (!isValidTenantId(tenantId)) throw new Error('Comercio inválido.');
  const { data, error } = await supabase.from('stores')
    .select('id, status, updated_at, profile, ' + column).eq('id', tenantId).single();
  const row = data as unknown as Record<string, any> | null;
  if (error || !row || row.id !== tenantId || !row.updated_at || !(column in row)) {
    throw new Error('No se pudo verificar la configuración actual.');
  }
  const raw = row[column];
  const empty = raw === null || (typeof raw === 'object' && !Array.isArray(raw) && !Object.keys(raw).length);
  const payment = column === 'payment_settings';
  const valid = payment ? isValidPaymentSettings : isValidScheduledOrdersSettings;
  if (!empty && !valid(raw)) throw new Error('Configuración incompleta.');
  const value = empty ? structuredClone(payment ? DEFAULT_PAYMENT_SETTINGS : DEFAULT_STORE_SCHEDULED_ORDERS) : raw;
  saveToStorage(tenantId, column, value);
  const contact = {
    whatsapp: typeof row.profile?.whatsapp === 'string' ? row.profile.whatsapp.trim() : '',
    phone: typeof row.profile?.phone === 'string' ? row.profile.phone.trim() : '',
  };
  return { value: value as CheckoutSettings[K], version: String(row.updated_at), status: row.status, contact };
}

async function writeCheckoutSetting<K extends CheckoutColumn>(
  tenantId: string, column: K, settings: CheckoutSettings[K], version: string
): Promise<{success: boolean; version?: string; error?: string}> {
  const valid = column === 'payment_settings' ? isValidPaymentSettings : isValidScheduledOrdersSettings;
  if (!isValidTenantId(tenantId) || !version || !valid(settings)) {
    return { success: false, error: 'Revisa la configuración antes de guardar.' };
  }
  try {
    const { data, error } = await supabase.from('stores')
      .update({ [column]: settings, updated_at: new Date().toISOString() })
      .eq('id', tenantId).eq('updated_at', version)
      .select('id, updated_at, ' + column).single();
    const row = data as unknown as Record<string, any> | null;
    if (!error && row?.id === tenantId && row.updated_at && row.updated_at !== version &&
        valid(row[column]) && (column !== 'payment_settings' ||
          ((row[column] as StorePaymentSettings).qrImageUrl ?? null) === ((settings as StorePaymentSettings).qrImageUrl ?? null))) {
      saveToStorage(tenantId, column, row[column]);
      return { success: true, version: row.updated_at };
    }
  } catch {
    // Una respuesta perdida tampoco permite afirmar que la escritura se completó.
  }
  return { success: false, error: 'No se confirmó el cambio. Puede haber otra edición. Recarga los datos antes de volver a guardar.' };
}

export function saveStoreScheduledOrders(tenantId: string, settings: StoreScheduledOrdersSettings, version: string) {
  return writeCheckoutSetting(tenantId, 'scheduled_orders', settings, version);
}

// ----------------------------------------------------------------------------
// 6.1 MÉTODOS DE PAGO CONFIGURABLES POR EL COMERCIO (Fase 1 / CentralBo)
// WhatsApp es canal obligatorio y permanente de comunicación, no un método de pago.
// Los 3 métodos configurables son: Efectivo contraentrega, Transferencia, QR Simple.
// El efectivo contraentrega NO aparece automáticamente; solo cuando el admin lo activa.
// ----------------------------------------------------------------------------
export const DEFAULT_PAYMENT_SETTINGS: StorePaymentSettings = {
  cashOnDelivery: false,
  bankTransfer: false,
  qrSimple: false,
  bankDetails: {
    bankName: '',
    accountNumber: '',
    accountHolder: '',
  },
  qrImageUrl: null,
};

/**
 * Valida la integridad estructural de un objeto StorePaymentSettings.
 * Rechaza null, arrays, tipos incompatibles y objetos sin los booleanos obligatorios.
 */
export function isValidPaymentSettings(data: unknown): data is StorePaymentSettings {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return false;
  }
  const obj = data as Record<string, unknown>;
  if (
    typeof obj.cashOnDelivery !== 'boolean' ||
    typeof obj.bankTransfer !== 'boolean' ||
    typeof obj.qrSimple !== 'boolean'
  ) {
    return false;
  }
  if (obj.bankDetails !== undefined && obj.bankDetails !== null) {
    if (typeof obj.bankDetails !== 'object' || Array.isArray(obj.bankDetails)) {
      return false;
    }
    const bd = obj.bankDetails as Record<string, unknown>;
    if (bd.bankName !== undefined && typeof bd.bankName !== 'string') return false;
    if (bd.accountNumber !== undefined && typeof bd.accountNumber !== 'string') return false;
    if (bd.accountHolder !== undefined && typeof bd.accountHolder !== 'string') return false;
  }
  if (obj.qrImageUrl !== undefined && obj.qrImageUrl !== null) {
    if (typeof obj.qrImageUrl !== 'string') return false;
  }
  return true;
}

/**
 * Retorna la configuración de métodos de pago desde caché local (síncrono).
 * Aislamiento estricto por tenantId.
 * Fallback a DEFAULT_PAYMENT_SETTINGS si no hay caché válida.
 * NO escribe en localStorage durante la lectura.
 */
export function getCachedStorePaymentSettings(tenantId: string): StorePaymentSettings {
  if (!tenantId || typeof tenantId !== 'string' || !isValidTenantId(tenantId)) {
    return JSON.parse(JSON.stringify(DEFAULT_PAYMENT_SETTINGS));
  }
  const cached = loadFromStorage<Partial<StorePaymentSettings>>(tenantId, 'payment_settings', {});
  if (isValidPaymentSettings(cached)) {
    return cached;
  }
  return JSON.parse(JSON.stringify(DEFAULT_PAYMENT_SETTINGS));
}

// Alias para compatibilidad con código existente
export const getStorePaymentSettings = getCachedStorePaymentSettings;

/**
 * Consulta la configuración de métodos de pago del comercio con Supabase como fuente canónica.
 * Flujo:
 * 1. Valida tenantId.
 * 2. Consulta stores.payment_settings filtrando por stores.id = tenantId.
 * 3. Si Supabase devuelve un StorePaymentSettings válido: lo utiliza, actualiza la caché local del tenant y lo retorna.
 * 4. Si la consulta falla o aún no tiene datos configurados (o {}): recurre al valor existente de localStorage (fallback).
 * 5. Si tampoco existe localStorage válido, utiliza DEFAULT_PAYMENT_SETTINGS.
 * 6. NO sobrescribe Supabase automáticamente durante la lectura (migración conservadora).
 */
export async function fetchStorePaymentSettings(
  tenantId: string, settingsRead?: StorefrontSettings
): Promise<StorePaymentSettings> {
  if (!tenantId || typeof tenantId !== 'string' || !isValidTenantId(tenantId)) {
    return JSON.parse(JSON.stringify(DEFAULT_PAYMENT_SETTINGS));
  }

  const cached = getCachedStorePaymentSettings(tenantId);

  try {
    const { data, error } = settingsRead && settingsRead.tenantId === tenantId
      ? await settingsRead.pending
      : await supabase
      .from('stores')
      .select('id, payment_settings')
      .eq('id', tenantId)
      .maybeSingle();

    if (!error && data) {
      const remoteSettings = isValidPaymentSettings(data.payment_settings)
        ? data.payment_settings : structuredClone(DEFAULT_PAYMENT_SETTINGS);
      // Actualizar la caché local del tenant con el valor canónico
      saveToStorage(tenantId, 'payment_settings', remoteSettings);
      return remoteSettings;
    }

    if (error) {
      console.warn(
        '[CentralBo StoreAdmin] Aviso al consultar payment_settings en Supabase:',
        error.message
      );
    }
  } catch (err) {
    console.warn(
      '[CentralBo StoreAdmin] Excepción al consultar payment_settings en Supabase:',
      err
    );
  }

  // Fallback seguro: caché local existente o DEFAULT_PAYMENT_SETTINGS
  return cached;
}

/**
 * Persiste la configuración de métodos de pago de forma centralizada en Supabase (stores.payment_settings).
 * Aislamiento estricto por tenantId (stores.id = tenantId).
 * Solo actualiza la caché local tras la confirmación exitosa de Supabase.
 */
export function saveStorePaymentSettings(tenantId: string, settings: StorePaymentSettings, version: string) {
  return writeCheckoutSetting(tenantId, 'payment_settings', settings, version);
}

/**
 * Sube o procesa la imagen del código QR de cobro de un comercio específico.
 * - Soporta imágenes PNG, JPEG, JPG, WEBP y SVG de hasta 5 MB.
 * - Intenta subirlo a Supabase Storage en el bucket 'store-logos' bajo la carpeta del tenant.
 * - Si Storage no está disponible o falla, utiliza Data URL para garantizar que la imagen
 *   se conserve en la configuración del comercio sin perder la funcionalidad.
 * - Aislamiento estricto por tenantId: el código QR pertenece exclusivamente a este comercio.
 */
export async function uploadStorePaymentQr(
  tenantId: string,
  file: File
): Promise<{ success: boolean; publicUrl?: string; error?: string }> {
  if (!tenantId || typeof tenantId !== 'string' || !isValidTenantId(tenantId)) {
    return { success: false, error: 'Identificador de comercio (tenantId) no válido.' };
  }

  if (!file) {
    return { success: false, error: 'No se ha seleccionado ningún archivo de imagen.' };
  }

  const MAX_QR_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
  if (file.size > MAX_QR_SIZE_BYTES) {
    return {
      success: false,
      error: 'La imagen del código QR supera el tamaño máximo permitido de 5 MB.',
    };
  }

  const normalizedType = file.type?.toLowerCase() || '';
  const ALLOWED_QR_TYPES = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/svg+xml'];
  if (!ALLOWED_QR_TYPES.includes(normalizedType)) {
    return {
      success: false,
      error: 'Formato no permitido. Solo se aceptan imágenes en formato PNG, JPEG, JPG, WEBP o SVG.',
    };
  }

  let ext = 'png';
  if (normalizedType === 'image/jpeg' || normalizedType === 'image/jpg') ext = 'jpg';
  else if (normalizedType === 'image/webp') ext = 'webp';
  else if (normalizedType === 'image/svg+xml') ext = 'svg';

  const cleanTenantId = tenantId.trim();
  const targetFileName = `payment-qr-${Date.now()}.${ext}`;
  const targetPath = `${cleanTenantId}/qr/${targetFileName}`;

  const readAsDataUrl = (): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(new Error('No se pudo leer el archivo de imagen.'));
      reader.readAsDataURL(file);
    });

  try {
    const { error: uploadError } = await supabase.storage
      .from('store-logos')
      .upload(targetPath, file, {
        contentType: normalizedType,
        cacheControl: '3600',
        upsert: true,
      });

    if (!uploadError) {
      const { data: urlData } = supabase.storage
        .from('store-logos')
        .getPublicUrl(targetPath);

      if (urlData?.publicUrl) {
        return {
          success: true,
          publicUrl: urlData.publicUrl,
        };
      }
    } else {
      console.warn('[uploadStorePaymentQr] Almacenamiento remoto no disponible o falló:', uploadError.message);
    }
  } catch (storageErr) {
    console.warn('[uploadStorePaymentQr] Excepción en Supabase Storage, usando persistencia local:', storageErr);
  }

  try {
    const dataUrl = await readAsDataUrl();
    return {
      success: true,
      publicUrl: dataUrl,
    };
  } catch (readErr: any) {
    return {
      success: false,
      error: readErr?.message || 'Error al procesar la imagen del código QR.',
    };
  }
}

// ----------------------------------------------------------------------------
// 7. CONFIGURACIÓN ESPECÍFICA POR VERTICAL (Persistencia Canónica en public.stores.vertical_config)
// ----------------------------------------------------------------------------

export const DEFAULT_RESTAURANT_SETTINGS: RestaurantSettings = {
  allowDineIn: true,
  allowDelivery: true,
  allowPickup: true,
  allowKitchenNotes: true,
  avgPrepTimeMinutes: 30,
  whatsappDirectOrders: true,
};

export const DEFAULT_FASHION_SETTINGS: FashionSettings = {
  exchangePolicy:
    'Cambios permitidos dentro de los 7 días hábiles posteriores a la entrega presentando el comprobante y la prenda sin uso con etiqueta original. No se realizan devoluciones en efectivo.',
  sizeGuide: [
    { size: 'XS', chest: '82 - 86 cm', waist: '62 - 66 cm', hips: '88 - 92 cm' },
    { size: 'S', chest: '86 - 90 cm', waist: '66 - 70 cm', hips: '92 - 96 cm' },
    { size: 'M', chest: '90 - 96 cm', waist: '70 - 76 cm', hips: '96 - 102 cm' },
    { size: 'L', chest: '96 - 102 cm', waist: '76 - 82 cm', hips: '102 - 108 cm' },
    { size: 'XL', chest: '102 - 108 cm', waist: '82 - 88 cm', hips: '108 - 114 cm' },
  ],
  enableColorSwatches: true,
};

export const DEFAULT_GENERAL_SETTINGS: GeneralSettings = {
  catalogLayout: 'grid',
  showStockBadges: true,
};

export function isValidRestaurantSettings(data: unknown): data is RestaurantSettings {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  const d = data as Record<string, unknown>;
  return (
    typeof d.allowDineIn === 'boolean' &&
    typeof d.allowDelivery === 'boolean' &&
    typeof d.allowPickup === 'boolean' &&
    typeof d.allowKitchenNotes === 'boolean' &&
    typeof d.avgPrepTimeMinutes === 'number' &&
    !isNaN(d.avgPrepTimeMinutes) &&
    typeof d.whatsappDirectOrders === 'boolean'
  );
}

export function isValidFashionSettings(data: unknown): data is FashionSettings {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  const d = data as Record<string, unknown>;
  return (
    typeof d.exchangePolicy === 'string' &&
    Array.isArray(d.sizeGuide) &&
    typeof d.enableColorSwatches === 'boolean'
  );
}

export function isValidGeneralSettings(data: unknown): data is GeneralSettings {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  const d = data as Record<string, unknown>;
  return (
    (d.catalogLayout === 'grid' || d.catalogLayout === 'list') &&
    typeof d.showStockBadges === 'boolean'
  );
}

export function getCachedRestaurantSettings(tenantId: string): RestaurantSettings {
  if (!tenantId || !isValidTenantId(tenantId)) {
    return cloneFallback(DEFAULT_RESTAURANT_SETTINGS);
  }
  const cached = loadFromStorage<RestaurantSettings>(tenantId, 'restaurant_config', DEFAULT_RESTAURANT_SETTINGS);
  if (isValidRestaurantSettings(cached)) {
    return cached;
  }
  return cloneFallback(DEFAULT_RESTAURANT_SETTINGS);
}

export const getRestaurantSettings = getCachedRestaurantSettings;

export async function fetchRestaurantSettings(tenantId: string, settingsRead?: StorefrontSettings): Promise<RestaurantSettings> {
  if (!tenantId || !isValidTenantId(tenantId)) {
    return cloneFallback(DEFAULT_RESTAURANT_SETTINGS);
  }

  const cached = getCachedRestaurantSettings(tenantId);

  try {
    const { data, error } = settingsRead && settingsRead.tenantId === tenantId
      ? await settingsRead.pending
      : await supabase
      .from('stores')
      .select('id, vertical_config')
      .eq('id', tenantId)
      .maybeSingle();

    if (!error && data) {
      const rawVertical = (data.vertical_config && typeof data.vertical_config === 'object') ? data.vertical_config : {};
      const remoteRestaurant = rawVertical.restaurant;
      if (isValidRestaurantSettings(remoteRestaurant)) {
        saveToStorage(tenantId, 'restaurant_config', remoteRestaurant);
        return remoteRestaurant;
      }

      // Si no existe configuración remota pero el navegador local tiene datos válidos personalizados
      const localCustom = loadFromStorage<RestaurantSettings | null>(tenantId, 'restaurant_config', null as any);
      if (localCustom && isValidRestaurantSettings(localCustom)) {
        await saveRestaurantSettings(tenantId, localCustom);
        return localCustom;
      }
    }

    if (error && (error.code === '42703' || error.code === 'PGRST204' || error.message?.includes('vertical_config'))) {
      console.warn('[CentralBo StoreAdmin] Columna vertical_config aún no disponible en el esquema:', error.message);
    }
  } catch (err) {
    console.warn('[CentralBo StoreAdmin] Excepción al consultar restaurant_config en Supabase:', err);
  }

  return cached;
}

export async function saveRestaurantSettings(
  tenantId: string,
  settings: RestaurantSettings
): Promise<{ success: boolean; error?: string }> {
  if (!tenantId || !isValidTenantId(tenantId)) {
    return { success: false, error: 'Identificador de comercio (tenantId) no válido.' };
  }

  if (!isValidRestaurantSettings(settings)) {
    return { success: false, error: 'Formato de configuración gastronómica inválido.' };
  }

  const now = new Date().toISOString();

  try {
    const { data: storeRow, error: fetchErr } = await supabase
      .from('stores')
      .select('id, vertical_config')
      .eq('id', tenantId)
      .maybeSingle();

    if (fetchErr && (fetchErr.code === '42703' || fetchErr.code === 'PGRST204' || fetchErr.message?.includes('vertical_config'))) {
      saveToStorage(tenantId, 'restaurant_config', settings);
      return { success: true };
    }

    const currentVertical = (storeRow?.vertical_config && typeof storeRow.vertical_config === 'object')
      ? storeRow.vertical_config
      : {};

    const updatedVertical = {
      ...currentVertical,
      restaurant: settings,
    };

    const { data: updatedRows, error: updateErr } = await supabase
      .from('stores')
      .update({
        vertical_config: updatedVertical,
        updated_at: now,
      })
      .eq('id', tenantId)
      .select('id');

    if (updateErr) {
      console.error('[CentralBo StoreAdmin] Error al persistir restaurant_config en Supabase:', updateErr);
      return {
        success: false,
        error: updateErr.message || 'Error al persistir la configuración gastronómica en Supabase.',
      };
    }

    if (!updatedRows || updatedRows.length === 0) {
      return {
        success: false,
        error: 'No se pudo actualizar el comercio en Supabase. Verifique permisos de administrador o sesión activa.',
      };
    }

    saveToStorage(tenantId, 'restaurant_config', settings);
    return { success: true };
  } catch (err: any) {
    console.error('[CentralBo StoreAdmin] Excepción al persistir restaurant_config:', err);
    return { success: false, error: err?.message || 'Error de conexión con la base de datos.' };
  }
}

export function getCachedFashionSettings(tenantId: string): FashionSettings {
  if (!tenantId || !isValidTenantId(tenantId)) {
    return cloneFallback(DEFAULT_FASHION_SETTINGS);
  }
  const cached = loadFromStorage<FashionSettings>(tenantId, 'fashion_config', DEFAULT_FASHION_SETTINGS);
  if (isValidFashionSettings(cached)) {
    return cached;
  }
  return cloneFallback(DEFAULT_FASHION_SETTINGS);
}

export const getFashionSettings = getCachedFashionSettings;

export async function fetchFashionSettings(tenantId: string, settingsRead?: StorefrontSettings): Promise<FashionSettings> {
  if (!tenantId || !isValidTenantId(tenantId)) {
    return cloneFallback(DEFAULT_FASHION_SETTINGS);
  }

  const cached = getCachedFashionSettings(tenantId);

  try {
    const { data, error } = settingsRead && settingsRead.tenantId === tenantId
      ? await settingsRead.pending
      : await supabase
      .from('stores')
      .select('id, vertical_config')
      .eq('id', tenantId)
      .maybeSingle();

    if (!error && data) {
      const rawVertical = (data.vertical_config && typeof data.vertical_config === 'object') ? data.vertical_config : {};
      const remoteFashion = rawVertical.fashion;
      if (isValidFashionSettings(remoteFashion)) {
        saveToStorage(tenantId, 'fashion_config', remoteFashion);
        return remoteFashion;
      }

      // Si no existe configuración remota pero el navegador local tiene datos válidos personalizados
      const localCustom = loadFromStorage<FashionSettings | null>(tenantId, 'fashion_config', null as any);
      if (localCustom && isValidFashionSettings(localCustom)) {
        await saveFashionSettings(tenantId, localCustom);
        return localCustom;
      }
    }

    if (error && (error.code === '42703' || error.code === 'PGRST204' || error.message?.includes('vertical_config'))) {
      console.warn('[CentralBo StoreAdmin] Columna vertical_config aún no disponible en el esquema:', error.message);
    }
  } catch (err) {
    console.warn('[CentralBo StoreAdmin] Excepción al consultar fashion_config en Supabase:', err);
  }

  return cached;
}

export async function saveFashionSettings(
  tenantId: string,
  settings: FashionSettings
): Promise<{ success: boolean; error?: string }> {
  if (!tenantId || !isValidTenantId(tenantId)) {
    return { success: false, error: 'Identificador de comercio (tenantId) no válido.' };
  }

  if (!isValidFashionSettings(settings)) {
    return { success: false, error: 'Formato de configuración de moda inválido.' };
  }

  const now = new Date().toISOString();

  try {
    const { data: storeRow, error: fetchErr } = await supabase
      .from('stores')
      .select('id, vertical_config')
      .eq('id', tenantId)
      .maybeSingle();

    if (fetchErr && (fetchErr.code === '42703' || fetchErr.code === 'PGRST204' || fetchErr.message?.includes('vertical_config'))) {
      saveToStorage(tenantId, 'fashion_config', settings);
      return { success: true };
    }

    const currentVertical = (storeRow?.vertical_config && typeof storeRow.vertical_config === 'object')
      ? storeRow.vertical_config
      : {};

    const updatedVertical = {
      ...currentVertical,
      fashion: settings,
    };

    const { data: updatedRows, error: updateErr } = await supabase
      .from('stores')
      .update({
        vertical_config: updatedVertical,
        updated_at: now,
      })
      .eq('id', tenantId)
      .select('id');

    if (updateErr) {
      console.error('[CentralBo StoreAdmin] Error al persistir fashion_config en Supabase:', updateErr);
      return {
        success: false,
        error: updateErr.message || 'Error al persistir la configuración de moda en Supabase.',
      };
    }

    if (!updatedRows || updatedRows.length === 0) {
      return {
        success: false,
        error: 'No se pudo actualizar el comercio en Supabase. Verifique permisos de administrador o sesión activa.',
      };
    }

    saveToStorage(tenantId, 'fashion_config', settings);
    return { success: true };
  } catch (err: any) {
    console.error('[CentralBo StoreAdmin] Excepción al persistir fashion_config:', err);
    return { success: false, error: err?.message || 'Error de conexión con la base de datos.' };
  }
}

export function getCachedGeneralSettings(tenantId: string): GeneralSettings {
  if (!tenantId || !isValidTenantId(tenantId)) {
    return cloneFallback(DEFAULT_GENERAL_SETTINGS);
  }
  const cached = loadFromStorage<GeneralSettings>(tenantId, 'general_config', DEFAULT_GENERAL_SETTINGS);
  if (isValidGeneralSettings(cached)) {
    return cached;
  }
  return cloneFallback(DEFAULT_GENERAL_SETTINGS);
}

export const getGeneralSettings = getCachedGeneralSettings;

export async function fetchGeneralSettings(tenantId: string, settingsRead?: StorefrontSettings): Promise<GeneralSettings> {
  if (!tenantId || !isValidTenantId(tenantId)) {
    return cloneFallback(DEFAULT_GENERAL_SETTINGS);
  }

  const cached = getCachedGeneralSettings(tenantId);

  try {
    const { data, error } = settingsRead && settingsRead.tenantId === tenantId
      ? await settingsRead.pending
      : await supabase
      .from('stores')
      .select('id, vertical_config')
      .eq('id', tenantId)
      .maybeSingle();

    if (!error && data) {
      const rawVertical = (data.vertical_config && typeof data.vertical_config === 'object') ? data.vertical_config : {};
      const remoteGeneral = rawVertical.general;
      if (isValidGeneralSettings(remoteGeneral)) {
        saveToStorage(tenantId, 'general_config', remoteGeneral);
        return remoteGeneral;
      }

      // Si no existe configuración remota pero el navegador local tiene datos válidos personalizados
      const localCustom = loadFromStorage<GeneralSettings | null>(tenantId, 'general_config', null as any);
      if (localCustom && isValidGeneralSettings(localCustom)) {
        await saveGeneralSettings(tenantId, localCustom);
        return localCustom;
      }
    }

    if (error && (error.code === '42703' || error.code === 'PGRST204' || error.message?.includes('vertical_config'))) {
      console.warn('[CentralBo StoreAdmin] Columna vertical_config aún no disponible en el esquema:', error.message);
    }
  } catch (err) {
    console.warn('[CentralBo StoreAdmin] Excepción al consultar general_config en Supabase:', err);
  }

  return cached;
}

export async function saveGeneralSettings(
  tenantId: string,
  settings: GeneralSettings
): Promise<{ success: boolean; error?: string }> {
  if (!tenantId || !isValidTenantId(tenantId)) {
    return { success: false, error: 'Identificador de comercio (tenantId) no válido.' };
  }

  if (!isValidGeneralSettings(settings)) {
    return { success: false, error: 'Formato de configuración general inválido.' };
  }

  const now = new Date().toISOString();

  try {
    const { data: storeRow, error: fetchErr } = await supabase
      .from('stores')
      .select('id, vertical_config')
      .eq('id', tenantId)
      .maybeSingle();

    if (fetchErr && (fetchErr.code === '42703' || fetchErr.code === 'PGRST204' || fetchErr.message?.includes('vertical_config'))) {
      saveToStorage(tenantId, 'general_config', settings);
      return { success: true };
    }

    const currentVertical = (storeRow?.vertical_config && typeof storeRow.vertical_config === 'object')
      ? storeRow.vertical_config
      : {};

    const updatedVertical = {
      ...currentVertical,
      general: settings,
    };

    const { data: updatedRows, error: updateErr } = await supabase
      .from('stores')
      .update({
        vertical_config: updatedVertical,
        updated_at: now,
      })
      .eq('id', tenantId)
      .select('id');

    if (updateErr) {
      console.error('[CentralBo StoreAdmin] Error al persistir general_config en Supabase:', updateErr);
      return {
        success: false,
        error: updateErr.message || 'Error al persistir la configuración general en Supabase.',
      };
    }

    if (!updatedRows || updatedRows.length === 0) {
      return {
        success: false,
        error: 'No se pudo actualizar el comercio en Supabase. Verifique permisos de administrador o sesión activa.',
      };
    }

    saveToStorage(tenantId, 'general_config', settings);
    return { success: true };
  } catch (err: any) {
    console.error('[CentralBo StoreAdmin] Excepción al persistir general_config:', err);
    return { success: false, error: err?.message || 'Error de conexión con la base de datos.' };
  }
}

// ----------------------------------------------------------------------------
// SERVICIOS (Profesionales, Disponibilidad, Horarios Reservados, Citas)
// ----------------------------------------------------------------------------

export function createDefaultProfessionalSchedule(
  openDays: number[] = [1, 2, 3, 4, 5],
  startTime: string = '09:00',
  endTime: string = '18:00',
  satEndTime: string = '13:00'
): ProfessionalDaySchedule[] {
  const daysDefinition: Array<{ dayOfWeek: number; dayName: string }> = [
    { dayOfWeek: 1, dayName: 'Lunes' },
    { dayOfWeek: 2, dayName: 'Martes' },
    { dayOfWeek: 3, dayName: 'Miércoles' },
    { dayOfWeek: 4, dayName: 'Jueves' },
    { dayOfWeek: 5, dayName: 'Viernes' },
    { dayOfWeek: 6, dayName: 'Sábado' },
    { dayOfWeek: 0, dayName: 'Domingo' },
  ];

  return daysDefinition.map((d) => {
    const isOpen = openDays.includes(d.dayOfWeek);
    const dayEnd = d.dayOfWeek === 6 ? satEndTime : endTime;
    return {
      dayOfWeek: d.dayOfWeek,
      dayName: d.dayName,
      isOpen,
      startTime,
      endTime: dayEnd,
    };
  });
}

/**
 * Sanitiza y normaliza un registro de profesional garantizando tipos estrictos,
 * compatibilidad con Supabase (snake_case/camelCase), horarios semanales y UUIDs de servicios.
 */
export function sanitizeProfessionalItem(
  raw: any,
  tenantId: string
): ProfessionalItem | null {
  if (!raw || typeof raw !== 'object') return null;

  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : '';
  if (!id) return null;

  // Filtrar datos demo locales a menos que sean explícitamente solicitados
  const rawName = typeof raw.name === 'string' ? raw.name.trim().slice(0, 150) : '';
  if (!rawName) return null;

  // Aislamiento multi-tenant: si viene un tenant_id debe coincidir estrictamente
  const itemTenantId = typeof raw.tenant_id === 'string' && raw.tenant_id.trim() ? raw.tenant_id.trim() : tenantId;
  if (itemTenantId !== tenantId) return null;

  const specialty = typeof raw.specialty === 'string' ? raw.specialty.trim().slice(0, 150) : '';
  const phone = typeof raw.phone === 'string' ? raw.phone.trim().slice(0, 50) : '';
  const avatarUrl =
    typeof raw.avatar_url === 'string'
      ? raw.avatar_url.trim()
      : typeof raw.avatarUrl === 'string'
      ? raw.avatarUrl.trim()
      : '';

  const isActive =
    raw.is_active !== undefined
      ? Boolean(raw.is_active)
      : raw.isActive !== undefined
      ? Boolean(raw.isActive)
      : true;

  // Normalizar service_ids / serviceIds: solo UUIDs válidos de productos
  const rawServiceIds = Array.isArray(raw.service_ids)
    ? raw.service_ids
    : Array.isArray(raw.serviceIds)
    ? raw.serviceIds
    : [];

  const cleanServiceIds = rawServiceIds
    .map((s: any) => (typeof s === 'string' ? s.trim() : ''))
    .filter((s: string) => isValidUUID(s));

  // Normalizar schedule: 7 días
  let schedule: ProfessionalDaySchedule[] = [];
  if (Array.isArray(raw.schedule) && raw.schedule.length === 7) {
    schedule = raw.schedule.map((d: any, idx: number) => {
      const dayOfWeek = typeof d.dayOfWeek === 'number' ? d.dayOfWeek : idx;
      const dayNames = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
      return {
        dayOfWeek,
        dayName: typeof d.dayName === 'string' && d.dayName ? d.dayName : dayNames[dayOfWeek] || 'Día',
        isOpen: Boolean(d.isOpen),
        startTime: typeof d.startTime === 'string' && /^\d{2}:\d{2}$/.test(d.startTime) ? d.startTime : '09:00',
        endTime: typeof d.endTime === 'string' && /^\d{2}:\d{2}$/.test(d.endTime) ? d.endTime : '18:00',
      };
    });
  } else {
    schedule = createDefaultProfessionalSchedule([1, 2, 3, 4, 5], '09:00', '18:00', '13:00');
  }

  // Derivar workDays y shiftHours legibles
  const openDays = schedule.filter((d) => d.isOpen);
  const workDays = openDays.map((d) => d.dayName);
  const firstOpen = openDays[0];
  const shiftHours = firstOpen ? `${firstOpen.startTime} - ${firstOpen.endTime}` : 'Sin turnos';

  return {
    id,
    tenant_id: tenantId,
    name: rawName,
    specialty,
    phone,
    avatarUrl,
    isActive,
    workDays,
    shiftHours,
    serviceIds: cleanServiceIds,
    schedule,
    created_at: raw.created_at || undefined,
    updated_at: raw.updated_at || undefined,
    avatar_url: avatarUrl,
    is_active: isActive,
    service_ids: cleanServiceIds,
  };
}

/**
 * Consulta la caché local de profesionales del comercio.
 * Filtra automáticamente registros demo ('prof-1', 'prof-2') para no contaminar datos reales.
 * NUNCA devuelve datos demo cuando el arreglo está vacío.
 */
export function getStoreProfessionals(tenantId: string): ProfessionalItem[] {
  if (!tenantId || typeof tenantId !== 'string' || !isValidTenantId(tenantId)) {
    return [];
  }

  const loaded = loadFromStorage<ProfessionalItem[]>(tenantId, 'professionals', []);
  if (!Array.isArray(loaded)) {
    return [];
  }

  return loaded
    .map((p) => sanitizeProfessionalItem(p, tenantId))
    .filter((p): p is ProfessionalItem => p !== null && p.id !== 'prof-1' && p.id !== 'prof-2');
}

// La agenda distingue una respuesta vacía de una consulta fallida. Solo se
// actualiza la copia local al verificar el conjunto completo del comercio.
async function readAgendaRows(
  tenantId: string, table: 'professionals' | 'appointments' | 'appointment_blocks', signal?: AbortSignal
) {
  if (!isValidTenantId(tenantId)) throw new Error('Comercio no válido.');
  const page = (from: number, to: number) => {
    signal?.throwIfAborted();
    const query = supabase.from(table).select('*', { count: 'exact' }).eq('tenant_id', tenantId);
    if (table === 'professionals') query.order('created_at', { ascending: true });
    else query.order('date', { ascending: table === 'appointment_blocks' }).order('start_time', { ascending: true });
    if (signal) query.abortSignal(signal);
    // Varias citas o bloqueos pueden compartir fecha y hora. El ID desempata entre páginas.
    return query.order('id').range(from, to);
  };
  type Rows = QueryData<ReturnType<typeof page>>;
  const data: Rows = [];
  await readPages<Rows[number]>(page, row => {
    if (typeof row.id !== 'string' || !row.id.trim() || row.tenant_id !== tenantId) {
      throw new Error('No se pudo comprobar a qué comercio pertenecen los registros.');
    }
    if (table !== 'professionals' && (
      !row.professional_id || !validBookingDate(row.date) || !validBookingTime(row.start_time) ||
      !Number.isInteger(row.duration_minutes) || row.duration_minutes <= 0 ||
      (table === 'appointments' && !['pending', 'confirmed', 'rejected'].includes(row.status))
    )) throw new Error('No se pudo verificar el horario.');
    data.push(row);
  });
  signal?.throwIfAborted();
  return data;
}

export function validProfessionalSchedule(days: unknown): days is ProfessionalDaySchedule[] {
  return Array.isArray(days) && days.length === 7 &&
    new Set(days.map(day => day?.dayOfWeek)).size === 7 &&
    days.every(d => d && Number.isInteger(d.dayOfWeek) && d.dayOfWeek >= 0 && d.dayOfWeek <= 6 &&
      typeof d.isOpen === 'boolean' &&
      (!d.isOpen || (validBookingTime(d.startTime) && validBookingTime(d.endTime) && d.startTime < d.endTime)));
}

// Conservar los días válidos, sin publicar horas supletorias para los que necesitan reparación.
function scheduleForRepair(days: unknown) {
  return createDefaultProfessionalSchedule([]).map(closed => {
    const matches = Array.isArray(days) ? days.filter(d => d?.dayOfWeek === closed.dayOfWeek) : [];
    const d = matches.length === 1 ? matches[0] : null;
    if (d?.isOpen !== true) return closed;
    return { ...closed, isOpen: true, startTime: validBookingTime(d.startTime) ? d.startTime : '',
      endTime: validBookingTime(d.endTime) ? d.endTime : '' };
  });
}

export async function fetchAgendaProfessionals(tenantId: string, signal?: AbortSignal): Promise<ProfessionalItem[]> {
  const data = await readAgendaRows(tenantId, 'professionals', signal);
  const items = data.map(row => {
    // No inventar turnos de atención si el horario está vacío o llegó incompleto.
    const days = row.schedule;
    const empty = Array.isArray(days) && days.length === 0;
    const valid = validProfessionalSchedule(days);
    const professional = sanitizeProfessionalItem({
      ...row, schedule: valid ? days : createDefaultProfessionalSchedule([]),
    }, tenantId);
    if (!professional) throw new Error('No se pudo verificar al profesional.');
    if (!valid && !empty) {
      professional.scheduleNeedsReview = true;
      professional.schedule = scheduleForRepair(days);
    }
    return professional;
  });
  if (!signal?.aborted && !items.some(p => p.scheduleNeedsReview)) saveToStorage(tenantId, 'professionals', items);
  return items;
}

// Compatibilidad para lecturas que admiten respaldo local.
export async function fetchStoreProfessionals(tenantId: string): Promise<ProfessionalItem[]> {
  try {
    return await fetchAgendaProfessionals(tenantId);
  } catch {
    return getStoreProfessionals(tenantId);
  }
}

function agendaFailure() {
  return {
    success: false as const,
    error: 'No se pudo confirmar el cambio en Supabase. Recarga la agenda antes de volver a intentarlo.',
  };
}

function matchesAgendaRow(row: { id?: string; tenant_id?: string } | null, tenantId: string, id: string) {
  return !!id && !!tenantId && row?.id === id && row.tenant_id === tenantId;
}

async function deleteAgendaRow(
  table: 'professionals' | 'appointments' | 'appointment_blocks',
  tenantId: string,
  id: string
) {
  if (!id || !tenantId) return false;
  const { data, error } = await supabase.from(table).delete()
    .eq('tenant_id', tenantId).eq('id', id).select('id,tenant_id').single();
  return !error && matchesAgendaRow(data, tenantId, id);
}

/**
 * Crea un profesional en Supabase como fuente canónica con un UUID real y validación de servicios.
 */
export async function createStoreProfessional(
  tenantId: string,
  profInput: Partial<ProfessionalItem>
): Promise<{ success: boolean; professional?: ProfessionalItem; error?: string }> {
  if (!tenantId || typeof tenantId !== 'string' || !isValidTenantId(tenantId)) {
    return { success: false, error: 'Identificador de comercio (tenantId) no válido.' };
  }

  const trimmedName = typeof profInput.name === 'string' ? profInput.name.trim().slice(0, 150) : '';
  if (!trimmedName) {
    return { success: false, error: 'El nombre del profesional es obligatorio.' };
  }

  // Generar UUID canónico real para el profesional (NUNCA prof-${Date.now()})
  const newId =
    typeof profInput.id === 'string' && isValidUUID(profInput.id)
      ? profInput.id
      : typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
          const r = (Math.random() * 16) | 0;
          return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
        });

  // Validar y filtrar serviceIds para asegurar que pertenezcan a este tenant
  const storeProds = getStoreProducts(tenantId);
  const tenantProductIds = new Set(storeProds.map((p) => p.id));

  const inputServiceIds = Array.isArray(profInput.serviceIds)
    ? profInput.serviceIds
    : Array.isArray(profInput.service_ids)
    ? profInput.service_ids
    : [];

  const validServiceIds = inputServiceIds
    .filter((id) => typeof id === 'string' && isValidUUID(id))
    .filter((id) => tenantProductIds.size === 0 || tenantProductIds.has(id));

  const schedule = profInput.schedule ?? createDefaultProfessionalSchedule();
  if (!validProfessionalSchedule(schedule)) return {success:false, error:'Revisa el horario del profesional.'};

  const payload = {
    id: newId,
    tenant_id: tenantId,
    name: trimmedName,
    specialty: typeof profInput.specialty === 'string' ? profInput.specialty.trim().slice(0, 150) : '',
    phone: typeof profInput.phone === 'string' ? profInput.phone.trim().slice(0, 50) : '',
    avatar_url: typeof profInput.avatarUrl === 'string' ? profInput.avatarUrl.trim() : (profInput.avatar_url || ''),
    is_active: profInput.isActive ?? profInput.is_active ?? true,
    service_ids: validServiceIds,
    schedule: schedule,
  };

  try {
    const { data, error } = await supabase
      .from('professionals')
      .insert(payload)
      .select('*')
      .single();

    if (error || !matchesAgendaRow(data, tenantId, newId)) return agendaFailure();
    const professional = sanitizeProfessionalItem(data, tenantId);
    if (!professional) return agendaFailure();
    const cached = getStoreProfessionals(tenantId);
    saveToStorage(tenantId, 'professionals', [...cached.filter(p => p.id !== newId), professional]);
    return { success: true, professional };
  } catch {
    return agendaFailure();
  }
}

/**
 * Actualiza un profesional en Supabase como fuente canónica.
 */
export async function updateStoreProfessional(
  tenantId: string,
  profId: string,
  updates: Partial<ProfessionalItem>,
  context?: { professional: ProfessionalItem; products: Product[] }
): Promise<{ success: boolean; stale?: boolean; professional?: ProfessionalItem; error?: string }> {
  if (!tenantId || !isValidTenantId(tenantId) || !profId) {
    return { success: false, error: 'Parámetros no válidos.' };
  }

  // Un cambio de estado no depende de la copia del navegador.
  let validServiceIds: string[] = [];
  if (updates.serviceIds !== undefined || updates.service_ids !== undefined) {
    const rawIds = updates.serviceIds !== undefined ? updates.serviceIds : updates.service_ids!;
    // Una copia parcial del catálogo no puede borrar las asignaciones no visibles.
    const snapshot = context?.professional;
    if (!snapshot || snapshot.id !== profId || snapshot.tenant_id !== tenantId ||
        !updates.updated_at || updates.updated_at !== snapshot.updated_at) {
      return {success:false, error:'Actualiza la agenda antes de modificar los servicios.'};
    }
    const known = new Set([...snapshot.serviceIds, ...context.products
      .filter(p => p.tenant_id === tenantId).map(p => p.id)]);
    if (!Array.isArray(rawIds) || rawIds.some(id => !isValidUUID(id) || !known.has(id))) {
      return { success: false, error: 'Actualiza el catálogo antes de modificar los servicios de la agenda.' };
    }
    validServiceIds = [...new Set(rawIds)];
  }

  const payload: Record<string, any> = {};
  if (updates.name !== undefined) payload.name = String(updates.name).trim().slice(0, 150);
  if (updates.specialty !== undefined) payload.specialty = String(updates.specialty).trim().slice(0, 150);
  if (updates.phone !== undefined) payload.phone = String(updates.phone).trim().slice(0, 50);
  if (updates.avatarUrl !== undefined || updates.avatar_url !== undefined) {
    payload.avatar_url = String(updates.avatarUrl ?? updates.avatar_url ?? '').trim();
  }
  if (updates.isActive !== undefined || updates.is_active !== undefined) {
    payload.is_active = Boolean(updates.isActive ?? updates.is_active);
  }
  if (updates.schedule !== undefined) {
    if (!validProfessionalSchedule(updates.schedule)) {
      return { success:false, error:'Cada día abierto necesita horas válidas y una hora final posterior al inicio.' };
    }
    payload.schedule = updates.schedule;
  }
  if (updates.serviceIds !== undefined || updates.service_ids !== undefined) {
    payload.service_ids = validServiceIds;
  }

  try {
    const query = supabase.from('professionals').update(payload)
      .eq('tenant_id', tenantId).eq('id', profId);
    if (updates.updated_at) query.eq('updated_at', updates.updated_at);
    const { data, error } = await query.select('*').maybeSingle();
    if (updates.updated_at && !error && !data) {
      return { success: false, stale: true, error: 'La agenda cambió en otro dispositivo. Revisa los datos actualizados antes de guardar.' };
    }

    if (error || !matchesAgendaRow(data, tenantId, profId) ||
        (payload.service_ids && JSON.stringify(data.service_ids) !== JSON.stringify(payload.service_ids)) ||
        (payload.is_active !== undefined && data.is_active !== payload.is_active)) return agendaFailure();
    const professional = sanitizeProfessionalItem(data, tenantId);
    if (!professional) return agendaFailure();
    saveToStorage(tenantId, 'professionals', getStoreProfessionals(tenantId).map(p =>
      p.id === profId ? professional : p
    ));
    return { success: true, professional };
  } catch {
    return agendaFailure();
  }
}

/**
 * Elimina un profesional en Supabase y sincroniza la caché local.
 */
export async function deleteStoreProfessional(
  tenantId: string,
  profId: string
): Promise<{ success: boolean; error?: string }> {
  if (!tenantId || !isValidTenantId(tenantId) || !profId) {
    return { success: false, error: 'Parámetros no válidos.' };
  }

  try {
    if (!await deleteAgendaRow('professionals', tenantId, profId)) return agendaFailure();
  } catch {
    return agendaFailure();
  }

  const cached = getStoreProfessionals(tenantId);
  const updated = cached.filter((p) => p.id !== profId);
  saveToStorage(tenantId, 'professionals', updated);

  return { success: true };
}

export function saveStoreProfessionals(
  tenantId: string,
  professionals: ProfessionalItem[]
): void {
  const sanitized = (professionals || [])
    .map((p) => sanitizeProfessionalItem(p, tenantId))
    .filter((p): p is ProfessionalItem => p !== null && p.id !== 'prof-1' && p.id !== 'prof-2');
  saveToStorage(tenantId, 'professionals', sanitized);
}

// ----------------------------------------------------------------------------
// 7. CITAS, RESERVAS Y DISPONIBILIDAD (H-02 Parte 2: Persistencia y Solapamiento Real)
// ----------------------------------------------------------------------------

export function getServiceDurationMinutes(service: any): number {
  if (!service) return 60;
  const raw =
    service.attributes?.duration_minutes ??
    service.attributes?.duration ??
    service.duration_minutes ??
    service.duration;
  const num = Number(raw);
  return !isNaN(num) && num > 0 ? num : 60;
}

function timeToMinutes(timeStr: string): number {
  if (!timeStr || typeof timeStr !== 'string') return 0;
  const [h, m] = timeStr.split(':').map(Number);
  return (isNaN(h) ? 0 : h) * 60 + (isNaN(m) ? 0 : m);
}

function sanitizeAppointmentRequest(data: any, tenantId: string): AppointmentRequest | null {
  if (!data || typeof data !== 'object') return null;
  const rawId = data.id;
  const cleanId = typeof rawId === 'string' && rawId.trim() ? rawId.trim() : crypto.randomUUID();
  const rawDate = typeof data.date === 'string' ? data.date.trim() : '';
  const rawTime =
    typeof data.time === 'string'
      ? data.time.trim()
      : typeof data.start_time === 'string'
      ? data.start_time.trim()
      : '';
  if (!rawDate || !rawTime) return null;

  return {
    id: cleanId,
    tenant_id: tenantId,
    serviceId: String(data.serviceId || data.service_id || ''),
    serviceName: String(data.serviceName || data.service_name || 'Servicio'),
    professionalId: String(data.professionalId || data.professional_id || ''),
    professionalName: String(data.professionalName || data.professional_name || 'Profesional'),
    customerName: String(data.customerName || data.customer_name || 'Cliente'),
    customerPhone: String(data.customerPhone || data.customer_phone || ''),
    customerEmail: String(data.customerEmail || data.customer_email || ''),
    date: rawDate,
    time: rawTime,
    durationMinutes: Number(data.durationMinutes || data.duration_minutes) || 60,
    status: data.status || 'pendiente',
    createdAt: data.createdAt || data.created_at || new Date().toISOString(),
    updatedAt: data.updatedAt || data.updated_at,
    notes: data.notes || '',
  };
}

function sanitizeReservedTimeSlot(data: any, tenantId: string): ReservedTimeSlot | null {
  if (!data || typeof data !== 'object') return null;
  const rawId = data.id;
  const cleanId = typeof rawId === 'string' && rawId.trim() ? rawId.trim() : crypto.randomUUID();
  const rawDate = typeof data.date === 'string' ? data.date.trim() : '';
  const rawTime =
    typeof data.time === 'string'
      ? data.time.trim()
      : typeof data.start_time === 'string'
      ? data.start_time.trim()
      : '';
  if (!rawDate || !rawTime) return null;

  return {
    id: cleanId,
    tenant_id: tenantId,
    professionalId: String(data.professionalId || data.professional_id || ''),
    date: rawDate,
    time: rawTime,
    durationMinutes: Number(data.durationMinutes || data.duration_minutes) || 60,
    reason: String(data.reason || 'Bloqueo manual'),
    isExternal: Boolean(data.isExternal ?? data.is_external),
    createdAt: data.createdAt || data.created_at || new Date().toISOString(),
    updatedAt: data.updatedAt || data.updated_at,
  };
}

/**
 * Genera la grilla de turnos de un profesional para una fecha específica (YYYY-MM-DD),
 * utilizando un grid fijo de inicio de 15 minutos y calculando solapamiento real por intervalo
 * contra la duración real del servicio (products.attributes.duration_minutes).
 */
export function getProfessionalAgendaSlots(
  tenantId: string,
  professional: ProfessionalItem,
  dateStr: string,
  serviceDurationMinutes: number = 60,
  reservedSlots = getStoreReservedTimeSlots(tenantId),
  appointments = getStoreAppointments(tenantId)
): ProfessionalAgendaSlot[] {
  if (!professional || !professional.schedule) {
    return [];
  }

  // Extraer día de la semana (0 = Domingo, 1 = Lunes, ..., 6 = Sábado)
  const dayOfWeek = new Date(dateStr + 'T00:00:00Z').getUTCDay();

  const daySchedule = professional.schedule.find((s) => s.dayOfWeek === dayOfWeek);

  // Si no atiende este día de la semana, no hay horarios disponibles
  if (!daySchedule || !daySchedule.isOpen) {
    return [];
  }

  const [startHour, startMin] = daySchedule.startTime.split(':').map(Number);
  const [endHour, endMin] = daySchedule.endTime.split(':').map(Number);

  const startTotalMinutes = (isNaN(startHour) ? 9 : startHour) * 60 + (isNaN(startMin) ? 0 : startMin);
  const endTotalMinutes = (isNaN(endHour) ? 18 : endHour) * 60 + (isNaN(endMin) ? 0 : endMin);

  // Duración real del servicio solicitado (mínimo 15 min)
  const duration = serviceDurationMinutes > 0 ? serviceDurationMinutes : 60;
  const rawTimes: string[] = [];

  // Grid de inicio fijo de 15 minutos: solo se consideran inicios donde el servicio completo entra en la jornada
  for (let m = startTotalMinutes; m + duration <= endTotalMinutes; m += 15) {
    const hh = String(Math.floor(m / 60)).padStart(2, '0');
    const mm = String(m % 60).padStart(2, '0');
    rawTimes.push(`${hh}:${mm}`);
  }

  return rawTimes.map((time) => {
    const candStart = timeToMinutes(time);
    const candEnd = candStart + duration;

    // Bloqueos y citas usan intervalos abiertos en el extremo final.
    const matchingBlock = reservedSlots.find((r) => {
      if (r.professionalId && r.professionalId !== professional.id) return false;
      const blkStart = relativeMinutes(r.date, r.time, dateStr);
      const blkDuration = r.durationMinutes && r.durationMinutes > 0 ? r.durationMinutes : 60;
      const blkEnd = blkStart + blkDuration;
      return candStart < blkEnd && candEnd > blkStart;
    });

    // Cita solicitada en el sistema (solapamiento por intervalo, excluyendo rechazadas)
    const matchingAppt = appointments.find((a) => {
      if (a.professionalId !== professional.id) return false;
      if (a.status === 'rechazada' || a.status === 'rejected') return false;
      const apptStart = relativeMinutes(a.date, a.time, dateStr);
      const apptDuration = a.durationMinutes && a.durationMinutes > 0 ? a.durationMinutes : 60;
      const apptEnd = apptStart + apptDuration;
      return candStart < apptEnd && candEnd > apptStart;
    });

    // Una ventana de 60 min puede abarcar un bloqueo y la cita contigua.
    // Conserva el bloqueo en su hora y da prioridad a la cita si hay un cruce real.
    if (matchingAppt && (!matchingBlock ||
        timeToMinutes(matchingAppt.time) < timeToMinutes(matchingBlock.time) + (matchingBlock.durationMinutes || 60))) {
      const isConfirmed = matchingAppt.status === 'confirmada' || matchingAppt.status === 'confirmed';
      return {
        time,
        status: (isConfirmed ? 'confirmada' : 'pendiente') as AgendaSlotStatus,
        appointment: matchingAppt,
      };
    }

    if (matchingBlock) {
      return {
        time,
        status: 'bloqueada' as AgendaSlotStatus,
        reason: matchingBlock.reason || 'Bloqueo manual / Cita externa',
        reservedSlot: matchingBlock,
      };
    }

    return {
      time,
      status: 'disponible' as AgendaSlotStatus,
    };
  });
}

function relativeMinutes(date: string, time: string, base: string) {
  return (Date.parse(date) - Date.parse(base)) / 60000 + timeToMinutes(time);
}

// Una ventana de disponibilidad no representa un evento. Las citas y bloqueos se
// muestran una vez, incluso si se acortó la jornada después de registrar la cita.
export function agendaEntries(
  tenant: string, person: ProfessionalItem, date: string, duration: number,
  blocks: ReservedTimeSlot[], appointments: AppointmentRequest[]
): ProfessionalAgendaSlot[] {
  const entries = person.isActive && !person.scheduleNeedsReview && duration > 0
    ? getProfessionalAgendaSlots(tenant, person, date, duration, blocks, appointments)
        .filter(slot => slot.status === 'disponible')
    : [];
  const seen = new Set<string>();
  for (const a of appointments) {
    if (a.date !== date || a.professionalId !== person.id || seen.has(a.id) ||
        a.status === 'rejected' || a.status === 'rechazada') continue;
    seen.add(a.id);
    entries.push({ time:a.time, appointment:a,
      status:a.status === 'confirmed' || a.status === 'confirmada' ? 'confirmada' : 'pendiente' });
  }
  for (const b of blocks) {
    if (b.professionalId !== person.id || seen.has('b:' + b.id)) continue;
    const start = relativeMinutes(b.date, b.time, date);
    if (start >= 1440 || start + (b.durationMinutes || 60) <= 0) continue;
    seen.add('b:' + b.id);
    entries.push({ time: start < 0 ? '00:00' : b.time, status:'bloqueada', reservedSlot:b,
      reason: start < 0 ? 'Continúa desde ' + b.date + ' a las ' + b.time : b.reason });
  }
  return entries.sort((a,b) => a.time.localeCompare(b.time));
}

// ----------------------------------------------------------------------------
// BLOQUEOS MANUALES (Persistencia Central en Supabase con Caché Local)
// ----------------------------------------------------------------------------

export function getStoreReservedTimeSlots(tenantId: string): ReservedTimeSlot[] {
  // Retorna únicamente los registros reales guardados; nunca inyecta demo ficticio
  return loadFromStorage<ReservedTimeSlot[]>(tenantId, 'reserved_slots', []);
}

export function saveStoreReservedTimeSlots(
  tenantId: string,
  slots: ReservedTimeSlot[]
): void {
  const sanitized = (slots || [])
    .map((s) => sanitizeReservedTimeSlot(s, tenantId))
    .filter((s): s is ReservedTimeSlot => s !== null && s.id !== 'res-1' && s.id !== 'res-2');
  saveToStorage(tenantId, 'reserved_slots', sanitized);
}

export async function fetchStoreAppointmentBlocks(
  tenantId: string, signal?: AbortSignal
): Promise<ReservedTimeSlot[]> {
  const data = await readAgendaRows(tenantId, 'appointment_blocks', signal);
  const items: ReservedTimeSlot[] = data.map((row) => ({
    id: row.id,
    tenant_id: row.tenant_id,
    professionalId: row.professional_id,
    date: row.date,
    time: row.start_time,
    durationMinutes: row.duration_minutes,
    reason: row.reason || '',
    isExternal: Boolean(row.is_external),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
  if (!signal?.aborted) saveStoreReservedTimeSlots(tenantId, items);
  return items;
}

export async function createStoreAppointmentBlock(
  tenantId: string,
  blockInput: Partial<ReservedTimeSlot>
): Promise<{ success: boolean; block?: ReservedTimeSlot; conflict?: boolean; error?: string }> {
  try {
    if (!validBookingDate(blockInput.date) || !validBookingTime(blockInput.time) ||
        !blockInput.professionalId || !Number.isInteger(blockInput.durationMinutes ?? 60) ||
        (blockInput.durationMinutes ?? 60) <= 0) {
      return {success:false, error:'Indica una fecha, una hora y una duración válidas para el bloqueo.'};
    }
    const blockId =
      typeof blockInput.id === 'string' && isValidUUID(blockInput.id)
        ? blockInput.id
        : crypto.randomUUID();

    const newBlock: ReservedTimeSlot = {
      id: blockId,
      tenant_id: tenantId,
      professionalId: blockInput.professionalId || '',
      date: blockInput.date,
      time: blockInput.time,
      durationMinutes: blockInput.durationMinutes ?? 60,
      reason: (blockInput.reason || 'Bloqueo manual').trim(),
      isExternal: Boolean(blockInput.isExternal),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const { data, error } = await supabase
      .from('appointment_blocks')
      .insert({
        id: newBlock.id,
        tenant_id: tenantId,
        professional_id: newBlock.professionalId,
        date: newBlock.date,
        start_time: newBlock.time,
        duration_minutes: newBlock.durationMinutes,
        reason: newBlock.reason,
        is_external: newBlock.isExternal,
      })
      .select('id,tenant_id,professional_id,date,start_time,duration_minutes,reason,is_external,created_at')
      .single();

    if (error?.code === '23P01' && error.message === 'OVERLAP_CONFLICT_BLOCK') {
      return { success:false, conflict:true, error:'Ya existe un bloqueo en esa franja. Actualiza la agenda.' };
    }
    if (error?.code === '23P01' && error.message === 'OVERLAP_CONFLICT_APPOINTMENT') {
      return {
        success: false,
        conflict: true,
        error: 'Hay una cita pendiente o confirmada en esa franja. Elige otro horario.',
      };
    }
    if (error || !matchesAgendaRow(data, tenantId, newBlock.id) ||
        data.professional_id !== newBlock.professionalId || data.date !== newBlock.date ||
        data.start_time !== newBlock.time || data.duration_minutes !== newBlock.durationMinutes ||
        data.reason !== newBlock.reason || data.is_external !== newBlock.isExternal) {
      return agendaFailure();
    }
    newBlock.createdAt = data.created_at;

    const current = getStoreReservedTimeSlots(tenantId);
    saveStoreReservedTimeSlots(tenantId, [newBlock, ...current.filter((b) => b.id !== newBlock.id)]);

    return { success: true, block: newBlock };
  } catch {
    return agendaFailure();
  }
}

export async function deleteStoreAppointmentBlock(
  tenantId: string,
  blockId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    if (!await deleteAgendaRow('appointment_blocks', tenantId, blockId)) return agendaFailure();

    const current = getStoreReservedTimeSlots(tenantId);
    saveStoreReservedTimeSlots(tenantId, current.filter((b) => b.id !== blockId));
    return { success: true };
  } catch {
    return agendaFailure();
  }
}

// ----------------------------------------------------------------------------
// CITAS / RESERVAS (Persistencia Central en Supabase con Caché Local)
// ----------------------------------------------------------------------------

export function getStoreAppointments(tenantId: string): AppointmentRequest[] {
  // Retorna únicamente citas reales; nunca inyecta demo ficticio
  return loadFromStorage<AppointmentRequest[]>(tenantId, 'appointments', []);
}

export function saveStoreAppointments(
  tenantId: string,
  appointments: AppointmentRequest[]
): void {
  const sanitized = (appointments || [])
    .map((a) => sanitizeAppointmentRequest(a, tenantId))
    .filter((a): a is AppointmentRequest => a !== null && a.id !== 'cita-101' && a.id !== 'cita-102');
  saveToStorage(tenantId, 'appointments', sanitized);
}

export async function fetchStoreAppointments(
  tenantId: string, signal?: AbortSignal
): Promise<AppointmentRequest[]> {
  const data = await readAgendaRows(tenantId, 'appointments', signal);
  const items: AppointmentRequest[] = data.map((row) => ({
    id: row.id,
    tenant_id: row.tenant_id,
    serviceId: row.service_id,
    serviceName: row.service_name,
    professionalId: row.professional_id,
    professionalName: row.professional_name,
    customerName: row.customer_name,
    customerPhone: row.customer_phone,
    customerEmail: row.customer_email || '',
    date: row.date,
    time: row.start_time,
    durationMinutes: row.duration_minutes,
    status: row.status,
    notes: row.notes || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
  if (!signal?.aborted) saveStoreAppointments(tenantId, items);
  return items;
}

export async function createStoreAppointment(
  tenantId: string,
  apptInput: Partial<AppointmentRequest>,
  buyerId?: string
): Promise<{ success: boolean; appointment?: AppointmentRequest; error?: string; limitReached?: boolean; refreshDirectory?: boolean }> {
  try {
    // 1. Intentar creación atómica server-side (protección de concurrencia y validación central)
    const payload = {
      id: apptInput.id && isValidUUID(apptInput.id) ? apptInput.id : crypto.randomUUID(),
      tenantId,
      serviceId: apptInput.serviceId,
      serviceName: apptInput.serviceName,
      professionalId: apptInput.professionalId,
      professionalName: apptInput.professionalName,
      customerName: apptInput.customerName,
      customerPhone: apptInput.customerPhone,
      customerEmail: apptInput.customerEmail,
      date: apptInput.date,
      startTime: apptInput.time,
      durationMinutes: apptInput.durationMinutes || 60,
      notes: apptInput.notes,
    };

    const headers = await buyerHeaders(buyerId);
    if (!headers) return { success: false, error: 'Tu sesión cambió. Inicia sesión antes de confirmar la cita.' };
    const res = await fetch('/api/appointments/create-appointment', {
      method: 'POST', headers,
      body: JSON.stringify({ ...payload, requiresAccount: !!buyerId }),
    });

    const resData = await res.json().catch(() => null);

    if (res.status !== 201 || !hasAppointmentReceipt(resData, payload) ||
        (resData.appointment.customer_id ?? null) !== (buyerId ?? null)) {
      return {
        success: false,
        limitReached: res.status === 409 && resData?.code === 'PENDING_APPOINTMENT_LIMIT',
        refreshDirectory: res.status === 409 && resData?.code === 'APPOINTMENT_SCHEDULE_CHANGED',
        error: !res.ok && typeof resData?.error === 'string' ? resData.error : UNVERIFIED_APPOINTMENT,
      };
    }

    // Usar los datos persistidos, incluida la duración calculada por el servidor.
    const created = sanitizeAppointmentRequest(resData.appointment, tenantId);
    if (!created) return { success: false, error: UNVERIFIED_APPOINTMENT };

    // Las citas de cuenta se consultan con sesión. No copiarlas al historial del dispositivo.
    if (buyerId) return { success: true, appointment: created };
    const current = getStoreAppointments(tenantId);
    saveStoreAppointments(tenantId, [created, ...current.filter((a) => a.id !== created.id)]);

    return { success: true, appointment: created };
  } catch {
    return { success: false, error: UNVERIFIED_APPOINTMENT };
  }
}

export async function updateAppointmentStatus(
  tenantId: string,
  appointmentId: string,
  newStatus: 'confirmada' | 'rechazada' | 'pending' | 'confirmed' | 'rejected'
): Promise<{ success: boolean; error?: string }> {
  try {
    const dbStatus =
      newStatus === 'confirmada' ? 'confirmed' : newStatus === 'rechazada' ? 'rejected' : newStatus;

    const update = supabase
      .from('appointments')
      .update({
        status: dbStatus,
        updated_at: new Date().toISOString(),
      })
      .eq('id', appointmentId)
      .eq('tenant_id', tenantId);

    // Evitar sobrescribir una decisión tomada desde otro dispositivo.
    if (dbStatus === 'confirmed' || dbStatus === 'rejected') update.eq('status', 'pending');
    const { data, error } = await update.select('id,tenant_id,status,updated_at').single();
    if (error?.code === '23P01' && error.message === 'OVERLAP_CONFLICT_BLOCK') {
      return { success: false, error: 'Hay un bloqueo en esa franja. Revisa la agenda antes de confirmar.' };
    }
    if (error || !matchesAgendaRow(data, tenantId, appointmentId) || data.status !== dbStatus) {
      return agendaFailure();
    }

    const current = getStoreAppointments(tenantId);
    const updated = current.map((a) =>
      a.id === appointmentId
        ? { ...a, status: dbStatus, updatedAt: data.updated_at }
        : a
    );
    saveStoreAppointments(tenantId, updated);
    return { success: true };
  } catch {
    return agendaFailure();
  }
}

export async function deleteStoreAppointment(
  tenantId: string,
  appointmentId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    if (!await deleteAgendaRow('appointments', tenantId, appointmentId)) return agendaFailure();

    const current = getStoreAppointments(tenantId);
    saveStoreAppointments(tenantId, current.filter((a) => a.id !== appointmentId));
    return { success: true };
  } catch {
    return agendaFailure();
  }
}

export function computePublicAgendaSlotsFromIntervals(
  professional: ProfessionalItem,
  dateStr: string,
  serviceDurationMinutes: number,
  occupiedIntervals: Array<{ startTime: string; durationMinutes: number }>
): ProfessionalAgendaSlot[] {
  if (!professional || !professional.schedule) {
    return [];
  }

  const dayOfWeek = new Date(dateStr + 'T00:00:00Z').getUTCDay();

  const daySchedule = professional.schedule.find((s) => s.dayOfWeek === dayOfWeek);
  if (!daySchedule || !daySchedule.isOpen) {
    return [];
  }

  const [startHour, startMin] = (daySchedule.startTime || '09:00').split(':').map(Number);
  const [endHour, endMin] = (daySchedule.endTime || '18:00').split(':').map(Number);

  const startTotalMinutes = (isNaN(startHour) ? 9 : startHour) * 60 + (isNaN(startMin) ? 0 : startMin);
  const endTotalMinutes = (isNaN(endHour) ? 18 : endHour) * 60 + (isNaN(endMin) ? 0 : endMin);

  const duration = serviceDurationMinutes > 0 ? serviceDurationMinutes : 60;
  const rawTimes: string[] = [];

  for (let m = startTotalMinutes; m + duration <= endTotalMinutes; m += 15) {
    const hh = String(Math.floor(m / 60)).padStart(2, '0');
    const mm = String(m % 60).padStart(2, '0');
    rawTimes.push(`${hh}:${mm}`);
  }

  return rawTimes.map((time) => {
    const candStart = timeToMinutes(time);
    const candEnd = candStart + duration;

    const isOccupied = (occupiedIntervals || []).some((occ) => {
      const occStart = timeToMinutes(occ.startTime);
      const occDur = Number(occ.durationMinutes) || 60;
      const occEnd = occStart + occDur;
      return candStart < occEnd && candEnd > occStart;
    });

    if (isOccupied) {
      return {
        time,
        status: 'bloqueada' as AgendaSlotStatus,
        reason: 'Horario no disponible',
      };
    }

    return {
      time,
      status: 'disponible' as AgendaSlotStatus,
    };
  });
}

// La agenda pública no debe leer ni actualizar la caché privada de administración.
export async function fetchPublicProfessionals(tenantId: string): Promise<ProfessionalItem[]> {
  if (!isValidUUID(tenantId)) throw new Error('Tienda no válida.');
  const response = await fetch(
    '/api/appointments/availability?view=professionals&tenantId=' + encodeURIComponent(tenantId),
    { cache: 'no-store' }
  );
  const data = response.ok ? await response.json() : null;
  if (data?.success !== true || !Array.isArray(data.professionals)) {
    throw new Error('No se pudo consultar la lista de profesionales.');
  }
  return data.professionals.flatMap((row: any) => {
    if (row?.tenant_id !== tenantId || row.is_active !== true || !isValidUUID(row.id) ||
        !Array.isArray(row.schedule) || row.schedule.length !== 7) return [];
    const item = sanitizeProfessionalItem({
      id: row.id, tenant_id: tenantId, name: row.name, specialty: row.specialty,
      service_ids: row.service_ids, schedule: row.schedule, is_active: true,
    }, tenantId);
    return item?.serviceIds?.length ? [item] : [];
  });
}

export async function fetchProfessionalAgendaSlots(
  tenantId: string,
  professional: ProfessionalItem,
  dateStr: string,
  serviceDurationMinutes: number = 60
): Promise<ProfessionalAgendaSlot[]> {
  if (professional.tenant_id !== tenantId || !professional.isActive) return [];
  const query = new URLSearchParams({ tenantId, professionalId: professional.id, date: dateStr });
  const response = await fetch('/api/appointments/availability?' + query, { cache: 'no-store' });
  const data = response.ok ? await response.json() : null;
  if (data?.success !== true || !Array.isArray(data.intervals) ||
      !data.intervals.every((i: any) => typeof i?.startTime === 'string' &&
        /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(i.startTime) &&
        Number.isInteger(i.durationMinutes) && i.durationMinutes > 0)) {
    throw new Error('No se pudo verificar la disponibilidad.');
  }
  return computePublicAgendaSlotsFromIntervals(professional, dateStr, serviceDurationMinutes, data.intervals);
}

// ----------------------------------------------------------------------------
// 8. CATEGORÍAS (Por Tenant - Supabase Canónico con Caché Local)
// ----------------------------------------------------------------------------

/**
 * Referencia histórica de categorías demo por vertical.
 * Se preserva para fallback estático de diseño o referencia de catálogo,
 * pero NUNCA se inyecta automáticamente si Supabase devuelve una lista vacía [].
 */
export function getDefaultStoreCategories(tenantId: string, storeType: StoreType): Category[] {
  return storeType === 'restaurante'
    ? [
        {
          id: 'cat-rest-1',
          tenant_id: tenantId,
          name: 'Pizzas Artesanales',
          status: 'activo',
          created_at: '2026-09-01T12:00:00Z',
          updated_at: '2026-09-01T12:00:00Z',
        },
        {
          id: 'cat-rest-2',
          tenant_id: tenantId,
          name: 'Pastas Frescas',
          status: 'activo',
          created_at: '2026-09-01T12:00:00Z',
          updated_at: '2026-09-01T12:00:00Z',
        },
        {
          id: 'cat-rest-3',
          tenant_id: tenantId,
          name: 'Bebidas y Vinos',
          status: 'activo',
          created_at: '2026-09-01T12:00:00Z',
          updated_at: '2026-09-01T12:00:00Z',
        },
        {
          id: 'cat-rest-4',
          tenant_id: tenantId,
          name: 'Postres Clásicos',
          status: 'activo',
          created_at: '2026-09-01T12:00:00Z',
          updated_at: '2026-09-01T12:00:00Z',
        },
      ]
    : storeType === 'moda'
    ? [
        {
          id: 'cat-moda-1',
          tenant_id: tenantId,
          name: 'Vestidos & Enterizos',
          status: 'activo',
          created_at: '2026-09-02T12:00:00Z',
          updated_at: '2026-09-02T12:00:00Z',
        },
        {
          id: 'cat-moda-2',
          tenant_id: tenantId,
          name: 'Abrigos & Chaquetas',
          status: 'activo',
          created_at: '2026-09-02T12:00:00Z',
          updated_at: '2026-09-02T12:00:00Z',
        },
        {
          id: 'cat-moda-3',
          tenant_id: tenantId,
          name: 'Calzado & Botines',
          status: 'activo',
          created_at: '2026-09-02T12:00:00Z',
          updated_at: '2026-09-02T12:00:00Z',
        },
      ]
    : storeType === 'servicios'
    ? [
        {
          id: 'cat-serv-1',
          tenant_id: tenantId,
          name: 'Masoterapia & Relajación',
          status: 'activo',
          created_at: '2026-09-03T12:00:00Z',
          updated_at: '2026-09-03T12:00:00Z',
        },
        {
          id: 'cat-serv-2',
          tenant_id: tenantId,
          name: 'Cuidado Facial',
          status: 'activo',
          created_at: '2026-09-03T12:00:00Z',
          updated_at: '2026-09-03T12:00:00Z',
        },
        {
          id: 'cat-serv-3',
          tenant_id: tenantId,
          name: 'Paquetes de Spa',
          status: 'activo',
          created_at: '2026-09-03T12:00:00Z',
          updated_at: '2026-09-03T12:00:00Z',
        },
      ]
    : [
        {
          id: 'cat-gen-1',
          tenant_id: tenantId,
          name: 'Despensa & Abarrotes',
          status: 'activo',
          created_at: '2026-09-04T12:00:00Z',
          updated_at: '2026-09-04T12:00:00Z',
        },
        {
          id: 'cat-gen-2',
          tenant_id: tenantId,
          name: 'Lácteos & Refrigerados',
          status: 'activo',
          created_at: '2026-09-04T12:00:00Z',
          updated_at: '2026-09-04T12:00:00Z',
        },
        {
          id: 'cat-gen-3',
          tenant_id: tenantId,
          name: 'Limpieza del Hogar',
          status: 'activo',
          created_at: '2026-09-04T12:00:00Z',
          updated_at: '2026-09-04T12:00:00Z',
        },
      ];
}

/**
 * Obtiene las categorías cacheadas en localStorage para el tenantId de forma síncrona.
 * Si el comercio tiene guardado [], retorna [].
 * Si no tiene ningún registro en localStorage, retorna [].
 */
export function getCachedStoreCategories(tenantId: string): Category[] {
  if (!tenantId || typeof tenantId !== 'string' || !isValidTenantId(tenantId)) {
    return [];
  }
  return loadFromStorage<Category[]>(tenantId, 'categories', []).filter(c => c.tenant_id === tenantId);
}

/**
 * Retorna las categorías del comercio (síncrono para compatibilidad de interfaz inicial).
 * Respeta rigurosamente si el comercio tiene caché (incluso si es un array vacío []).
 */
export function getStoreCategories(tenantId: string, storeType?: StoreType): Category[] {
  if (!tenantId || typeof tenantId !== 'string' || !isValidTenantId(tenantId)) {
    return [];
  }

  // Si existe registro en localStorage para este tenant, devolverlo fielmente
  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    const raw = localStorage.getItem(getStorageKey(tenantId, 'categories')) ?? localStorage.getItem(getLegacyStorageKey(tenantId, 'categories'));
    if (raw !== null) {
      return loadFromStorage<Category[]>(tenantId, 'categories', []);
    }
  }

  // Si no hay caché y se especificó storeType como referencia histórica previa
  if (storeType) {
    const defaults = getDefaultStoreCategories(tenantId, storeType);
    return loadFromStorage<Category[]>(tenantId, 'categories', defaults);
  }

  return [];
}

// Los errores y las respuestas parciales nunca sustituyen la última lectura completa.
// La vitrina y el panel tienen distintas reglas de visibilidad y distintas copias.
async function readCatalog<T extends { id: string; tenant_id: string }>(
  tenantId: string, table: 'categories' | 'products' | 'promotions',
  normalize: (row: any, tenantId: string) => T | null, storefront = false, signal?: AbortSignal
): Promise<T[]> {
  if (!isValidTenantId(tenantId)) throw new Error('Comercio no válido.');
  const rows: T[] = [];
  const page = (from: number, to: number) => {
    signal?.throwIfAborted();
    const query = supabase.from(table).select('*', { count: 'exact' }).eq('tenant_id', tenantId);
    if (storefront) {
      query.eq('status', 'activo');
      if (table === 'products') query.eq('is_available', true);
    }
    if (signal) query.abortSignal(signal);
    return query.order('created_at', { ascending: table === 'categories' }).order('id').range(from, to);
  };
  type Rows = QueryData<ReturnType<typeof page>>;
  await readPages<Rows[number]>(page, row => {
    if (row.tenant_id !== tenantId || (storefront &&
        (row.status !== 'activo' || (table === 'products' && row.is_available !== true)))) {
      throw new Error('No se pudo verificar la lista del comercio.');
    }
    const item = normalize(row, tenantId);
    if (!item || item.id !== row.id || item.tenant_id !== tenantId) {
      throw new Error('No se pudo verificar un registro del catálogo.');
    }
    rows.push(item);
  });
  signal?.throwIfAborted();
  saveToStorage(tenantId, storefront ? 'public_' + table : table, rows);
  return rows;
}

export const fetchStoreCategories = shareRead((id, signal) =>
  readCatalog(id, 'categories', sanitizeCategoryItem, false, signal));
export const fetchPublicCategories = shareRead((id, signal) =>
  readCatalog(id, 'categories', sanitizeCategoryItem, true, signal));
export const getCachedPublicCategories = (id: string) =>
  loadFromStorage<Category[]>(id, 'public_categories', []).filter(c => c.tenant_id === id && c.status === 'activo');

// Solo para el panel. Leer también borradores e inactivos sin descargar el catálogo.
// Si falta un recuento o una página, la caché no permite autorizar el borrado.
export async function fetchCategoryInventory(tenantId: string, signal?: AbortSignal) {
  if (!isValidTenantId(tenantId)) throw new Error('Comercio no válido.');
  const categories: Category[] = [];
  const counts = new Map<string, number>();
  const page = (from: number, to: number) => {
    signal?.throwIfAborted();
    const query = supabase.from('categories')
      .select('*,products!products_category_id_fkey(count)', { count: 'exact' })
      .eq('tenant_id', tenantId)
      .eq('products.tenant_id', tenantId)
      .order('created_at').order('id').range(from, to);
    if (signal) query.abortSignal(signal);
    return query;
  };

  type Rows = QueryData<ReturnType<typeof page>>;
  await readPages<Rows[number]>(page, row => {
    const category = sanitizeCategoryItem(row, tenantId);
    const totals = row.products;
    const count = Array.isArray(totals) && totals.length === 1 ? totals[0]?.count : null;
    if (!category || row.tenant_id !== tenantId || !Number.isSafeInteger(count) || count < 0) {
      throw new Error('No se pudo verificar el número de productos de cada categoría.');
    }
    categories.push(category);
    counts.set(category.id, count);
  });
  signal?.throwIfAborted();
  saveToStorage(tenantId, 'categories', categories);
  return { categories, counts };
}

/**
 * Crea una nueva categoría de catálogo en Supabase como fuente canónica.
 * - Genera un UUID estándar en Supabase (o por defecto gen_random_uuid()).
 * - Asocia estrictamente tenant_id = tenantId.
 * - Sincroniza la caché local únicamente tras la confirmación exitosa de Supabase.
 */
export async function createStoreCategory(
  tenantId: string,
  name: string
): Promise<{ success: boolean; category?: Category; error?: string }> {
  if (!tenantId || typeof tenantId !== 'string' || !isValidTenantId(tenantId)) {
    return { success: false, error: 'Identificador de comercio (tenantId) no válido.' };
  }

  const trimmedName = name ? name.trim().slice(0, 100) : '';
  if (!trimmedName) {
    return { success: false, error: 'El nombre de la categoría es obligatorio.' };
  }

  try {
    const { data, error } = await supabase
      .from('categories')
      .insert({
        tenant_id: tenantId,
        name: trimmedName,
        status: 'activo',
      })
      .select('*')
      .single();

    if (error) {
      console.error('[CentralBo StoreAdmin] Error al crear categoría en Supabase:', error);
      return {
        success: false,
        error: error.message || 'Error al guardar la categoría en el servidor.',
      };
    }

    if (!data) {
      return {
        success: false,
        error: 'No se recibió respuesta al crear la categoría en el servidor.',
      };
    }

    const newCategory = sanitizeCategoryItem(data, tenantId);
    if (!newCategory) {
      return {
        success: false,
        error: 'Los datos devueltos por el servidor no tienen un formato válido.',
      };
    }

    // Actualizar caché local tras confirmación remota exitosa
    const currentCached = getCachedStoreCategories(tenantId);
    const updated = [...currentCached.filter((c) => c.id !== newCategory.id), newCategory];
    saveToStorage(tenantId, 'categories', updated);

    return { success: true, category: newCategory };
  } catch (err: any) {
    console.error('[CentralBo StoreAdmin] Excepción al crear categoría en Supabase:', err);
    return {
      success: false,
      error: err?.message || 'Error de conexión al crear la categoría.',
    };
  }
}

/**
 * Actualiza los campos permitidos ('name' y 'status') de una categoría en Supabase.
 * Soporta firmas:
 * - updateStoreCategory(tenantId, categoryId, updates)
 * - updateStoreCategory(categoryId, updates, tenantId?)
 */
export async function updateStoreCategory(
  tenantIdOrCategoryId: string,
  categoryIdOrUpdates: string | { name?: string; status?: CategoryStatus },
  updatesOrTenantId?: { name?: string; status?: CategoryStatus } | string
): Promise<{ success: boolean; category?: Category; error?: string }> {
  let tenantId = '';
  let categoryId = '';
  let updates: { name?: string; status?: CategoryStatus } = {};

  if (typeof categoryIdOrUpdates === 'string') {
    tenantId = tenantIdOrCategoryId;
    categoryId = categoryIdOrUpdates;
    updates =
      typeof updatesOrTenantId === 'object' && updatesOrTenantId !== null
        ? updatesOrTenantId
        : {};
  } else {
    categoryId = tenantIdOrCategoryId;
    updates =
      typeof categoryIdOrUpdates === 'object' && categoryIdOrUpdates !== null
        ? categoryIdOrUpdates
        : {};
    tenantId = typeof updatesOrTenantId === 'string' ? updatesOrTenantId : '';
  }

  if (!categoryId || typeof categoryId !== 'string') {
    return { success: false, error: 'Identificador de categoría no válido.' };
  }

  const payload: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };

  if (typeof updates.name === 'string') {
    const trimmed = updates.name.trim().slice(0, 100);
    if (!trimmed) {
      return { success: false, error: 'El nombre de la categoría no puede estar vacío.' };
    }
    payload.name = trimmed;
  }

  if (updates.status === 'activo' || updates.status === 'inactivo') {
    payload.status = updates.status;
  }

  try {
    let query = supabase.from('categories').update(payload).eq('id', categoryId);
    if (tenantId && isValidTenantId(tenantId)) {
      query = query.eq('tenant_id', tenantId);
    }

    const { data, error } = await query.select('*').maybeSingle();

    if (error) {
      console.error('[CentralBo StoreAdmin] Error al actualizar categoría en Supabase:', error);
      return {
        success: false,
        error: error.message || 'Error al actualizar la categoría en el servidor.',
      };
    }

    if (!data) {
      return {
        success: false,
        error: 'No se encontró la categoría o no se poseen permisos para modificarla.',
      };
    }

    const updatedCat = sanitizeCategoryItem(data, tenantId || data.tenant_id);
    if (!updatedCat) {
      return { success: false, error: 'Datos devueltos inválidos.' };
    }

    // Sincronizar caché local únicamente tras confirmación remota
    const actualTenantId = tenantId || updatedCat.tenant_id;
    if (actualTenantId && isValidTenantId(actualTenantId)) {
      const currentCached = getCachedStoreCategories(actualTenantId);
      const updatedList = currentCached.map((c) => (c.id === categoryId ? updatedCat : c));
      saveToStorage(actualTenantId, 'categories', updatedList);
    }

    return { success: true, category: updatedCat };
  } catch (err: any) {
    console.error('[CentralBo StoreAdmin] Excepción al actualizar categoría en Supabase:', err);
    return {
      success: false,
      error: err?.message || 'Error de conexión al actualizar la categoría.',
    };
  }
}

export async function deleteStoreCategory(
  tenantId: string,
  categoryId: string
): Promise<{ success: boolean; error?: string }> {
  if (!isValidTenantId(tenantId) || !isValidUUID(categoryId)) {
    return { success: false, error: 'Identificador de comercio o categoría no válido.' };
  }

  try {
    const { data, error } = await supabase.from('categories').delete()
      .eq('id', categoryId).eq('tenant_id', tenantId).select('id,tenant_id').single();

    // Otra sesión puede asignar un producto durante la confirmación del usuario.
    if (error?.code === '23503') {
      return {
        success: false,
        error: 'Esta categoría tiene productos asociados. Reasígnalos antes de eliminarla.',
      };
    }
    if (error || data?.id !== categoryId || data.tenant_id !== tenantId) {
      return { success: false, error: 'No se pudo confirmar la eliminación de la categoría.' };
    }

    // Sincronizar caché local únicamente tras confirmación remota
    const currentCached = getCachedStoreCategories(tenantId);
    saveToStorage(tenantId, 'categories', currentCached.filter(c => c.id !== categoryId));

    return { success: true };
  } catch (err: any) {
    console.error('[CentralBo StoreAdmin] Excepción al eliminar categoría en Supabase:', err);
    return {
      success: false,
      error: err?.message || 'Error de conexión al eliminar la categoría.',
    };
  }
}

/**
 * Guarda las categorías en la caché local del tenant (sincronización local).
 */
export function saveStoreCategories(
  tenantId: string,
  categories: Category[]
): void {
  saveToStorage(tenantId, 'categories', categories);
}

// ----------------------------------------------------------------------------
// 9. PRODUCTOS (Centralizados en Supabase - Fuente Canónica Multi-Tenant)
// ----------------------------------------------------------------------------

/**
 * Obtiene los productos del comercio desde la caché local del tenant.
 * Respeta rigurosamente si el catálogo está vacío ([]) sin inyectar datos demo.
 */
export function getCachedStoreProducts(tenantId: string): Product[] {
  if (!tenantId || typeof tenantId !== 'string' || !isValidTenantId(tenantId)) {
    return [];
  }
  return loadFromStorage<Product[]>(tenantId, 'products', []).filter(p => p.tenant_id === tenantId);
}

/**
 * Retorna los productos del comercio (síncrono para render inicial de la interfaz).
 * NUNCA auto-genera productos DEMO ni sobrescribe catálogos vacíos.
 */
export function getStoreProducts(tenantId: string, _storeType?: StoreType): Product[] {
  return getCachedStoreProducts(tenantId);
}

export const fetchStoreProducts = shareRead((id, signal) =>
  readCatalog(id, 'products', sanitizeProductItem, false, signal));
export const fetchPublicProducts = shareRead((id, signal) =>
  readCatalog(id, 'products', sanitizeProductItem, true, signal));
export const getCachedPublicProducts = (id: string) =>
  loadFromStorage<Product[]>(id, 'public_products', []).filter(p =>
    p.tenant_id === id && p.status === 'activo' && p.is_available);

// Solo se usa cuando el comercio cambia las asignaciones explícitamente.
// Si falla una versión o un permiso, PostgreSQL revierte la operación completa.
async function saveAssignedService(
  tenantId: string, productId: string, payload: Record<string, unknown>,
  version: string | null, changes: AssignmentChange[]
) {
  const { data, error } = await supabase.rpc('save_service_assignments', {
    p_product: { ...payload, id: productId, tenant_id: tenantId },
    p_expected_updated_at: version,
    p_changes: changes,
  });
  if (error || data?.id !== productId || data?.tenant_id !== tenantId) {
    return { data: null, error: {
      message: error?.code === '42501'
        ? 'Se necesitan permisos de administración para asignar profesionales.'
        : 'No se confirmó el servicio y su asignación. Actualiza la agenda y revisa los cambios antes de reintentar.',
    } };
  }
  return { data, error: null };
}

/**
 * Crea un nuevo producto de catálogo en Supabase como fuente canónica.
 * - NO genera manualmente el ID; delega en PostgreSQL gen_random_uuid().
 * - Asocia estrictamente tenant_id = tenantId.
 * - Valida category_id (UUID existente o null).
 * - Sincroniza la caché local únicamente tras la confirmación exitosa de Supabase.
 */
export async function createStoreProduct(
  tenantId: string,
  productInput: Partial<Product>,
  changes: AssignmentChange[] = []
): Promise<{ success: boolean; product?: Product; error?: string }> {
  if (!tenantId || typeof tenantId !== 'string' || !isValidTenantId(tenantId)) {
    return { success: false, error: 'Identificador de comercio (tenantId) no válido.' };
  }

  const invalidExtras = extrasError(productInput.attributes?.modifiers);
  if (invalidExtras) return { success: false, error: invalidExtras };
  const trimmedName = typeof productInput.name === 'string' ? productInput.name.trim().slice(0, 150) : '';
  if (!trimmedName) {
    return { success: false, error: 'El nombre del producto es obligatorio.' };
  }

  const rawPrice = productInput.price;
  const numPrice = Number(rawPrice);
  if (
    (typeof rawPrice !== 'number' && typeof rawPrice !== 'string') ||
    isNaN(numPrice) ||
    !Number.isFinite(numPrice) ||
    numPrice < 0
  ) {
    return { success: false, error: 'El precio debe ser un número válido mayor o igual a 0.' };
  }

  const validCategoryId =
    productInput.category_id && isValidUUID(productInput.category_id)
      ? productInput.category_id.trim()
      : null;

  const validStatus: ProductStatus =
    productInput.status === 'inactivo' || productInput.status === 'borrador'
      ? productInput.status
      : 'activo';

  const cleanAttrs =
    sanitizeProductItem(
      {
        name: trimmedName,
        price: numPrice,
        attributes: productInput.attributes || {},
      },
      tenantId
    )?.attributes || {};

  const targetId =
    productInput.id && isValidUUID(productInput.id)
      ? productInput.id.trim()
      : undefined;

  const rawImages = Array.isArray(productInput.images)
    ? productInput.images.filter((img): img is string => typeof img === 'string' && Boolean(img.trim())).slice(0, 3)
    : [];
  if (rawImages.length > 0) {
    cleanAttrs.images = rawImages;
  }

  const primaryImage =
    rawImages[0] ||
    (typeof productInput.image_url === 'string' && productInput.image_url.trim()
      ? productInput.image_url.trim()
      : null);

  const payload: Record<string, unknown> = {
    tenant_id: tenantId,
    category_id: validCategoryId,
    name: trimmedName,
    description:
      typeof productInput.description === 'string' && productInput.description.trim()
        ? productInput.description.trim().slice(0, 1000)
        : null,
    price: numPrice,
    is_available: productInput.is_available ?? true,
    image_url: primaryImage,
    status: validStatus,
    attributes: cleanAttrs,
  };

  if (targetId) {
    payload.id = targetId;
  }

  try {
    if (changes.length && !targetId) return { success: false, error: 'Falta el identificador del servicio.' };
    const { data, error } = changes.length
      ? await saveAssignedService(tenantId, targetId!, payload, null, changes)
      : await supabase.from('products').insert(payload).select('*').single();

    if (error) {
      console.error('[CentralBo StoreAdmin] Error al crear producto en Supabase:', error);
      return {
        success: false,
        error: error.message || 'Error al guardar el producto en el servidor.',
      };
    }

    if (!data) {
      return {
        success: false,
        error: 'No se recibió respuesta al crear el producto en el servidor.',
      };
    }

    const newProduct = sanitizeProductItem(data, tenantId);
    if (!newProduct) {
      return {
        success: false,
        error: 'Los datos devueltos por el servidor no tienen un formato válido.',
      };
    }

    // Actualizar caché local tras confirmación remota exitosa
    const currentCached = getCachedStoreProducts(tenantId);
    const updated = [newProduct, ...currentCached.filter((p) => p.id !== newProduct.id)];
    saveToStorage(tenantId, 'products', updated);

    return { success: true, product: newProduct };
  } catch (err: any) {
    console.error('[CentralBo StoreAdmin] Excepción al crear producto en Supabase:', err);
    return {
      success: false,
      error: err?.message || 'Error de conexión al crear el producto.',
    };
  }
}

/**
 * Actualiza los campos permitidos de un producto en Supabase.
 * - Respeta id y tenant_id.
 * - Valida category_id (UUID o null).
 * - Sincroniza la caché local únicamente tras confirmación de Supabase.
 */
export async function updateStoreProduct(
  tenantId: string,
  productId: string,
  updates: Partial<Product>,
  changes: AssignmentChange[] = []
): Promise<{ success: boolean; product?: Product; error?: string }> {
  if (!tenantId || typeof tenantId !== 'string' || !isValidTenantId(tenantId)) {
    return { success: false, error: 'Identificador de comercio (tenantId) no válido.' };
  }

  if (!productId || typeof productId !== 'string' || !isValidUUID(productId)) {
    return { success: false, error: 'Identificador de producto (UUID) no válido.' };
  }

  const payload: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };

  if (typeof updates.name === 'string') {
    const trimmed = updates.name.trim().slice(0, 150);
    if (!trimmed) {
      return { success: false, error: 'El nombre del producto no puede estar vacío.' };
    }
    payload.name = trimmed;
  }

  if (updates.price !== undefined) {
    const numPrice = Number(updates.price);
    if (isNaN(numPrice) || !Number.isFinite(numPrice) || numPrice < 0) {
      return { success: false, error: 'El precio debe ser un número válido mayor o igual a 0.' };
    }
    payload.price = numPrice;
  }

  if (updates.description !== undefined) {
    payload.description =
      typeof updates.description === 'string' && updates.description.trim()
        ? updates.description.trim().slice(0, 1000)
        : null;
  }

  if (updates.category_id !== undefined) {
    payload.category_id =
      updates.category_id && isValidUUID(updates.category_id)
        ? updates.category_id.trim()
        : null;
  }

  if (updates.is_available !== undefined) {
    payload.is_available = Boolean(updates.is_available);
  }

  if (updates.image_url !== undefined) {
    payload.image_url =
      typeof updates.image_url === 'string' && updates.image_url.trim()
        ? updates.image_url.trim()
        : null;
  }

  const images = updates.images?.filter(img => typeof img === 'string' && img.trim()).slice(0, 3);
  if (images) payload.image_url = images[0] || null;

  if (updates.status !== undefined) {
    payload.status =
      updates.status === 'inactivo' || updates.status === 'borrador'
        ? updates.status
        : 'activo';
  }

  const invalidExtras = extrasError(updates.attributes?.modifiers);
  if (invalidExtras) return { success: false, error: invalidExtras };
  if (updates.attributes !== undefined && typeof updates.attributes === 'object') {
    const cleanAttrs =
      sanitizeProductItem(
        {
          name: updates.name || 'valid',
          price: updates.price !== undefined ? Number(updates.price) : 10,
          attributes: updates.attributes,
        },
        tenantId
      )?.attributes || {};
    payload.attributes = cleanAttrs;
  }

  try {
    // La copia del navegador puede ser anterior a una edición desde otro dispositivo.
    const changesPhotos = images !== undefined || updates.image_url !== undefined || updates.attributes !== undefined;
    const previous = changesPhotos ? await supabase.from('products')
      .select('id,tenant_id,image_url,attributes,updated_at')
      .eq('tenant_id', tenantId).eq('id', productId).single() : null;
    const before = previous?.data;
    if (previous && (previous.error || !before?.updated_at || before.id !== productId ||
        before.tenant_id !== tenantId || (updates.updated_at && before.updated_at !== updates.updated_at))) {
      return { success: false, error: 'No se pudo verificar la versión del producto. Actualiza el catálogo antes de editar.' };
    }
    if (images) {
      const attrs: Record<string, unknown> = {
        ...(before?.attributes || {}),
        ...(payload.attributes as Record<string, unknown> | undefined),
        images,
      };
      // La lista vigente sustituye también el formato anterior de galería.
      if (Array.isArray(attrs.gallery_images)) attrs.gallery_images = images;
      payload.attributes = attrs;
    }

    let query = supabase.from('products').update(payload).eq('id', productId).eq('tenant_id', tenantId);
    if (before) query = query.eq('updated_at', before.updated_at);
    if (changes.length && (!before || !updates.updated_at)) {
      return { success: false, error: 'Actualiza el servicio antes de cambiar sus profesionales.' };
    }
    const { data, error } = changes.length
      ? await saveAssignedService(tenantId, productId, payload, before!.updated_at, changes)
      : await query.select('*').single();

    if (error) {
      console.error('[CentralBo StoreAdmin] Error al actualizar producto en Supabase:', error);
      return {
        success: false,
        error: error.message || 'Error al actualizar el producto en el servidor.',
      };
    }

    if (data?.id !== productId || data?.tenant_id !== tenantId ||
        ('image_url' in payload && data.image_url !== payload.image_url) ||
        (images && JSON.stringify(data.attributes?.images) !== JSON.stringify(images))) {
      return { success: false, error: 'No se confirmó la edición. Actualiza el catálogo antes de volver a intentarlo.' };
    }

    const updatedProduct = sanitizeProductItem(data, tenantId);
    if (!updatedProduct) {
      return { success: false, error: 'Datos devueltos inválidos por el servidor.' };
    }

    // Sincronizar caché local únicamente tras confirmación remota
    const currentCached = getCachedStoreProducts(tenantId);
    const updatedList = currentCached.map((p) => (p.id === productId ? updatedProduct : p));
    saveToStorage(tenantId, 'products', updatedList);

    if (before) await retireProductPhotos(tenantId, before, data);
    return { success: true, product: updatedProduct };
  } catch (err: any) {
    console.error('[CentralBo StoreAdmin] Excepción al actualizar producto en Supabase:', err);
    return {
      success: false,
      error: err?.message || 'Error de conexión al actualizar el producto.',
    };
  }
}

/**
 * Elimina un producto del catálogo en Supabase.
 * - Filtra por id y tenant_id.
 * - Sincroniza la caché local únicamente tras confirmación remota.
 * - Si se elimina el último producto, la lista queda en [] y no se reinyectan demos.
 */
export async function deleteStoreProduct(
  tenantId: string,
  productId: string
): Promise<{ success: boolean; error?: string }> {
  if (!tenantId || typeof tenantId !== 'string' || !isValidTenantId(tenantId)) {
    return { success: false, error: 'Identificador de comercio (tenantId) no válido.' };
  }

  if (!isValidUUID(productId)) {
    return { success: false, error: 'Identificador de producto no válido.' };
  }

  try {
    const { data, error } = await supabase
      .from('products')
      .delete()
      .eq('id', productId)
      .eq('tenant_id', tenantId)
      .select('id,tenant_id,image_url,attributes')
      .single();

    if (error?.code === '23503') {
      return {
        success: false,
        error: 'El producto está vinculado a otros registros. Puedes desactivarlo para conservar su historial y sus fotos.',
      };
    }
    if (error || data?.id !== productId || data?.tenant_id !== tenantId) {
      return { success: false, error: 'No se confirmó la eliminación. Actualiza el catálogo antes de reintentar.' };
    }

    // Sincronizar caché local únicamente tras confirmación remota
    const currentCached = getCachedStoreProducts(tenantId);
    const updatedList = currentCached.filter((p) => p.id !== productId);
    saveToStorage(tenantId, 'products', updatedList);
    await retireProductPhotos(tenantId, data);
    return { success: true };
  } catch (err: any) {
    console.error('[CentralBo StoreAdmin] Excepción al eliminar producto en Supabase:', err);
    return {
      success: false,
      error: err?.message || 'Error de conexión al eliminar el producto.',
    };
  }
}

/**
 * Cambia la disponibilidad de un producto en Supabase.
 */
export async function toggleStoreProductAvailability(
  tenantId: string,
  productId: string,
  currentAvailability: boolean
): Promise<{ success: boolean; product?: Product; error?: string }> {
  return updateStoreProduct(tenantId, productId, { is_available: !currentAvailability });
}

/**
 * Guarda los productos en la caché local del tenant (sincronización local).
 */
export function saveStoreProducts(
  tenantId: string,
  products: Product[]
): void {
  if (!Array.isArray(products)) {
    console.warn('[CentralBo StoreAdmin] Intento de guardar productos con valor no válido.');
    return;
  }
  const sanitized = products
    .map((p) => sanitizeProductItem(p, tenantId))
    .filter((p): p is Product => p !== null);
  saveToStorage(tenantId, 'products', sanitized);
}

// ----------------------------------------------------------------------------
// 10. PEDIDOS (Por Tenant con los 7 estados canónicos y sincronización Supabase)
// ----------------------------------------------------------------------------

/**
 * Obtiene los pedidos del tenant desde la caché local o estado inicial limpio.
 * NO inyecta pedidos demo/ficticios. Comercios nuevos comienzan con [].
 */
export function getStoreOrders(tenantId: string): Order[] {
  const loaded = loadFromStorage<Order[]>(tenantId, 'orders', []);
  // Filtrar pedidos demo residuales de pruebas previas ('ord-100X')
  return Array.isArray(loaded) ? loaded.filter((o) => !o.id.startsWith('ord-100')) : [];
}

/**
 * Consulta de forma centralizada los pedidos reales en Supabase filtrando exclusivamente por tenant_id.
 * Sincroniza la caché local y retorna la lista ordenada descendentemente por fecha.
 */
const ORDER_COLUMNS = 'id,tenant_id,customer_id,customer_name,customer_email,customer_phone,status,total,created_at,updated_at,order_number:checkout_details->>orderNumber';

export async function fetchStoreOrders(
  tenantId: string, requireRemote = true, signal?: AbortSignal
): Promise<Order[]> {
  if (!isValidTenantId(tenantId)) throw new Error('Comercio no válido.');
  try {
    const orders: Order[] = [];
    await readPages<Omit<Order, 'total'> & { total: number | string }>((from, to) => {
      signal?.throwIfAborted();
      const query = supabase.from('orders')
        .select(ORDER_COLUMNS, { count: 'exact' })
        .eq('tenant_id', tenantId)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, to);
      if (signal) query.abortSignal(signal);
      return query;
    }, row => {
      // Una fila inválida alteraría tanto el recuento como las ventas y el ticket promedio.
      if (row.tenant_id !== tenantId || !CANONICAL_ORDER_STATUSES.includes(row.status) ||
          (typeof row.total !== 'number' && (typeof row.total !== 'string' || !row.total.trim()))) {
        throw new Error('Pedido incompleto.');
      }
      const order = sanitizeOrderItem({ ...row, total: Number(row.total) }, tenantId);
      if (!order || order.id !== row.id) throw new Error('Pedido no válido.');
      orders.push(order);
    });
    signal?.throwIfAborted();
    saveStoreOrders(tenantId, orders);
    return orders;
  } catch (error) {
    if (signal?.aborted) throw error;
    if (requireRemote) throw new Error('No se pudo verificar la lista completa de pedidos. Vuelve a intentarlo.');
    return getStoreOrders(tenantId);
  }
}

// Solicitar direcciones y notas solo al abrir el detalle. No se guardan en la caché del panel.
export async function fetchOrderDetails(tenantId: string, orderId: string): Promise<{
  checkout: OrderCheckoutDetails | null; items: OrderItemDetail[];
}> {
  const { data, error } = await supabase.from('orders')
    .select('id, tenant_id, checkout_details, order_items(id,tenant_id,order_id,product_id,quantity,unit_price,created_at,item_details,products(name,image_url))')
    .eq('tenant_id', tenantId)
    .eq('id', orderId)
    .eq('order_items.tenant_id', tenantId)
    .single();
  if (error || !data || data.id !== orderId || data.tenant_id !== tenantId || !Array.isArray(data.order_items)) {
    throw new Error('No se pudo consultar el detalle del pedido.');
  }
  const checkout: OrderCheckoutDetails | null = data.checkout_details ?? null;
  const items: OrderItemDetail[] = data.order_items.map((line: any) => {
    if (line.tenant_id !== tenantId || line.order_id !== orderId || (checkout && !line.item_details)) {
      throw new Error('No se pudo verificar el detalle del pedido.');
    }
    const product = Array.isArray(line.products) ? line.products[0] : line.products;
    return {
      id: line.id, order_id: orderId, tenant_id: tenantId, product_id: line.product_id,
      quantity: Number(line.quantity), unit_price: Number(line.unit_price), created_at: line.created_at,
      item_details: line.item_details ?? null,
      product_name: line.item_details?.productName || product?.name,
      product_image_url: line.item_details?.imageUrl ?? product?.image_url ?? null,
    };
  });
  if (checkout && (checkout.version !== 1 || checkout.itemCount !== items.length)) {
    throw new Error('No se pudo verificar el pedido completo.');
  }
  items.sort((a,b) => (a.item_details?.position ?? 0) - (b.item_details?.position ?? 0)
    || a.created_at.localeCompare(b.created_at));
  return { checkout, items };
}

export function saveStoreOrders(tenantId: string, orders: Order[]): void {
  if (!Array.isArray(orders)) {
    console.warn('[CentralBo StoreAdmin] Intento de guardar pedidos con valor no válido.');
    return;
  }
  const sanitized = orders
    .map((o) => sanitizeOrderItem(o, tenantId))
    .filter((o): o is Order => o !== null && !o.id.startsWith('ord-100'));
  saveToStorage(tenantId, 'orders', sanitized);
}

export async function updateOrderStatus(
  tenantId: string,
  orderId: string,
  newStatus: OrderStatus,
  expected: Pick<Order, 'updated_at' | 'status'>
): Promise<{ success: boolean; order?: Order; error?: string }> {
  // Validación estricta en runtime: debe pertenecer exclusivamente al conjunto canónico
  if (
    !expected?.updated_at || !CANONICAL_ORDER_STATUSES.includes(expected.status) ||
    !newStatus ||
    typeof newStatus !== 'string' ||
    !CANONICAL_ORDER_STATUSES.includes(newStatus)
  ) {
    console.warn(`[CentralBo StoreAdmin] Estado de pedido rechazado por no ser canónico: "${newStatus}"`);
    return { success: false, error: 'Estado no canónico' };
  }

  try {
    const { data, error } = await supabase.from('orders')
      .update({ status: newStatus })
      .eq('id', orderId)
      .eq('tenant_id', tenantId)
      .eq('status', expected.status)
      .eq('updated_at', expected.updated_at)
      .select(ORDER_COLUMNS)
      .maybeSingle();
    if (!error && !data) {
      return { success: false, error: 'El pedido cambió o ya no está disponible. Se volverá a consultar la lista.' };
    }
    if (error || !data || data.id !== orderId || data.tenant_id !== tenantId || data.status !== newStatus) {
      return { success: false, error: 'No se pudo confirmar el cambio en Supabase. Actualiza el pedido.' };
    }
    const order = sanitizeOrderItem({ ...data, total: Number(data.total) }, tenantId);
    if (!order) return { success: false, error: 'Respuesta de pedido incompleta.' };
    if (!data.updated_at) return { success: false, error: 'Falta la versión del pedido.' };
    const previous = getStoreOrders(tenantId);
    saveStoreOrders(tenantId, previous.map(o =>
      o.id === orderId && o.updated_at === expected.updated_at ? order : o
    ));
    return { success: true, order };
  } catch {
    return { success: false, error: 'No se pudo verificar el estado. Actualiza el pedido.' };
  }
}

// ----------------------------------------------------------------------------
// 11. PROMOCIONES (FASE 2 - PARTE 1: PERSISTENCIA CANÓNICA Y ADMINISTRACIÓN)
// ----------------------------------------------------------------------------

export interface DbPromotionRow {
  id: string;
  tenant_id: string;
  code: string;
  discount_type: 'percentage' | 'fixed';
  discount_value: number;
  start_date: string;
  end_date: string;
  min_purchase: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

function mapDbRowToPromotion(row: any): PromotionCode {
  return {
    id: String(row.id),
    tenant_id: String(row.tenant_id),
    code: String(row.code).trim().toUpperCase(),
    discountType: row.discount_type === 'fixed' ? 'fixed' : 'percentage',
    discountValue: Number(row.discount_value) || 0,
    startDate: String(row.start_date || ''),
    endDate: String(row.end_date || ''),
    minPurchase: Number(row.min_purchase) || 0,
    isActive: Boolean(row.is_active),
    createdAt: row.created_at ? String(row.created_at) : undefined,
    updatedAt: row.updated_at ? String(row.updated_at) : undefined,
  };
}

/**
 * Obtiene las promociones cacheadas localmente para un tenant.
 * NOTA CANÓNICA: Retorna exclusivamente la caché local. Si está vacía retorna [],
 * NUNCA datos ficticios ni fallbacks demo como BIENVENIDO10 o ENVIOGRATIS20.
 */
export function getCachedStorePromotions(tenantId: string): PromotionCode[] {
  if (!tenantId) return [];
  return loadFromStorage<PromotionCode[]>(tenantId, 'promotions', []).filter(p => p.tenant_id === tenantId);
}

/**
 * Mantiene compatibilidad sincrónica para lectores existentes utilizando la caché local no-autoritativa.
 */
export function getStorePromotions(tenantId: string): PromotionCode[] {
  return getCachedStorePromotions(tenantId);
}

/**
 * Actualiza la caché local de promociones del tenant.
 */
export function saveStorePromotions(
  tenantId: string,
  promos: PromotionCode[]
): void {
  if (!tenantId) return;
  saveToStorage(tenantId, 'promotions', promos);
}

export const fetchStorePromotions = shareRead((id, signal) =>
  readCatalog(id, 'promotions', row => typeof row.code === 'string' && row.code.trim()
    ? mapDbRowToPromotion(row) : null, false, signal));

export function getCachedPublicPromotions(tenantId: string): PromotionCode[] {
  const today = promotionDay();
  return loadFromStorage<PromotionCode[]>(tenantId, 'public_promotions', []).filter(p =>
    p.tenant_id === tenantId && p.isActive && typeof p.code === 'string' &&
    promotionPeriod(p.startDate, p.endDate, today) === 'current');
}

// La API pública aplica vigencia y permisos incluso con una sesión administrativa abierta.
export async function fetchPublicActivePromotions(tenantId: string, signal?: AbortSignal): Promise<PromotionCode[]> {
  if (!isValidTenantId(tenantId)) throw new Error('Comercio no válido.');
  const res = await fetch('/api/promotions/active?tenantId=' + encodeURIComponent(tenantId), {
    cache: 'no-store', signal,
  });
  const json = res.ok ? await res.json() : null;
  if (json?.success !== true || !Array.isArray(json.promotions)) {
    throw new Error('No se pudieron consultar las promociones.');
  }
  const today = promotionDay();
  const seen = new Set<string>();
  const active: PromotionCode[] = json.promotions.map((p: PromotionCode & { tenantId?: string }) => {
    if (!p?.id || seen.has(p.id) || (p.tenant_id ?? p.tenantId) !== tenantId ||
        typeof p.code !== 'string' || !p.code.trim() || p.isActive !== true ||
        promotionPeriod(p.startDate, p.endDate, today) !== 'current') {
      throw new Error('No se pudo verificar la lista de promociones.');
    }
    seen.add(p.id);
    return { ...p, tenant_id: tenantId };
  });
  signal?.throwIfAborted();
  saveToStorage(tenantId, 'public_promotions', active);
  return active;
}

/**
 * Crea una nueva promoción canónica en Supabase.
 * Genera el UUID persistente en el backend y valida unicidad por (tenant_id, code).
 * La caché local se actualiza exclusivamente tras confirmación remota exitosa.
 */
export async function createStorePromotion(
  tenantId: string,
  promoData: Omit<PromotionCode, 'id'>
): Promise<{ success: boolean; data?: PromotionCode; error?: string }> {
  if (!tenantId || !isValidTenantId(tenantId)) {
    return { success: false, error: 'Identificador de comercio (tenantId) inválido.' };
  }

  const cleanCode = (promoData.code || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!cleanCode) {
    return { success: false, error: 'El código promocional no puede estar vacío.' };
  }

  const numDiscount = Number(promoData.discountValue);
  const invalidDiscount = discountError(promoData.discountType, numDiscount);
  if (invalidDiscount) return { success: false, error: invalidDiscount };

  const numMinPurchase = Number(promoData.minPurchase || 0);
  if (!Number.isFinite(numMinPurchase) || numMinPurchase < 0) {
    return { success: false, error: 'El monto de compra mínima no puede ser negativo.' };
  }

  const defaults = defaultPromotionDates();
  const dbPayload = {
    tenant_id: tenantId,
    code: cleanCode,
    discount_type: promoData.discountType === 'fixed' ? 'fixed' : 'percentage',
    discount_value: numDiscount,
    start_date: promoData.startDate || defaults.startDate,
    end_date: promoData.endDate || defaults.endDate,
    min_purchase: numMinPurchase,
    is_active: promoData.isActive !== undefined ? Boolean(promoData.isActive) : true,
  };

  try {
    const { data, error } = await supabase
      .from('promotions')
      .insert(dbPayload)
      .select('*')
      .single();

    if (error) {
      if (
        error.code === '23505' ||
        error.message?.includes('uq_promotions_tenant_code') ||
        error.message?.includes('duplicate key')
      ) {
        return {
          success: false,
          error: `El código promocional "${cleanCode}" ya existe en este comercio.`,
        };
      }
      return {
        success: false,
        error: error.message || 'Error al persistir la promoción en la base de datos.',
      };
    }

    if (data) {
      const createdPromo = mapDbRowToPromotion(data);
      const currentCached = getCachedStorePromotions(tenantId);
      const updatedCache = [createdPromo, ...currentCached.filter(p => p.id !== createdPromo.id)];
      saveStorePromotions(tenantId, updatedCache);
      return { success: true, data: createdPromo };
    }
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Excepción inesperada al crear promoción.',
    };
  }

  return { success: false, error: 'Respuesta inválida del servidor.' };
}

/**
 * Actualiza puntualmente una promoción en Supabase (edición, pausar, reactivar).
 * La caché local se actualiza exclusivamente tras confirmación remota exitosa.
 */
export async function updateStorePromotion(
  tenantId: string,
  promoId: string,
  updates: Partial<PromotionCode>
): Promise<{ success: boolean; data?: PromotionCode; error?: string }> {
  if (!tenantId || !isValidTenantId(tenantId)) {
    return { success: false, error: 'Identificador de comercio (tenantId) inválido.' };
  }

  if (!promoId || !promoId.trim()) {
    return { success: false, error: 'Identificador de promoción no proporcionado.' };
  }

  const dbUpdates: Record<string, any> = {
    updated_at: new Date().toISOString(),
  };

  if (updates.code !== undefined) {
    const cleanCode = updates.code.trim().toUpperCase().replace(/\s+/g, '');
    if (!cleanCode) {
      return { success: false, error: 'El código promocional no puede estar vacío.' };
    }
    dbUpdates.code = cleanCode;
  }

  if (updates.discountType !== undefined || updates.discountValue !== undefined) {
    let type = updates.discountType;
    let amount = updates.discountValue;
    if (type === undefined || amount === undefined) {
      try {
        const { data, error } = await supabase.from('promotions')
          .select('discount_type,discount_value').eq('tenant_id', tenantId).eq('id', promoId).single();
        if (error || !data) throw new Error();
        if (type === undefined) type = data.discount_type;
        if (amount === undefined) amount = Number(data.discount_value);
      } catch {
        return { success: false, error: 'No se pudo verificar el descuento actual. Actualiza los cupones.' };
      }
    }
    const invalid = discountError(type ?? '', Number(amount));
    if (invalid) return { success: false, error: invalid };
    if (updates.discountType !== undefined) dbUpdates.discount_type = type;
    if (updates.discountValue !== undefined) dbUpdates.discount_value = Number(amount);
  }

  if (updates.startDate !== undefined) {
    dbUpdates.start_date = updates.startDate;
  }

  if (updates.endDate !== undefined) {
    dbUpdates.end_date = updates.endDate;
  }

  if (updates.minPurchase !== undefined) {
    const minP = Number(updates.minPurchase);
    if (!Number.isFinite(minP) || minP < 0) {
      return { success: false, error: 'La compra mínima no puede ser negativa.' };
    }
    dbUpdates.min_purchase = minP;
  }

  if (updates.isActive !== undefined) {
    dbUpdates.is_active = Boolean(updates.isActive);
  }

  try {
    const { data, error } = await supabase
      .from('promotions')
      .update(dbUpdates)
      .eq('id', promoId)
      .eq('tenant_id', tenantId)
      .select('*')
      .single();

    if (error) {
      if (
        error.code === '23505' ||
        error.message?.includes('uq_promotions_tenant_code') ||
        error.message?.includes('duplicate key')
      ) {
        return {
          success: false,
          error: 'El código promocional ya existe en este comercio.',
        };
      }
      return {
        success: false,
        error: error.message || 'Error al actualizar la promoción en la base de datos.',
      };
    }

    if (data) {
      const updatedPromo = mapDbRowToPromotion(data);
      const currentCached = getCachedStorePromotions(tenantId);
      const updatedCache = currentCached.map(p => p.id === promoId ? updatedPromo : p);
      saveStorePromotions(tenantId, updatedCache);
      return { success: true, data: updatedPromo };
    }
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Excepción al actualizar promoción.',
    };
  }

  return { success: false, error: 'No se pudo actualizar la promoción.' };
}

/**
 * Elimina una promoción exclusivamente en Supabase por ID y tenant_id.
 * La caché local se actualiza únicamente tras confirmación remota exitosa.
 */
export async function deleteStorePromotion(
  tenantId: string,
  promoId: string
): Promise<{ success: boolean; error?: string }> {
  if (!tenantId || !isValidTenantId(tenantId)) {
    return { success: false, error: 'Identificador de comercio (tenantId) inválido.' };
  }

  if (!promoId || !promoId.trim()) {
    return { success: false, error: 'Identificador de promoción inválido.' };
  }

  try {
    const { data, error } = await supabase
      .from('promotions')
      .delete()
      .eq('id', promoId)
      .eq('tenant_id', tenantId)
      .select('id,tenant_id')
      .single();

    if (error || data?.id !== promoId || data?.tenant_id !== tenantId) {
      return { success: false, error: 'No se pudo confirmar la eliminación del cupón.' };
    }

    const currentCached = getCachedStorePromotions(tenantId);
    saveStorePromotions(tenantId, currentCached.filter(p => p.id !== promoId));
    return { success: true };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Excepción al eliminar promoción.',
    };
  }
}

// ----------------------------------------------------------------------------
// 12. Estadísticas medidas en Supabase con la sesión del comercio.
// ----------------------------------------------------------------------------
export async function getStoreStatistics(tenantId: string): Promise<StoreStatistics> {
  if (!isValidUUID(tenantId)) throw new Error('Tienda no válida.');
  const { data, error } = await supabase.rpc('store_analytics', { p_tenant_id: tenantId });
  const count = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
  if (error || !data || ![data.todayVisits, data.last7DaysVisits, data.last30DaysVisits, data.convertedVisits,
      data.totalOrders, data.completedOrders, data.appointments].every(count) ||
      !Number.isFinite(data.completedAmount) || data.convertedVisits > data.last30DaysVisits ||
      !Array.isArray(data.mostViewedProducts) || data.mostViewedProducts.some((p: any) =>
        !p?.id || typeof p.name !== 'string' || !count(p.views) || p.views > data.last30DaysVisits)) {
    throw new Error('No se pudieron verificar las estadísticas.');
  }
  return {
    ...data,
    conversionRate: data.last30DaysVisits
      ? Number((100 * data.convertedVisits / data.last30DaysVisits).toFixed(1)) : null,
  };
}
