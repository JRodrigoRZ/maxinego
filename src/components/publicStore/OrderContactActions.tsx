import React, { useEffect, useState } from 'react';
import { Check, Copy, MessageCircle } from 'lucide-react';
import { whatsappNumber } from '../../lib/orderContact';

interface Props {
  storeName: string;
  storeWhatsapp: string;
  summary: string;
  onClose: () => void;
  paymentReceipt?:boolean;
}

export async function copyOrderSummary(summary: string, clipboard?: Pick<Clipboard, 'writeText'>) {
  if (!clipboard) return 'manual';
  try {
    await clipboard.writeText(summary);
    return 'done';
  } catch {
    return 'manual';
  }
}

export function OrderContactActions({ storeName, storeWhatsapp, summary, onClose, paymentReceipt=false }: Props) {
  const number = whatsappNumber(storeWhatsapp);
  const [copy, setCopy] = useState<'idle' | 'done' | 'manual'>('idle');

  useEffect(() => {
    if (copy !== 'done') return;
    const timer = setTimeout(() => setCopy('idle'), 2500);
    return () => clearTimeout(timer);
  }, [copy]);

  async function copySummary() {
    setCopy(await copyOrderSummary(summary, navigator.clipboard));
  }

  return (
    <div className="space-y-3 pt-1">
      {number ? (
        <a href={'https://wa.me/' + number + '?text=' + encodeURIComponent(summary)}
          target="_blank" rel="noopener noreferrer"
          className="w-full py-3.5 px-5 rounded-2xl bg-[#25D366] hover:bg-[#20bd5a] text-white font-bold text-xs shadow-md shadow-[#25D366]/20 flex items-center justify-center gap-2 transition-all">
          <MessageCircle className="w-4 h-4 fill-white" />
          <span>{paymentReceipt?'Enviar pedido y comprobante a '+storeName+' por WhatsApp':'Enviar pedido a '+storeName+' por WhatsApp'}</span>
        </a>
      ) : (
        <p role="status" className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-xs">
          El comercio no tiene un WhatsApp disponible para este pedido. Puedes copiar el resumen y conservar el número de pedido.
        </p>
      )}

      {paymentReceipt&&number&&<p className="text-xs text-stone-600 dark:text-stone-300">Si ya pagaste, adjunta manualmente el comprobante al abrir WhatsApp. El pago no se confirma automáticamente.</p>}

      {copy === 'manual' && (
        <label className="block text-left text-xs text-stone-700 dark:text-stone-200">
          Copia el resumen manualmente
          <textarea readOnly value={summary} rows={6} onFocus={event => event.currentTarget.select()}
            className="mt-2 block w-full rounded-lg border border-stone-300 bg-transparent p-2" />
        </label>
      )}

      <div className="flex gap-2.5">
        <button type="button" onClick={copySummary} aria-live="polite"
          className="flex-1 py-2.5 px-3 rounded-xl bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer">
          {copy === 'done' ? <><Check className="size-4 text-emerald-600" /> Resumen copiado</> :
            <><Copy className="size-4" /> Copiar resumen</>}
        </button>
        <button type="button" onClick={onClose}
          className="flex-1 py-2.5 px-3 rounded-xl bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 text-xs font-semibold cursor-pointer">
          Volver a la tienda
        </button>
      </div>
    </div>
  );
}
