import React, { useEffect, useState } from 'react';
import { listVerifiedRenewals } from '../lib/subscriptionPayments';
import { paymentLabels, paymentTerm, subscriptionLabels } from '../lib/subscriptionStatus';
import type { SubscriptionStatus } from '../types';

type PaymentSource = {
  loading: boolean;
  error: boolean;
  renewals: ReadonlyMap<string, { renewal_on: string }>;
};

export function useVerifiedSummary() {
  const [summary, setSummary] = useState<PaymentSource>(() => ({
    loading: true, error: false, renewals: new Map(),
  }));
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let version = 0;
    async function refresh() {
      const current = ++version;
      setSummary(prev => ({ ...prev, loading: true }));
      try {
        const renewals = await listVerifiedRenewals();
        if (current === version) setSummary({ renewals, loading: false, error: false });
      } catch {
        if (current === version) setSummary({ renewals: new Map(), loading: false, error: true });
      }
    }
    void refresh();
    window.addEventListener('focus', refresh);
    return () => { version++; window.removeEventListener('focus', refresh); };
  }, [attempt]);
  return { ...summary, retry: () => setAttempt(n => n + 1) };
}

const styles = {
  activa: 'text-emerald-300 bg-emerald-500/10',
  prueba: 'text-cyan-300 bg-cyan-500/10',
  suspendida: 'text-rose-300 bg-rose-500/10',
  inactiva: 'text-slate-300 bg-slate-500/15',
};

export function SubscriptionBadge({ status }: { status: SubscriptionStatus }) {
  return (
    <span className={'inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold ' + styles[status]}>
      {subscriptionLabels[status]}
    </span>
  );
}

export function PaymentBadge({ source, tenantId, today }: {
  source: PaymentSource; tenantId: string; today: string;
}) {
  if (source.loading && !source.renewals.has(tenantId)) return <span className="text-xs opacity-75">Consultando pagos…</span>;
  if (source.error) return <span className="text-xs font-medium">Pago no disponible</span>;
  const state = paymentTerm(source.renewals.get(tenantId)?.renewal_on, today);
  const tone = state === 'vigente' ? 'bg-emerald-100 text-emerald-900'
    : state === 'vencido' ? 'bg-amber-100 text-amber-900' : 'bg-slate-200 text-slate-800';
  return <span className={'inline-flex w-fit rounded-md px-2 py-1 text-[11px] font-medium ' + tone}>{paymentLabels[state]}</span>;
}
