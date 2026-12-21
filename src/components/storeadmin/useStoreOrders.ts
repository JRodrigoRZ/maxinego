import { useEffect, useState } from 'react';
import type { Order } from '../../types';
import { fetchStoreOrders } from '../../lib/storeAdminService';

type Result = { tenantId: string; orders: Order[]; error: string | null };

// Resumen y Pedidos deben usar la misma lectura verificada, incluso al reintentar.
export function useStoreOrders(tenantId: string) {
  const [result, setResult] = useState<Result | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    setResult(null);
    fetchStoreOrders(tenantId, true, request.signal)
      .then(orders => {
        if (!request.signal.aborted) setResult({ tenantId, orders, error: null });
      })
      .catch(() => {
        if (!request.signal.aborted) setResult({
          tenantId, orders: [],
          error: 'No se pudo verificar la lista completa de pedidos. Vuelve a intentarlo.',
        });
      });
    return () => request.abort();
  }, [tenantId, attempt]);

  const current = result?.tenantId === tenantId ? result : null;
  const retry = () => {
    setResult(null);
    setAttempt(value => value + 1);
  };
  const replaceOrder = (order: Order, expected: Order) => {
    setResult(previous => {
      if (!previous || previous.tenantId !== order.tenant_id || previous.error) return previous;
      return { ...previous, orders: previous.orders.map(item => item.id === order.id && item.updated_at === expected.updated_at ? order : item) };
    });
  };
  return {
    orders: current?.orders ?? [], isLoading: !current, loadError: current?.error,
    retry, replaceOrder,
  };
}
