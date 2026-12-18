import React, { useState, useEffect } from 'react';
import {
  ShoppingBag,
  Clock,
  AlertCircle,
  CreditCard,
  ChefHat,
  Truck,
  CheckCircle2,
  XCircle,
  Phone,
  Mail,
  User,
  Filter,
  ArrowRight,
  Search,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Package,
} from 'lucide-react';
import { OrderDetails } from './OrderDetails';
import { Store, Order, OrderStatus } from '../../types';
import {
  fetchStoreOrders,
  fetchOrderDetails,
  updateOrderStatus,
} from '../../lib/storeAdminService';

interface StoreAdminPedidosProps {
  store: Store;
}

const ORDER_STATUS_META: Record<
  OrderStatus,
  { label: string; icon: React.ElementType; color: string; bg: string }
> = {
  pendiente: {
    label: 'Pendiente',
    icon: Clock,
    color: 'text-amber-800 dark:text-amber-400',
    bg: 'bg-amber-50 border-amber-200 dark:bg-amber-500/10 dark:border-amber-500/20',
  },
  recibido: {
    label: 'Recibido',
    icon: AlertCircle,
    color: 'text-blue-800 dark:text-blue-400',
    bg: 'bg-blue-50 border-blue-200 dark:bg-blue-500/10 dark:border-blue-500/20',
  },
  pagado: {
    label: 'Pagado',
    icon: CreditCard,
    color: 'text-emerald-800 dark:text-emerald-400',
    bg: 'bg-emerald-50 border-emerald-200 dark:bg-emerald-500/10 dark:border-emerald-500/20',
  },
  en_preparacion: {
    label: 'En preparación',
    icon: ChefHat,
    color: 'text-indigo-800 dark:text-indigo-400',
    bg: 'bg-indigo-50 border-indigo-200 dark:bg-indigo-500/10 dark:border-indigo-500/20',
  },
  despachado: {
    label: 'Despachado',
    icon: Truck,
    color: 'text-cyan-800 dark:text-cyan-400',
    bg: 'bg-cyan-50 border-cyan-200 dark:bg-cyan-500/10 dark:border-cyan-500/20',
  },
  completado: {
    label: 'Completado',
    icon: CheckCircle2,
    color: 'text-emerald-800 dark:text-emerald-300',
    bg: 'bg-emerald-50 border-emerald-200 dark:bg-emerald-500/10 dark:border-emerald-500/20',
  },
  cancelado: {
    label: 'Cancelado',
    icon: XCircle,
    color: 'text-rose-800 dark:text-rose-400',
    bg: 'bg-rose-50 border-rose-200 dark:bg-rose-500/10 dark:border-rose-500/20',
  },
};

const ALL_STATUSES: OrderStatus[] = [
  'pendiente',
  'recibido',
  'pagado',
  'en_preparacion',
  'despachado',
  'completado',
  'cancelado',
];

// Al cambiar de comercio se descarta la vista y sus consultas pendientes.
export const StoreAdminPedidos: React.FC<StoreAdminPedidosProps> = ({ store }) => (
  <StoreOrdersPanel key={store.id} store={store} />
);

const StoreOrdersPanel: React.FC<StoreAdminPedidosProps> = ({ store }) => {
  const [orders, setOrders] = useState<Order[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [notification, setNotification] = useState<string | null>(null);
  const [expandedOrders, setExpandedOrders] = useState<Record<string, boolean>>({});
  type Receipt = Awaited<ReturnType<typeof fetchOrderDetails>>;
  const [details, setDetails] = useState<Record<string, Receipt | null>>({});

  const toggleOrderDetails = async (orderId: string) => {
    const open = !expandedOrders[orderId];
    setExpandedOrders(prev => ({ ...prev, [orderId]: open }));
    setDetails(prev => {
      const next = { ...prev };
      delete next[orderId];
      return next;
    });
    if (!open) return;
    try {
      const receipt = await fetchOrderDetails(store.id, orderId);
      setDetails(prev => ({ ...prev, [orderId]: receipt }));
    } catch {
      setDetails(prev => ({ ...prev, [orderId]: null }));
    }
  };

  const loadOrders = async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      setDetails({});
      setExpandedOrders({});
      const remoteOrders = await fetchStoreOrders(store.id, true);
      setOrders(remoteOrders);
    } catch (err: any) {
      console.error('[StoreAdminPedidos] Error al recuperar pedidos:', err);
      setLoadError(err?.message || 'Error al conectar con la base de datos de pedidos.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadOrders();
    setSelectedOrder(null);
    setNotification(null);
  }, [store.id]);

  const filteredOrders = orders.filter((o) => {
    if (statusFilter !== 'all' && o.status !== statusFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase().replace(/^#/, '');
      return (
        o.id.toLowerCase().includes(q) ||
        o.order_number?.toLowerCase().includes(q) ||
        (o.customer_name && o.customer_name.toLowerCase().includes(q)) ||
        (o.customer_phone && o.customer_phone.includes(q))
      );
    }
    return true;
  });

  const handleStatusChange = async (orderId: string, newStatus: OrderStatus) => {
    const result = await updateOrderStatus(store.id, orderId, newStatus);
    if (result.success && result.order) {
      const updatedList = orders.map((o) => (o.id === orderId ? result.order! : o));
      setOrders(updatedList);
      if (selectedOrder && selectedOrder.id === orderId) {
        setSelectedOrder(result.order);
      }
      setNotification(`Pedido #${result.order.order_number || orderId.slice(-4).toUpperCase()} actualizado a "${ORDER_STATUS_META[newStatus].label}".`);
      setTimeout(() => setNotification(null), 3000);
    } else if (result.error) {
      setNotification(`Error al actualizar estado: ${result.error}`);
      setTimeout(() => setNotification(null), 4000);
    }
  };

  return (
    <div className="space-y-6">
      {/* Encabezado */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#DEE7F2] dark:border-slate-800">
        <div>
          <h2 className="text-lg font-bold text-[#14213D] dark:text-white flex items-center gap-2">
            <ShoppingBag className="w-5 h-5 text-[#1769FF] dark:text-indigo-400" />
            <span>Gestión de Pedidos de la Tienda</span>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-[#EEF4FF] text-[#1769FF] border border-[#DEE7F2] dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700 font-normal">
              {orders.length} pedidos
            </span>
          </h2>
          <p className="text-xs text-[#52627A] dark:text-slate-400 mt-0.5">
            Control de órdenes y actualización de los 7 estados de despacho para{' '}
            <strong className="text-[#1769FF] dark:text-indigo-300">{store.name}</strong>
          </p>
        </div>

        <button
          type="button"
          onClick={loadOrders}
          disabled={isLoading}
          className="inline-flex items-center gap-1.5 self-start sm:self-center px-3 py-1.5 rounded-xl bg-white hover:bg-[#EEF4FF] dark:bg-slate-900 border border-[#DEE7F2] dark:border-slate-700 hover:border-[#1769FF]/40 text-[#52627A] hover:text-[#14213D] dark:text-slate-300 dark:hover:text-white text-xs font-semibold transition cursor-pointer disabled:opacity-50 shadow-2xs"
          title="Sincronizar pedidos con la base de datos"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-[#1769FF] dark:text-indigo-400' : ''}`} />
          <span>{isLoading ? 'Sincronizando...' : 'Actualizar'}</span>
        </button>
      </div>

      {notification && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 dark:bg-emerald-950/60 dark:border-emerald-500/40 dark:text-emerald-300 text-xs flex items-center gap-2 animate-fadeIn">
          <CheckCircle2 className="w-4 h-4 flex-shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span>{notification}</span>
        </div>
      )}

      {/* Filtros por Estado */}
      <div className="p-4 rounded-2xl bg-[#F8FAFC] dark:bg-slate-950/60 border border-[#DEE7F2] dark:border-slate-800 space-y-3 shadow-2xs">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-[#94A3B8] dark:text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Buscar por cliente, teléfono o #..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-[#DEE7F2] dark:border-slate-700 text-[#14213D] dark:text-white placeholder-[#94A3B8] text-xs focus:outline-none focus:border-[#1769FF] shadow-2xs"
            />
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer shadow-2xs ${
                statusFilter === 'all'
                  ? 'bg-[#1769FF] text-white border-[#1769FF]'
                  : 'bg-white text-[#52627A] border-[#DEE7F2] hover:text-[#14213D] hover:bg-[#EEF4FF] dark:bg-slate-900 dark:text-slate-400 dark:border-slate-800 dark:hover:text-slate-200'
              }`}
            >
              Todos ({orders.length})
            </button>

            {ALL_STATUSES.map((st) => {
              const meta = ORDER_STATUS_META[st];
              const count = orders.filter((o) => o.status === st).length;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold border transition cursor-pointer flex items-center gap-1 shadow-2xs ${
                    statusFilter === st
                      ? `${meta.bg} ${meta.color} font-bold ring-1 ring-black/5 dark:ring-white/10`
                      : 'bg-white text-[#52627A] border-[#DEE7F2] hover:text-[#14213D] hover:bg-[#EEF4FF] dark:bg-slate-900 dark:text-slate-400 dark:border-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <span>{meta.label}</span>
                  <span className="text-[10px] opacity-75">({count})</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Lista de Pedidos */}
      {isLoading ? (
        <div className="p-12 text-center rounded-2xl bg-[#F8FAFC] dark:bg-slate-950/30 border border-dashed border-[#DEE7F2] dark:border-slate-800 space-y-3">
          <div className="w-6 h-6 border-2 border-[#1769FF] dark:border-indigo-400 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs text-[#52627A] dark:text-slate-400">Cargando pedidos de la base de datos...</p>
        </div>
      ) : loadError ? (
        <div className="p-8 text-center rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 dark:bg-rose-950/20 dark:border-rose-800/40 dark:text-rose-300 space-y-3">
          <AlertCircle className="w-8 h-8 text-rose-600 dark:text-rose-400 mx-auto" />
          <p className="text-sm font-semibold">Error al cargar pedidos</p>
          <p className="text-xs text-rose-700/80 dark:text-rose-300/80">{loadError}</p>
          <button
            type="button"
            onClick={loadOrders}
            className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-[#DEE7F2] dark:border-slate-700 text-[#14213D] dark:text-white text-xs hover:border-[#1769FF] cursor-pointer shadow-2xs"
          >
            Reintentar
          </button>
        </div>
      ) : orders.length === 0 ? (
        <div className="p-12 text-center rounded-2xl bg-[#F8FAFC] dark:bg-slate-950/30 border border-dashed border-[#DEE7F2] dark:border-slate-800 space-y-2">
          <ShoppingBag className="w-10 h-10 text-[#94A3B8] dark:text-slate-400 mx-auto" />
          <p className="text-sm font-semibold text-[#14213D] dark:text-white">No hay pedidos registrados</p>
          <p className="text-xs text-[#52627A] dark:text-slate-400 max-w-sm mx-auto">
            Este comercio aún no cuenta con pedidos. Cuando los clientes completen sus pedidos desde la tienda pública, se sincronizarán aquí automáticamente.
          </p>
        </div>
      ) : filteredOrders.length === 0 ? (
        <div className="p-12 text-center rounded-2xl bg-[#F8FAFC] dark:bg-slate-950/30 border border-dashed border-[#DEE7F2] dark:border-slate-800 space-y-2">
          <ShoppingBag className="w-10 h-10 text-[#94A3B8] dark:text-slate-400 mx-auto" />
          <p className="text-sm font-semibold text-[#14213D] dark:text-white">No hay pedidos en este estado</p>
          <p className="text-xs text-[#52627A] dark:text-slate-400">
            Ajusta los filtros para visualizar pedidos anteriores o completados.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredOrders.map((ord) => {
            const meta = ORDER_STATUS_META[ord.status];
            const Icon = meta.icon;
            const dateStr = new Date(ord.created_at).toLocaleString('es-BO', {
              dateStyle: 'short',
              timeStyle: 'short',
            });
            const isExpanded = !!expandedOrders[ord.id];
            const receipt = details[ord.id];

            return (
              <div
                key={ord.id}
                className="p-4 rounded-2xl bg-white dark:bg-slate-950/70 border border-[#DEE7F2] dark:border-slate-800 hover:border-[#1769FF]/40 dark:hover:border-slate-700 transition flex flex-col gap-3 shadow-2xs"
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  {/* Datos del Pedido */}
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="font-mono text-xs font-black text-[#1769FF] dark:text-indigo-300">
                        #{ord.order_number || ord.id.slice(-4).toUpperCase()}
                      </span>
                      <span className="text-xs font-bold text-[#14213D] dark:text-white">
                        {ord.customer_name || 'Cliente Particular'}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[10px] font-bold border ${meta.bg} ${meta.color}`}
                      >
                        <Icon className="w-3 h-3" />
                        <span>{meta.label}</span>
                      </span>
                    </div>

                    <div className="flex items-center gap-4 text-xs text-[#52627A] dark:text-slate-400 flex-wrap">
                      <span>
                        Fecha: <strong className="text-[#14213D] dark:text-slate-300">{dateStr}</strong>
                      </span>
                      {ord.customer_phone && (
                        <span className="flex items-center gap-1">
                          <Phone className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                          <strong className="text-emerald-700 dark:text-emerald-300">{ord.customer_phone}</strong>
                        </span>
                      )}
                      {ord.customer_email && (
                        <span className="flex items-center gap-1">
                          <Mail className="w-3 h-3 text-cyan-600 dark:text-cyan-400" />
                          <span>{ord.customer_email}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Importe, Selector Rápido de Estado y Botón Detalle */}
                  <div className="flex items-center justify-between md:justify-end gap-4 flex-shrink-0 pt-2 md:pt-0 border-t md:border-t-0 border-[#DEE7F2] dark:border-slate-800">
                    <div className="text-left md:text-right">
                      <span className="text-xs text-[#52627A] dark:text-slate-400 block">Total</span>
                      <span className="text-base font-black text-emerald-600 dark:text-emerald-400">
                        Bs {ord.total}
                      </span>
                    </div>

                    {/* Selector del nuevo estado */}
                    <div className="flex items-center gap-2">
                      <select
                        value={ord.status}
                        onChange={(e) =>
                          handleStatusChange(ord.id, e.target.value as OrderStatus)
                        }
                        className="px-3 py-1.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-900 border border-[#DEE7F2] dark:border-slate-700 text-[#14213D] dark:text-white text-xs font-semibold focus:outline-none focus:border-[#1769FF] cursor-pointer shadow-2xs"
                      >
                        {ALL_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {ORDER_STATUS_META[st].label}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        onClick={() => toggleOrderDetails(ord.id)}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-[#EEF4FF] dark:bg-slate-900 border border-[#DEE7F2] dark:border-slate-700 text-xs font-semibold text-[#52627A] hover:text-[#14213D] dark:text-slate-300 dark:hover:text-white transition cursor-pointer shadow-2xs"
                        title={isExpanded ? 'Ocultar detalle de productos' : 'Ver detalle de productos'}
                      >
                        <Package className="w-3.5 h-3.5 text-[#1769FF] dark:text-indigo-400" />
                        <span>{isExpanded ? 'Ocultar detalle' : 'Ver detalle'}</span>
                        {isExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5 text-[#52627A] dark:text-slate-400" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-[#52627A] dark:text-slate-400" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>

                {isExpanded && (
                  <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
                    {receipt === undefined ? (
                      <p role="status" className="text-xs text-slate-500">Cargando el pedido…</p>
                    ) : receipt === null ? (
                      <p role="alert" className="text-xs text-red-700 dark:text-red-300">
                        No se pudo verificar el detalle completo. Cierra y abre el detalle para reintentar.
                      </p>
                    ) : (
                      <OrderDetails order={ord} checkout={receipt.checkout} items={receipt.items} />
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
