import React from 'react';

type Receipt = {
  subtotal?: number; discount?: number; shippingCost?: number; total?: number;
  paymentMethod?: string; deliveryMethod?: string;
  missingAmounts?: boolean; missingPayment?: boolean; missingDelivery?: boolean;
};

const methods = new Map([
  ['qr', 'QR'], ['transferencia', 'Transferencia bancaria'],
  ['contra_entrega', 'Efectivo contra entrega'], ['acordado', 'A coordinar'],
]);
const money = (value: number) => 'Bs ' + value.toFixed(2);
const cents = (value: number) => Math.round(value * 100);

export function ReceiptAmounts({ order }: { order: Receipt }) {
  const { subtotal, discount, shippingCost, total } = order;
  if (typeof total !== 'number' || !Number.isFinite(total)) return <p>Total no disponible.</p>;
  const payment = !order.missingPayment && methods.get(order.paymentMethod ?? '');
  const amounts = !order.missingAmounts &&
    [subtotal, discount, shippingCost, total].every(v => Number.isFinite(v) && v! >= 0) &&
    cents(subtotal!) - cents(discount!) + cents(shippingCost!) === cents(total!);
  return (
    <div className="space-y-1 border-t border-stone-200 pt-2 text-xs tabular-nums dark:border-stone-700">
      {amounts && <>
        <div className="flex justify-between"><span>Subtotal</span><span>{money(subtotal!)}</span></div>
        <div className="flex justify-between"><span>Descuento</span><span>{discount ? '−' : ''}{money(discount!)}</span></div>
        <div className="flex justify-between"><span>Envío</span><span>{money(shippingCost!)}</span></div>
      </>}
      {(!amounts || !payment) && <p className="text-stone-500 dark:text-stone-400">Detalle original incompleto. Se muestra el total guardado.</p>}
      <div className="flex justify-between text-sm font-bold"><span>Total</span><span>{money(total)}</span></div>
      {payment && <p>Medio de pago · {payment}</p>}
      {!order.missingDelivery && (order.deliveryMethod === 'delivery' || order.deliveryMethod === 'pickup') &&
        <p>{order.deliveryMethod === 'delivery' ? 'Entrega a domicilio' : 'Retiro en tienda'}</p>}
    </div>
  );
}
