import { cartAmounts, couponDiscount, productPricing, unitWithExtras } from '../../src/lib/productPricing.js';
import { verifyBuyer } from '../../src/server/buyerSession.js';
import { promotionPeriod } from '../../src/lib/promotionDates.js';
import { createClient } from '@supabase/supabase-js';
import { checkoutError } from '../../src/lib/checkoutOptions.js';

const supabaseUrl =
  process.env.VITE_SUPABASE_URL ||
  process.env.SUPABASE_URL ||
  'https://wuerdwkcpurbtcwyqjep.supabase.co';
const supabaseServiceRoleKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type CheckoutDeliveryMethod = 'delivery' | 'pickup';

interface CheckoutShippingSettings {
  offersShipping: boolean;
  shippingType: 'free' | 'fixed';
  fixedCost: number;
  minOrderAmount: number;
  maxOrderAmount: number;
  availableDays: string[];
  availableHours: string;
}

interface ConfirmedCheckoutModifier {
  name: string;
  price: number;
}

interface ConfirmedCheckoutItem {
  productId: string;
  productName: string;
  imageUrl: string | null;
  kitchenNotes: string | null;
  isCombo: boolean;
  comboItems: string[];
  serviceDetails: {
    durationMinutes: number | null;
    specialty: string | null;
    professionalName: string | null;
  } | null;
  quantity: number;
  basePrice: number;
  hasOffer?: boolean;
  unitPrice: number;
  selectedSize: string | null;
  selectedColor: { name: string; hex: string } | null;
  selectedModifiers: ConfirmedCheckoutModifier[];
}

// Fallback vigente del checkout para comercios que aún no persistieron stores.shipping.
const DEFAULT_CHECKOUT_SHIPPING: CheckoutShippingSettings = {
  offersShipping: true,
  shippingType: 'fixed',
  fixedCost: 15,
  minOrderAmount: 50,
  maxOrderAmount: 0,
  availableDays: ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'],
  availableHours: '11:00 a 20:30',
};

function isValidUUID(str: unknown): boolean {
  return typeof str === 'string' && UUID_REGEX.test(str.trim());
}

function isValidShippingSettings(value: unknown): value is CheckoutShippingSettings {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;

  const settings = value as Record<string, unknown>;
  return (
    typeof settings.offersShipping === 'boolean' &&
    (settings.shippingType === 'free' || settings.shippingType === 'fixed') &&
    typeof settings.fixedCost === 'number' &&
    Number.isFinite(settings.fixedCost) &&
    settings.fixedCost >= 0 &&
    typeof settings.minOrderAmount === 'number' &&
    Number.isFinite(settings.minOrderAmount) &&
    settings.minOrderAmount >= 0 &&
    typeof settings.maxOrderAmount === 'number' &&
    Number.isFinite(settings.maxOrderAmount) &&
    settings.maxOrderAmount >= 0 &&
    Array.isArray(settings.availableDays) &&
    typeof settings.availableHours === 'string'
  );
}

function calculateShippingCost(
  deliveryMethod: CheckoutDeliveryMethod,
  subtotal: number,
  storedSettings: unknown
): { cost: number; available: boolean } {
  if (deliveryMethod === 'pickup') return { cost: 0, available: true };

  const settings = isValidShippingSettings(storedSettings)
    ? storedSettings
    : DEFAULT_CHECKOUT_SHIPPING;

  if (!settings.offersShipping) return { cost: 0, available: false };

  // Conserva la regla vigente del CheckoutModal: para tarifa fija, el umbral
  // minOrderAmount convierte el envío en gratuito; por debajo se cobra fixedCost.
  const cost =
    settings.shippingType === 'fixed' &&
    !(settings.minOrderAmount > 0 && subtotal >= settings.minOrderAmount)
      ? settings.fixedCost
      : 0;

  return { cost: Number(cost.toFixed(2)), available: true };
}

export default async function handler(req: any, res: any) {
  // Configuración de encabezados CORS y de respuesta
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

  // FASE 2: Únicamente se acepta el método POST
  if (req.method !== 'POST') {
    return res.status(405).json({
      success: false,
      error: 'Método no permitido. Solo se admite POST.',
    });
  }

  // Verificación estricta de credencial de servicio en entorno del servidor
  if (!supabaseServiceRoleKey) {
    console.error('[CentralBo Checkout API] Error crítico: SUPABASE_SERVICE_ROLE_KEY no está configurada.');
    return res.status(500).json({
      success: false,
      error: 'Error de configuración del servidor. No se pueden procesar pedidos en este momento.',
    });
  }

  // Parseo del cuerpo de la petición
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
    orderId,
    tenantId,
    customerId,
    customerName,
    customerPhone,
    customerEmail,
    total,
    status,
    items,
    promoCode,
    deliveryMethod,
  } = body;

  // FASE 4: Validaciones básicas de estructura
  if (!orderId || !isValidUUID(orderId)) {
    return res.status(400).json({
      success: false,
      error: 'El identificador del pedido (orderId) es obligatorio y debe ser un UUID válido.',
    });
  }

  if (!tenantId || !isValidUUID(tenantId)) {
    return res.status(400).json({
      success: false,
      error: 'El identificador del comercio (tenantId) es obligatorio y debe ser un UUID válido.',
    });
  }

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({
      success: false,
      error: 'El pedido debe contener al menos un producto (items no puede estar vacío).',
    });
  }

  if (deliveryMethod !== 'delivery' && deliveryMethod !== 'pickup') {
    return res.status(400).json({
      success: false,
      error: 'La modalidad de entrega debe ser delivery o pickup.',
    });
  }

  // No aceptar compras de clientes antiguos que omiten los datos de entrega y pago.
  if (!['transferencia', 'qr', 'acordado', 'contra_entrega'].includes(body.paymentMethod)
      || typeof body.isScheduled !== 'boolean') {
    return res.status(400).json({ success: false, error: 'Actualiza la tienda y confirma la entrega y el método de pago.' });
  }
  const optionalText = (value: unknown, max: number) =>
    value == null || (typeof value === 'string' && value.trim().length <= max);
  if (!optionalText(body.deliveryAddress, 200) || !optionalText(body.deliveryReference, 200)
      || !optionalText(body.pickupNotes, 300) || !optionalText(body.orderNotes, 300)
      || (deliveryMethod === 'delivery' && !body.deliveryAddress?.trim())) {
    return res.status(400).json({ success: false, error: 'Revisa la dirección y las indicaciones del pedido.' });
  }
  if (body.isScheduled && (typeof body.scheduledDate !== 'string'
      || !/^\d{4}-\d{2}-\d{2}$/.test(body.scheduledDate)
      || !Number.isFinite(Date.parse(body.scheduledDate))
      || new Date(body.scheduledDate).toISOString().slice(0, 10) !== body.scheduledDate
      || !optionalText(body.scheduledSlot, 120) || !body.scheduledSlot?.trim())) {
    return res.status(400).json({ success: false, error: 'Selecciona la fecha y la franja horaria del pedido.' });
  }

  const cleanTotal = Number(total);
  if (isNaN(cleanTotal) || !Number.isFinite(cleanTotal) || cleanTotal < 0) {
    return res.status(400).json({
      success: false,
      error: 'El total del pedido debe ser un número válido mayor o igual a 0.',
    });
  }

  // Normalización estricta de promoCode (opcional)
  let cleanPromoCode: string | null = null;
  if (typeof promoCode === 'string' && promoCode.trim().length > 0) {
    cleanPromoCode = promoCode.trim().toUpperCase();
  }

  const cleanCustomerName = typeof customerName === 'string' ? customerName.trim() : '';
  if (!cleanCustomerName || cleanCustomerName.length > 100) {
    return res.status(400).json({
      success: false,
      error: 'El nombre del cliente es obligatorio y no puede exceder 100 caracteres.',
    });
  }

  const cleanCustomerPhone = typeof customerPhone === 'string' ? customerPhone.trim() : '';
  if (!cleanCustomerPhone || cleanCustomerPhone.length < 7 || cleanCustomerPhone.length > 25) {
    return res.status(400).json({
      success: false,
      error: 'El teléfono del cliente es obligatorio y debe tener entre 7 y 25 caracteres.',
    });
  }

  const cleanCustomerEmail =
    typeof customerEmail === 'string' && customerEmail.trim()
      ? customerEmail.trim().toLowerCase().slice(0, 120)
      : null;

  // El checkout público vigente opera como invitado. No permite asociar el pedido
  // a un UUID aportado por el comprador sin una identidad autenticada verificable.
  if (customerId !== null && customerId !== undefined && customerId !== '') {
    return res.status(400).json({
      success: false,
      error: 'El checkout público no admite asociar manualmente un identificador de cliente.',
    });
  }

  if (status !== null && status !== undefined && status !== 'pendiente') {
    return res.status(400).json({
      success: false,
      error: 'El estado inicial del pedido debe ser pendiente.',
    });
  }

  // Validación de cada item
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!it || !optionalText(it.kitchenNotes, 300)) {
      return res.status(400).json({ success: false, error: 'Revisa las instrucciones de cocina (máximo 300 caracteres).' });
    }
    const pid = it.productId || it.product_id;
    const qty = it.quantity;

    if (!isValidUUID(pid)) {
      return res.status(400).json({
        success: false,
        error: `El producto en posición ${i + 1} posee un identificador (productId) inválido.`,
      });
    }

    if (typeof qty !== 'number' || !Number.isSafeInteger(qty) || qty <= 0) {
      return res.status(400).json({
        success: false,
        error: `La cantidad del producto en posición ${i + 1} debe ser un número entero mayor a 0.`,
      });
    }
  }

  // Cliente privilegiado Supabase con Service Role
  const supabase = createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  try {
    const buyer = await verifyBuyer(supabase, req.headers?.authorization, body.requiresAccount === true);
    if (!buyer.ok) return res.status(401).json({ success: false, error: buyer.error });

    // FASE 4 & 16: Validación del comercio (tenant)
    const { data: store, error: storeError } = await supabase
      .from('stores')
      .select('id, name, slug, status, shipping, profile, scheduled_orders, payment_settings')
      .eq('id', tenantId)
      .single();

    if (storeError || !store || store.id !== String(tenantId).trim().toLowerCase()) {
      return res.status(404).json({
        success: false,
        error: 'El comercio indicado no existe.',
      });
    }

    if (store.status !== 'activo' && store.status !== 'prueba') {
      return res.status(400).json({
        success: false,
        error: 'El comercio no se encuentra disponible para recibir pedidos actualmente.',
      });
    }

    const validateOptions = () => checkoutError(body, store.payment_settings, store.scheduled_orders);
    const optionError = validateOptions();
    if (optionError) return res.status(400).json({ success: false, error: optionError });

    // FASE 5 & 16: Validación estricta de productos pertenecientes al tenant y obtención de precio canónico
    const uniqueProductIds = Array.from(
      new Set(items.map((it: any) => String(it.productId || it.product_id).trim()))
    );

    const { data: dbProducts, error: prodsError } = await supabase
      .from('products')
      .select('id, tenant_id, name, image_url, status, is_available, price, attributes')
      .eq('tenant_id', tenantId)
      .in('id', uniqueProductIds);

    if (prodsError) {
      console.error('[CentralBo Checkout API] Error al validar productos del tenant:', prodsError);
      return res.status(500).json({
        success: false,
        error: 'Error al verificar la disponibilidad de los productos del comercio.',
      });
    }

    const foundProductMap = new Map((dbProducts || []).map((p: any) => [p.id, p]));
    const missingOrInvalid = uniqueProductIds.filter((pid) => !foundProductMap.has(pid));

    if (missingOrInvalid.length > 0) {
      return res.status(400).json({
        success: false,
        error: 'Uno o más productos no existen o no pertenecen a este comercio.',
      });
    }

    if ((dbProducts || []).some((product: any) => product.status !== 'activo')) {
      return res.status(400).json({
        success: false,
        error: 'Uno o más productos no están activos para la venta.',
      });
    }

    if ((dbProducts || []).some((product: any) => product.is_available !== true)) {
      return res.status(400).json({
        success: false,
        error: 'Uno o más productos no se encuentran disponibles.',
      });
    }

    // Cálculo canónico del subtotal server-side. El precio base y los recargos
    // permitidos proceden exclusivamente del producto persistido.
    const confirmedItems: ConfirmedCheckoutItem[] = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const pid = String(it.productId || it.product_id).trim();
      const qty = it.quantity;
      const dbProd = foundProductMap.get(pid);
      const rawCanonicalPrice = Number(dbProd.price);
      if (!Number.isFinite(rawCanonicalPrice) || rawCanonicalPrice < 0) {
        console.error('[CentralBo Checkout API] Precio canónico inválido para producto:', pid);
        return res.status(500).json({
          success: false,
          error: 'No se pudo verificar el precio de uno o más productos.',
        });
      }
      const attributes =
        dbProd.attributes && typeof dbProd.attributes === 'object' && !Array.isArray(dbProd.attributes)
          ? (dbProd.attributes as Record<string, unknown>)
          : {};

      const { price: canonicalPrice, hasOffer } = productPricing({ price: rawCanonicalPrice, attributes });
      // El cliente solo comunica lo que vio. El catálogo decide el importe.
      if (it.expectedOfferPrice !== undefined && it.expectedOfferPrice !== (hasOffer ? canonicalPrice : null)) {
        return res.status(409).json({
          success: false, code: 'OFFER_CHANGED',
          error: 'Cambió la oferta de un artículo. Revisa el carrito antes de confirmar de nuevo.',
        });
      }

      let selectedSize: string | null = null;
      if (it.selectedSize !== null && it.selectedSize !== undefined && it.selectedSize !== '') {
        if (typeof it.selectedSize !== 'string') {
          return res.status(400).json({ success: false, error: 'La talla seleccionada no es válida.' });
        }
        const canonicalSizes = Array.isArray(attributes.sizes)
          ? attributes.sizes.filter((size): size is string => typeof size === 'string')
          : [];
        selectedSize = canonicalSizes.find((size) => size === it.selectedSize) || null;
        if (!selectedSize) {
          return res.status(400).json({
            success: false,
            error: 'La talla seleccionada no existe para este producto.',
          });
        }
      }

      let selectedColor: { name: string; hex: string } | null = null;
      if (it.selectedColor !== null && it.selectedColor !== undefined) {
        const requestedColorName =
          it.selectedColor && typeof it.selectedColor === 'object'
            ? it.selectedColor.name
            : null;
        if (typeof requestedColorName !== 'string' || !requestedColorName) {
          return res.status(400).json({ success: false, error: 'El color seleccionado no es válido.' });
        }
        const canonicalColors = Array.isArray(attributes.colors)
          ? attributes.colors.filter(
              (color): color is { name: string; hex?: string } =>
                Boolean(color) &&
                typeof color === 'object' &&
                typeof (color as any).name === 'string'
            )
          : [];
        const canonicalColor = canonicalColors.find((color) => color.name === requestedColorName);
        if (!canonicalColor) {
          return res.status(400).json({
            success: false,
            error: 'El color seleccionado no existe para este producto.',
          });
        }
        selectedColor = {
          name: canonicalColor.name,
          hex: typeof canonicalColor.hex === 'string' ? canonicalColor.hex : '#000000',
        };
      }

      const requestedModifiers =
        it.selectedModifiers === null || it.selectedModifiers === undefined
          ? []
          : it.selectedModifiers;
      if (!Array.isArray(requestedModifiers)) {
        return res.status(400).json({
          success: false,
          error: 'Los extras seleccionados tienen un formato inválido.',
        });
      }

      const canonicalModifierMap = new Map<string, ConfirmedCheckoutModifier>();
      let modifierConfigurationInvalid = false;
      const rawModifiers = Array.isArray(attributes.modifiers) ? attributes.modifiers : [];
      for (const rawModifier of rawModifiers) {
        if (
          !rawModifier ||
          typeof rawModifier !== 'object' ||
          typeof (rawModifier as any).name !== 'string' ||
          !(rawModifier as any).name ||
          typeof (rawModifier as any).price !== 'number' ||
          !Number.isFinite((rawModifier as any).price) ||
          (rawModifier as any).price < 0
        ) {
          modifierConfigurationInvalid = true;
          continue;
        }

        const name = (rawModifier as any).name as string;
        if (canonicalModifierMap.has(name)) {
          modifierConfigurationInvalid = true;
          continue;
        }
        canonicalModifierMap.set(name, {
          name,
          price: Number(((rawModifier as any).price as number).toFixed(2)),
        });
      }

      if (requestedModifiers.length > 0 && modifierConfigurationInvalid) {
        console.error('[CentralBo Checkout API] Configuración ambigua o inválida de extras:', pid);
        return res.status(500).json({
          success: false,
          error: 'No se pudo verificar la configuración de extras del producto.',
        });
      }

      const selectedModifiers: ConfirmedCheckoutModifier[] = [];
      const requestedModifierNames = new Set<string>();
      for (const requestedModifier of requestedModifiers) {
        const name =
          requestedModifier && typeof requestedModifier === 'object'
            ? requestedModifier.name
            : null;
        if (typeof name !== 'string' || !name || requestedModifierNames.has(name)) {
          return res.status(400).json({
            success: false,
            error: 'Uno o más extras seleccionados no son válidos.',
          });
        }
        requestedModifierNames.add(name);

        const canonicalModifier = canonicalModifierMap.get(name);
        if (!canonicalModifier) {
          return res.status(400).json({
            success: false,
            error: 'Uno o más extras seleccionados no existen para este producto.',
          });
        }
        selectedModifiers.push(canonicalModifier);
      }

      const rawConfirmedUnitPrice = unitWithExtras(canonicalPrice, selectedModifiers);
      if (!Number.isFinite(rawConfirmedUnitPrice) || rawConfirmedUnitPrice < 0) {
        console.error('[CentralBo Checkout API] Precio final inválido para producto:', pid);
        return res.status(500).json({
          success: false,
          error: 'No se pudo verificar el precio final de uno o más productos.',
        });
      }
      const confirmedUnitPrice = Number(rawConfirmedUnitPrice.toFixed(2));
      confirmedItems.push({
        productId: pid,
        productName: dbProd.name,
        imageUrl: dbProd.image_url || null,
        kitchenNotes: it.kitchenNotes?.trim() || null,
        isCombo: attributes.is_combo === true,
        comboItems: Array.isArray(attributes.combo_items)
          ? attributes.combo_items.filter((part): part is string => typeof part === 'string') : [],
        serviceDetails: attributes.is_service === true ? {
          durationMinutes: typeof attributes.duration_minutes === 'number' ? attributes.duration_minutes : null,
          specialty: typeof attributes.specialty === 'string' ? attributes.specialty : null,
          professionalName: typeof attributes.professional_name === 'string' ? attributes.professional_name : null,
        } : null,
        quantity: qty,
        basePrice: canonicalPrice,
        ...(hasOffer ? { hasOffer: true } : {}),
        unitPrice: confirmedUnitPrice,
        selectedSize,
        selectedColor,
        selectedModifiers,
      });
    }
    const { subtotal: serverItemsSubtotal, eligible } = cartAmounts(
      confirmedItems.map(item => ({ price: item.unitPrice, quantity: item.quantity, hasOffer: item.hasOffer }))
    );
    if (!Number.isFinite(serverItemsSubtotal) || serverItemsSubtotal < 0) {
      return res.status(400).json({
        success: false,
        error: 'El importe del pedido excede el rango permitido.',
      });
    }

    // FASE PROMOCIONES: Validación server-side y aplicación real del descuento (Parte 3)
    let discountAmount = 0;
    let promoRecord: any = null;

    if (cleanPromoCode) {
      // 1. Consultar public.promotions restringida simultáneamente por tenant_id y code
      const { data: promoData, error: promoError } = await supabase
        .from('promotions')
        .select('*')
        .eq('tenant_id', tenantId)
        .eq('code', cleanPromoCode)
        .maybeSingle();

      if (promoError) {
        console.error('[CentralBo Checkout API] Error al consultar promoción:', promoError);
        return res.status(500).json({
          success: false,
          error: 'Error al verificar el cupón de descuento en el comercio.',
        });
      }

      // Si no existe la promoción para este comercio
      if (!promoData) {
        return res.status(400).json({
          success: false,
          error: 'El cupón no es válido para este comercio.',
        });
      }

      // 2. Validar que la promoción esté activa
      if (!promoData.is_active) {
        return res.status(400).json({
          success: false,
          error: 'La promoción ya no se encuentra activa.',
        });
      }

      // 3. Vigencia por día civil de Bolivia, igual que en el catálogo.
      const period = promotionPeriod(promoData.start_date, promoData.end_date);
      if (period === 'upcoming') {
        return res.status(400).json({
          success: false,
          error: 'La promoción todavía no ha iniciado.',
        });
      }

      if (period === 'expired') {
        return res.status(400).json({
          success: false,
          error: 'La promoción ha expirado.',
        });
      }

      // 4. Validar compra mínima requerida (min_purchase) contra subtotal del servidor
      const minPurchase = Number(promoData.min_purchase || 0);
      if (minPurchase > 0 && serverItemsSubtotal < minPurchase) {
        return res.status(400).json({
          success: false,
          error: `El pedido no alcanza la compra mínima de Bs ${minPurchase.toFixed(2)} requerida para este cupón.`,
        });
      }

      if (eligible <= 0) {
        return res.status(400).json({
          success: false, error: 'El cupón solo se aplica a artículos sin oferta.',
        });
      }
      discountAmount = couponDiscount(eligible, promoData.discount_type, Number(promoData.discount_value));
      promoRecord = promoData;
    }

    // Costo de envío calculado exclusivamente desde stores.shipping y la regla
    // vigente del checkout. El importe enviado por el comprador no se utiliza.
    const shippingResult = calculateShippingCost(
      deliveryMethod,
      serverItemsSubtotal,
      store.shipping
    );
    if (!shippingResult.available) {
      return res.status(400).json({
        success: false,
        error: 'Este comercio no ofrece envío a domicilio. Selecciona pickup.',
      });
    }
    const cleanShippingCost = shippingResult.cost;

    // Determinación autoritativa del total confirmado basado estrictamente en el subtotal canónico
    const confirmedTotal = Number(
      Math.max(0, serverItemsSubtotal - discountAmount + cleanShippingCost).toFixed(2)
    );

    const cleanOrderId = String(orderId).trim().toLowerCase();
    const cleanTenantId = String(tenantId).trim().toLowerCase();
    const orderNumber = 'ORD-' + cleanOrderId.replace(/-/g, '').slice(0, 12).toUpperCase();
    const appliedPromotion = promoRecord ? {
      id: promoRecord.id, code: promoRecord.code, discountType: promoRecord.discount_type,
      discountValue: Number(promoRecord.discount_value), minPurchase: Number(promoRecord.min_purchase || 0),
    } : null;
    const storePhone = typeof store.profile?.phone === 'string' ? store.profile.phone.trim() || null : null;
    const storeWhatsapp = typeof store.profile?.whatsapp === 'string' ? store.profile.whatsapp.trim() || storePhone : storePhone;
    const checkout = {
      version: 1, orderNumber, itemCount: confirmedItems.length, storeName: store.name, storeSlug: store.slug,
      storePhone, storeWhatsapp,
      deliveryMethod,
      deliveryAddress: deliveryMethod === 'delivery' ? body.deliveryAddress.trim() : null,
      deliveryReference: deliveryMethod === 'delivery' ? body.deliveryReference?.trim() || null : null,
      pickupNotes: deliveryMethod === 'pickup' ? body.pickupNotes?.trim() || null : null,
      orderNotes: body.orderNotes?.trim() || null,
      isScheduled: body.isScheduled,
      scheduledDate: body.isScheduled ? body.scheduledDate : null,
      scheduledSlot: body.isScheduled ? body.scheduledSlot.trim() : null,
      paymentMethod: body.paymentMethod,
      subtotal: serverItemsSubtotal, discount: discountAmount, shippingCost: cleanShippingCost,
      appliedPromotion,
    };
    // El cálculo de precios puede haber consumido los últimos segundos del plazo.
    const expired = validateOptions();
    if (expired) return res.status(400).json({ success: false, error: expired });

    const { data: order, error: saveError } = await supabase.rpc(buyer.id ? 'create_buyer_order' : 'create_order_atomic', {
      ...(buyer.id ? { p_customer_id: buyer.id } : {}),
      p_id: cleanOrderId, p_tenant_id: cleanTenantId, p_customer_name: cleanCustomerName,
      p_customer_phone: cleanCustomerPhone, p_customer_email: cleanCustomerEmail,
      p_total: confirmedTotal, p_checkout: checkout, p_items: confirmedItems,
    });

    if (saveError || (order?.customer_id ?? null) !== buyer.id || order?.id !== cleanOrderId || order.tenant_id !== cleanTenantId ||
        order.item_count !== confirmedItems.length || order.order_number !== orderNumber ||
        order.total == null || Number(order.total) !== confirmedTotal || !order.created_at || !order.status) {
      console.error('[Maxinego] No se verificó la escritura del pedido', saveError?.code || 'INVALID_RECEIPT');
      if (saveError?.code === '23505') {
        return res.status(409).json({ success: false, error: 'Ese identificador ya se usó. Verifica el pedido con la tienda antes de repetirlo.' });
      }
      if (saveError?.code === '22023') {
        return res.status(409).json({ success: false, error: 'Cambió la disponibilidad del pedido. Revisa el carrito.' });
      }
      return res.status(503).json({ success: false, error: 'No pudimos verificar el pedido. Reintenta sin modificar el carrito.' });
    }

    return res.status(200).json({
      success: true, message: 'Pedido registrado con éxito', orderId: cleanOrderId,
      // Son los mismos contactos públicos que se registraron en el pedido.
      storePhone, storeWhatsapp,
      orderNumber, order, confirmedSubtotal: serverItemsSubtotal, discountAmount,
      confirmedShippingCost: cleanShippingCost, confirmedTotal, confirmedItems, appliedPromotion,
    });
  } catch (error: any) {
    console.error('[CentralBo Checkout API] Excepción no controlada en endpoint checkout:', error);
    return res.status(500).json({
      success: false,
      error: 'Error interno del servidor al procesar el pedido.',
    });
  }
}
