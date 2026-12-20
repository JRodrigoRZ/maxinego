import React from 'react';
import { AlertCircle, ArrowLeft, Check } from 'lucide-react';
import type { OrderQuote } from '../../lib/orderQuote';

interface Props {
  before: OrderQuote;
  next: OrderQuote;
  delivery: string;
  payment: string;
  busy: boolean;
  error: string | null;
  onBack: () => void;
  onConfirm: () => void;
}

const bs = (value: number) => 'Bs ' + value.toFixed(2);

function amount(previous: number, current: number) {
  return (
    <span className="text-right tabular-nums">
      {previous !== current && <del className="block text-xs font-normal text-stone-500 dark:text-stone-400">{bs(previous)}</del>}
      <strong>{bs(current)}</strong>
    </span>
  );
}

export function OrderReview({ before, next, delivery, payment, busy, error, onBack, onConfirm }: Props) {
  const promo = next.promoTerms;
  const terms = next.deliveryTerms;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3">
      <section role="dialog" aria-modal="true" aria-labelledby="order-changes"
        className="flex max-h-[94vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white text-sm text-stone-900 shadow-2xl dark:bg-stone-900 dark:text-stone-100">
        <header className="border-b border-stone-200 p-5 dark:border-stone-700">
          <h3 id="order-changes" className="flex items-center gap-2 text-lg font-bold">
            <AlertCircle className="size-5 text-amber-600" aria-hidden /> Revisa los cambios
          </h3>
          <p className="mt-1 text-xs text-stone-600 dark:text-stone-300" role="status">
            {before.total === next.total
              ? 'El total se mantiene, pero cambiaron las condiciones del pedido.'
              : `El total pasó de ${bs(before.total)} a ${bs(next.total)}.`}
            {' '}Confirma el nuevo desglose para continuar.
          </p>
        </header>
        <div className="space-y-4 overflow-y-auto p-5">
          <p className="text-xs">{delivery} · {payment}</p>
          <ul className="divide-y divide-stone-200 dark:divide-stone-700">
            {next.items.map((line, i) => {
              const old = before.items[i];
              return (
                <li key={i} className="flex justify-between gap-3 py-2">
                  <div className="min-w-0 break-words">
                    <div className="font-semibold">{line.quantity} × {line.productName}</div>
                    {line.productName !== old.productName && <del className="text-xs">{old.productName}</del>}
                    <div className="text-xs text-stone-600 dark:text-stone-300">
                      {line.expectedOfferPrice !== null ? 'En oferta' : old.expectedOfferPrice !== null ? 'Oferta retirada' : 'Precio por unidad'}
                      {' · '}{old.basePrice !== line.basePrice && <del>{bs(old.basePrice)} </del>}{bs(line.basePrice)}
                      {line.selectedModifiers.map((extra, j) => (
                        <div key={extra.name}>
                          + {extra.name} · {old.selectedModifiers[j].price !== extra.price &&
                            <del>{bs(old.selectedModifiers[j].price)} </del>}{bs(extra.price)}
                        </div>
                      ))}
                    </div>
                  </div>
                  {amount(old.unitPrice * old.quantity, line.unitPrice * line.quantity)}
                </li>
              );
            })}
          </ul>
          <div className="space-y-2 border-t border-stone-200 pt-3 dark:border-stone-700">
            <div className="flex justify-between">Subtotal {amount(before.subtotal, next.subtotal)}</div>
            {promo && (
              <div className="flex justify-between gap-2">
                <div>Descuento · {promo.code}
                  <p className="text-xs">{promo.discountType === 'percentage' ? promo.discountValue + '%' : bs(promo.discountValue)}
                    {promo.minPurchase > 0 && ' · Mínimo ' + bs(promo.minPurchase)}</p>
                </div>
                {amount(before.discountAmount, next.discountAmount)}
              </div>
            )}
            <div className="flex justify-between gap-2">Envío {amount(before.shippingCost, next.shippingCost)}</div>
            {terms && <p className="text-xs text-stone-600 dark:text-stone-300">
              {terms.fixedCost ? 'Tarifa ' + bs(terms.fixedCost) : 'Envío gratuito'}
              {terms.freeFrom > 0 && ' · Gratis desde ' + bs(terms.freeFrom)}
              {terms.minimum > 0 && ' · Mínimo ' + bs(terms.minimum)}
              {terms.maximum > 0 && ' · Máximo ' + bs(terms.maximum)}
            </p>}
          </div>
        </div>
        <footer className="space-y-3 border-t border-stone-200 p-4 dark:border-stone-700">
          {error && <p role="alert" className="text-xs text-rose-700 dark:text-rose-300">{error}</p>}
          <div className="flex justify-between text-base font-bold">Total actualizado {amount(before.total, next.total)}</div>
          <div className="flex flex-wrap gap-2">
            <button type="button" autoFocus disabled={busy} onClick={onBack}
              className="flex items-center justify-center gap-1 rounded-xl border border-stone-300 px-3 py-3 text-xs font-semibold disabled:opacity-50">
              <ArrowLeft className="size-4" aria-hidden /> Editar pedido
            </button>
            <button type="button" disabled={busy} onClick={onConfirm}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 font-bold text-white disabled:opacity-50">
              <Check className="size-4" aria-hidden />
              {busy ? 'Verificando…' : (next.total === before.total ? 'Confirmar cambios · ' : 'Confirmar nuevo total · ') + bs(next.total)}
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}
