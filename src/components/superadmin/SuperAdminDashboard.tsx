import React from 'react';
import { Activity, ArrowUpRight, CreditCard, RefreshCw, Store as StoreIcon, Users } from 'lucide-react';
import { ActivityValue, useActivitySummary } from './ActivitySummary';
import { useUserDirectory } from './useUserDirectory';
import { usePaymentLedger } from '../SubscriptionLedger';
import { useBookingClock } from '../../lib/useBookingClock';
import { subscriptionWorkspace, UPCOMING_DAYS } from '../../lib/subscriptionWorkspace';
import { OFFER_PRICES } from '../../lib/commercialInquiry';
import type { SuperAdminSection } from '../../types';

export type PaymentQueue = 'pending' | 'proximo' | 'vencido';
type Navigate = (section: SuperAdminSection, queue?: PaymentQueue) => void;
type ActivitySource = ReturnType<typeof useActivitySummary>;
type DirectorySource = ReturnType<typeof useUserDirectory>;
type LedgerSource = ReturnType<typeof usePaymentLedger>;

export const SuperAdminDashboard: React.FC<{onNavigateSection: Navigate}> = ({onNavigateSection}) => {
  const activity = useActivitySummary();
  const directory = useUserDirectory();
  const ledger = usePaymentLedger();
  const { today } = useBookingClock();
  return <DashboardOverview activity={activity} directory={directory} ledger={ledger} today={today} onNavigateSection={onNavigateSection}/>;
};

const panel = 'min-w-0 rounded-2xl border border-slate-200 bg-white p-3 sm:p-4 dark:border-slate-800 dark:bg-slate-900';
const heading = 'text-sm font-bold text-slate-900 dark:text-white';
const muted = 'text-xs text-slate-600 dark:text-slate-400';
const link = 'inline-flex min-h-11 items-center gap-1 text-xs font-semibold text-blue-700 hover:underline dark:text-blue-300';
const metric = 'block break-words text-xl font-extrabold tabular-nums text-slate-900 dark:text-white';

function SectionLink({label,onClick}:{label:string;onClick:()=>void}) {
  return <button type="button" onClick={onClick} className={link}>{label}<ArrowUpRight className="size-4 shrink-0" aria-hidden/></button>;
}

export function DashboardOverview({activity,directory,ledger,today,onNavigateSection}:{
  activity:ActivitySource;directory:DirectorySource;ledger:LedgerSource;today:string;onNavigateSection:Navigate
}) {
  const { stores, metrics, isLoading, warning, retry } = activity;
  const counts = directory.data?.summary;
  const synced = !isLoading && metrics.activity.storesSynced;
  const workspace = React.useMemo(()=>synced&&!ledger.loading&&!ledger.error
    ?subscriptionWorkspace(stores,ledger.rows,ledger.renewals,today):null,
    [synced,stores,ledger.loading,ledger.error,ledger.rows,ledger.renewals,today]);
  const busy = isLoading || directory.loading || ledger.loading;
  const refresh = () => {retry();directory.retry();void ledger.refresh();};
  const commercial = [
    ['Activos',metrics.stores.activos,'text-emerald-700 dark:text-emerald-300'],
    ['En prueba',metrics.stores.prueba,'text-cyan-700 dark:text-cyan-300'],
    ['Inactivos',metrics.stores.inactivos,'text-slate-700 dark:text-slate-300'],
    ['Suspendidos',metrics.stores.suspendidos,'text-rose-700 dark:text-rose-300'],
  ] as const;
  const queues = [
    {label:'Pagos por revisar',value:workspace?.counts.pendingReports,detail:workspace?`${workspace.counts.pendingStores} ${workspace.counts.pendingStores===1?'comercio':'comercios'}`:'Reportes pendientes',queue:'pending' as const,tone:'text-amber-700 dark:text-amber-300'},
    {label:'Vencen pronto',value:workspace?.counts.proximo,detail:`Hoy y próximos ${UPCOMING_DAYS} días`,queue:'proximo' as const,tone:'text-blue-700 dark:text-blue-300'},
    {label:'Períodos vencidos',value:workspace?.counts.vencido,detail:'Revisar renovación',queue:'vencido' as const,tone:'text-rose-700 dark:text-rose-300'},
  ];
  const activityMetrics=[
    {label:'Visitas registradas',value:metrics.activity.totalVisitas},
    {label:'Pedidos registrados',value:metrics.activity.totalPedidos},
    {label:'Productos registrados',value:metrics.activity.totalProductos},
    {label:'Importe de pedidos completados',value:metrics.activity.totalVentasBs,money:true},
  ];
  return <div className="min-w-0 space-y-3 sm:space-y-4">
    <header className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0">
        <h2 className="text-xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-2xl">Resumen de MaxiNego</h2>
        <p className={muted}>Comercios, suscripciones y actividad registrada.</p>
      </div>
      <button type="button" onClick={refresh} disabled={busy} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
        <RefreshCw className={'size-4 '+(busy?'animate-spin':'')} aria-hidden/>{busy?'Consultando…':'Actualizar resumen'}
      </button>
    </header>
    <div role="status" className={muted}>{busy?'Consultando fuentes de datos…':warning||directory.data==null||ledger.error?'Hay información no disponible.':'Datos consultados correctamente.'}</div>
    {warning&&<div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-200"><p className="min-w-0 flex-1">{warning}</p><button type="button" className="min-h-11 shrink-0 font-semibold underline" onClick={retry}>Reintentar</button></div>}
    <section className={panel} aria-label="Accesos rápidos">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className={heading}>Requiere atención</h3><SectionLink label="Todos los pagos" onClick={()=>onNavigateSection('suscripciones')}/></div>
      <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
        {queues.map(({label,value,detail,queue,tone})=><button type="button" key={queue} onClick={()=>onNavigateSection('suscripciones',queue)} className="flex min-w-0 flex-col items-start justify-between rounded-xl border border-slate-200 bg-slate-50 p-2 text-left hover:border-blue-400 dark:border-slate-700 dark:bg-slate-950 sm:p-3">
          <span className="text-xs font-bold leading-snug text-slate-800 dark:text-slate-100">{label}</span>
          <strong className={'text-2xl font-extrabold tabular-nums '+tone}>{value??'—'}</strong>
          <span className={muted}>{detail}</span>
          <span className={link+' mt-auto min-h-8'}>Revisar<ArrowUpRight className="size-3.5" aria-hidden/></span>
        </button>)}
      </div>
      <p className={'mt-2 '+muted}>{ledger.error?'No se pudieron consultar los pagos. Los indicadores no representan ceros.':'El vencimiento no cambia automáticamente el estado comercial.'}</p>
    </section>
    <div className="grid min-w-0 gap-3 lg:grid-cols-2">
      <section className={panel} aria-label="Comercios registrados">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <h3 className={heading+' flex items-center gap-2'}><StoreIcon className="size-4 text-blue-600 dark:text-blue-300" aria-hidden/>Comercios</h3>
          <SectionLink label="Gestionar comercios" onClick={()=>onNavigateSection('comercios')}/>
        </div>
        <div className="flex flex-wrap items-baseline gap-2"><strong className="text-3xl font-extrabold tabular-nums text-slate-900 dark:text-white">{synced?metrics.stores.total:'—'}</strong><span className={muted}>registrados</span></div>
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2">
          {commercial.map(([label,value,tone])=><div key={label} className="flex min-w-0 items-baseline justify-between gap-1 border-t border-slate-200 pt-2 dark:border-slate-700"><dt className={muted}>{label}</dt><dd className={'font-bold tabular-nums '+tone}>{synced?value:'—'}</dd></div>)}
        </dl>
      </section>
      <section className={panel} aria-label="Vigencia de pagos">
        <div className="flex flex-wrap items-center justify-between gap-1"><h3 className={heading+' flex items-center gap-2'}><CreditCard className="size-4 text-blue-600 dark:text-blue-300" aria-hidden/>Vigencia de pagos</h3><SectionLink label="Suscripciones" onClick={()=>onNavigateSection('suscripciones')}/></div>
        <dl className="space-y-2">
          {([['Pago vigente',workspace?.counts.vigente],['Período vencido',workspace?.counts.vencido],['Sin pago verificado',workspace?.counts.sin_pago]] as const).map(([label,value])=><div key={label} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 p-2 dark:bg-slate-950"><dt className={muted}>{label}</dt><dd className={metric}>{value??'—'}</dd></div>)}
        </dl>
      </section>
    </div>
    <div className="grid min-w-0 gap-3 lg:grid-cols-2">
      <section className={panel} aria-label="Cuentas">
        <div className="flex flex-wrap items-center justify-between gap-1"><h3 className={heading+' flex items-center gap-2'}><Users className="size-4 text-blue-600 dark:text-blue-300" aria-hidden/>Cuentas</h3><SectionLink label="Ver usuarios" onClick={()=>onNavigateSection('usuarios')}/></div>
        <div className="flex items-baseline gap-2"><strong className="text-3xl font-extrabold tabular-nums text-slate-900 dark:text-white">{counts?.all??'—'}</strong><span className={muted}>{counts?`${counts.withActiveRole} con rol activo`:'cuentas registradas'}</span></div>
        {directory.loading?<p className={muted}>Consultando cuentas…</p>:!counts?<p role="alert" className={muted}>No se pudieron consultar las cuentas. <button type="button" onClick={directory.retry} className={link}>Reintentar</button></p>:<dl className="mt-2 grid grid-cols-2 gap-2">
          {([['Superadministración',counts.superadmin],['Administradores',counts.admin],['Personal',counts.staff],['Perfil de cliente público',counts.public_client]] as const).map(([label,value])=><div key={label} className="min-w-0 rounded-lg bg-slate-50 p-2 dark:bg-slate-950"><dt className={muted}>{label}</dt><dd className={metric}>{value}</dd></div>)}
        </dl>}
        <p className={'mt-2 '+muted}>Una cuenta puede tener varios roles.</p>
      </section>
      <section className={panel} aria-label="Planes">
        <div className="flex flex-wrap items-center justify-between gap-1"><h3 className={heading}>Planes comerciales</h3><SectionLink label="Ver planes" onClick={()=>onNavigateSection('planes')}/></div>
        <div className="grid grid-cols-2 gap-2">
          {(['basic','pro'] as const).map(plan=><div key={plan} className="min-w-0 rounded-xl bg-slate-50 p-3 dark:bg-slate-950"><span className="text-xs font-bold uppercase text-slate-600 dark:text-slate-300">{plan}</span><strong className={metric}>Bs {OFFER_PRICES[plan][1]}</strong><span className={muted}>por mes</span></div>)}
        </div>
      </section>
    </div>
    <section className={panel} aria-label="Actividad registrada">
      <div className="flex flex-wrap items-center justify-between gap-1"><h3 className={heading+' flex items-center gap-2'}><Activity className="size-4 text-blue-600 dark:text-blue-300" aria-hidden/>Actividad registrada</h3><SectionLink label="Ver actividad" onClick={()=>onNavigateSection('actividad')}/></div>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {activityMetrics.map(({label,value,money})=><div key={label} className={'min-w-0 rounded-lg bg-slate-50 p-2.5 dark:bg-slate-950 '+(money?'col-span-3 sm:col-span-1':'')}><span className={muted}>{label}</span><strong className={metric}><ActivityValue value={synced?value:null} loading={isLoading} money={money}/></strong></div>)}
      </div>
      <p className={'mt-2 '+muted}>Última actividad: {synced?metrics.activity.ultimaActividadGeneral:isLoading?'Consultando…':'No disponible'}. Los importes son de pedidos de comercios, no ingresos de MaxiNego.</p>
    </section>
  </div>;
}
