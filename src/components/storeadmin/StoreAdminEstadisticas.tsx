import React, { useEffect, useState } from 'react';
import { RefreshCw, TrendingUp } from 'lucide-react';
import type { Store, StoreStatistics } from '../../types';
import { getStoreStatistics } from '../../lib/storeAdminService';
import { formatSales } from '../../lib/storeSales';

const format = new Intl.NumberFormat('es-BO');
const card = 'rounded-2xl border border-[#DEE7F2] bg-white p-4 dark:border-slate-800 dark:bg-slate-950/70';

function Metric({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className={card + ' min-w-0'}>
      <p className="text-xs text-slate-600 dark:text-slate-400">{label}</p>
      <p className="my-1 break-words text-xl font-bold tabular-nums">{value}</p>
      {hint && <p className="text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
    </div>
  );
}

export function StatisticsReport({ stats }: { stats: StoreStatistics }) {
  const visits = stats.last30DaysVisits;
  const sales = formatSales(stats);
  return (
    <>
      <section className="space-y-3">
        <h3 className="font-semibold">Visitas a la tienda</h3>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Metric label="Hoy" value={format.format(stats.todayVisits)} />
          <Metric label="Últimos 7 días" value={format.format(stats.last7DaysVisits)} />
          <Metric label="Últimos 30 días" value={format.format(visits)} />
          <Metric label="Conversión · 30 días"
            value={stats.conversionRate === null ? '—' : format.format(stats.conversionRate) + '%'}
            hint={visits ? stats.convertedVisits + ' de ' + visits + ' visitas con pedido o cita' : 'Sin visitas registradas'} />
        </div>
        <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
          Una visita agrupa 30 minutos de actividad del mismo navegador. Cuenta como conversión si se registra
          al menos un pedido o una solicitud de cita, aunque se cancele después. Los periodos incluyen hoy
          según la hora de Bolivia. Solo se muestran visitas desde el inicio de la medición.
        </p>
      </section>
      <section className={card + ' space-y-3'}>
        <h3 className="font-semibold">Productos y servicios más consultados · 30 días</h3>
        {stats.mostViewedProducts.length === 0 && <p className="text-sm">Aún no hay consultas registradas en este periodo.</p>}
        {stats.mostViewedProducts.map(item => (
          <div key={item.id} className="space-y-1.5">
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="min-w-0 break-words">{item.name}</span>
              <strong className="shrink-0 tabular-nums">{format.format(item.views)} {item.views === 1 ? 'visita' : 'visitas'}</strong>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div className="h-full rounded-full bg-blue-600 dark:bg-cyan-400"
                style={{ width: (visits ? 100 * item.views / visits : 0) + '%' }} />
            </div>
          </div>
        ))}
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Cada ficha o formulario de reserva cuenta una vez por visita. La barra indica la proporción de visitas que lo abrieron.
        </p>
      </section>
      <section className="space-y-3">
        <h3 className="font-semibold">Historial del comercio</h3>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Metric label="Pedidos registrados" value={format.format(stats.totalOrders)} />
          <Metric label="Pedidos completados" value={format.format(stats.completedOrders)} />
          <Metric label="Importe de pedidos completados" value={sales.total}
            hint={'Ticket promedio por pedido completado · ' + sales.average} />
          <Metric label="Solicitudes de cita" value={format.format(stats.appointments)} />
        </div>
      </section>
    </>
  );
}

export function StoreAdminEstadisticas({ store }: { store: Store }) {
  return <StoreReport key={store.id} store={store} />;
}

const StoreReport: React.FC<{ store: Store }> = ({ store }) => {
  const [stats, setStats] = useState<StoreStatistics | null>(null);
  const [failed, setFailed] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    setStats(null);
    setFailed(false);
    getStoreStatistics(store.id)
      .then(data => { if (active) setStats(data); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [store.id, refresh]);
  return (
    <div className="space-y-6 text-[#14213D] dark:text-white">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold">
            <TrendingUp className="h-5 w-5 text-blue-600 dark:text-cyan-400" />Estadísticas
          </h2>
          <span className="text-sm text-slate-600 dark:text-slate-400">{store.name}</span>
        </div>
        <button type="button" disabled={!stats && !failed} onClick={() => setRefresh(n => n + 1)}
          className="flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold disabled:opacity-50">
          <RefreshCw className="h-4 w-4" />{failed ? 'Reintentar' : 'Actualizar'}
        </button>
      </header>
      {failed ? <p role="alert">No se pudieron consultar las estadísticas. Verifica la conexión e inténtalo de nuevo.</p>
        : stats ? <StatisticsReport stats={stats} /> : <p role="status">Consultando estadísticas…</p>}
    </div>
  );
};
