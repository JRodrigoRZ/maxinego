import { deliveryTerms, promoTerms, validRevision, type OrderQuote } from '../../lib/orderQuote';
import { OrderReview } from './OrderReview';
import { deliveryQuote, readShipping, shippingError, shippingWindow } from '../../lib/shipping';
import { cartAmounts, couponDiscount } from '../../lib/productPricing';
import { useAuth } from '../../context/AuthContext';
import { BuyerAccess } from './BuyerAccess';
import { buyerHeaders } from '../../lib/buyerHistory';
import { OrderContactActions } from './OrderContactActions';
import { receiptContact, whatsappNumber } from '../../lib/orderContact';
import { promotionPeriod } from '../../lib/promotionDates';
import { recordTraffic } from '../../lib/storeTraffic';
import React, { useState, useEffect } from 'react';
import { checkoutError, checkoutPayments, orderWindow } from '../../lib/checkoutOptions';
import { useBookingClock } from '../../lib/useBookingClock';
import {
  X,
  Truck,
  Building2,
  Calendar,
  Clock,
  Tag,
  CheckCircle2,
  AlertCircle,
  MessageCircle,
  QrCode,
  ArrowRight,
  ArrowLeft,
  CreditCard,
  Banknote,
  ShieldCheck,
  User,
  Phone,
  Mail,
  MapPin,
} from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import {
  Store as StoreModel,
  StoreProfileSettings,
  StoreShippingSettings,
  StoreScheduledOrdersSettings,
  StorePaymentSettings,
  PromotionCode,
  Order,
  OrderStatus,
} from '../../types';
import { CartItem, CheckoutDeliveryMethod, CheckoutPaymentMethod, PlacedOrderRecord } from './types';
import {
  getStoreOrders,
  saveStoreOrders,
  getStorePaymentSettings,
} from '../../lib/storeAdminService';
import { supabase } from '../../lib/supabase';
import {
  getSavedCustomerProfile,
  saveCustomerProfile,
  recordCustomerPlacedOrder,
  clearTenantCart,
} from './cartStorage';
import { getModalMotionProps } from './motionSystem';

interface CheckoutModalProps {
  store: StoreModel;
  profile: StoreProfileSettings;
  shippingSettings: StoreShippingSettings;
  scheduledSettings: StoreScheduledOrdersSettings;
  paymentSettings?: StorePaymentSettings | null;
  items: CartItem[];
  onClose: () => void;
  onOrderCompleted: () => void;
  refreshCheckout?: () => Promise<void>;
  primaryColor?: string;
  initialPromotion?: PromotionCode | null;
  activePromotions?: PromotionCode[];
  promotionStatus?: 'loading' | 'ready' | 'error';
  retryPromotions?: () => void;
  onSelectPromo?: (promo: PromotionCode) => void;
  onRemovePromo?: () => void;
}

// SEC-14A-02: Rate Limiting & Cooldown para Checkout y Creación de Pedidos
const CHECKOUT_RATE_LIMIT_KEY = 'cb_checkout_ratelimit';
const ORDER_COOLDOWN_MS = 15000; // 15 segundos entre pedidos
const MAX_ORDERS_PER_SESSION_WINDOW = 8; // Máximo 8 pedidos en 30 minutos
const SESSION_WINDOW_MS = 30 * 60 * 1000; // 30 minutos

interface CheckoutRateLimitRecord {
  lastOrderTimestamp: number;
  ordersInWindow: number;
  windowStartTime: number;
}

function getCheckoutRateLimit(): CheckoutRateLimitRecord {
  try {
    const raw = sessionStorage.getItem(CHECKOUT_RATE_LIMIT_KEY);
    if (!raw) return { lastOrderTimestamp: 0, ordersInWindow: 0, windowStartTime: 0 };
    const parsed = JSON.parse(raw);
    return {
      lastOrderTimestamp: typeof parsed.lastOrderTimestamp === 'number' ? parsed.lastOrderTimestamp : 0,
      ordersInWindow: typeof parsed.ordersInWindow === 'number' ? parsed.ordersInWindow : 0,
      windowStartTime: typeof parsed.windowStartTime === 'number' ? parsed.windowStartTime : 0,
    };
  } catch {
    return { lastOrderTimestamp: 0, ordersInWindow: 0, windowStartTime: 0 };
  }
}

function recordOrderIssued(): void {
  try {
    const now = Date.now();
    const current = getCheckoutRateLimit();
    const isWindowValid = current.windowStartTime > 0 && now - current.windowStartTime < SESSION_WINDOW_MS;
    const ordersInWindow = isWindowValid ? current.ordersInWindow + 1 : 1;
    const windowStartTime = isWindowValid ? current.windowStartTime : now;

    sessionStorage.setItem(
      CHECKOUT_RATE_LIMIT_KEY,
      JSON.stringify({
        lastOrderTimestamp: now,
        ordersInWindow,
        windowStartTime,
      })
    );
  } catch {}
}

// Cálculo de contraste WCAG AA
function getContrastColor(hexColor?: string): '#ffffff' | '#18181b' {
  if (!hexColor || !hexColor.startsWith('#')) return '#ffffff';
  let c = hexColor.substring(1);
  if (c.length === 3) c = c.split('').map((x) => x + x).join('');
  if (c.length !== 6) return '#ffffff';
  const r = parseInt(c.substring(0, 2), 16);
  const g = parseInt(c.substring(2, 4), 16);
  const b = parseInt(c.substring(4, 6), 16);
  const yiq = (r * 299 + g * 587 + b * 114) / 1000;
  return yiq >= 160 ? '#18181b' : '#ffffff';
}

export const CheckoutModal: React.FC<CheckoutModalProps> = ({
  store,
  profile,
  shippingSettings,
  scheduledSettings,
  paymentSettings,
  items,
  onClose,
  onOrderCompleted,
  refreshCheckout,
  primaryColor = '#2563eb',
  initialPromotion = null,
  activePromotions = [],
  promotionStatus = 'ready',
  retryPromotions,
  onSelectPromo,
  onRemovePromo,
}) => {
  const shouldReduceMotion = useReducedMotion();
  const contrastColor = getContrastColor(primaryColor);
  const { user: buyer, isLoading: checkingBuyer } = useAuth();
  const [editingAccount, setEditingAccount] = useState(false);
  const accountBusy = checkingBuyer || (editingAccount && !buyer);
  const savedProfile = buyer || checkingBuyer ? null : getSavedCustomerProfile(store.id);
  const effectivePaymentSettings = paymentSettings || getStorePaymentSettings(store.id);

  // Opciones de pago configuradas y habilitadas por el comercio
  const availablePaymentOptions: {
    id: CheckoutPaymentMethod;
    label: string;
    sub: string;
    icon: React.ReactNode;
  }[] = [];

  // PAGO MEDIANTE QR (MÓDULO 2):
  // Solo se presenta si el comercio habilitó QR y registró una imagen auténtica de su código QR.
  // Regla estricta: Si el comercio todavía no tiene un QR registrado, no presentar el pago QR como disponible.
  const payments = checkoutPayments(effectivePaymentSettings);
  if (payments.includes('qr')) {
    availablePaymentOptions.push({
      id: 'qr',
      label: 'Pago mediante QR',
      sub: `Paga escaneando el QR oficial de ${store.name}`,
      icon: <QrCode className="w-5 h-5 text-indigo-500 shrink-0" />,
    });
  }

  if (payments.includes('transferencia')) {
    availablePaymentOptions.push({
      id: 'transferencia',
      label: 'Transferencia Bancaria',
      sub: 'Transferencia directa a cuenta de la tienda',
      icon: <CreditCard className="w-5 h-5 text-sky-500 shrink-0" />,
    });
  }

  if (payments.includes('contra_entrega')) {
    availablePaymentOptions.push({
      id: 'contra_entrega',
      label: 'Efectivo Contraentrega',
      sub: 'Pago en efectivo al recibir o retirar',
      icon: <Banknote className="w-5 h-5 text-emerald-500 shrink-0" />,
    });
  }

  // Datos del cliente
  const [customerName, setCustomerName] = useState(savedProfile?.name || '');
  const [phone, setPhone] = useState(savedProfile?.phone || '');
  const lastAttempt = React.useRef<{ fingerprint: string; id: string } | null>(null);
  const [email, setEmail] = useState(savedProfile?.email || '');
  const [saveProfile, setSaveProfile] = useState(true);
  const submitting = React.useRef(false);
  const [review, setReview] = useState<{
    fingerprint: string; id: string; before: OrderQuote; next: OrderQuote;
  } | null>(null);

  const { subtotal, eligible } = cartAmounts(items);
  const clock = useBookingClock();
  const shipping = React.useMemo(() => readShipping(shippingSettings), [shippingSettings]);
  const quote = deliveryQuote(shipping, subtotal);
  const deliverySlots = React.useMemo(() => shippingWindow(shipping, scheduledSettings),
    [shipping, scheduledSettings, clock]);
  const deliveryUnavailable = quote.error || (!quote.open && !deliverySlots
    ? 'Fuera de horario y sin franjas de reparto disponibles.' : null);
  const [deliveryMethod, setDeliveryMethod] = useState<CheckoutDeliveryMethod>(
    quote.open && !quote.error ? 'delivery' : 'pickup'
  );
  const [deliveryAddress, setDeliveryAddress] = useState(savedProfile?.address || '');
  const [deliveryReference, setDeliveryReference] = useState(savedProfile?.reference || '');
  const [pickupNotes, setPickupNotes] = useState('');

  // Pedidos programados
  const [isScheduled, setIsScheduled] = useState(false);
  const deliveryWindow = deliveryMethod === 'delivery' ? deliverySlots : orderWindow(scheduledSettings);
  const mustSchedule = deliveryMethod === 'delivery' && !quote.open;
  const [scheduledDate, setScheduledDate] = useState('');
  const [scheduledSlot, setScheduledSlot] = useState('');
  const eligibleSlots = deliveryWindow?.slotsFor(scheduledDate) ?? [];
  const startScheduling = (enabled: boolean, slots = deliveryWindow) => {
    setIsScheduled(enabled && !!slots);
    const date = enabled && slots ? slots.minDate : '';
    setScheduledDate(date);
    setScheduledSlot(slots?.slotsFor(date)[0] ?? '');
  };
  const selectMethod = (method: CheckoutDeliveryMethod) => {
    if (method === deliveryMethod || (method === 'delivery' && deliveryUnavailable)) return;
    setFormError(null);
    setDeliveryMethod(method);
    startScheduling(method === 'delivery' && !quote.open, method === 'delivery' ? deliverySlots : null);
  };
  const deliveryIssue = shippingError(shipping, subtotal, { deliveryMethod, isScheduled, scheduledDate, scheduledSlot });

  // Método de pago
  const [paymentMethod, setPaymentMethod] = useState<CheckoutPaymentMethod>(() => {
    return availablePaymentOptions.length > 0 ? availablePaymentOptions[0].id : 'acordado';
  });

  useEffect(() => {
    if (availablePaymentOptions.length > 0) {
      if (!availablePaymentOptions.some((opt) => opt.id === paymentMethod)) {
        setPaymentMethod(availablePaymentOptions[0].id);
      }
    } else {
      setPaymentMethod('acordado');
    }
  }, [
    effectivePaymentSettings.qrSimple,
    effectivePaymentSettings.qrImageUrl,
    effectivePaymentSettings.bankTransfer,
    effectivePaymentSettings.cashOnDelivery,
  ]);

  // Promociones
  const [promoCodeInput, setPromoCodeInput] = useState(() => initialPromotion?.code || '');
  const [chosenPromo, setAppliedPromo] = useState<PromotionCode | null>(() => {
    if (initialPromotion && initialPromotion.isActive) {
      return initialPromotion;
    }
    return null;
  });
  const couponIssue = !chosenPromo ? null
    : promotionPeriod(chosenPromo.startDate, chosenPromo.endDate, clock.today) !== 'current'
      ? 'El cupón ya no está vigente. Revisa el total actualizado.'
    : eligible <= 0 ? 'El cupón solo se aplica a artículos sin oferta.'
    : chosenPromo.minPurchase > subtotal ? `Compra mínima requerida de Bs ${chosenPromo.minPurchase.toFixed(2)} para aplicar este cupón.`
    : null;
  const appliedPromo = couponIssue ? null : chosenPromo;
  const [promoError, setPromoError] = useState<string | null>(null);

  // Sincronizar reactivamente si cambia la promoción seleccionada externamente
  useEffect(() => {
    if (initialPromotion && initialPromotion.isActive) {
      setAppliedPromo(initialPromotion);
      setPromoCodeInput(initialPromotion.code);
      setPromoError(null);
    } else {
      setAppliedPromo(null);
    }
  }, [initialPromotion]);

  // Notas adicionales
  const [generalNotes, setGeneralNotes] = useState('');

  // Estado del proceso
  const [isProcessing, setIsProcessing] = useState(false);
  const [placedOrder, setPlacedOrder] = useState<PlacedOrderRecord | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const hasPublicContact = !!whatsappNumber(profile.whatsapp?.trim() || profile.phone);

  // SEC-14A-02: Cooldown entre pedidos
  const [cooldownRemaining, setCooldownRemaining] = useState<number>(() => {
    const rl = getCheckoutRateLimit();
    const elapsed = Date.now() - rl.lastOrderTimestamp;
    if (elapsed < ORDER_COOLDOWN_MS) {
      return Math.ceil((ORDER_COOLDOWN_MS - elapsed) / 1000);
    }
    return 0;
  });

  useEffect(() => {
    if (cooldownRemaining <= 0) return;
    const timer = setInterval(() => {
      const rl = getCheckoutRateLimit();
      const elapsed = Date.now() - rl.lastOrderTimestamp;
      const remaining = Math.ceil((ORDER_COOLDOWN_MS - elapsed) / 1000);
      if (remaining <= 0) {
        setCooldownRemaining(0);
        clearInterval(timer);
      } else {
        setCooldownRemaining(remaining);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownRemaining]);

  const shippingCost = deliveryMethod === 'delivery' ? quote.cost : 0;

  // Cálculo de descuento
  const discountAmount = appliedPromo
    ? couponDiscount(eligible, appliedPromo.discountType, appliedPromo.discountValue) : 0;
  const finalTotal = Math.max(0, subtotal - discountAmount + shippingCost);

  // Aplicar cupón
  const handleApplyPromo = () => {
    setPromoError(null);

    const code = promoCodeInput.trim().toUpperCase();
    if (!code) {
      setPromoError('Ingresa un código promocional.');
      return;
    }

    if (promotionStatus !== 'ready') {
      setPromoError('Espera a que se verifiquen los cupones disponibles.');
      return;
    }
    const found = activePromotions.find(p =>
      p.tenant_id === store.id && p.code.toUpperCase() === code && p.isActive);

    if (!found) {
      setPromoError('El código promocional no existe o ya no está activo.');
      return;
    }

    const period = promotionPeriod(found.startDate, found.endDate);
    if (period === 'upcoming') {
      setPromoError('Esta promoción aún no ha iniciado.');
      return;
    }
    if (period === 'expired') {
      setPromoError('Esta promoción ha vencido.');
      return;
    }

    if (eligible <= 0) {
      setPromoError('El cupón solo se aplica a artículos sin oferta.');
      return;
    }
    if (found.minPurchase > 0 && subtotal < found.minPurchase) {
      setPromoError(`Compra mínima requerida de Bs ${found.minPurchase.toFixed(2)} para aplicar este cupón.`);
      return;
    }

    setAppliedPromo(found);
    if (onSelectPromo) {
      onSelectPromo(found);
    }
  };

  const handleRemovePromo = () => {
    setAppliedPromo(null);
    setPromoCodeInput('');
    setPromoError(null);
    if (onRemovePromo) {
      onRemovePromo();
    }
  };

  // Confirmar y registrar pedido
  const submitOrder = async (acceptRevision: boolean) => {
    if (acceptRevision !== !!review) return;
    setFormError(null);
    if (accountBusy || isProcessing) return;
    const issue = shippingError(shipping, subtotal, { deliveryMethod, isScheduled, scheduledDate, scheduledSlot });
    if (issue) {
      setReview(null);
      setFormError(issue);
      return;
    }

    // Si cambió el importe, dejar que el cliente revise el total antes de enviarlo.
    if (chosenPromo && (!appliedPromo ||
        promotionPeriod(chosenPromo.startDate, chosenPromo.endDate) !== 'current')) {
      setReview(null);
      handleRemovePromo();
      setFormError(couponIssue || 'El cupón ya no está vigente. Revisa el nuevo total antes de confirmar.');
      return;
    }

    // SEC-14A-02: Rate limit checks
    const rl = getCheckoutRateLimit();
    const elapsed = Date.now() - rl.lastOrderTimestamp;
    if (elapsed < ORDER_COOLDOWN_MS) {
      const remainingSecs = Math.ceil((ORDER_COOLDOWN_MS - elapsed) / 1000);
      setCooldownRemaining(remainingSecs);
      setFormError(`Por favor espera ${remainingSecs} segundo${remainingSecs === 1 ? '' : 's'} antes de emitir un nuevo pedido.`);
      return;
    }

    const isWindowValid = rl.windowStartTime > 0 && Date.now() - rl.windowStartTime < SESSION_WINDOW_MS;
    if (isWindowValid && rl.ordersInWindow >= MAX_ORDERS_PER_SESSION_WINDOW) {
      setFormError(
        'Has alcanzado el límite de pedidos permitidos para esta sesión (8 pedidos). Por favor espera unos minutos antes de emitir más pedidos.'
      );
      return;
    }

    if (isProcessing) return;

    // Validación de Nombre
    const trimmedName = customerName.trim();
    if (!trimmedName) {
      setFormError('Por favor ingresa tu nombre completo.');
      return;
    }
    if (trimmedName.length > 100) {
      setFormError('El nombre no puede exceder 100 caracteres.');
      return;
    }

    // Validación de Teléfono
    const trimmedPhone = phone.trim();
    if (!trimmedPhone) {
      setFormError('Por favor ingresa un número de teléfono de contacto.');
      return;
    }
    const phoneRegex = /^[+]?[(]?[0-9]{1,4}[)]?[-\s./0-9]{5,20}$/;
    const digitsOnly = trimmedPhone.replace(/\D/g, '');
    if (
      trimmedPhone.length < 7 ||
      trimmedPhone.length > 25 ||
      !phoneRegex.test(trimmedPhone) ||
      digitsOnly.length < 7
    ) {
      setFormError('Por favor ingresa un número de teléfono válido (mínimo 7 dígitos, ej. 71234567 o +591 71234567).');
      return;
    }

    // Validación de Dirección si es Delivery
    const trimmedAddress = deliveryAddress.trim();
    if (deliveryMethod === 'delivery') {
      if (!trimmedAddress) {
        setFormError('Por favor ingresa la dirección de entrega.');
        return;
      }
      if (trimmedAddress.length > 200) {
        setFormError('La dirección de entrega no puede exceder 200 caracteres.');
        return;
      }
    }

    const cleanGeneralNotes = generalNotes.trim().slice(0, 300);
    const cleanPickupNotes = pickupNotes.trim().slice(0, 300);

    const optionError = checkoutError(
      { paymentMethod, isScheduled, scheduledDate, scheduledSlot }, effectivePaymentSettings, scheduledSettings
    );
    if (optionError) {
      setReview(null);
      setFormError(optionError);
      return;
    }

    if (!Array.isArray(items) || items.length === 0) {
      setFormError('El carrito no contiene productos.');
      return;
    }

    setIsProcessing(true);

    let orderNumber: string;
    let orderId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
            const r = (Math.random() * 16) | 0;
            const v = c === 'x' ? r : (r & 0x3) | 0x8;
            return v.toString(16);
          });

    const payloadItems = items.map((it) => {
      const qty = Math.floor(Number(it.quantity));
      const unitPrice = Number(Number(it.price).toFixed(2));
      return {
        kitchenNotes: it.kitchenNotes?.trim() || null,
        product_id: String(it.productId).trim(),
        productName: it.name,
        basePrice: it.basePrice,
        quantity: qty,
        unit_price: unitPrice,
        expectedOfferPrice: it.hasOffer ? it.basePrice : null,
        selectedSize: it.selectedSize || null,
        selectedColor: it.selectedColor ? { name: it.selectedColor.name } : null,
        selectedModifiers: Array.isArray(it.selectedModifiers)
          ? it.selectedModifiers.map(({ name, price }) => ({ name, price }))
          : [],
      };
    });

    const hasInvalidItem = payloadItems.some(
      (p) => !p.product_id || isNaN(p.quantity) || p.quantity <= 0 || isNaN(p.unit_price) || p.unit_price < 0
    );

    if (hasInvalidItem) {
      setIsProcessing(false);
      setFormError('Hay productos en el carrito con cantidades o datos no válidos.');
      return;
    }

    // 1. Persistencia atómica y segura mediante endpoint server-side (H-01 & Promociones Parte 3)
    let serverResult: any = null;
    try {
      const orderPayload = {
        orderId,
        tenantId: store.id,
        customerId: null,
        customerName: trimmedName.slice(0, 100),
        customerPhone: trimmedPhone.slice(0, 25),
        customerEmail: email.trim().slice(0, 120) || null,
        status: 'pendiente',
        total: Number(finalTotal.toFixed(2)),
        subtotal, discountAmount,
        promoTerms: promoTerms(appliedPromo),
        deliveryTerms: deliveryTerms(deliveryMethod, shipping),
        deliveryMethod,
        deliveryAddress: deliveryMethod === 'delivery' ? trimmedAddress : null,
        deliveryReference: deliveryMethod === 'delivery' ? deliveryReference.trim() : null,
        pickupNotes: deliveryMethod === 'pickup' ? cleanPickupNotes : null,
        orderNotes: deliveryMethod === 'delivery' ? cleanGeneralNotes : null,
        paymentMethod,
        isScheduled,
        scheduledDate: isScheduled ? scheduledDate : null,
        scheduledSlot: isScheduled ? scheduledSlot : null,
        shippingCost: deliveryMethod === 'delivery' ? Number(shippingCost.toFixed(2)) : 0,
        promoCode: appliedPromo?.code ? appliedPromo.code.trim() : undefined,
        items: payloadItems.map((it) => ({
          productId: it.product_id,
          productName: it.productName,
          basePrice: it.basePrice,
          quantity: it.quantity,
          unitPrice: it.unit_price,
          expectedOfferPrice: it.expectedOfferPrice,
          kitchenNotes: it.kitchenNotes,
          selectedSize: it.selectedSize,
          selectedColor: it.selectedColor,
          selectedModifiers: it.selectedModifiers,
        })),
      };

      // Mantener el identificador durante un reintento del mismo formulario.
      const fingerprint = JSON.stringify({ ...orderPayload, orderId: undefined, buyer: buyer?.id });
      if (review && (review.fingerprint !== fingerprint || review.id !== lastAttempt.current?.id)) {
        setReview(null);
        setIsProcessing(false);
        setFormError('El carrito o la sesión cambiaron. Revisa el pedido antes de confirmar.');
        return;
      }
      if (lastAttempt.current?.fingerprint === fingerprint) {
        orderId = orderPayload.orderId = lastAttempt.current.id;
      }
      lastAttempt.current = { fingerprint, id: orderId };

      // Solo el botón de la revisión puede enviar las nuevas cifras. La API
      // volverá a calcularlas con el catálogo y las condiciones actuales.
      const shown: OrderQuote = review?.next ?? orderPayload;
      const request = review ? {
        ...orderPayload,
        total: shown.total, subtotal: shown.subtotal,
        discountAmount: shown.discountAmount, shippingCost: shown.shippingCost,
        promoTerms: shown.promoTerms, deliveryTerms: shown.deliveryTerms,
        items: orderPayload.items.map((item, i) => {
          const line = shown.items[i];
          return { ...item, productName: line.productName, basePrice: line.basePrice,
            unitPrice: line.unitPrice, expectedOfferPrice: line.expectedOfferPrice,
            selectedModifiers: line.selectedModifiers.map(({ name, price }) => ({ name, price })) };
        }),
      } : orderPayload;
      const headers = await buyerHeaders(buyer?.id);
      if (!headers) {
        setIsProcessing(false);
        setFormError('Tu sesión cambió. Inicia sesión antes de confirmar el pedido.');
        return;
      }
      const response = await fetch('/api/checkout/create-order', {
        method: 'POST', headers,
        body: JSON.stringify({ ...request, requiresAccount: !!buyer }),
      });

      const result = await response.json().catch(() => null);

      if (response.status === 409 && result?.code === 'ORDER_CHANGED') {
        if (result.orderId === orderId && result.tenantId === store.id && validRevision(result.quote, shown)) {
          setReview({ fingerprint, id: orderId, before: shown, next: result.quote });
        } else {
          setReview(null);
          setFormError('No se pudo verificar el nuevo desglose. Actualiza el carrito.');
        }
        setIsProcessing(false);
        return;
      }
      if (response.status === 409 && result?.code === 'OFFER_CHANGED') {
        setReview(null);
        await refreshCheckout?.();
        setIsProcessing(false);
        setFormError(result.error);
        return;
      }

      if (!response.ok || result?.success !== true || result.order?.id !== orderId ||
          (result.order.customer_id ?? null) !== (buyer?.id ?? null) ||
          result.order.tenant_id !== store.id || result.order.item_count !== items.length ||
          !result.orderNumber || result.order.order_number !== result.orderNumber ||
          !result.order.created_at || !Array.isArray(result.confirmedItems) ||
          result.confirmedItems.length !== items.length || Number(result.order.total) !== shown.total ||
          result.confirmedTotal !== shown.total || result.confirmedSubtotal !== shown.subtotal ||
          result.discountAmount !== shown.discountAmount || result.confirmedShippingCost !== shown.shippingCost ||
          shown.items.some((line, i) => {
            const saved = result.confirmedItems[i];
            return saved?.productId !== line.productId || saved.quantity !== line.quantity ||
              saved.unitPrice !== line.unitPrice || saved.basePrice !== line.basePrice;
          })) {
        if (response.status >= 400 && response.status < 500) {
          setReview(null);
          if (response.status === 400) await refreshCheckout?.();
        }
        setIsProcessing(false);
        setFormError(
          result?.error ||
            'No se pudo registrar el pedido en el comercio. Por favor intenta nuevamente.'
        );
        return;
      }
      setReview(null);
      serverResult = result;
      orderNumber = result.orderNumber;
      lastAttempt.current = null;
    } catch (err: any) {
      console.error('[CentralBo Checkout] Excepción de red al procesar pedido:', err);
      setIsProcessing(false);
      setFormError('Error de red al procesar el pedido. Por favor verifica tu conexión e intenta nuevamente.');
      return;
    }

    // Montos confirmados autoritativamente por el servidor
    const confirmedTotal =
      serverResult && typeof serverResult.confirmedTotal === 'number'
        ? serverResult.confirmedTotal
        : Number(finalTotal.toFixed(2));
    const confirmedDiscount =
      serverResult && typeof serverResult.discountAmount === 'number'
        ? serverResult.discountAmount
        : Number(discountAmount.toFixed(2));
    const confirmedSubtotal =
      serverResult && typeof serverResult.confirmedSubtotal === 'number'
        ? serverResult.confirmedSubtotal
        : Number(subtotal.toFixed(2));
    const confirmedShippingCost =
      serverResult && typeof serverResult.confirmedShippingCost === 'number'
        ? serverResult.confirmedShippingCost
        : Number(shippingCost.toFixed(2));
    const confirmedCartItems: CartItem[] = items.map((item, index) => {
      const confirmedItem = Array.isArray(serverResult?.confirmedItems)
        ? serverResult.confirmedItems[index]
        : null;
      if (
        !confirmedItem ||
        confirmedItem.productId !== item.productId ||
        typeof confirmedItem.unitPrice !== 'number' ||
        !Number.isFinite(confirmedItem.unitPrice)
      ) {
        return item;
      }

      return {
        ...item,
        name: confirmedItem.productName || item.name,
        price: confirmedItem.unitPrice,
        hasOffer: confirmedItem.hasOffer === true,
        basePrice:
          typeof confirmedItem.basePrice === 'number' && Number.isFinite(confirmedItem.basePrice)
            ? confirmedItem.basePrice
            : item.basePrice,
        selectedSize:
          typeof confirmedItem.selectedSize === 'string' ? confirmedItem.selectedSize : undefined,
        selectedColor:
          confirmedItem.selectedColor && typeof confirmedItem.selectedColor.name === 'string'
            ? confirmedItem.selectedColor
            : undefined,
        selectedModifiers: Array.isArray(confirmedItem.selectedModifiers)
          ? confirmedItem.selectedModifiers
          : undefined,
      };
    });

    // Los comprobantes de cuenta permanecen en Supabase, fuera de la caché compartida.
    if (!buyer) {
      const newTenantOrder: Order = {
        id: orderId,
        tenant_id: store.id,
        customer_id: null,
        customer_name: trimmedName.slice(0, 100),
        customer_email: email.trim().slice(0, 120) || null,
        customer_phone: trimmedPhone.slice(0, 25),
        order_number: orderNumber,
        status: serverResult.order.status as OrderStatus,
        total: confirmedTotal,
        created_at: serverResult.order.created_at,
        updated_at: serverResult.order.created_at,
      };

      const existingOrders = getStoreOrders(store.id);
      saveStoreOrders(store.id, [newTenantOrder, ...existingOrders.filter((o) => o.id !== orderId)]);
    }

    // Crear registro completo para el cliente local con valores confirmados
    const clientOrderRecord: PlacedOrderRecord = {
      id: orderId,
      orderNumber: orderNumber,
      tenantId: store.id,
      storeName: store.name,
      storeSlug: store.slug || '',
      ...receiptContact(serverResult),
      items: confirmedCartItems,
      subtotal: confirmedSubtotal,
      discount: confirmedDiscount,
      shippingCost: confirmedShippingCost,
      total: confirmedTotal,
      deliveryMethod: deliveryMethod,
      deliveryAddress: deliveryMethod === 'delivery' ? trimmedAddress : undefined,
      deliveryReference: deliveryMethod === 'delivery' ? deliveryReference.trim() || undefined : undefined,
      pickupNotes: (deliveryMethod === 'pickup' ? cleanPickupNotes : cleanGeneralNotes) || undefined,
      isScheduled: isScheduled,
      scheduledDate: isScheduled ? scheduledDate : undefined,
      scheduledSlot: isScheduled ? scheduledSlot : undefined,
      paymentMethod: paymentMethod,
      customerName: trimmedName.slice(0, 100),
      customerPhone: trimmedPhone.slice(0, 25),
      customerEmail: email.trim().slice(0, 120),
      createdAt: serverResult.order.created_at,
      status: serverResult.order.status,
    };

    if (!buyer) recordCustomerPlacedOrder(clientOrderRecord);

    if (!buyer && saveProfile) {
      saveCustomerProfile(
        {
          name: trimmedName.slice(0, 100),
          phone: trimmedPhone.slice(0, 25),
          whatsapp: trimmedPhone.slice(0, 25),
          email: email.trim().slice(0, 120),
          address: trimmedAddress.slice(0, 200),
          reference: deliveryReference.trim().slice(0, 200),
          city: 'La Paz',
        },
        store.id
      );
    }

    clearTenantCart(store.id);
    recordOrderIssued();
    setCooldownRemaining(Math.ceil(ORDER_COOLDOWN_MS / 1000));

    setPlacedOrder(clientOrderRecord);
    setIsProcessing(false);
    void recordTraffic(store.id, undefined, orderId);
    onOrderCompleted();
  };

  const handleConfirmOrder = async (event?: React.FormEvent, acceptRevision = false) => {
    event?.preventDefault();
    if (submitting.current || placedOrder) return;
    submitting.current = true;
    try {
      await submitOrder(acceptRevision);
    } finally {
      submitting.current = false;
    }
  };

  const generateWhatsAppMessage = (order: PlacedOrderRecord) => {
    let text = `¡Hola *${order.storeName}*! 👋 Acabo de realizar el pedido *#${order.orderNumber}* a través de su tienda online:\n\n`;

    text += `📋 *DETALLE DEL PEDIDO:*\n`;
    order.items.forEach((it) => {
      text += `• ${it.quantity}x ${it.name}`;
      if (it.selectedSize) text += ` (Talla: ${it.selectedSize})`;
      if (it.selectedColor) text += ` (Color: ${it.selectedColor.name})`;
      if (it.selectedModifiers && it.selectedModifiers.length > 0) {
        text += ` [${it.selectedModifiers.map((m) => m.name).join(', ')}]`;
      }
      text += ` - Bs ${(it.price * it.quantity).toFixed(2)}\n`;
      if (it.kitchenNotes) {
        text += `  └ Nota: "${it.kitchenNotes}"\n`;
      }
    });

    text += `\n💵 *RESUMEN DE PAGO:*\n`;
    text += `• Subtotal: Bs ${order.subtotal.toFixed(2)}\n`;
    if (order.discount > 0) {
      text += `• Descuento: -Bs ${order.discount.toFixed(2)}\n`;
    }
    if (order.deliveryMethod === 'delivery') {
      text += `• Envío a Domicilio: Bs ${order.shippingCost.toFixed(2)}\n`;
    } else {
      text += `• Retiro en Local: Gratis\n`;
    }
    text += `*TOTAL A PAGAR: Bs ${order.total.toFixed(2)}*\n\n`;

    text += `📍 *MÉTODO DE ENTREGA:*\n`;
    if (order.deliveryMethod === 'delivery') {
      text += `Delivery a Domicilio\n`;
      text += `Dirección: ${order.deliveryAddress}\n`;
      if (order.deliveryReference) text += `Referencia: ${order.deliveryReference}\n`;
      if (order.pickupNotes) text += `Indicaciones: ${order.pickupNotes}\n`;
    } else {
      text += `Retiro en Tienda Física / Pickup\n`;
      if (order.pickupNotes) text += `Detalle: ${order.pickupNotes}\n`;
    }

    if (order.isScheduled) {
      text += `\n⏰ *PEDIDO PROGRAMADO:*\nFecha: ${order.scheduledDate}\nHorario: ${order.scheduledSlot}\n`;
    }

    text += `\n👤 *DATOS DEL CLIENTE:*\n`;
    text += `Nombre: ${order.customerName}\n`;
    text += `Teléfono: ${order.customerPhone}\n`;

    text += `\n💳 *MÉTODO DE PAGO INDICADO:*\n`;
    switch (order.paymentMethod) {
      case 'qr':
        text += `Método de pago: QR\n`;
        if (whatsappNumber(order.storeWhatsapp)) text += 'Adjuntaré el comprobante de pago en esta conversación.\n';
        break;
      case 'transferencia':
        text += `Transferencia Bancaria Directa\n`;
        break;
      case 'contra_entrega':
        text += `Pago Contra Entrega (Efectivo)\n`;
        break;
      case 'acordado':
        text += whatsappNumber(order.storeWhatsapp) ? 'Pago a coordinar por WhatsApp\n' : 'Pago a coordinar con el comercio\n';
        break;
    }

    text += `\n¡Quedo atento/a a su confirmación para coordinar el pago y la entrega! Muchas gracias.`;

    return text;
  };

  // Perfil de movimiento del modal por vertical
  const modalMotionProps = getModalMotionProps(store.store_type, shouldReduceMotion);

  if (review && !placedOrder) {
    const method = deliveryMethod === 'delivery' ? 'Entrega a domicilio' : 'Retiro en tienda';
    return <OrderReview
      before={review.before} next={review.next}
      delivery={isScheduled ? `${method} · ${scheduledDate} · ${scheduledSlot}` : method}
      payment={availablePaymentOptions.find(option => option.id === paymentMethod)?.label ?? 'A coordinar'}
      busy={isProcessing || accountBusy} error={formError}
      onBack={async () => {
        setReview(null);
        setFormError(null);
        setIsProcessing(true);
        try {
          await refreshCheckout?.();
        } catch {
          setFormError('No se pudo actualizar el carrito. Revisa los importes antes de continuar.');
        } finally {
          setIsProcessing(false);
        }
      }}
      onConfirm={() => handleConfirmOrder(undefined, true)}
    />;
  }

  // PANTALLA DE ÉXITO Y ENVÍO A WHATSAPP
  if (placedOrder) {
    const canSend = !!whatsappNumber(placedOrder.storeWhatsapp);

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 dark:bg-black/80 backdrop-blur-xs animate-in fade-in duration-200">
        <motion.div
          {...modalMotionProps}
          className="w-full max-w-xl rounded-2xl bg-white dark:bg-stone-900 border border-stone-200/90 dark:border-stone-800 p-6 sm:p-8 shadow-2xl space-y-6 text-center max-h-[92vh] overflow-y-auto"
        >
          {/* Badge & Icono de Éxito */}
          <div
            className="w-16 h-16 rounded-2xl flex items-center justify-center mx-auto shadow-inner"
            style={{ backgroundColor: `${primaryColor}12`, color: primaryColor }}
          >
            <CheckCircle2 className="w-8 h-8" />
          </div>

          <div className="space-y-1.5">
            <span className="inline-block text-[11px] font-mono font-bold px-3 py-1 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 border border-stone-200/80 dark:border-stone-700">
              Pedido #{placedOrder.orderNumber}
            </span>
            <h2 className="text-xl sm:text-2xl font-black text-stone-900 dark:text-white tracking-tight">
              ¡Pedido Registrado con Éxito!
            </h2>
            <p className="text-xs text-stone-600 dark:text-stone-400 max-w-md mx-auto leading-relaxed">
              <strong className="text-stone-900 dark:text-white">{store.name}</strong> recibió tu pedido.{' '}
              {canSend ? 'Puedes coordinar los detalles por WhatsApp.' : 'El comercio tiene tus datos para coordinar contigo.'}
            </p>
          </div>

          {/* Resumen del pedido con diseño limpio */}
          <div className="rounded-2xl bg-stone-50/80 dark:bg-stone-950/80 border border-stone-200/80 dark:border-stone-800 p-4 text-left space-y-3 text-xs">
            <div className="flex justify-between items-center border-b border-stone-200/80 dark:border-stone-800 pb-2.5">
              <span className="text-stone-500 dark:text-stone-400">Total a Pagar:</span>
              <span className="text-base font-black text-stone-900 dark:text-white">
                Bs {placedOrder.total.toFixed(2)}
              </span>
            </div>

            <div className="space-y-1.5 text-stone-600 dark:text-stone-300">
              <p>
                <span className="text-stone-400 dark:text-stone-500">Entrega: </span>
                <span className="font-semibold text-stone-800 dark:text-stone-200">
                  {placedOrder.deliveryMethod === 'delivery' ? 'Delivery a Domicilio' : 'Retiro en Local (Pickup)'}
                </span>
              </p>
              {placedOrder.deliveryAddress && (
                <p>
                  <span className="text-stone-400 dark:text-stone-500">Dirección: </span>
                  <span className="text-stone-700 dark:text-stone-300">{placedOrder.deliveryAddress}</span>
                </p>
              )}
              {placedOrder.isScheduled && (
                <p className="font-semibold text-stone-800 dark:text-stone-200">
                  Pedido Programado: {placedOrder.scheduledDate} ({placedOrder.scheduledSlot})
                </p>
              )}
              <p>
                <span className="text-stone-400 dark:text-stone-500">Método de Pago: </span>
                <span className="font-semibold text-stone-800 dark:text-stone-200">
                  {placedOrder.paymentMethod === 'qr' ? 'Pago mediante QR' :
                   placedOrder.paymentMethod === 'transferencia' ? 'Transferencia Bancaria Directa' :
                   placedOrder.paymentMethod === 'contra_entrega' ? 'Efectivo Contraentrega' :
                   canSend ? 'Coordinación por WhatsApp' : 'A coordinar con el comercio'}
                </span>
              </p>
            </div>

            {/* Ítems del pedido */}
            <div className="border-t border-stone-200/80 dark:border-stone-800 pt-2.5 space-y-1.5">
              <span className="text-[10px] uppercase font-bold text-stone-400 dark:text-stone-500 block">
                Artículos ({placedOrder.items.length}):
              </span>
              {placedOrder.items.map((it, idx) => (
                <div key={idx} className="flex justify-between text-[11px] text-stone-700 dark:text-stone-300">
                  <span className="truncate pr-2">
                    {it.quantity}x {it.name}
                    {it.selectedSize ? ` (${it.selectedSize})` : ''}
                  </span>
                  <span className="font-bold shrink-0">Bs {(it.price * it.quantity).toFixed(2)}</span>
                </div>
              ))}
            </div>

            {/* Recordatorio del comprobante para Pago mediante QR */}
            {placedOrder.paymentMethod === 'qr' && canSend && (
              <div className="border-t border-stone-200/80 dark:border-stone-800 pt-3 text-left">
                <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/90 dark:border-amber-800/60 text-stone-800 dark:text-stone-200 space-y-1.5">
                  <div className="flex items-center gap-2 font-bold text-xs text-amber-900 dark:text-amber-200">
                    <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                    <span>Instrucción sobre el comprobante de pago</span>
                  </div>
                  <p className="font-bold text-xs text-stone-900 dark:text-amber-100">
                    «Después de realizar tu pago, envía el comprobante por WhatsApp junto con tu pedido».
                  </p>
                  <p className="text-[11px] text-stone-600 dark:text-stone-400 leading-relaxed">
                    Al presionar el botón de abajo, se abrirá la conversación oficial de WhatsApp con <strong className="text-stone-900 dark:text-white">{store.name}</strong>. Recuerda adjuntar manualmente la captura o fotografía de tu comprobante en el chat.
                  </p>
                </div>
              </div>
            )}
          </div>

          <OrderContactActions storeName={store.name} storeWhatsapp={placedOrder.storeWhatsapp}
            summary={generateWhatsAppMessage(placedOrder)} onClose={onClose} />
        </motion.div>
      </div>
    );
  }

  // PANTALLA PRINCIPAL DE FORMULARIO DE CHECKOUT
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 dark:bg-black/80 backdrop-blur-xs animate-in fade-in duration-200">
      <motion.div
        {...modalMotionProps}
        className="w-full max-w-2xl rounded-2xl bg-white dark:bg-stone-900 border border-stone-200/90 dark:border-stone-800 shadow-2xl overflow-hidden max-h-[94vh] flex flex-col"
      >
        {/* Cabecera del modal con identidad del comercio */}
        <div className="px-5 py-3.5 bg-stone-50/90 dark:bg-stone-950/90 border-b border-stone-200/80 dark:border-stone-800 flex items-center justify-between shrink-0">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-stone-900 dark:text-white">
                Finalizar Pedido • {store.name}
              </h3>
            </div>
            <p className="text-[11px] text-stone-500 dark:text-stone-400 font-medium">
              Compra directa como invitado • Sin registro obligatorio
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-xl text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-all duration-150 hover:scale-105 active:scale-95 cursor-pointer"
            disabled={isProcessing}
            title="Cerrar ventana"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Formulario (Scrollable) */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 text-xs">
          {cooldownRemaining > 0 && (
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-300 text-xs flex items-center gap-2.5">
              <Clock className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400 animate-pulse" />
              <span>
                Protección contra pedidos duplicados: Por favor espera{' '}
                <strong className="underline">{cooldownRemaining}s</strong> antes de confirmar otro pedido.
              </span>
            </div>
          )}

          {formError && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 text-rose-800 dark:text-rose-300 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <BuyerAccess onEditing={setEditingAccount} disabled={isProcessing} />
          <form id="checkout-form" onSubmit={handleConfirmOrder}>
            <fieldset disabled={isProcessing} className="min-w-0 space-y-5">
            {/* 1. INFORMACIÓN DEL CLIENTE */}
            <div className="space-y-3">
              <div className="flex items-center gap-1.5">
                <span
                  className="w-5 h-5 rounded-full text-[10px] font-bold flex items-center justify-center shrink-0"
                  style={{ backgroundColor: `${primaryColor}15`, color: primaryColor }}
                >
                  1
                </span>
                <h4 className="text-xs font-bold uppercase tracking-wider text-stone-800 dark:text-stone-200">
                  Información de Contacto
                </h4>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <div className="flex justify-between items-center">
                    <label className="text-[11px] text-stone-700 dark:text-stone-300 font-semibold">
                      Nombre Completo *
                    </label>
                    <span className="text-[10px] text-stone-400 dark:text-stone-500">
                      {customerName.length}/100
                    </span>
                  </div>
                  <div className="relative">
                    <input
                      type="text"
                      required
                      maxLength={100}
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Tu nombre y apellido"
                      className="w-full px-3 py-2 rounded-xl bg-stone-50 dark:bg-stone-950 border border-stone-200/90 dark:border-stone-800 text-stone-900 dark:text-white text-xs focus:outline-none focus:border-stone-400 dark:focus:border-stone-600 transition"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between items-center">
                    <label className="text-[11px] text-stone-700 dark:text-stone-300 font-semibold">
                      Teléfono / WhatsApp *
                    </label>
                    <span className="text-[10px] text-stone-400 dark:text-stone-500">
                      {phone.length}/25
                    </span>
                  </div>
                  <input
                    type="tel"
                    required
                    maxLength={25}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="Ej. 71234567 o +591 71234567"
                    className="w-full px-3 py-2 rounded-xl bg-stone-50 dark:bg-stone-950 border border-stone-200/90 dark:border-stone-800 text-stone-900 dark:text-white text-xs focus:outline-none focus:border-stone-400 dark:focus:border-stone-600 transition"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-stone-500 dark:text-stone-400">
                  Email (Opcional para comprobante de compra)
                </label>
                <input
                  type="email"
                  maxLength={120}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="ejemplo@correo.com"
                  className="w-full px-3 py-2 rounded-xl bg-stone-50 dark:bg-stone-950 border border-stone-200/90 dark:border-stone-800 text-stone-900 dark:text-white text-xs focus:outline-none focus:border-stone-400 dark:focus:border-stone-600 transition"
                />
              </div>

              {!buyer && <label className="flex items-center gap-2 pt-0.5 text-[11px] text-stone-600 dark:text-stone-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={saveProfile}
                  onChange={(e) => setSaveProfile(e.target.checked)}
                  className="w-4 h-4 rounded text-indigo-600 bg-stone-50 dark:bg-stone-950 border-stone-300 dark:border-stone-700 focus:ring-0 cursor-pointer"
                />
                <span>Recordar mis datos en este navegador para futuras compras en {store.name}</span>
              </label>}
            </div>

            {/* 2. MÉTODO DE ENTREGA */}
            <div className="space-y-3 pt-3 border-t border-stone-200/80 dark:border-stone-800">
              <div className="flex items-center gap-1.5">
                <span
                  className="w-5 h-5 rounded-full text-[10px] font-bold flex items-center justify-center shrink-0"
                  style={{ backgroundColor: `${primaryColor}15`, color: primaryColor }}
                >
                  2
                </span>
                <h4 className="text-xs font-bold uppercase tracking-wider text-stone-800 dark:text-stone-200">
                  Método de Entrega
                </h4>
              </div>

              <div className={shipping.offersShipping ? 'grid grid-cols-2 gap-3' : 'grid gap-3'}>
                {shipping.offersShipping && (
                <button
                  type="button"
                  disabled={!!deliveryUnavailable}
                  aria-pressed={deliveryMethod === 'delivery'}
                  onClick={() => selectMethod('delivery')}
                  className={`p-3 rounded-2xl border text-left transition cursor-pointer flex flex-col gap-1 ${
                    deliveryMethod === 'delivery'
                      ? 'bg-stone-100 dark:bg-stone-800 border-stone-400 dark:border-stone-600 text-stone-900 dark:text-white shadow-2xs'
                      : 'bg-stone-50/70 dark:bg-stone-950/70 border-stone-200/80 dark:border-stone-800 text-stone-500 dark:text-stone-400 hover:border-stone-300 dark:hover:border-stone-700'
                  }`}
                >
                  <div className="flex items-center gap-2 font-bold text-xs">
                    <Truck className="w-4 h-4 shrink-0" style={{ color: primaryColor }} />
                    <span className="text-stone-900 dark:text-white">Envío a Domicilio</span>
                  </div>
                  <span className="text-[10px] text-stone-500 dark:text-stone-400">
                    {deliveryUnavailable ? 'No disponible' : quote.cost > 0
                      ? `Envío por Bs ${quote.cost.toFixed(2)}` : 'Envío gratuito'}
                  </span>
                </button>
                )}

                <button
                  type="button"
                  aria-pressed={deliveryMethod === 'pickup'}
                  onClick={() => selectMethod('pickup')}
                  className={`p-3 rounded-2xl border text-left transition cursor-pointer flex flex-col gap-1 ${
                    deliveryMethod === 'pickup'
                      ? 'bg-stone-100 dark:bg-stone-800 border-stone-400 dark:border-stone-600 text-stone-900 dark:text-white shadow-2xs'
                      : 'bg-stone-50/70 dark:bg-stone-950/70 border-stone-200/80 dark:border-stone-800 text-stone-500 dark:text-stone-400 hover:border-stone-300 dark:hover:border-stone-700'
                  }`}
                >
                  <div className="flex items-center gap-2 font-bold text-xs">
                    <Building2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <span className="text-stone-900 dark:text-white">Retiro en Tienda</span>
                  </div>
                  <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold">
                    Sin costo • Gratis
                  </span>
                </button>
              </div>

              {shipping.offersShipping && (
                <div className="space-y-1 text-xs text-stone-600 dark:text-stone-300">
                  <p>Reparto en hora de Bolivia · {shipping.availableDays.join(', ')} · {shipping.availableHours}</p>
                  {shipping.shippingType === 'fixed' && shipping.minOrderAmount > 0 && (
                    <p>Envío gratis desde Bs {shipping.minOrderAmount.toFixed(2)} antes del cupón.</p>
                  )}
                  {deliveryUnavailable ? <p role="status">{deliveryUnavailable}</p> : !quote.open && (
                    <p>Solo hay reparto programado. Elige envío a domicilio para ver las franjas disponibles.</p>
                  )}
                </div>
              )}
              {deliveryIssue && !deliveryUnavailable && (
                <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">{deliveryIssue}</p>
              )}

              {/* Campos específicos de Delivery */}
              {deliveryMethod === 'delivery' && (
                <div className="space-y-3 pt-1">
                  <div className="space-y-1">
                    <div className="flex justify-between items-center">
                      <label className="text-[11px] text-stone-700 dark:text-stone-300 font-semibold">
                        Dirección de Entrega Completa *
                      </label>
                      <span className="text-[10px] text-stone-400 dark:text-stone-500">
                        {deliveryAddress.length}/200
                      </span>
                    </div>
                    <input
                      type="text"
                      required
                      maxLength={200}
                      value={deliveryAddress}
                      onChange={(e) => setDeliveryAddress(e.target.value)}
                      placeholder="Calle, número, edificio o zona"
                      className="w-full px-3 py-2 rounded-xl bg-stone-50 dark:bg-stone-950 border border-stone-200/90 dark:border-stone-800 text-stone-900 dark:text-white text-xs focus:outline-none focus:border-stone-400 dark:focus:border-stone-600 transition"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between items-center">
                      <label className="text-[11px] text-stone-500 dark:text-stone-400">
                        Punto de Referencia / Indicaciones
                      </label>
                      <span className="text-[10px] text-stone-400 dark:text-stone-500">
                        {deliveryReference.length}/200
                      </span>
                    </div>
                    <input
                      type="text"
                      maxLength={200}
                      value={deliveryReference}
                      onChange={(e) => setDeliveryReference(e.target.value)}
                      placeholder="Ej. Casa de rejas blancas, frente a la farmacia"
                      className="w-full px-3 py-2 rounded-xl bg-stone-50 dark:bg-stone-950 border border-stone-200/90 dark:border-stone-800 text-stone-900 dark:text-white text-xs focus:outline-none focus:border-stone-400 dark:focus:border-stone-600 transition"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between items-center">
                      <label className="text-[11px] text-stone-500 dark:text-stone-400">
                        Notas Generales para el Despacho
                      </label>
                      <span className="text-[10px] text-stone-400 dark:text-stone-500">
                        {generalNotes.length}/300
                      </span>
                    </div>
                    <textarea
                      rows={2}
                      maxLength={300}
                      value={generalNotes}
                      onChange={(e) => setGeneralNotes(e.target.value)}
                      placeholder="Instrucciones adicionales para el repartidor..."
                      className="w-full px-3 py-2 rounded-xl bg-stone-50 dark:bg-stone-950 border border-stone-200/90 dark:border-stone-800 text-stone-900 dark:text-white text-xs focus:outline-none focus:border-stone-400 dark:focus:border-stone-600 resize-none transition"
                    />
                  </div>
                </div>
              )}

              {/* Campos de Pickup */}
              {deliveryMethod === 'pickup' && (
                <div className="p-3.5 rounded-2xl bg-stone-50 dark:bg-stone-950 border border-stone-200/80 dark:border-stone-800 text-xs text-stone-700 dark:text-stone-300 space-y-2">
                  <div>
                    <p className="font-bold text-stone-900 dark:text-white">Dirección de Retiro en Tienda:</p>
                    <p className="text-stone-500 dark:text-stone-400">{profile.address || 'Consultar la dirección con el comercio'}</p>
                  </div>
                  <div>
                    <div className="flex justify-between items-center mb-1">
                      <label className="text-[10px] text-stone-500 dark:text-stone-400 block">
                        Hora estimada o persona que retira:
                      </label>
                      <span className="text-[10px] text-stone-400 dark:text-stone-500">
                        {pickupNotes.length}/300
                      </span>
                    </div>
                    <input
                      type="text"
                      maxLength={300}
                      value={pickupNotes}
                      onChange={(e) => setPickupNotes(e.target.value)}
                      placeholder="Ej. Retiro a las 17:00 / Pasa mi hermano Juan"
                      className="w-full px-3 py-1.5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/90 dark:border-stone-800 text-stone-900 dark:text-white text-xs focus:outline-none focus:border-stone-400 dark:focus:border-stone-600"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* 3. PEDIDOS PROGRAMADOS (Si la tienda los configuró) */}
            {(deliveryWindow || isScheduled) && (
              <div className="space-y-3 pt-3 border-t border-stone-200/80 dark:border-stone-800">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="w-5 h-5 rounded-full text-[10px] font-bold flex items-center justify-center shrink-0"
                      style={{ backgroundColor: `${primaryColor}15`, color: primaryColor }}
                    >
                      3
                    </span>
                    <div>
                      <h4 className="text-xs font-bold uppercase tracking-wider text-stone-800 dark:text-stone-200">
                        Programación de Pedido
                      </h4>
                      <p className="text-[11px] text-stone-500 dark:text-stone-400">
                        {mustSchedule ? 'Elige una franja de reparto para recibir tu pedido.'
                          : '¿Deseas programar tu entrega o retiro para una fecha específica?'}
                      </p>
                    </div>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      aria-label="Programar pedido"
                      disabled={mustSchedule && isScheduled}
                      checked={isScheduled}
                      onChange={(e) => startScheduling(e.target.checked)}
                      className="sr-only peer"
                    />
                    <div className="w-9 h-5 bg-stone-300 dark:bg-stone-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-stone-900 dark:peer-checked:bg-white" />
                  </label>
                </div>

                {isScheduled && (
                  <div className="p-3.5 rounded-2xl bg-stone-50 dark:bg-stone-950 border border-stone-200/90 dark:border-stone-800 space-y-3 animate-in fade-in duration-150">
                    <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-stone-700 dark:text-stone-300">
                      <Calendar className="w-3.5 h-3.5" />
                      <span>Hora de Bolivia · Anticipación mínima de {scheduledSettings.minAdvanceHours} h</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-[10px] text-stone-500 dark:text-stone-400">Fecha de Entrega/Retiro:</label>
                        {deliveryMethod === 'delivery' ? (
                          <select
                            required
                            aria-label="Día de reparto"
                            value={deliverySlots?.dates.includes(scheduledDate) ? scheduledDate : ''}
                            onChange={e => {
                              setScheduledDate(e.target.value);
                              setScheduledSlot(deliverySlots?.slotsFor(e.target.value)[0] ?? '');
                            }}
                            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-800 text-xs"
                          >
                            <option value="" disabled>Selecciona el día</option>
                            {deliverySlots?.dates.map(date => (
                              <option key={date} value={date}>{date.split('-').reverse().join('/')}</option>
                            ))}
                          </select>
                        ) : (
                        <input
                          type="date"
                          min={deliveryWindow?.minDate}
                          max={deliveryWindow?.maxDate}
                          required
                          value={scheduledDate}
                          onChange={(e) => {
                            setScheduledDate(e.target.value);
                            setScheduledSlot(deliveryWindow?.slotsFor(e.target.value)[0] ?? '');
                          }}
                          className="w-full px-3 py-1.5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/90 dark:border-stone-800 text-stone-900 dark:text-white text-xs focus:outline-none focus:border-stone-400"
                        />
                        )}
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] text-stone-500 dark:text-stone-400">Franja Horaria:</label>
                        <select
                          value={eligibleSlots.includes(scheduledSlot) ? scheduledSlot : ''}
                          required
                          onChange={(e) => setScheduledSlot(e.target.value)}
                          className="w-full px-3 py-1.5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/90 dark:border-stone-800 text-stone-900 dark:text-white text-xs focus:outline-none focus:border-stone-400"
                        >
                          <option value="" disabled>{eligibleSlots.length ? 'Selecciona una franja' : 'Sin horarios disponibles'}</option>
                          {eligibleSlots.map((slot) => (
                            <option key={slot} value={slot}>
                              {slot}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    {!eligibleSlots.includes(scheduledSlot) && (
                      <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">
                        Elige una fecha y una franja disponibles o cambia la modalidad de entrega.
                      </p>
                    )}
                    {scheduledSettings.specialConditions && (
                      <p className="text-[10px] text-stone-500 dark:text-stone-400 italic">
                        Condición del comercio: {scheduledSettings.specialConditions}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* 4. MÉTODO DE PAGO */}
            <div className="space-y-3 pt-3 border-t border-stone-200/80 dark:border-stone-800">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <span
                    className="w-5 h-5 rounded-full text-[10px] font-bold flex items-center justify-center shrink-0"
                    style={{ backgroundColor: `${primaryColor}15`, color: primaryColor }}
                  >
                    4
                  </span>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-stone-800 dark:text-stone-200">
                    Método de Pago Aceptado
                  </h4>
                </div>
                {availablePaymentOptions.length > 0 && (
                  <span className="text-[10px] text-stone-400 dark:text-stone-500">
                    {availablePaymentOptions.length} método{availablePaymentOptions.length > 1 ? 's' : ''} disponible{availablePaymentOptions.length > 1 ? 's' : ''}
                  </span>
                )}
              </div>

              {availablePaymentOptions.length > 0 ? (
                <div
                  className={`grid gap-2.5 ${
                    availablePaymentOptions.length === 1
                      ? 'grid-cols-1'
                      : 'grid-cols-1 sm:grid-cols-2'
                  }`}
                >
                  {availablePaymentOptions.map((opt) => {
                    const isSelected = paymentMethod === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setPaymentMethod(opt.id)}
                        className={`p-3 rounded-2xl border text-left transition cursor-pointer flex items-center justify-between gap-2.5 ${
                          isSelected
                            ? 'bg-stone-100 dark:bg-stone-800 border-stone-400 dark:border-stone-600 text-stone-900 dark:text-white shadow-2xs'
                            : 'bg-stone-50/70 dark:bg-stone-950/70 border-stone-200/80 dark:border-stone-800 text-stone-500 dark:text-stone-400 hover:border-stone-300 dark:hover:border-stone-700'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {opt.icon}
                          <div className="min-w-0">
                            <p className="font-bold text-xs text-stone-900 dark:text-white truncate">{opt.label}</p>
                            <p className="text-[10px] text-stone-500 dark:text-stone-400 truncate">{opt.sub}</p>
                          </div>
                        </div>
                        {isSelected && (
                          <div
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: primaryColor }}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="p-3.5 rounded-2xl bg-stone-50 dark:bg-stone-950 border border-stone-200/80 dark:border-stone-800 text-xs text-stone-700 dark:text-stone-300 space-y-1">
                  <p className="font-semibold text-stone-900 dark:text-white flex items-center gap-1.5">
                    <MessageCircle className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span>{hasPublicContact ? 'Pago a coordinar por WhatsApp' : 'Pago a coordinar con el comercio'}</span>
                  </p>
                  <p className="text-stone-500 dark:text-stone-400 text-[11px] leading-relaxed">
                    {hasPublicContact ? 'Podrás abrir WhatsApp al confirmar tu pedido.' :
                      'El comercio recibirá tu pedido y tu teléfono para coordinar el pago.'}
                  </p>
                </div>
              )}

              {/* Datos de Transferencia si está activa y configurada */}
              {paymentMethod === 'transferencia' &&
                effectivePaymentSettings.bankTransfer &&
                effectivePaymentSettings.bankDetails &&
                (effectivePaymentSettings.bankDetails.bankName ||
                  effectivePaymentSettings.bankDetails.accountNumber ||
                  effectivePaymentSettings.bankDetails.accountHolder) && (
                  <div className="p-3.5 rounded-2xl bg-stone-50 dark:bg-stone-950 border border-stone-200/90 dark:border-stone-800 text-xs text-stone-700 dark:text-stone-300 space-y-1.5">
                    <p className="text-[11px] font-bold text-stone-900 dark:text-white flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5" />
                      <span>Datos para Transferencia Bancaria:</span>
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 text-[11px]">
                      {effectivePaymentSettings.bankDetails.bankName && (
                        <div>
                          <span className="text-stone-400 dark:text-stone-500 block">Banco:</span>
                          <span className="font-semibold text-stone-800 dark:text-stone-200">
                            {effectivePaymentSettings.bankDetails.bankName}
                          </span>
                        </div>
                      )}
                      {effectivePaymentSettings.bankDetails.accountNumber && (
                        <div>
                          <span className="text-stone-400 dark:text-stone-500 block">Nº Cuenta:</span>
                          <span className="font-mono font-semibold text-stone-800 dark:text-stone-200">
                            {effectivePaymentSettings.bankDetails.accountNumber}
                          </span>
                        </div>
                      )}
                      {effectivePaymentSettings.bankDetails.accountHolder && (
                        <div>
                          <span className="text-stone-400 dark:text-stone-500 block">Titular:</span>
                          <span className="font-semibold text-stone-800 dark:text-stone-200">
                            {effectivePaymentSettings.bankDetails.accountHolder}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                )}

              {/* ------------------------------------------------------------------ */}
              {/* VISUALIZACIÓN DEL QR CUANDO SE SELECCIONA PAGO MEDIANTE QR (MÓDULO 2) */}
              {/* ------------------------------------------------------------------ */}
              {paymentMethod === 'qr' && effectivePaymentSettings.qrImageUrl && (
                <div className="p-4 sm:p-5 rounded-2xl bg-stone-50 dark:bg-stone-950/80 border border-stone-200/90 dark:border-stone-800 space-y-4 animate-in fade-in duration-200">
                  {/* Encabezado: Título y descripción exactos */}
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <div className="w-7 h-7 rounded-xl bg-indigo-50 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                        <QrCode className="w-4 h-4" />
                      </div>
                      <h5 className="text-sm font-bold text-stone-900 dark:text-white">
                        Paga mediante QR
                      </h5>
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800">
                        {store.name}
                      </span>
                    </div>
                    <p className="text-xs text-stone-600 dark:text-stone-400 leading-relaxed">
                      Escanea el código QR de este comercio para realizar tu pago.
                    </p>
                  </div>

                  {/* Contenedor del código QR: Siempre fondo blanco interior para máximo contraste y legibilidad óptica al escanear */}
                  <div className="flex flex-col items-center justify-center p-4 bg-white rounded-2xl border border-stone-200 dark:border-stone-700 shadow-sm max-w-[280px] sm:max-w-[300px] mx-auto">
                    <img
                      src={effectivePaymentSettings.qrImageUrl}
                      alt={`Código QR de cobro de ${store.name}`}
                      className="w-48 h-48 sm:w-56 sm:h-56 object-contain block select-none"
                      loading="eager"
                    />
                    <div className="mt-2.5 text-center">
                      <span className="text-[11px] font-bold text-stone-800 block">
                        {store.name}
                      </span>
                      <span className="text-[10px] font-mono text-stone-500 block">
                        Total a pagar: Bs {finalTotal.toFixed(2)}
                      </span>
                    </div>
                  </div>

                  {hasPublicContact ? (
                    <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/90 dark:border-amber-800/60 text-stone-800 dark:text-stone-200 space-y-2">
                      <div className="flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                        <div className="space-y-1 text-xs">
                          <p className="font-bold text-stone-900 dark:text-amber-200">
                            «Después de realizar tu pago, envía el comprobante por WhatsApp junto con tu pedido».
                          </p>
                          <div className="text-[11px] text-stone-600 dark:text-stone-400 space-y-0.5 leading-relaxed pt-1">
                            <p className="flex items-center gap-1.5">
                              <span className="w-4 h-4 rounded-full bg-amber-200/80 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200 font-bold text-[10px] flex items-center justify-center shrink-0">1</span>
                              <span>Primero realiza el pago escaneando este código QR desde tu app bancaria.</span>
                            </p>
                            <p className="flex items-center gap-1.5">
                              <span className="w-4 h-4 rounded-full bg-amber-200/80 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200 font-bold text-[10px] flex items-center justify-center shrink-0">2</span>
                              <span>Confirma tu pedido para continuar hacia la conversación de WhatsApp con el comercio.</span>
                            </p>
                            <p className="flex items-center gap-1.5">
                              <span className="w-4 h-4 rounded-full bg-amber-200/80 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200 font-bold text-[10px] flex items-center justify-center shrink-0">3</span>
                              <span>Adjunta manualmente la captura o fotografía de tu comprobante en el chat.</span>
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-stone-700 dark:text-stone-300">Conserva el comprobante de pago para cuando el comercio se comunique contigo.</p>
                  )}
                </div>
              )}

              {/* Información de Contraentrega */}
              {paymentMethod === 'contra_entrega' && effectivePaymentSettings.cashOnDelivery && (
                <div className="p-2.5 rounded-xl bg-stone-50 dark:bg-stone-950 border border-stone-200/80 dark:border-stone-800 text-[11px] text-stone-600 dark:text-stone-400 flex items-center gap-2">
                  <Banknote className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>Pagarás en efectivo al momento de recibir o retirar tu pedido.</span>
                </div>
              )}

              <p className="rounded-xl bg-stone-50 p-3 text-xs text-stone-700 dark:bg-stone-800 dark:text-stone-200">
                {hasPublicContact
                  ? 'Al confirmar podrás compartir el pedido por WhatsApp o copiar el resumen.'
                  : 'WhatsApp no está disponible. Puedes confirmar el pedido y copiar el resumen sin enviar mensajes.'}
              </p>
            </div>

            {/* 5. CÓDIGO PROMOCIONAL */}
            <div className="space-y-2 pt-3 border-t border-stone-200/80 dark:border-stone-800">
              <label className="text-xs font-bold uppercase tracking-wider text-stone-800 dark:text-stone-200 flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5" />
                <span>¿Tienes un Código de Promoción?</span>
              </label>

              {eligible < subtotal && (
                <p className="text-xs text-stone-600 dark:text-stone-300">
                  {eligible > 0 ? `El cupón solo se aplica a los Bs ${eligible.toFixed(2)} sin oferta.`
                    : 'Los artículos en oferta no admiten cupones.'}
                </p>
              )}
              {promotionStatus === 'error' && (
                <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">
                  No se pudieron verificar los cupones.{' '}
                  <button type="button" className="underline" onClick={retryPromotions}>Reintentar</button>
                </p>
              )}
              {appliedPromo ? (
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/40 flex items-center justify-between text-xs text-emerald-800 dark:text-emerald-300">
                  <div>
                    <span className="font-bold font-mono">{appliedPromo.code}</span>
                    <span className="ml-2 text-[11px]">
                      {appliedPromo.discountType === 'percentage'
                        ? `(${appliedPromo.discountValue}% OFF)`
                        : `(-Bs ${discountAmount.toFixed(2)})`}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleRemovePromo}
                    className="text-xs text-rose-600 dark:text-rose-400 hover:underline font-semibold cursor-pointer"
                  >
                    Quitar
                  </button>
                </div>
              ) : (
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={promoCodeInput}
                    onChange={(e) => setPromoCodeInput(e.target.value)}
                    placeholder="Ingresa tu cupón"
                    className="flex-1 px-3 py-2 rounded-xl bg-stone-50 dark:bg-stone-950 border border-stone-200/90 dark:border-stone-800 text-stone-900 dark:text-white font-mono text-xs uppercase focus:outline-none focus:border-stone-400 dark:focus:border-stone-600"
                  />
                  <button
                    type="button"
                    onClick={handleApplyPromo}
                    className="px-4 py-2 rounded-xl bg-stone-100 dark:bg-stone-800 hover:bg-stone-200/80 dark:hover:bg-stone-700 text-stone-800 dark:text-stone-200 text-xs font-semibold transition cursor-pointer"
                  >
                    Aplicar
                  </button>
                </div>
              )}

              {promoError && (
                <p className="text-[11px] text-rose-600 dark:text-rose-400">{promoError}</p>
              )}
              {appliedPromo && (
                <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
                  Cupón aplicado con éxito. Ahorras Bs {discountAmount.toFixed(2)}.
                </p>
              )}
              {couponIssue && (
                <p className="text-[11px] text-rose-600 dark:text-rose-400">
                  {couponIssue}{' '}
                  <button type="button" onClick={handleRemovePromo} className="underline">Quitar cupón</button>
                </p>
              )}
            </div>

            {/* Resumen de Importes */}
            <div className="p-4 rounded-2xl bg-stone-50/90 dark:bg-stone-950/90 border border-stone-200/80 dark:border-stone-800 space-y-2 text-xs">
              <div className="flex justify-between text-stone-500 dark:text-stone-400">
                <span>Subtotal ({items.length} {items.length === 1 ? 'producto' : 'productos'}):</span>
                <span className="font-bold text-stone-800 dark:text-stone-200">Bs {subtotal.toFixed(2)}</span>
              </div>

              {discountAmount > 0 && (
                <div className="flex justify-between text-emerald-600 dark:text-emerald-400 font-semibold">
                  <span>Descuento ({appliedPromo?.code}):</span>
                  <span className="font-mono">-Bs {discountAmount.toFixed(2)}</span>
                </div>
              )}

              <div className="flex justify-between text-stone-500 dark:text-stone-400">
                <span>Envío ({deliveryMethod === 'delivery' ? 'Delivery' : 'Retiro en tienda'}):</span>
                <span className="font-bold text-stone-800 dark:text-stone-200">
                  {shippingCost > 0 ? `Bs ${shippingCost.toFixed(2)}` : 'Gratis'}
                </span>
              </div>

              <div className="flex justify-between items-baseline pt-2.5 border-t border-stone-200/80 dark:border-stone-800 text-sm font-black text-stone-900 dark:text-white">
                <span>Total a Pagar:</span>
                <span className="text-base tracking-tight">
                  Bs {finalTotal.toFixed(2)}
                </span>
              </div>
            </div>
            </fieldset>
          </form>
        </div>

        {/* Pie del modal: Botones de Acción */}
        <div className="p-4 bg-stone-50/90 dark:bg-stone-950/90 border-t border-stone-200/80 dark:border-stone-800 flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={isProcessing}
            className="py-2.5 px-4 rounded-xl bg-stone-100 dark:bg-stone-800 hover:bg-stone-200/80 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 text-xs font-semibold transition-all duration-150 hover:scale-[1.01] active:scale-95 cursor-pointer"
          >
            Volver a la Canasta
          </button>

          <button
            type="submit"
            form="checkout-form"
            disabled={accountBusy || isProcessing || cooldownRemaining > 0 || !!deliveryIssue || (isScheduled && !eligibleSlots.includes(scheduledSlot))}
            style={{ backgroundColor: primaryColor, color: contrastColor }}
            className="flex-1 py-3 px-6 rounded-xl font-bold text-xs shadow-sm flex items-center justify-center gap-2 transition-all duration-200 hover:brightness-105 active:scale-[0.98] disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
          >
            {cooldownRemaining > 0 ? (
              <span className="inline-flex items-center gap-1.5">
                <Clock className="w-4 h-4 animate-spin" />
                <span>Espera ({cooldownRemaining}s)</span>
              </span>
            ) : isProcessing ? (
              <span>Registrando Pedido...</span>
            ) : (
              <>
                <span>{`Confirmar Pedido • Bs ${finalTotal.toFixed(2)}`}</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </div>
      </motion.div>
    </div>
  );
};
