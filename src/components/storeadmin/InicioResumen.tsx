import React, { useEffect, useState, type ReactNode } from 'react';
import { ArrowRight, CalendarDays, ChartNoAxesCombined, CircleDot, Package, ShoppingBag, Store as StoreIcon } from 'lucide-react';
import type { Store, StoreAdminTab } from '../../types';
import { useStoreOrders } from './useStoreOrders';
import { orderGroupIncludes } from '../../lib/adminMobileLists';
import { bookingDateLabel } from '../../lib/bookingTime';
import { fetchAdminAgendaSummary, type AdminAgendaSummary } from '../../lib/adminAgendaSummary';

export function adminCatalogLabel(type: Store['store_type']) {
  if (type === 'restaurante') return 'Menú';
  if (type === 'salud') return 'Consultas y productos';
  if (type === 'servicios') return 'Servicios';
  if (type === 'billar') return 'Productos y consumos';
  return 'Productos';
}

type Props = { store: Store; onNavigateTab: (tab: StoreAdminTab) => void; showBillar?: boolean;healthAgendaAccess?:boolean };

const panel = 'min-w-0 rounded-2xl border border-[#DEE7F2] bg-white p-3.5 dark:border-[#263653] dark:bg-[#101B32] sm:p-4';
const meta = 'text-sm text-[#475569] dark:text-[#B8C6DA]';
const action = 'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-[#DEE7F2] bg-white px-3 text-xs font-semibold text-[#173259] hover:bg-[#EEF4FF] dark:border-[#263653] dark:bg-[#17243D] dark:text-[#DFEAFC] dark:hover:bg-[#203456]';
const mainAction = 'inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#1769FF] px-3 text-xs font-bold text-white hover:bg-blue-700';

function Metric({ label, children }: { label: string; children: ReactNode }) {
  return <div className="flex min-h-10 flex-wrap items-center justify-between gap-2 border-t border-[#DEE7F2] py-2 dark:border-[#263653]">
    <dt className={meta}>{label}</dt><dd className="m-0 text-sm font-bold">{children}</dd>
  </div>;
}

function Queue({ label, button, open, kind, children }: { label: string; button: string; open: () => void; kind: 'orders' | 'agenda'; children: ReactNode }) {
  const Icon = kind === 'agenda' ? CalendarDays : ShoppingBag;
  return (
    <section className={panel} aria-label={label}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="flex min-w-0 items-center gap-2 text-base font-bold"><Icon aria-hidden="true" className="size-4 shrink-0 text-[#1769FF] dark:text-blue-300" />{label}</h3>
        <button type="button" className={mainAction} onClick={open}>{button}<ArrowRight aria-hidden="true" className="hidden size-3.5 sm:inline" /></button>
      </div>
      {children}
    </section>
  );
}

function AgendaQueue({ tenantId, open }: { tenantId: string; open: () => void }) {
  const [data, setData] = useState<AdminAgendaSummary | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    fetchAdminAgendaSummary(tenantId, request.signal)
      .then(summary => { if (!request.signal.aborted) setData(summary); })
      .catch(() => { if (!request.signal.aborted) setError(true); });
    return () => request.abort();
  }, [tenantId, attempt]);
  return <Queue label="Agenda" button="Abrir agenda" open={open} kind="agenda">
    {error ? <div className={meta}><p role="alert">No se pudo consultar la agenda.</p><button type="button" className="min-h-11 underline" onClick={() => { setError(false); setAttempt(n => n + 1); }}>Reintentar agenda</button></div>
      : !data ? <p role="status" className={meta}>Consultando la agenda…</p>
      : <dl>
        <Metric label="Solicitudes por revisar">{data.pending}</Metric>
        <Metric label="Próxima cita confirmada">{data.next ? bookingDateLabel(data.next.date) + ' · ' + data.next.time : 'Sin citas próximas'}</Metric>
      </dl>}
  </Queue>;
}

export const InicioResumen: React.FC<Props> = ({ store, onNavigateTab, showBillar,healthAgendaAccess=false }) => {
  const { orders, isLoading, loadError, retry } = useStoreOrders(store.id);
  const hasAgenda = store.store_type === 'servicios' || store.store_type === 'salud';
  const showOrders = !hasAgenda || orders.length > 0 || !!loadError;
  const awaiting = orders.filter(order => orderGroupIncludes('attention', order.status)).length;
  const inProgress = orders.filter(order => orderGroupIncludes('progress', order.status)).length;
  const catalog = adminCatalogLabel(store.store_type);

  return <div className="space-y-4">
    <section aria-labelledby="admin-today-title">
      <h2 id="admin-today-title" className="text-2xl font-extrabold tracking-tight sm:text-3xl">¿Qué tenés que atender hoy?</h2>
      <p className={meta}>Revisá tus pendientes sin recorrer todo el panel.</p>
    </section>
    {store.store_type==='salud'&&!healthAgendaAccess&&<section className={panel}><h3 className="font-bold">Salud · preparación privada</h3><p className={meta}>Configurá el catálogo y profesionales. No ingreses pacientes ni datos clínicos: la agenda real y los expedientes aún no están habilitados.</p></section>}
    {showBillar && store.store_type==='billar' && <section className={panel} aria-label="Gestión del billar">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h3 className="flex items-center gap-2 font-bold"><CircleDot className="size-4 text-emerald-500" aria-hidden="true"/>Sala y reservas</h3><p className={meta}>Mesas, partidas, consumos, cuentas y reportes.</p></div>
        <button className={mainAction} onClick={()=>onNavigateTab('billar')}>Abrir sala</button>
      </div>
    </section>}
    <div className={showOrders && hasAgenda ? 'grid gap-3 md:grid-cols-2' : 'grid gap-3'}>
      {hasAgenda && (store.store_type!=='salud'||healthAgendaAccess) && <AgendaQueue tenantId={store.id} open={() => onNavigateTab('catalogo_config_especifica')} />}
      {store.store_type==='salud' && <section className={panel}><h3 className="font-bold">Profesionales y horarios</h3><p className={meta}>Prepará la agenda antes de habilitar solicitudes reales.</p><button className={mainAction} onClick={()=>onNavigateTab('catalogo_config_especifica')}>Configurar agenda</button></section>}
      {showOrders && <Queue label="Pedidos" button="Ver pedidos" open={() => onNavigateTab('pedidos')} kind="orders">
        {loadError ? <div className={meta}><p role="alert">No se pudieron consultar los pedidos.</p><button type="button" className="min-h-11 underline" onClick={retry}>Reintentar pedidos</button></div>
          : isLoading ? <p role="status" className={meta}>Consultando los pedidos…</p>
          : <dl><Metric label="Por atender">{awaiting}</Metric><Metric label="En proceso">{inProgress}</Metric></dl>}
      </Queue>}
    </div>
    <section aria-label="Accesos rápidos">
      <h3 className="mb-2 text-sm font-bold">Accesos rápidos</h3>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={action} onClick={() => onNavigateTab('catalogo_productos')}><Package aria-hidden="true" className="size-4" />Editar {catalog.toLowerCase()}</button>
        <button type="button" className={action} onClick={() => onNavigateTab('tienda_perfil')}><StoreIcon aria-hidden="true" className="size-4" />Editar mi tienda</button>
        <button type="button" className={action} onClick={() => onNavigateTab('estadisticas')}><ChartNoAxesCombined aria-hidden="true" className="size-4" />Ver estadísticas</button>
      </div>
    </section>
  </div>;
};
