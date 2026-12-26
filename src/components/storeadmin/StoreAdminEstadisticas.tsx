import React, { useEffect, useState } from 'react';
import { CalendarDays, RefreshCw, ShoppingBag, TrendingUp } from 'lucide-react';
import type { Store, StoreStatistics, StoreType } from '../../types';
import { getStoreStatistics } from '../../lib/storeAdminService';
import { getStorePlan, PLAN_NAMES } from '../../lib/storePlan';
import { formatSales } from '../../lib/storeSales';
import { getAppointmentBreakdown, getOrderBreakdown, type AppointmentBreakdown, type OrderBreakdown } from '../../lib/storeStatisticsActivity';

const format = new Intl.NumberFormat('es-BO');
const card = 'rounded-2xl border border-[#DEE7F2] bg-white p-3 sm:p-4 dark:border-slate-800 dark:bg-slate-950/70';
const grid = 'grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4';
type Breakdown<T> = T | 'loading' | 'error';

function Metric({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className={card + ' min-w-0 [overflow-wrap:anywhere]'}>
      <p className="text-xs text-slate-600 dark:text-slate-400">{label}</p>
      <p className="my-1 break-words text-lg sm:text-xl font-bold tabular-nums">{value}</p>
      {hint && <p className="text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
    </div>
  );
}

function BreakdownNotice({ state }: { state: 'loading' | 'error' }) {
  return state === 'loading'
    ? <p role="status" className="text-xs text-slate-500">Verificando estados…</p>
    : <p role="alert" className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-100">
      No se pudo verificar el desglose de estados. Actualizá el informe para volver a consultarlo.
    </p>;
}

function OrdersHistory({ stats, breakdown, storeType }: {stats: StoreStatistics; breakdown?: Breakdown<OrderBreakdown>; storeType: StoreType}) {
  const sales = formatSales(stats);
  return <section aria-label="Historial de pedidos" className="space-y-2.5">
    <header>
      <h3 className="flex items-center gap-2 font-semibold"><ShoppingBag className="size-4 text-blue-600 dark:text-blue-400" aria-hidden />{storeType === 'restaurante' ? 'Pedidos del restaurante' : 'Historial de pedidos'}</h3>
      <p className="text-xs text-slate-500 dark:text-slate-400">Desde el primer pedido registrado. Solo los completados suman al importe.</p>
    </header>
    <div className={grid}>
      <Metric label="Pedidos registrados" value={format.format(stats.totalOrders)} />
      <Metric label="Pedidos completados" value={format.format(stats.completedOrders)} />
      <Metric label="Importe de pedidos completados" value={sales.total} />
      <Metric label="Ticket promedio" value={sales.average} hint="Por pedido completado" />
    </div>
    {typeof breakdown === 'string' ? <BreakdownNotice state={breakdown} /> : breakdown && (
      <div className="grid grid-cols-3 gap-2">
        <Metric label="Por atender" value={format.format(breakdown.attention)} />
        <Metric label="En proceso" value={format.format(breakdown.progress)} />
        <Metric label="Cancelados" value={format.format(breakdown.cancelled)} />
      </div>
    )}
  </section>;
}

function AppointmentsHistory({ total, breakdown }: {total: number; breakdown?: Breakdown<AppointmentBreakdown>}) {
  return <section aria-label="Historial de citas" className="space-y-2.5">
    <header>
      <h3 className="flex items-center gap-2 font-semibold"><CalendarDays className="size-4 text-teal-600 dark:text-teal-300" aria-hidden />Historial de citas</h3>
      <p className="text-xs text-slate-500 dark:text-slate-400">Solicitudes históricas por estado. Confirmar una cita no registra un cobro ni acredita que fue atendida.</p>
    </header>
    <div className={grid}>
      <Metric label="Solicitudes de cita" value={format.format(total)} />
      {typeof breakdown === 'object' && <>
        <Metric label="Pendientes" value={format.format(breakdown.pending)} />
        <Metric label="Confirmadas" value={format.format(breakdown.confirmed)} />
        <Metric label="Rechazadas" value={format.format(breakdown.rejected)} />
      </>}
    </div>
    {typeof breakdown === 'string' && <BreakdownNotice state={breakdown} />}
  </section>;
}

const consultedLabels: Record<StoreType,string> = {
  general: 'Productos más consultados',
  moda: 'Prendas y productos más consultados',
  restaurante: 'Platillos y productos más consultados',
  servicios: 'Servicios y productos más consultados',
  billar: 'Productos más consultados',
  salud: 'Consultas y productos más consultados',
};

export function StatisticsReport({ stats, storeType = 'general', orderBreakdown, appointmentBreakdown }: {
  stats: StoreStatistics; storeType?: StoreType; orderBreakdown?: Breakdown<OrderBreakdown>; appointmentBreakdown?: Breakdown<AppointmentBreakdown>;
}) {
  const visits = stats.last30DaysVisits;
  const hasAgenda = storeType === 'servicios';
  return (
    <>
      {hasAgenda && <AppointmentsHistory total={stats.appointments} breakdown={appointmentBreakdown} />}
      <OrdersHistory stats={stats} breakdown={orderBreakdown} storeType={storeType} />
      {!hasAgenda && stats.appointments > 0 && <AppointmentsHistory total={stats.appointments} breakdown={appointmentBreakdown} />}
      <section className="space-y-2.5">
        <h3 className="font-semibold">Visitas a la tienda</h3>
        <div className={grid}>
          <Metric label="Hoy" value={format.format(stats.todayVisits)} />
          <Metric label="Últimos 7 días" value={format.format(stats.last7DaysVisits)} />
          <Metric label="Últimos 30 días" value={format.format(visits)} />
          <Metric label="Conversión de visitas · 30 días"
            value={stats.conversionRate === null ? '—' : format.format(stats.conversionRate) + '%'}
            hint={visits ? stats.convertedVisits + ' de ' + visits + ' visitas con pedido o cita' : 'Sin visitas registradas'} />
        </div>
        <details className={card + ' text-xs text-slate-600 dark:text-slate-400'}>
          <summary className="cursor-pointer font-semibold py-2">Cómo se cuentan las visitas y conversiones</summary>
          <p className="leading-relaxed">Una visita agrupa 30 minutos de actividad del mismo navegador. Cuenta como conversión si se registra
          al menos un pedido o una solicitud de cita, aunque se cancele después. Los periodos incluyen hoy
          según la hora de Bolivia. Solo se muestran visitas desde el inicio de la medición.</p>
        </details>
      </section>
      <section className={card + ' space-y-3'}>
        <h3 className="font-semibold">{consultedLabels[storeType]} · 30 días</h3>
        {stats.mostViewedProducts.length === 0 && <p className="text-sm">Aún no hay consultas registradas en este periodo.</p>}
        {stats.mostViewedProducts.map(item => (
          <div key={item.id} className="space-y-1.5">
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="min-w-0 [overflow-wrap:anywhere]">{item.name}</span>
              <strong className="shrink-0 tabular-nums">{format.format(item.views)} {item.views === 1 ? 'visita' : 'visitas'}</strong>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div className="h-full rounded-full bg-blue-600 dark:bg-cyan-400"
                style={{ width: (visits ? 100 * item.views / visits : 0) + '%' }} />
            </div>
          </div>
        ))}
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Cada ficha o formulario de reserva cuenta una vez por visita. La barra indica la proporción de visitas que lo abrieron, no las ventas realizadas.
        </p>
      </section>
    </>
  );
}

export function StoreAdminEstadisticas({ store }: { store: Store }) {
  return <StoreReport key={store.id + ':' + store.store_type} store={store} />;
}

const StoreReport: React.FC<{ store: Store }> = ({ store }) => {
  const [stats, setStats] = useState<StoreStatistics | null>(null);
  const [orderBreakdown, setOrders] = useState<Breakdown<OrderBreakdown>>('loading');
  const [appointmentBreakdown, setAppointments] = useState<Breakdown<AppointmentBreakdown>>('loading');
  const [failed, setFailed] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [reading, setReading] = useState(true);
  useEffect(() => {
    const request = new AbortController();
    const signal = request.signal;
    setStats(null);
    setFailed(false);
    setOrders('loading');
    setAppointments('loading');
    setReading(true);
    // El RPC autoriza primero al miembro del comercio. Los desgloses se leen
    // luego en paralelo, sin reutilizar datos de otra sesión o de caché.
    (async () => {
      try {
        const data = await getStoreStatistics(store.id, signal);
        if (signal.aborted) return;
        setStats(data);
        await Promise.all([
          getOrderBreakdown(store.id, data, signal)
            .then(value => { if (!signal.aborted) setOrders(value); })
            .catch(() => { if (!signal.aborted) setOrders('error'); }),
          (store.store_type === 'servicios' || store.store_type === 'salud') || data.appointments > 0
            ? getAppointmentBreakdown(store.id, data, signal)
              .then(value => { if (!signal.aborted) setAppointments(value); })
              .catch(() => { if (!signal.aborted) setAppointments('error'); })
            : Promise.resolve(),
        ]);
      } catch {
        if (!signal.aborted) setFailed(true);
      } finally {
        if (!signal.aborted) setReading(false);
      }
    })();
    return () => request.abort();
  }, [store.id, store.store_type, refresh]);
  return (
    <div className="space-y-5 sm:space-y-6 min-w-0 text-[#14213D] dark:text-white">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-lg font-bold">
            <TrendingUp className="h-5 w-5 text-blue-600 dark:text-cyan-400" />Estadísticas
          </h2>
          <p className="break-words text-sm text-slate-600 dark:text-slate-400">{store.name}</p>
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-300">Plan {PLAN_NAMES[getStorePlan(store)]} · Datos del comercio</p>
        </div>
        <button type="button" disabled={reading} onClick={() => setRefresh(n => n + 1)}
          className="flex min-h-11 items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold disabled:opacity-50">
          <RefreshCw className="h-4 w-4" />{failed ? 'Reintentar' : 'Actualizar'}
        </button>
      </header>
      {failed ? <p role="alert">No se pudieron consultar las estadísticas. Verifica la conexión e inténtalo de nuevo.</p>
        : stats ? <StatisticsReport stats={stats} storeType={store.store_type} orderBreakdown={orderBreakdown} appointmentBreakdown={appointmentBreakdown} /> : <p role="status">Consultando estadísticas…</p>}
    </div>
  );
};
