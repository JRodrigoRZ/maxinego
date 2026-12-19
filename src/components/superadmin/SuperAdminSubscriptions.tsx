import React, { useState, useEffect } from 'react';
import { ChevronDown, ChevronUp, Store as StoreIcon } from 'lucide-react';
import {
  getSuperAdminStores,
  fetchSuperAdminStores,
} from '../../lib/superadminService';
import { PaymentHistory, PaymentRefresh, usePaymentLedger } from '../SubscriptionLedger';
import { RenewalDate } from './RenewalDate';
import { SubscriptionPayments } from './SubscriptionPayments';
import { SubscriptionStatus, SuperAdminStoreRecord } from '../../types';

const statusBadgeStyles: Record<SubscriptionStatus, { label: string; bg: string; text: string; border: string }> = {
  activa: { label: 'Activa', bg: 'bg-emerald-500/15', text: 'text-emerald-400', border: 'border-emerald-500/30' },
  prueba: { label: 'Periodo de Prueba', bg: 'bg-cyan-500/15', text: 'text-cyan-400', border: 'border-cyan-500/30' },
  vencida: { label: 'Vencida', bg: 'bg-amber-500/15', text: 'text-amber-400', border: 'border-amber-500/30' },
  cancelada: { label: 'Cancelada', bg: 'bg-rose-500/15', text: 'text-rose-400', border: 'border-rose-500/30' },
};

export const SuperAdminSubscriptions: React.FC = () => {
  const [stores, setStores] = useState<SuperAdminStoreRecord[]>(() => getSuperAdminStores());
  const [expandedStoreId, setExpandedStoreId] = useState<string | null>(null);
  const ledger = usePaymentLedger();
  const [onlyPending, setOnlyPending] = useState(false);
  const pending = new Map<string, number>();
  for (const row of ledger.rows) {
    if (row.status === 'pending') pending.set(row.tenant_id, (pending.get(row.tenant_id) ?? 0) + 1);
  }
  const [statusFilter, setStatusFilter] = useState<string>('todos');

  useEffect(() => {
    let mounted = true;
    fetchSuperAdminStores().then((loaded) => {
      if (mounted) {
        setStores(loaded);
      }
    });

    let lastHandled = 0;
    const handleStoresChanged = () => {
      const now = Date.now();
      if (now - lastHandled < 50) return;
      lastHandled = now;
      setStores(getSuperAdminStores());
    };
    window.addEventListener('maxinego:superadmin_stores_changed', handleStoresChanged);
    window.addEventListener('centralbo:superadmin_stores_changed', handleStoresChanged);

    return () => {
      mounted = false;
      window.removeEventListener('maxinego:superadmin_stores_changed', handleStoresChanged);
      window.removeEventListener('centralbo:superadmin_stores_changed', handleStoresChanged);
    };
  }, []);

  const toggleExpand = (storeId: string) => {
    setExpandedStoreId(expandedStoreId === storeId ? null : storeId);
  };

  const filteredStores = stores.filter((store) => {
    if (onlyPending && !pending.has(store.id)) return false;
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
              {filteredStores.length} Registros
            </span>
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Seguimiento de planes, vigencia, estado de renovación e historial de pagos.
          </p>
        </div>

        {/* Filtro de Estado */}
        <div className="flex items-center gap-2 text-xs">
          <label htmlFor="subscription-status-filter" className="text-slate-400">Estado:</label>
          <select
            id="subscription-status-filter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-200 focus:outline-hidden focus:border-indigo-500"
          >
            <option value="todos">Todos los estados</option>
            <option value="activa">Activas</option>
            <option value="prueba">En Prueba</option>
            <option value="vencida">Vencidas</option>
            <option value="cancelada">Canceladas</option>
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
      {onlyPending && !ledger.loading && !ledger.error && !filteredStores.length && (
        <p className="text-sm text-slate-400">No hay pagos pendientes con estos filtros.</p>
      )}

      {/* Lista de Suscripciones con Acordeón de Historial de Pagos */}
      <div className="space-y-3">
        {filteredStores.map((store) => {
          const sub = store.subscription;
          const renewal = ledger.renewals.get(store.id);
          const badge = statusBadgeStyles[sub.status] || statusBadgeStyles.activa;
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
                      <span className="text-slate-600">•</span>
                      <span className="text-[11px] text-slate-400">Ciclo {renewal?.cycle ?? sub.billingCycle}</span>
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
                    <RenewalDate date={renewal?.renewal_on ?? null} />
                  </div>

                  <div>
                    <span
                      className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold border ${badge.bg} ${badge.text} ${badge.border}`}
                    >
                      {badge.label}
                    </span>
                  </div>

                  {pending.has(store.id) && (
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
};
