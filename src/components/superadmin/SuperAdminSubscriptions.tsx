import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Search, Store as StoreIcon } from 'lucide-react';
import { useBookingClock } from '../../lib/useBookingClock';
import type { SuperAdminStoreRecord } from '../../types';
import { civilDateFromTimestamp, matchesRenewal, subscriptionWorkspace, UPCOMING_DAYS, type RenewalFilter } from '../../lib/subscriptionWorkspace';
import { ActivityNotice, useActivitySummary } from './ActivitySummary';
import { PaymentBadge, SubscriptionBadge } from '../SubscriptionBadges';
import { PaymentHistory, PaymentRefresh, usePaymentLedger } from '../SubscriptionLedger';
import type { PaymentQueue } from './SuperAdminDashboard';
import { RenewalDate } from './RenewalDate';
import { SubscriptionPayments } from './SubscriptionPayments';

const PAGE_SIZE=12;
const filterStyle='mt-1 min-h-11 w-full min-w-0 rounded-xl border border-slate-700 bg-slate-950 px-2.5 text-base sm:text-sm text-white';
const countStyle='block text-2xl font-extrabold tabular-nums';
export const SuperAdminSubscriptions: React.FC<{initialQueue?:PaymentQueue}> = ({initialQueue}) => {
  const { stores, isLoading, metrics, warning, retry } = useActivitySummary();
  const ledger = usePaymentLedger();
  if (isLoading) return <p role="status" className="text-slate-300">Consultando suscripciones…</p>;
  if (!metrics.activity.storesSynced) return <ActivityNotice warning={warning} retry={retry} />;
  return <SubscriptionList stores={stores} ledger={ledger} initialQueue={initialQueue} />;
};

export function SubscriptionList({ stores, ledger, initialQueue }: {
  stores: SuperAdminStoreRecord[]; ledger: ReturnType<typeof usePaymentLedger>; initialQueue?:PaymentQueue;
}) {
  const { today } = useBookingClock();
  const [expandedStoreId, setExpandedStoreId] = useState<string | null>(null);
  const [onlyPending, setOnlyPending] = useState(initialQueue==='pending');
  const [statusFilter, setStatusFilter] = useState('todos');
  const [paymentFilter, setPaymentFilter] = useState<RenewalFilter>(initialQueue==='proximo'||initialQueue==='vencido'?initialQueue:'todos');
  const [search,setSearch]=useState('');
  const [limit,setLimit]=useState(PAGE_SIZE);
  const [reviewNotice,setReviewNotice]=useState('');
  const paymentsReady=!ledger.loading&&!ledger.error;
  const workspace=useMemo(()=>paymentsReady?subscriptionWorkspace(stores,ledger.rows,ledger.renewals,today):null,[stores,ledger.rows,ledger.renewals,today,paymentsReady]);
  const waitingForFilter=!paymentsReady&&(onlyPending||paymentFilter!=='todos');
  const pending=workspace?.counts.pendingReports;
  const sorted=workspace?.ordered.map(item=>item.store)??[...stores].sort((a,b)=>a.name.localeCompare(b.name,'es'));
  const summaryById=new Map<string,ReturnType<typeof subscriptionWorkspace>['ordered'][number]>(workspace?.ordered.map(item=>[item.store.id,item] as const));
  const filterText=search.trim().toLocaleLowerCase('es');
  const filtered=waitingForFilter?[]:sorted.filter(store=>{
    if(statusFilter!=='todos'&&store.subscription.status!==statusFilter)return false;
    if(filterText&&!`${store.name} ${store.slug??''} ${store.owner.name} ${store.owner.email}`.toLocaleLowerCase('es').includes(filterText))return false;
    const item=summaryById.get(store.id);
    if(onlyPending&&!item?.pending)return false;
    return paymentFilter==='todos'||!!item&&matchesRenewal(item,paymentFilter);
  });
  const resetPage=()=>{setLimit(PAGE_SIZE);setExpandedStoreId(null);};
  const selectQueue=(filter:RenewalFilter,pendingOnly=false)=>{setPaymentFilter(filter);setOnlyPending(pendingOnly);setStatusFilter('todos');setSearch('');resetPage();};
  const cards=[
    {label:'Pagos por revisar',value:pending,detail:workspace?`${workspace.counts.pendingStores} comercios`:'Reportes pendientes',filter:'todos' as const,pendingOnly:true,active:onlyPending,tone:'text-amber-300'},
    {label:'Vencen pronto',value:workspace?.counts.proximo,detail:`Hoy y próximos ${UPCOMING_DAYS} días`,filter:'proximo' as const,active:paymentFilter==='proximo'&&!onlyPending,tone:'text-cyan-300'},
    {label:'Períodos vencidos',value:workspace?.counts.vencido,detail:'Revisar renovación',filter:'vencido' as const,active:paymentFilter==='vencido'&&!onlyPending,tone:'text-rose-300'},
    {label:'Comercios sin pago verificado',value:workspace?.counts.sin_pago,detail:'Sin abono confirmado',filter:'sin_pago' as const,active:paymentFilter==='sin_pago'&&!onlyPending,tone:'text-slate-300'},
    {label:'Comercios con pago vigente',value:workspace?.counts.vigente,detail:'Incluye vencimientos próximos',filter:'vigente' as const,active:paymentFilter==='vigente'&&!onlyPending,tone:'text-emerald-300'},
  ];
  return <div className="min-w-0 space-y-4">
    <header className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0"><h2 className="text-xl font-bold text-white">Pagos y suscripciones</h2><p className="mt-1 text-sm text-slate-300">Verificá abonos, identificá próximos vencimientos y consultá el historial. El estado comercial se controla por separado.</p></div>
      <PaymentRefresh ledger={ledger}/>
    </header>
    <section aria-label="Resumen de pagos" className="grid grid-cols-2 gap-2 lg:grid-cols-5">
      {cards.map(card=><button type="button" key={card.label} disabled={!paymentsReady} aria-pressed={card.active}
        onClick={()=>selectQueue(card.filter,card.pendingOnly??false)}
        className={'min-w-0 rounded-xl border bg-slate-900 p-3 text-left transition disabled:cursor-default '+(card.active?'border-indigo-400 ring-1 ring-indigo-400':'border-slate-700 hover:border-slate-500')}>
        <span className="block text-xs font-semibold text-slate-200">{card.label}</span>
        <strong className={countStyle+' '+card.tone}>{card.value??'—'}</strong>
        <span className="block text-xs leading-snug text-slate-400">{card.detail}</span>
      </button>)}
    </section>
    {reviewNotice&&<div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-600 bg-emerald-950/50 p-3 text-sm text-emerald-200"><span>{reviewNotice}</span><button type="button" className="min-h-11 text-xs underline" onClick={()=>setReviewNotice('')}>Cerrar aviso</button></div>}
    <p className="text-xs text-slate-400">Los vencimientos y la falta de un pago verificado no suspenden ni reactivan una tienda automáticamente.</p>
    <section aria-label="Filtros de suscripciones" className="space-y-3 rounded-xl border border-slate-700 bg-slate-900 p-3">
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="min-w-0 text-xs font-semibold text-slate-300" htmlFor="subscription-search">Buscar comercio
          <span className="relative block"><Search aria-hidden className="pointer-events-none absolute left-2 top-4 size-4 text-slate-400"/><input id="subscription-search" type="search" value={search} onChange={e=>{setSearch(e.target.value);resetPage();}} placeholder="Nombre, enlace o responsable" className={filterStyle+' pl-8'}/></span>
        </label>
        <label className="min-w-0 text-xs font-semibold text-slate-300" htmlFor="subscription-status-filter">Estado comercial
          <select id="subscription-status-filter" value={statusFilter} onChange={e=>{setStatusFilter(e.target.value);resetPage();}} className={filterStyle}>
            <option value="todos">Todos los estados</option><option value="activa">Activas</option><option value="prueba">En prueba</option><option value="suspendida">Suspendidas</option><option value="inactiva">Inactivas</option>
          </select>
        </label>
        <label className="min-w-0 text-xs font-semibold text-slate-300" htmlFor="payment-filter">Estado del pago
          <select id="payment-filter" value={paymentFilter} onChange={e=>{setPaymentFilter(e.target.value as RenewalFilter);resetPage();}} className={filterStyle}>
            <option value="todos">Todos</option><option value="vigente">Pago vigente</option><option value="proximo">Vencen en 7 días</option><option value="vencido">Periodo vencido</option><option value="sin_pago">Sin pago verificado</option>
          </select>
        </label>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex min-h-11 items-center gap-2 text-sm font-medium text-slate-200"><input type="checkbox" className="size-5 shrink-0" checked={onlyPending} onChange={e=>{setOnlyPending(e.target.checked);resetPage();}}/>Solo comercios con pagos pendientes {workspace?'('+workspace.counts.pendingStores+')':''}</label>
        <button type="button" onClick={()=>selectQueue('todos')} className="min-h-11 shrink-0 rounded-lg border border-slate-700 px-3 text-xs font-semibold text-indigo-300">Limpiar filtros</button>
      </div>
    </section>
    <div className="flex items-center justify-between flex-wrap gap-2 text-xs text-slate-300">
      <span role="status">{waitingForFilter?(ledger.error?'Pagos no disponibles para este filtro':'Consultando pagos…'):`Mostrando ${Math.min(limit,filtered.length)} de ${filtered.length} comercios`}</span>
      {paymentsReady&&<span>Prioridad: reportes pendientes y vencimientos</span>}
    </div>
    {!waitingForFilter&&!filtered.length&&<p className="rounded-xl border border-dashed border-slate-700 p-4 text-sm text-slate-300">No hay comercios con estos filtros.</p>}
    <div className="space-y-2">
      {filtered.slice(0,limit).map(store=>{
        const sub=store.subscription;
        const renewal=paymentsReady?ledger.renewals.get(store.id):undefined;
        const item=summaryById.get(store.id);
        const expanded=expandedStoreId===store.id;
        const waiting=ledger.loading?'Consultando…':'No disponible';
        return <article key={store.id} className="min-w-0 rounded-xl border border-slate-700 bg-slate-900/80 overflow-hidden">
          <button type="button" aria-expanded={expanded} aria-controls={'payments-'+store.id} onClick={()=>setExpandedStoreId(expanded?null:store.id)}
            className="grid min-h-11 w-full min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-3 p-3 text-left hover:bg-slate-800/70 sm:p-4">
            <div className="min-w-0 space-y-2">
              <div className="flex min-w-0 items-center gap-2">
                <StoreIcon className="size-5 shrink-0 text-indigo-300"/>
                <div className="min-w-0"><h3 className="break-words font-bold text-white">{store.name}</h3><p className="text-xs text-indigo-300">Plan {sub.planName}{renewal?' · Ciclo '+renewal.cycle:''}</p></div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <SubscriptionBadge status={sub.status}/>
                {paymentsReady?<PaymentBadge source={ledger} tenantId={store.id} today={today}/>:<span className="rounded-md bg-slate-800 px-2 py-1 text-xs">{ledger.loading?'Consultando pagos…':'Pago no disponible'}</span>}
                {!!item?.pending&&<span className="rounded-md bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-900">Por revisar: {item.pending}</span>}
              </div>
              <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
                <div className="min-w-0"><dt className="text-slate-400">Alta del comercio</dt><dd><RenewalDate date={civilDateFromTimestamp(store.created_at)}/></dd></div>
                <div className="min-w-0"><dt className="text-slate-400">Inicio del período pagado</dt><dd>{paymentsReady?<RenewalDate date={renewal?.period_started_on??null}/>:waiting}</dd></div>
                <div className="min-w-0 col-span-2 sm:col-span-1"><dt className="text-slate-400">Renovación</dt><dd>{paymentsReady?<><RenewalDate date={renewal?.renewal_on??null}/>{renewal&&item&&<span className={'block mt-0.5 '+(item.term==='vencido'?'text-rose-300':item.upcoming?'text-amber-300':'text-slate-300')}>{item.label}</span>}</>:waiting}</dd></div>
              </dl>
            </div>
            <div className="flex items-center text-slate-400">{expanded?<ChevronUp className="size-5"/>:<ChevronDown className="size-5"/>}</div>
          </button>
          {expanded&&<div id={'payments-'+store.id} className="min-w-0 space-y-3 border-t border-slate-700 p-3 sm:p-4 text-slate-200">
            <p className="text-xs text-slate-300">Compará cada reporte con el movimiento bancario. Al confirmar el abono comienza el período pagado y se registra la renovación. No cambia el estado comercial ni el plan.</p>
            <PaymentHistory ledger={{...ledger,accept:row=>{ledger.accept(row);setReviewNotice(row.status==='verified'?'Abono de '+store.name+' verificado. Renovación registrada.':'Reporte de '+store.name+' rechazado.');}}} tenantId={store.id} review/>
            {!!sub.paymentHistory?.length&&<SubscriptionPayments history={sub.paymentHistory}/>}
          </div>}
        </article>;
      })}
    </div>
    {!waitingForFilter&&filtered.length>limit&&<button type="button" onClick={()=>setLimit(n=>n+PAGE_SIZE)} className="min-h-11 w-full rounded-xl border border-slate-700 text-sm font-semibold text-indigo-300">Mostrar más comercios ({filtered.length-limit} restantes)</button>}
  </div>;
}
