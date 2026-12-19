import type { Order, StoreStatistics } from '../types';

type CompletedSales = Pick<StoreStatistics, 'completedOrders' | 'completedAmount'>;

// Mismo criterio que store_analytics. orders.total tiene dos decimales.
export function completedSales(orders: readonly Pick<Order, 'status' | 'total'>[]): CompletedSales {
  let completedOrders = 0;
  let cents = 0;
  for (const order of orders) {
    if (order.status !== 'completado') continue;
    completedOrders++;
    cents += Math.round(order.total * 100);
  }
  return { completedOrders, completedAmount: cents / 100 };
}

const amount = new Intl.NumberFormat('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function formatSales({ completedOrders, completedAmount }: CompletedSales) {
  const average = completedOrders ? completedAmount / completedOrders : 0;
  return {
    total: 'Bs ' + amount.format(completedAmount),
    average: 'Bs ' + amount.format(average),
  };
}
