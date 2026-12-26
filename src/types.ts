/**
 * Tipos globales para CentralBo — SaaS Marketplace Verticalizado & PWA
 * Basado estrictamente en el esquema aprobado de la Fase 1 (/supabase/01_schema.sql)
 */

export type StoreType = 'general' | 'restaurante' | 'moda' | 'servicios' | 'billar' | 'salud';
export type StoreStatus = 'activo' | 'inactivo' | 'suspendido' | 'prueba';
export type StoreUserRole = 'admin' | 'staff' | 'superadmin';
export type CategoryStatus = 'activo' | 'inactivo';
export type ProductStatus = 'activo' | 'inactivo' | 'borrador';
export type OrderStatus =
  | 'pendiente'
  | 'recibido'
  | 'pagado'
  | 'en_preparacion'
  | 'despachado'
  | 'completado'
  | 'cancelado';

export interface Store {
  id: string;
  plan_id?: PlanId | null;
  name: string;
  slug: string | null;
  store_type: StoreType;
  status: StoreStatus;
  logo_url: string | null;
  profile?: StoreProfileSettings | Record<string, any> | null;
  appearance?: StoreAppearanceSettings | Record<string, any> | null;
  schedule?: StoreScheduleDay[] | null;
  shipping?: StoreShippingSettings | null;
  scheduled_orders?: StoreScheduledOrdersSettings | null;
  payment_settings?: StorePaymentSettings | Record<string, any> | null;
  vertical_config?: StoreVerticalConfig | Record<string, any> | null;
  created_at: string;
  updated_at: string;
}

export interface StoreUser {
  id: string;
  tenant_id: string;
  user_id: string;
  role: StoreUserRole;
  full_name: string | null;
  email: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Category {
  id: string;
  tenant_id: string;
  name: string;
  status: CategoryStatus;
  created_at: string;
  updated_at: string;
}

export interface Product {
  id: string;
  tenant_id: string;
  category_id: string | null;
  name: string;
  description: string | null;
  price: number;
  is_available: boolean;
  image_url: string | null;
  images?: string[];
  status: ProductStatus;
  attributes: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface OrderCheckoutDetails {
  version: 1;
  orderNumber: string;
  storeName: string;
  storeSlug: string | null;
  storePhone: string | null;
  storeWhatsapp: string | null;
  itemCount: number;
  deliveryMethod: 'delivery' | 'pickup';
  deliveryAddress: string | null;
  deliveryReference: string | null;
  pickupNotes: string | null;
  orderNotes: string | null;
  isScheduled: boolean;
  scheduledDate: string | null;
  scheduledSlot: string | null;
  paymentMethod: 'qr' | 'transferencia' | 'contra_entrega' | 'acordado';
  subtotal: number;
  shippingCost: number;
  discount: number;
  appliedPromotion: {
    id: string; code: string; discountType: 'percentage' | 'fixed'; discountValue: number; minPurchase: number;
  } | null;
}

export interface PurchasedOptions {
  position: number;
  productName: string;
  imageUrl: string | null;
  basePrice: number;
  kitchenNotes: string | null;
  selectedSize: string | null;
  selectedColor: { name: string; hex: string } | null;
  selectedModifiers: { name: string; price: number }[];
  isCombo: boolean;
  comboItems: string[];
  serviceDetails: { durationMinutes: number | null; specialty: string | null; professionalName: string | null } | null;
}

export interface Order {
  id: string;
  order_number?: string | null;
  tenant_id: string;
  customer_id: string | null;
  customer_name: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  status: OrderStatus;
  total: number;
  created_at: string;
  updated_at: string;
}

export interface OrderItem {
  id: string;
  tenant_id: string;
  order_id: string;
  product_id: string;
  quantity: number;
  unit_price: number;
  created_at: string;
}

export interface OrderItemDetail extends OrderItem {
  item_details?: PurchasedOptions | null;
  product_name?: string;
  product_image_url?: string | null;
}

// Estructura de fases del proyecto CentralBo
export interface ProjectPhase {
  id: number;
  title: string;
  description: string;
  status: 'completed' | 'current_prep' | 'pending';
  badge: string;
}

// Estado de verificación PWA
export interface PWAStatus {
  isInstallable: boolean;
  isInstalled: boolean;
  isIOS: boolean;
  isOnline: boolean;
  hasServiceWorker: boolean;
}

// ----------------------------------------------------------------------------
// MÓDULO 2: AUTENTICACIÓN Y ROUTER MULTI-TENANT
// ----------------------------------------------------------------------------

/**
 * Exactamente los 3 perfiles definidos en la plataforma Maxinego:
 * 1. SuperAdmin Global
 * 2. Administrador del Comercio
 * 3. Cliente / comprador público
 */
export type MaxinegoProfile = 'superadmin' | 'store_admin' | 'public_client';

// Alias de retrocompatibilidad técnica
export type CentralBoProfile = MaxinegoProfile;

export interface StoreAccess {
  tenantId: string;
  role: 'admin' | 'staff';
  fullName: string;
  store: Store | null;
}

export interface AuthenticatedUser {
  id: string;
  email: string;
  fullName: string;
  profile: MaxinegoProfile;
  // Solo aplicable a 'store_admin'
  memberships?: StoreAccess[];
  tenantId: string | null;
  store: Store | null;
  // Rol específico dentro del esquema ('admin' | 'staff' | 'superadmin')
  storeRole: StoreUserRole | null;
}

export type AppRoute =
  | { type: 'home' }
  | { type: 'clinical_pilot' }
  | { type: 'modular_workspace' }
  | { type: 'clinical_real'; centreId: string }
  | { type: 'legal'; slug: 'terminos-y-condiciones' | 'privacidad' }
  | { type: 'login'; redirect?: string }
  | { type: 'public_store'; slug: string }
  | { type: 'superadmin' }
  | { type: 'store_admin'; tenantId?: string }
  | {
      type: 'unauthorized';
      reason: string;
      attemptedPath: string;
      requiredRole?: string;
      userTenantId?: string | null;
      targetTenantId?: string | null;
    };

// Credenciales iniciales del dueño de comercio generadas por SuperAdmin
export interface DirectStoreOwnerCredentials {
  storeId: string;
  storeName: string;
  storeSlug: string;
  ownerName: string;
  ownerEmail: string;
  ownerPhone: string;
  initialPassword: string;
  createdAt: string;
}

// ----------------------------------------------------------------------------
// MÓDULO 3: PANEL SUPERADMIN GLOBAL
// ----------------------------------------------------------------------------

export type SuperAdminSection =
  | 'dashboard'
  | 'comercios'
  | 'espacios'
  | 'usuarios'
  | 'planes'
  | 'suscripciones'
  | 'referidos'
  | 'crm'
  | 'conversa'
  | 'connect'
  | 'actividad'
  | 'configuracion';

export type PlanId = 'free' | 'basic' | 'pro';
export type PlanBillingCycle = 'mensual' | 'semestral' | 'anual';
// Estado operativo. La vigencia de los pagos se calcula por separado.
export type SubscriptionStatus = 'activa' | 'prueba' | 'suspendida' | 'inactiva';

export interface PlanDefinition {
  id: PlanId;
  name: string;
  monthlyPrice: number; // Bs 49 o Bs 99
  description: string;
  features: string[];
  restrictions: string[];
  semiannualDiscountPercent: number; // 10%
  annualDiscountPercent: number; // 20%
}

export interface PaymentHistoryRecord {
  id: string;
  date: string;
  amount: number;
  currency: string;
  period: string;
  status: 'completado' | 'procesado';
  reference: string;
}

export interface StoreOwnerDetails {
  userId?: string | null;
  name: string;
  email: string;
  phone: string; // Copia histórica local. El contacto se consulta solo en superadministración.
  socials?: {
    whatsapp?: string;
    instagram?: string;
    facebook?: string;
  };
}

export interface StoreActivityDetails {
  visitas: number | null;
  pedidos: number | null;
  productos: number | null;
  ventas: number | null; // Bs. null si la consulta no se completó.
  ultimaActividad: string;
}

export interface StoreSubscriptionDetails {
  planId: PlanId;
  planName: string;
  status: SubscriptionStatus;
  startDate: string;
  renewalDate: string | null;
  legacyRenewalDate?: string; // Solo conservación local, sin valor de facturación.
  billingCycle: PlanBillingCycle;
  paymentHistory: PaymentHistoryRecord[];
}

export interface SuperAdminStoreRecord extends Store {
  owner: StoreOwnerDetails;
  subscription: StoreSubscriptionDetails;
  activity: StoreActivityDetails;
}

export interface DirectoryMembership {
  tenantId: string | null;
  storeName: string | null;
  storeSlug: string | null;
  role: StoreUserRole;
  active: boolean;
}

export interface SuperAdminUserRecord {
  id: string;
  fullName: string | null;
  email: string | null;
  createdAt: string;
  lastSignIn: string | null;
  memberships: DirectoryMembership[];
}

// ----------------------------------------------------------------------------
// MÓDULO 4: PANEL ADMIN DE TIENDA
// ----------------------------------------------------------------------------

export type StoreAdminTab =
  | 'suscripcion'
  | 'inicio_resumen'
  | `tienda_${StoreAdminSubTabMiTienda}`
  | `catalogo_${StoreAdminSubTabCatalogo}`
  | 'inicio'
  | 'mi_tienda'
  | 'catalogo'
  | 'pedidos'
  | 'clientes'
  | 'inventario'
  | 'crm'
  | 'conversa'
  | 'connect'
  | 'fideliza'
  | 'billar'
  | 'salud'
  | 'referidos'
  | 'promociones'
  | 'estadisticas';

export type StoreAdminSubTabMiTienda =
  | 'perfil'
  | 'apariencia'
  | 'horarios'
  | 'envios'
  | 'programados'
  | 'pagos'
  | 'contacto';

export type StoreAdminSubTabCatalogo =
  | 'productos'
  | 'categorias'
  | 'config_especifica';

export interface StoreSocials {
  whatsapp?: string;
  instagram?: string;
  facebook?: string;
  tiktok?: string;
  youtube?: string;
}

export interface StoreLocationSettings {
  isConfigured: boolean;
  query: string; // Coordenadas "lat,lng", dirección o enlace de Google Maps
  latitude?: number;
  longitude?: number;
  displayAddress?: string;
  referenceNotes?: string;
  mapsUrl: string; // URL directa para abrir en Google Maps
  embedUrl: string; // URL para iframe embebido seguro
  confirmedAt?: string;
}

export interface StoreProfileSettings {
  logoUrl: string;
  name: string;
  description: string;
  address: string;
  phone: string;
  whatsapp: string;
  email: string;
  attentionInfo: string;
  socials: StoreSocials;
  location?: StoreLocationSettings;
}

export interface StoreHighlightItem {
  id: string;
  icon?: string;
  title: string;
  description?: string;
  badge?: string;
}

export type StoreHighlightsLayout =
  | 'balanced'
  | 'featured'
  | 'horizontal'
  | 'editorial'
  | 'minimal';

export interface StoreBannerItem {
  id: string;
  imageUrl: string;
  title?: string;
  order: number;
  createdAt: string;
}

export interface StoreStoryItem {
  id: string;
  mediaType: 'image' | 'video';
  mediaUrl: string;
  title?: string;
  createdAt: string;
}

export interface StoreG7Settings {
  tagline?: string;       // Inscripción comercial editable (máx 40 caracteres, ej: "CAFÉ & BOUTIQUE EDITORIAL", "CHIFA", "RESTAURANTE BOUTIQUE", etc.)
  title?: string;         // Título principal editable de la portada (máx 80 caracteres. Si está vacío, fallback al nombre real del comercio)
  description?: string;   // Descripción comercial editable de la portada (máx 240 caracteres. Si está vacía, fallback al perfil de la tienda o se omite)
  coverImageUrl?: string; // Fotografía de portada del comercio detrás del texto
}

export interface StoreAppearanceSettings {
  theme: 'light' | 'dark';
  // Exclusivo Plan Pro
  brandPrimaryColor: string;
  brandSecondaryColor: string;
  brandAccentColor: string;
  customDomain: string;
  domainVerified: boolean;
  visualStyle: 'modern' | 'minimal' | 'elegant';
  // Tiendas Públicas 2.0: 'free' es el diseño actual aprobado oficial de MAXINEGO
  templateId?: 'free' | string;
  // Banners Comerciales (Exclusivo Planes BASIC y PRO)
  banners?: StoreBannerItem[];
  // Estados Multimedia (Exclusivo Plan PRO)
  stories?: StoreStoryItem[];
  // Sistema de Destacados del Comercio
  showHighlights?: boolean;
  highlightsLayout?: StoreHighlightsLayout;
  highlights?: StoreHighlightItem[];
  // Personalización exclusiva del Modelo G7 (Café & Boutique Editorial)
  g7Settings?: StoreG7Settings;
}

export interface StoreSchedulePeriod {
  open: string;
  close: string;
}

export interface StoreScheduleDay {
  dayOfWeek: number; // 0 = Domingo, 1 = Lunes, ..., 6 = Sábado
  dayName: string;
  isOpen: boolean;
  periods: StoreSchedulePeriod[];
}

export interface StoreShippingSettings {
  offersShipping: boolean; // tarifa calculada en el carrito
  quoteByWhatsapp?: boolean; // cotización externa, nunca importe cero implícito
  shippingType: 'free' | 'fixed';
  fixedCost: number; // en Bs
  minOrderAmount: number; // Envío gratis desde este importe (campo histórico)
  minDeliveryAmount?: number; // Pedido mínimo a domicilio, cero si no está configurado
  maxOrderAmount: number; // en Bs (0 = sin límite)
  availableDays: string[];
  availableHours: string;
}

export interface StoreScheduledOrdersSettings {
  enabled: boolean;
  minAdvanceHours: number; // Anticipación mínima en horas
  maxAdvanceDays: number; // Días máximos a futuro
  availableSlots: string[];
  specialConditions: string;
}

// Métodos de pago configurables por el comercio (Fase 1 / CentralBo)
// WhatsApp es canal obligatorio de coordinación y no es un método opcional.
export interface StorePaymentSettings {
  cashOnDelivery: boolean; // Efectivo contraentrega (NO aparece automáticamente; solo cuando el admin lo activa)
  bankTransfer: boolean;   // Transferencia bancaria directa (configurable)
  qrSimple: boolean;       // QR Simple (configurable)
  bankDetails?: {
    bankName?: string;
    accountNumber?: string;
    accountHolder?: string;
  };
  qrImageUrl?: string | null; // Imagen del código QR de cobro registrado por el comercio
}

// Verticales específicas
export interface RestaurantSettings {
  allowDineIn: boolean;
  allowDelivery: boolean;
  allowPickup: boolean;
  allowKitchenNotes: boolean;
  avgPrepTimeMinutes: number;
  whatsappDirectOrders: boolean;
}

export interface FashionSizeGuideItem {
  size: string;
  chest: string;
  waist: string;
  hips: string;
}

export interface FashionSettings {
  exchangePolicy: string;
  sizeGuide: FashionSizeGuideItem[];
  enableColorSwatches: boolean;
}

export interface GeneralSettings {
  catalogLayout: 'grid' | 'list';
  showStockBadges: boolean;
}

export interface StoreVerticalConfig {
  restaurant?: RestaurantSettings;
  fashion?: FashionSettings;
  general?: GeneralSettings;
}

// Servicios (para vertical servicios dentro de catálogo/configuración específica)
export interface ServiceItem {
  id: string;
  tenant_id: string;
  name: string;
  description: string;
  price: number;
  durationMinutes: number;
  specialty: string;
  professionalId: string;
  isAvailable: boolean;
}

export type AgendaSlotStatus = 'disponible' | 'pendiente' | 'confirmada' | 'bloqueada';

export interface ProfessionalDaySchedule {
  dayOfWeek: number; // 0 = Domingo, 1 = Lunes, ..., 6 = Sábado
  dayName: string;
  isOpen: boolean;
  startTime: string; // ej. '09:00'
  endTime: string;   // ej. '18:00'
}

export interface ProfessionalAgendaSlot {
  time: string; // HH:MM
  status: AgendaSlotStatus;
  reason?: string;
  appointment?: AppointmentRequest;
  reservedSlot?: ReservedTimeSlot;
}

export interface ProfessionalItem {
  id: string;
  tenant_id: string;
  name: string;
  specialty: string;
  phone: string;
  avatarUrl: string;
  isActive: boolean;
  workDays: string[];
  shiftHours: string;
  serviceIds: string[]; // IDs de los servicios que puede realizar (UUIDs de public.products)
  schedule: ProfessionalDaySchedule[]; // Horarios diferenciados por día de atención
  scheduleNeedsReview?: boolean;
  created_at?: string;
  updated_at?: string;
  avatar_url?: string;
  is_active?: boolean;
  service_ids?: string[];
}

export interface ReservedTimeSlot {
  id: string;
  tenant_id: string;
  professionalId: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
  durationMinutes?: number;
  reason: string; // e.g. "Cita Externa", "Mantenimiento", "Bloqueo manual"
  isExternal: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface AppointmentRequest {
  id: string;
  tenant_id: string;
  serviceId: string;
  serviceName: string;
  professionalId: string;
  professionalName: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  date: string; // YYYY-MM-DD (mismo día o día siguiente)
  time: string; // HH:MM
  durationMinutes?: number;
  status: 'pendiente' | 'confirmada' | 'rechazada' | 'pending' | 'confirmed' | 'rejected';
  createdAt: string;
  updatedAt?: string;
  notes?: string;
  healthConsentVersion?: 'SALUD-AGENDA-1' | null;
}

export interface PromotionCode {
  id: string;
  tenant_id: string;
  code: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number; // % o Bs
  startDate: string;
  endDate: string;
  minPurchase: number; // en Bs (0 = sin mínimo)
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface StoreStatistics {
  todayVisits: number;
  last7DaysVisits: number;
  last30DaysVisits: number;
  convertedVisits: number;
  mostViewedProducts: Array<{ id: string; name: string; views: number }>;
  totalOrders: number;
  completedOrders: number;
  completedAmount: number;
  appointments: number;
  conversionRate: number | null;
}


