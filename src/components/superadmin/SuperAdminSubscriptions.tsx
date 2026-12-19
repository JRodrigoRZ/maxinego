import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Store as StoreIcon } from 'lucide-react';
import { useBookingClock } from '../../lib/useBookingClock';
import type { SuperAdminStoreRecord } from '../../types';
import { paymentTerm } from '../../lib/subscriptionStatus';
import { ActivityNotice, useActivitySummary } from './ActivitySummary';
import { PaymentBadge, SubscriptionBadge } from '../SubscriptionBadges';
import { PaymentHistory, PaymentRefresh, usePaymentLedger } from '../SubscriptionLedger';
import { RenewalDate } from './RenewalDate';
import { SubscriptionPayments } from './SubscriptionPayments';

export const SuperAdminSubscriptions: React.FC = () => {
  const { stores, isLoading, metrics, warning, retry } = useActivitySummary();
  const ledger = usePaymentLedger();
  if (isLoading) return <p role="status" className="text-slate-300">Consultando suscripciones…</p>;
  if (!metrics.activity.storesSynced) return <ActivityNotice warning={warning} retry={retry} />;
  return <SubscriptionList stores={stores} ledger={ledger} />;
};

export function SubscriptionList({ stores, ledger }: {
  stores: SuperAdminStoreRecord[]; ledger: ReturnType<typeof usePaymentLedger>;
}) {
  const { today } = useBookingClock();
  const [expandedStoreId, setExpandedStoreId] = useState<string | null>(null);
  const [onlyPending, setOnlyPending] = useState(false);
  const pending = new Map<string, number>();
  for (const row of ledger.rows) {
    if (row.status === 'pending') pending.set(row.tenant_id, (pending.get(row.tenant_id) ?? 0) + 1);
  }
  const [statusFilter, setStatusFilter] = useState<string>('todos');

  const [paymentFilter, setPaymentFilter] = useState('todos');
  const paymentsReady = !ledger.loading && !ledger.error;
  const waitingForFilter = !paymentsReady && (onlyPending || paymentFilter !== 'todos');

  const toggleExpand = (storeId: string) => {
    setExpandedStoreId(expandedStoreId === storeId ? null : storeId);
  };

  const filteredStores = stores.filter((store) => {
    if (waitingForFilter && (ledger.error || !ledger.rows.length)) return false;
    if (onlyPending && !pending.has(store.id)) return false;
    if (paymentFilter !== 'todos' &&
        paymentTerm(ledger.renewals.get(store.id)?.renewal_on, today) !== paymentFilter) return false;
    if (statusFilter !== 'todos' && store.subscription.status !== statusFilter) return false;
    return true;
  });

  return (
    <div className="space-y-6">
      {/* Encabezado y Filtro de Suscripciones */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-800">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-white flex items-center gap-2">
            <span>Suscripciones de Comercios</span>
            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
              {waitingForFilter ? (ledger.loading ? 'Consultando…' : 'No disponible') : filteredStores.length + ' registros'}
            </span>
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            El estado de la tienda y la vigencia del último pago verificado se muestran por separado.
          </p>
        </div>

        {/* Filtro de Estado */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label htmlFor="subscription-status-filter" className="text-slate-400">Tienda</label>
          <select
            id="subscription-status-filter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-200 focus:outline-hidden focus:border-indigo-500"
          >
            <option value="todos">Todos los estados</option>
            <option value="activa">Activas</option>
            <option value="prueba">En prueba</option>
            <option value="suspendida">Suspendidas</option>
            <option value="inactiva">Inactivas</option>
          </select>
          <label htmlFor="payment-filter" className="text-slate-400">Pago</label>
          <select id="payment-filter" value={paymentFilter} onChange={e => setPaymentFilter(e.target.value)}
            className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-200">
            <option value="todos">Todos</option>
            <option value="vigente">Pago vigente</option>
            <option value="vencido">Periodo vencido</option>
            <option value="sin_pago">Sin pago verificado</option>
          </select>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-700 bg-slate-900 p-3 text-slate-200">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={onlyPending} onChange={e => setOnlyPending(e.target.checked)} />
          Solo comercios con pagos pendientes {ledger.loading || ledger.error ? '' : '(' + pending.size + ')'}
        </label>
        <PaymentRefresh ledger={ledger} />
      </div>
      {paymentsReady && !filteredStores.length && (
        <p className="text-sm text-slate-400">No hay comercios con estos filtros.</p>
      )}

      {/* Lista de Suscripciones con Acordeón de Historial de Pagos */}
      <div className="space-y-3">
        {filteredStores.map((store) => {
          const sub = store.subscription;
          const renewal = paymentsReady ? ledger.renewals.get(store.id) : undefined;
          const isExpanded = expandedStoreId === store.id;

          return (
            <div
              key={store.id}
              className="rounded-2xl bg-slate-900/80 border border-slate-800 overflow-hidden transition"
            >
              {/* Fila Principal */}
              <button
                type="button" aria-expanded={isExpanded}
                onClick={() => toggleExpand(store.id)}
                className="w-full text-left p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-850/50 cursor-pointer transition"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-300">
                    <StoreIcon className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-bold text-white text-sm">{store.name}</h3>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="text-xs text-indigo-400 font-medium">Plan {sub.planName}</span>
                      {renewal && <span className="text-[11px] text-slate-400">· Ciclo {renewal.cycle}</span>}
                    </div>
                  </div>
                </div>

                {/* Datos de Fechas y Estado */}
                <div className="flex flex-wrap items-center gap-4 sm:gap-6 text-xs">
                  <div>
                    <span className="text-[10px] text-slate-500 uppercase font-semibold block">Inicio</span>
                    <span className="font-mono text-slate-300">{sub.startDate}</span>
                  </div>

                  <div>
                    <span className="text-[10px] text-slate-500 uppercase font-semibold block">Renovación</span>
                    {paymentsReady ? <RenewalDate date={renewal?.renewal_on ?? null} /> :
                      <span className="text-slate-400">{ledger.loading ? 'Consultando…' : 'No disponible'}</span>}
                  </div>

                  <div className="flex flex-col items-start gap-1">
                    <SubscriptionBadge status={sub.status} />
                    <PaymentBadge source={ledger} tenantId={store.id} today={today} />
                  </div>

                  {paymentsReady && pending.has(store.id) && (
                    <span className="rounded-full bg-amber-100 px-2.5 py-1 font-semibold text-amber-900">
                      Por revisar · {pending.get(store.id)}
                    </span>
                  )}
                  <div className="text-slate-400">
                    {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </div>
                </div>
              </button>

              {/* Detalle Desplegable: Historial de Pagos */}
              {isExpanded && (
                <div className="px-4 sm:px-6 pb-5 pt-2 border-t border-slate-800/80 bg-slate-950/60">
                  <div className="space-y-4 pt-2 text-slate-200">
                    <p className="text-xs text-slate-400">Compara cada reporte con el movimiento bancario. Al verificar el abono se actualiza la fecha de renovación según el ciclo pagado. El plan se mantiene.</p>
                    <PaymentHistory ledger={ledger} tenantId={store.id} review />
                    {!!sub.paymentHistory?.length && <SubscriptionPayments history={sub.paymentHistory} />}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
