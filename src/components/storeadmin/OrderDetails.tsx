import React from 'react';
import { receiptContact, whatsappNumber } from '../../lib/orderContact';
import type { Order, OrderCheckoutDetails, OrderItemDetail } from '../../types';

const money = (amount: number) => 'Bs ' + Number(amount).toFixed(2);
const payments = {
  qr: 'QR',
  transferencia: 'Transferencia bancaria',
  contra_entrega: 'Efectivo contra entrega',
  acordado: 'A coordinar por WhatsApp',
};

export function OrderDetails({ order, checkout, items }: {
  order: Order; checkout: OrderCheckoutDetails | null; items: OrderItemDetail[];
}) {
  const promotion = checkout?.appliedPromotion;
  const hasContact = checkout && whatsappNumber(receiptContact(checkout).storeWhatsapp);
  return (
    <div className="space-y-3 text-xs text-slate-700 dark:text-slate-200 [overflow-wrap:anywhere]">
      {checkout ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <section className="space-y-1.5 rounded-xl bg-slate-50 p-3 dark:bg-slate-900">
            <h4 className="font-bold text-slate-950 dark:text-white">
              {checkout.deliveryMethod === 'delivery' ? 'Entrega a domicilio' : 'Retiro en tienda'}
            </h4>
            {checkout.deliveryAddress && <p>{checkout.deliveryAddress}</p>}
            {checkout.deliveryReference && <p>Referencia: {checkout.deliveryReference}</p>}
            {checkout.pickupNotes && <p className="whitespace-pre-wrap">Retiro: {checkout.pickupNotes}</p>}
            {checkout.orderNotes && <p className="whitespace-pre-wrap">Indicaciones: {checkout.orderNotes}</p>}
            <p className="font-semibold text-blue-700 dark:text-blue-300">
              {checkout.isScheduled
                ? 'Programado · ' + checkout.scheduledDate?.split('-').reverse().join('/') + ' · ' + checkout.scheduledSlot
                : 'Sin programación'}
            </p>
          </section>
          <section className="space-y-1.5 rounded-xl bg-slate-50 p-3 dark:bg-slate-900">
            <h4 className="font-bold text-slate-950 dark:text-white">
              Pago elegido · {checkout.paymentMethod === 'acordado' && !hasContact
                ? 'A coordinar con el comercio' : payments[checkout.paymentMethod]}
            </h4>
            {!hasContact && (
              <p className="rounded-lg bg-amber-50 p-2 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
                Al registrar este pedido no había un WhatsApp público disponible. Contacta al cliente y revisa Mi Tienda → Contacto.
              </p>
            )}
            <dl className="grid grid-cols-[1fr_auto] gap-x-2 gap-y-1 tabular-nums">
              <dt>Subtotal</dt><dd className="text-right">{money(checkout.subtotal)}</dd>
              {promotion && <>
                <dt>Cupón {promotion.code}{promotion.discountType === 'percentage' && ' · ' + promotion.discountValue + '%'}</dt>
                <dd className="text-right">−{money(checkout.discount)}</dd>
              </>}
              <dt>Envío</dt><dd className="text-right">{money(checkout.shippingCost)}</dd>
              <dt className="font-bold">Total</dt><dd className="text-right font-bold">{money(order.total)}</dd>
            </dl>
          </section>
        </div>
      ) : (
        <p className="rounded-lg bg-slate-50 p-3 dark:bg-slate-900">
          Pedido anterior. Solo se muestran los datos que quedaron registrados en la tienda.
        </p>
      )}
      <section>
        <h4 className="mb-2 font-bold">Productos ({items.length})</h4>
        {!items.length && <p>No hay productos registrados para este pedido.</p>}
        <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
          {items.map(item => {
            const opt = item.item_details;
            const service = opt?.serviceDetails;
            return (
              <li key={item.id} className="flex items-start justify-between gap-3 p-3">
                <div className="min-w-0 space-y-1">
                  <p className="font-bold">{item.quantity} × {item.product_name || 'Producto ' + item.product_id.slice(-4)}</p>
                  <p>{money(item.unit_price)} por unidad</p>
                  {opt?.selectedSize && <p>Talla: {opt.selectedSize}</p>}
                  {opt?.selectedColor && <p>Color: {opt.selectedColor.name}</p>}
                  {opt?.isCombo && <p>Combo{opt.comboItems?.length ? ' · ' + opt.comboItems.join(', ') : ''}</p>}
                  {!!opt?.selectedModifiers?.length && (
                    <div>
                      <p>Precio base: {money(opt.basePrice)}</p>
                      {opt.selectedModifiers.map(extra => <p key={extra.name}>+ {extra.name} · {money(extra.price)} por unidad</p>)}
                    </div>
                  )}
                  {service && <p>{[service.specialty, service.professionalName, service.durationMinutes && service.durationMinutes + ' min'].filter(Boolean).join(' · ')}</p>}
                  {opt?.kitchenNotes && <p className="whitespace-pre-wrap font-semibold text-amber-800 dark:text-amber-300">Cocina: {opt.kitchenNotes}</p>}
                </div>
                <span className="shrink-0 font-bold tabular-nums">{money(item.quantity * item.unit_price)}</span>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
