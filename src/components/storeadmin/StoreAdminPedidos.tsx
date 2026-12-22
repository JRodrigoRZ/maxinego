import { ORDER_GROUPS, orderGroupIncludes, PAGE_SIZE, type OrderGroup } from '../../lib/adminMobileLists';
import { orderReference } from '../../lib/orderReference';
import React, { useState } from 'react';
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
  Search,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Package,
} from 'lucide-react';
import { useStoreOrders } from './useStoreOrders';
import { OrderDetails } from './OrderDetails';
import { Store, Order, OrderStatus } from '../../types';
import {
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
  const { orders, isLoading, loadError, retry, replaceOrder } = useStoreOrders(store.id);
  const verified = !isLoading && !loadError;
  const [statusFilter, setStatusFilter] = useState<OrderStatus | 'all'>('all');
  const [groupFilter, setGroupFilter] = useState<OrderGroup>('all');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const groupStatuses = ALL_STATUSES.filter(st => orderGroupIncludes(groupFilter, st));
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [failed, setFailed] = useState(false);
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

  const loadOrders = () => {
    setDetails({});
    setExpandedOrders({});
    setNotification(null);
    setVisibleCount(PAGE_SIZE);
    retry();
  };

  const filteredOrders = orders.filter((o) => {
    if (!orderGroupIncludes(groupFilter, o.status)) return false;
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

  // El ref bloquea también dos eventos recibidos antes del siguiente render.
  const active = React.useRef(new Map<string, symbol>());
  const [pending, setPending] = useState(new Set<string>());
  const needsRefresh = React.useRef(false);
  React.useEffect(() => () => { active.current.clear(); }, []);

  const handleStatusChange = async (order: Order, newStatus: OrderStatus) => {
    if (active.current.has(order.id) || order.status === newStatus || needsRefresh.current) return;
    const token = Symbol();
    active.current.set(order.id, token);
    setPending(new Set(active.current.keys()));
    setNotification(null);
    setFailed(false);
    const result = await updateOrderStatus(store.id, order.id, newStatus, order);
    if (active.current.get(order.id) !== token) return;
    active.current.delete(order.id);
    setPending(new Set(active.current.keys()));
    if (result.success && result.order) {
      replaceOrder(result.order, order);
      if (!needsRefresh.current) {
        setNotification('Pedido ' + orderReference(result.order.id, result.order.order_number) +
          ' actualizado a «' + ORDER_STATUS_META[newStatus].label + '».');
      }
    } else {
      needsRefresh.current = true;
      setFailed(true);
      setNotification(result.error || 'No se pudo verificar el estado del pedido.');
    }
    // Tras un conflicto, leer una vez cuando terminen las otras escrituras en curso.
    if (needsRefresh.current && !active.current.size) {
      needsRefresh.current = false;
      setDetails({});
      setExpandedOrders({});
      retry();
    }
  };

  return (
    <div className="space-y-4 sm:space-y-6 min-w-0">
      {/* Encabezado */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#DEE7F2] dark:border-slate-800">
        <div>
          <h2 className="text-lg font-bold text-[#14213D] dark:text-white flex flex-wrap items-center gap-2">
            <ShoppingBag className="w-5 h-5 text-[#1769FF] dark:text-indigo-400" />
            <span>Pedidos de la tienda</span>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-[#EEF4FF] text-[#1769FF] border border-[#DEE7F2] dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700 font-normal">
              {verified ? `${orders.length} pedidos` : isLoading ? 'Verificando…' : 'Sin verificar'}
            </span>
          </h2>
          <p className="text-xs text-[#52627A] dark:text-slate-400 mt-0.5">
            Gestiona y consulta los pedidos de{' '}
            <strong className="text-[#1769FF] dark:text-indigo-300">{store.name}</strong>
          </p>
        </div>

        <button
          type="button"
          onClick={loadOrders}
          disabled={isLoading || pending.size > 0}
          className="min-h-11 inline-flex items-center gap-1.5 self-start sm:self-center px-3 py-1.5 rounded-xl bg-white hover:bg-[#EEF4FF] dark:bg-slate-900 border border-[#DEE7F2] dark:border-slate-700 hover:border-[#1769FF]/40 text-[#52627A] hover:text-[#14213D] dark:text-slate-300 dark:hover:text-white text-xs font-semibold transition cursor-pointer disabled:opacity-50 shadow-2xs"
          title="Sincronizar pedidos con la base de datos"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-[#1769FF] dark:text-indigo-400' : ''}`} />
          <span>{isLoading ? 'Sincronizando...' : 'Actualizar'}</span>
        </button>
      </div>

      {notification && (
        <div role={failed ? 'alert' : 'status'} className={'p-3.5 rounded-xl text-xs flex items-center gap-2 ' +
          (failed ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-800')}>
          {failed ? <AlertCircle className="size-4 shrink-0" /> : <CheckCircle2 className="size-4 shrink-0" />}
          <span>{notification}</span>
        </div>
      )}

      {/* Los grupos facilitan el acceso; cada uno conserva los estados exactos. */}
      <div className="p-3 sm:p-4 rounded-2xl bg-[#F8FAFC] dark:bg-slate-950/60 border border-[#DEE7F2] dark:border-slate-800 space-y-2.5">
        <div role="group" aria-label="Grupos de pedidos" className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
          {ORDER_GROUPS.map(g => (
            <button key={g.id} type="button" aria-pressed={groupFilter === g.id}
              onClick={() => { setGroupFilter(g.id); setStatusFilter('all'); setVisibleCount(PAGE_SIZE); }}
              className={`min-h-11 min-w-0 rounded-lg px-2 py-1 text-xs font-semibold border transition ${groupFilter === g.id ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white text-slate-700 border-slate-200 dark:bg-slate-900 dark:text-slate-200 dark:border-slate-700'}`}>
              {g.label}{verified && ` (${orders.filter(o => orderGroupIncludes(g.id, o.status)).length})`}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,220px)] gap-2">
          <div className="relative min-w-0">
            <Search className="size-4 text-[#94A3B8] absolute left-3 top-3.5" aria-hidden />
            <input type="search" aria-label="Buscar pedido por cliente, teléfono o número"
              placeholder="Cliente, teléfono o # de pedido" value={searchQuery}
              onChange={e => { setSearchQuery(e.target.value); setVisibleCount(PAGE_SIZE); }}
              className="min-h-11 w-full pl-9 pr-3 rounded-xl bg-white dark:bg-slate-900 border border-[#DEE7F2] dark:border-slate-700 text-[#14213D] dark:text-white text-sm focus:outline-none focus:border-[#1769FF]" />
          </div>
          <select aria-label="Filtrar por estado exacto" value={statusFilter}
            onChange={e => { setStatusFilter(e.target.value as OrderStatus | 'all'); setVisibleCount(PAGE_SIZE); }}
            className="min-w-0 min-h-11 w-full px-3 rounded-xl bg-white dark:bg-slate-900 border border-[#DEE7F2] dark:border-slate-700 text-[#14213D] dark:text-white text-sm">
            <option value="all">Todos los estados</option>
            {groupStatuses.map(st => <option key={st} value={st}>{ORDER_STATUS_META[st].label}{verified && ` (${orders.filter(o => o.status === st).length})`}</option>)}
          </select>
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
          <p className="text-sm font-semibold text-[#14213D] dark:text-white">No hay pedidos con estos filtros</p>
          <p className="text-xs text-[#52627A] dark:text-slate-400">
            Cambia el grupo, el estado o la búsqueda.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          <p role="status" className="text-xs text-slate-600 dark:text-slate-300">Mostrando {Math.min(visibleCount, filteredOrders.length)} de {filteredOrders.length} pedidos</p>
          {filteredOrders.slice(0, visibleCount).map((ord) => {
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
                className="min-w-0 p-3 sm:p-4 rounded-2xl bg-white dark:bg-slate-950/70 border border-[#DEE7F2] dark:border-slate-800 hover:border-[#1769FF]/40 dark:hover:border-slate-700 transition flex flex-col gap-3 shadow-2xs"
              >
                <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
                  {/* Datos del Pedido */}
                  <div className="space-y-1.5 min-w-0 [overflow-wrap:anywhere]">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="font-mono text-xs font-black text-[#1769FF] dark:text-indigo-300">
                        {orderReference(ord.id, ord.order_number)}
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

                    <div className="flex items-center gap-x-3 gap-y-1 text-xs text-[#52627A] dark:text-slate-400 flex-wrap">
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
                        <span className="flex items-center min-w-0 gap-1">
                          <Mail className="w-3 h-3 text-cyan-600 dark:text-cyan-400" />
                          <span className="min-w-0 [overflow-wrap:anywhere]">{ord.customer_email}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Importe, Selector Rápido de Estado y Botón Detalle */}
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between xl:justify-end gap-2 xl:gap-3 min-w-0 pt-2 xl:pt-0 border-t xl:border-t-0 border-[#DEE7F2] dark:border-slate-800">
                    <div className="flex items-baseline justify-between gap-2 sm:flex-col sm:items-start xl:items-end">
                      <span className="text-xs text-[#52627A] dark:text-slate-400 block">Total</span>
                      <span className="text-base font-black text-emerald-600 dark:text-emerald-400">
                        Bs {ord.total}
                      </span>
                    </div>

                    {/* Selector del nuevo estado */}
                    <div className="grid grid-cols-2 gap-2 min-w-0">
                      <select
                        value={ord.status}
                      aria-label={'Estado de ' + orderReference(ord.id, ord.order_number)}
                      aria-busy={pending.has(ord.id)}
                      disabled={pending.has(ord.id) || needsRefresh.current}
                        onChange={(e) =>
                          handleStatusChange(ord, e.target.value as OrderStatus)
                        }
                        className="min-w-0 min-h-11 w-full px-2 py-1.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-900 border border-[#DEE7F2] dark:border-slate-700 text-[#14213D] dark:text-white text-xs font-semibold focus:outline-none focus:border-[#1769FF] cursor-pointer shadow-2xs"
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
                        className="min-w-0 min-h-11 flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-xl bg-white hover:bg-[#EEF4FF] dark:bg-slate-900 border border-[#DEE7F2] dark:border-slate-700 text-xs font-semibold text-[#52627A] hover:text-[#14213D] dark:text-slate-300 dark:hover:text-white transition cursor-pointer shadow-2xs"
                        title={isExpanded ? 'Ocultar detalle de productos' : 'Ver detalle de productos'}
                      >
                        <Package className="w-3.5 h-3.5 text-[#1769FF] dark:text-indigo-400" />
                        <span>{isExpanded ? 'Ocultar' : 'Ver detalle'}</span>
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
          {visibleCount < filteredOrders.length && (
            <button type="button" onClick={() => setVisibleCount(n => n + PAGE_SIZE)}
              className="min-h-11 w-full rounded-xl border border-blue-200 text-blue-700 dark:border-slate-700 dark:text-blue-300 text-sm font-semibold">
              Mostrar más ({filteredOrders.length - visibleCount} restantes)
            </button>
          )}
        </div>
      )}
    </div>
  );
};
