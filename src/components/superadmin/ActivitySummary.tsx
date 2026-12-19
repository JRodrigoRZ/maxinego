import React, { useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import {
  fetchSuperAdminStores, getSuperAdminDashboardMetrics, SUPERADMIN_STORES,
  SUPERADMIN_STORES_CHANGED_EVENT, LEGACY_SUPERADMIN_STORES_CHANGED_EVENT,
} from '../../lib/superadminService';

function snapshot() {
  return { stores: SUPERADMIN_STORES.slice(), metrics: getSuperAdminDashboardMetrics() };
}

type Activity = ReturnType<typeof getSuperAdminDashboardMetrics>['activity'];

export function activityWarning(activity: Activity) {
  if (!activity.storesSynced) return 'No se pudo actualizar la lista de comercios. La copia local puede estar desactualizada.';
  const missing = [];
  if (activity.totalPedidos == null || activity.totalVentasBs == null) missing.push('pedidos y ventas');
  if (activity.totalProductos == null) missing.push('productos');
  if (activity.totalVisitas == null) missing.push('visitas');
  return missing.length ? 'No se pudieron consultar todos los datos de ' + missing.join(', ') + '.' : '';
}

export function useActivitySummary() {
  const [state, setState] = useState(snapshot);
  const [isLoading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let mounted = true;
    function update() {
      if (mounted) setState(snapshot());
    }
    window.addEventListener(SUPERADMIN_STORES_CHANGED_EVENT, update);
    window.addEventListener(LEGACY_SUPERADMIN_STORES_CHANGED_EVENT, update);
    function sync() {
      void fetchSuperAdminStores().then(() => {
        if (mounted) {
          update();
          setLoading(false);
        }
      });
    }
    sync();
    window.addEventListener('focus', sync);
    return () => {
      mounted = false;
      window.removeEventListener('focus', sync);
      window.removeEventListener(SUPERADMIN_STORES_CHANGED_EVENT, update);
      window.removeEventListener(LEGACY_SUPERADMIN_STORES_CHANGED_EVENT, update);
    };
  }, [attempt]);

  const warning = isLoading ? '' : activityWarning(state.metrics.activity);
  const retry = () => {
    setLoading(true);
    setAttempt(n => n + 1);
  };
  return { ...state, isLoading, warning, retry };
}

const currency = new Intl.NumberFormat('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function ActivityValue({ value, loading, money = false }: {
  value: number | null; loading: boolean; money?: boolean;
}) {
  if (loading) return <span aria-label="Consultando datos">…</span>;
  if (value == null) return <span className="text-xs font-medium text-amber-300">No disponible</span>;
  return <>{money ? 'Bs ' + currency.format(value) : value.toLocaleString('es-BO')}</>;
}

export function ActivityNotice({ warning, retry }: { warning: string; retry: () => void }) {
  if (!warning) return null;
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-400/30 bg-amber-400/10 p-3 text-xs text-amber-100">
      <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
      <p className="min-w-36 flex-1">{warning}</p>
      <button type="button" onClick={retry}
        className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-amber-300/40 px-3 py-2 font-semibold hover:bg-amber-300/10">
        <RefreshCw className="size-3.5" aria-hidden="true" /> Reintentar
      </button>
    </div>
  );
}
