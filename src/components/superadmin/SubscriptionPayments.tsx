import React from 'react';
import { Receipt } from 'lucide-react';
import type { PaymentHistoryRecord } from '../../types';

// El historial solo procede del navegador. Las altas anteriores podían generar
// referencias y estados locales sin que se hubiera verificado ningún cobro.
export function SubscriptionPayments({ history }: { history?: PaymentHistoryRecord[] }) {
  const records = Array.isArray(history) ? history.filter(Boolean) : [];
  return (
    <section className="space-y-2">
      <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
        <Receipt className="w-3.5 h-3.5 text-indigo-400" />
        Pagos de la suscripción
      </h4>
      <p className="text-xs text-slate-400">Sin pagos verificados</p>
      {records.length > 0 && (
        <>
          <p className="text-[11px] text-amber-300">
            Estos registros locales pueden haberse generado automáticamente al crear la tienda.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-300">
              <thead className="bg-slate-900 text-[10px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="p-2">Fecha</th>
                  <th className="p-2">Período</th>
                  <th className="p-2">Monto</th>
                  <th className="p-2">Referencia local</th>
                  <th className="p-2 text-right">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/50">
                {records.map((entry, index) => (
                  <tr key={entry.id || index}>
                    <td className="p-2 whitespace-nowrap">{entry.date}</td>
                    <td className="p-2">{entry.period}</td>
                    <td className="p-2 whitespace-nowrap">{entry.currency} {entry.amount}</td>
                    <td className="p-2 font-mono text-[11px]">{entry.reference}</td>
                    <td className="p-2 text-right text-amber-300 whitespace-nowrap">Sin verificar</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
