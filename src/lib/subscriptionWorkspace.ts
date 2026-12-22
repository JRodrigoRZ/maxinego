import type { SuperAdminStoreRecord, PlanBillingCycle, PlanId } from '../types';
import type { SubscriptionPayment } from './subscriptionPayments';
import { bookingClock, validBookingDate } from './bookingTime';
import { paymentTerm, type PaymentTerm } from './subscriptionStatus';
import { OFFER_PRICES } from './commercialInquiry';

export const UPCOMING_DAYS = 7;
export type RenewalFilter = 'todos' | PaymentTerm | 'proximo';
export function civilDateFromTimestamp(timestamp: string) {
  if(validBookingDate(timestamp))return timestamp;
  const ms=Date.parse(timestamp);
  return Number.isFinite(ms)?bookingClock(ms).today:null;
}

export function daysUntil(renewal: string, today: string) {
  if(!validBookingDate(renewal)||!validBookingDate(today)) throw new Error('Fecha no válida.');
  return (Date.parse(renewal+'T00:00:00Z')-Date.parse(today+'T00:00:00Z')) / 86400000;
}

export function renewalStatus(renewal: string|undefined,today:string) {
  const term=paymentTerm(renewal,today);
  const days=renewal?daysUntil(renewal,today):null;
  const upcoming=days!==null&&days>=0&&days<=UPCOMING_DAYS;
  const label=days===null?'Sin fecha registrada':days===0?'Vence hoy':days===1?'Vence mañana':days>0?`Vence en ${days} días`:days===-1?'Venció ayer':`Venció hace ${-days} días`;
  return {term,days,upcoming,label};
}

export function expectedCyclePrice(plan:PlanId,cycle:PlanBillingCycle) {
  if(plan!=='basic'&&plan!=='pro')return null;
  return OFFER_PRICES[plan][{mensual:1,semestral:6,anual:12}[cycle] as 1|6|12]??null;
}

export function subscriptionWorkspace(stores:readonly SuperAdminStoreRecord[],rows:readonly SubscriptionPayment[],renewals:ReadonlyMap<string,{renewal_on:string}>,today:string) {
  const ids=new Set(stores.map(s=>s.id));
  const pending=new Map<string,SubscriptionPayment[]>();
  for(const row of rows)if(row.status==='pending'&&ids.has(row.tenant_id)){
    const list=pending.get(row.tenant_id)??[];list.push(row);pending.set(row.tenant_id,list);
  }
  const summaries=stores.map(store=>{
    const reports=pending.get(store.id)??[];
    return {store,pending:reports.length,oldestReport:reports.reduce((old,r)=>{
      const ms=Date.parse(r.reported_at);return Number.isFinite(ms)?Math.min(old,ms):old;
    },Infinity),...renewalStatus(renewals.get(store.id)?.renewal_on,today)};
  });
  const counts={pendingReports:0,pendingStores:0,proximo:0,vigente:0,vencido:0,sin_pago:0};
  for(const item of summaries){
    counts[item.term]++;
    if(item.upcoming)counts.proximo++;
    if(item.pending){counts.pendingReports+=item.pending;counts.pendingStores++;}
  }
  function priority(item:typeof summaries[number]) {
    return item.pending?0:item.term==='vencido'?1:item.upcoming?2:item.term==='sin_pago'?3:4;
  }
  const ordered=[...summaries].sort((a,b)=>priority(a)-priority(b)||
    (a.pending&&b.pending?a.oldestReport-b.oldestReport:((a.days??Infinity)-(b.days??Infinity)))||
    a.store.name.localeCompare(b.store.name,'es')||a.store.id.localeCompare(b.store.id));
  return {counts,ordered};
}

export function matchesRenewal(item:{term:PaymentTerm;upcoming:boolean},filter:RenewalFilter) {
  return filter==='todos'||(filter==='proximo'?item.upcoming:item.term===filter);
}
