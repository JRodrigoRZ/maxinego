import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Clock, RefreshCw, XCircle } from 'lucide-react';
import { PaymentBadge } from './SubscriptionBadges';
import { useBookingClock } from '../lib/useBookingClock';
import { bookingClock } from '../lib/bookingTime';
import { expectedCyclePrice } from '../lib/subscriptionWorkspace';
import { listPayments, renewalByStore, renewalPreview, reportPayment, reviewPayment } from '../lib/subscriptionPayments';
import type { PaymentInput, SubscriptionPayment } from '../lib/subscriptionPayments';
import type { PlanBillingCycle } from '../types';

const inputStyle = 'mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-900 dark:text-white';
const button = 'min-h-11 rounded-lg px-3 py-2 text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
const money = new Intl.NumberFormat('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (date: string) => date.split('-').reverse().join('/');
const badges = {
  pending: { label: 'Pendiente', icon: Clock, style: 'bg-amber-100 text-amber-900' },
  verified: { label: 'Verificado', icon: CheckCircle2, style: 'bg-emerald-100 text-emerald-900' },
  rejected: { label: 'Rechazado', icon: XCircle, style: 'bg-rose-100 text-rose-900' },
};

export function usePaymentLedger(tenantId?: string) {
  const [rows, setRows] = useState<SubscriptionPayment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const seq = useRef(0);
  async function refresh() {
    const run = ++seq.current;
    setLoading(true);
    try {
      const data = await listPayments(tenantId);
      if (seq.current === run) { setRows(data); setError(false); }
    } catch {
      if (seq.current === run) setError(true);
    } finally {
      if (seq.current === run) setLoading(false);
    }
  }
  useEffect(() => {
    setRows([]);
    void refresh();
    window.addEventListener('focus', refresh);
    return () => { seq.current++; window.removeEventListener('focus', refresh); };
  }, [tenantId]);

  function accept(row: SubscriptionPayment) {
    if (tenantId && row.tenant_id !== tenantId) return;
    setRows(prev => [row, ...prev.filter(p => p.id !== row.id)]);
    // Invalidar cualquier lectura anterior al comprobante y recuperar el historial completo.
    void refresh();
  }
  const renewals = useMemo(() => renewalByStore(rows), [rows]);
  return { rows, renewals, loading, error, refresh, accept };
}
type Ledger = ReturnType<typeof usePaymentLedger>;

export function PaymentRefresh({ ledger }: { ledger: Ledger }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <button type="button" className={button + ' flex items-center gap-1.5 border border-slate-500/50'}
        onClick={() => void ledger.refresh()} disabled={ledger.loading}>
        <RefreshCw className={'size-3.5 ' + (ledger.loading ? 'animate-spin' : '')} />
        {ledger.loading ? 'Consultando pagos…' : 'Actualizar pagos'}
      </button>
      {ledger.error && <span role="alert" className="rounded bg-rose-100 px-2 py-1 text-rose-900">
        No se pudo actualizar el historial. Vuelve a intentarlo.
      </span>}
    </div>
  );
}

function Decision({ payment, ledger }: { payment: SubscriptionPayment; ledger: Ledger }) {
  const { today } = useBookingClock();
  const [mode, setMode] = useState<'verified' | 'rejected' | null>(null);
  const [checked, setChecked] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  function choose(next: typeof mode) {
    setChecked(false); setError(''); setReason(''); setMode(next);
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!mode || busy || lock.current || ledger.loading || ledger.error) return;
    lock.current=true;
    setBusy(true); setError('');
    try {
      ledger.accept(await reviewPayment(payment, mode === 'verified'
        ? { status: mode, bankConfirmed: checked } : { status: mode, reason }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo confirmar la revisión.');
      void ledger.refresh();
    } finally { lock.current=false; setBusy(false); }
  }
  if (!mode) return (
    <div className="flex flex-wrap gap-2">
      <button type="button" className={button + ' bg-emerald-700 text-white'} disabled={ledger.loading||ledger.error} onClick={() => choose('verified')}>Verificar abono</button>
      <button type="button" className={button + ' border border-rose-400/60 text-rose-300'} disabled={ledger.loading||ledger.error} onClick={() => choose('rejected')}>Rechazar</button>
    </div>
  );
  const approving = mode === 'verified';
  const previous = ledger.renewals.get(payment.tenant_id)?.renewal_on;
  const next = approving ? renewalPreview(today, payment.cycle) : null;
  const expected = expectedCyclePrice(payment.plan_id,payment.cycle);
  return (
    <form onSubmit={submit} className="space-y-3 border-t border-slate-700 pt-3">
      {next && (
        <div className="rounded-lg bg-slate-800 p-3 text-sm text-slate-100">
          <p>Si confirmás hoy, el período empieza el <strong>{day(today)}</strong> y vence el <strong>{day(next)}</strong>. La fecha definitiva se registra al confirmar (hora de Bolivia).</p>
          {previous && next < previous && (
            <p role="alert" className="mt-1 text-amber-300">Confirmar hoy adelantaría el vencimiento vigente, que termina el {day(previous)}.</p>
          )}
        </div>
      )}
      {approving && expected!==null && payment.amount!==expected && <p className="rounded-lg bg-amber-950/60 p-3 text-sm text-amber-200">El importe reportado es distinto del precio de referencia del ciclo (Bs {money.format(expected)}). Revisá antes de confirmar; no se modifica el monto automáticamente.</p>}
      {approving ? (
        <label className="flex items-start gap-2 text-sm text-slate-200">
          <input type="checkbox" className="mt-1" checked={checked} required disabled={busy}
            onChange={e => setChecked(e.target.checked)} />
          Comprobé en el banco el abono de Bs {money.format(payment.amount)}, su fecha y su referencia. Confirmo el ciclo {payment.cycle} para renovar la suscripción.
        </label>
      ) : (
        <label className="block text-slate-200">Motivo visible para el comercio
          <input required minLength={3} maxLength={300} disabled={busy} value={reason}
            className={inputStyle} onChange={e => setReason(e.target.value)} placeholder="Indica qué dato debe corregir" />
        </label>
      )}
      <p className="text-xs text-slate-400">La decisión quedará registrada y no se puede deshacer desde el panel.</p>
      {error && <p role="alert" className="text-rose-300">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy || ledger.error || ledger.loading || (approving ? !checked : reason.trim().length < 3)}
          className={button + (approving ? ' bg-emerald-700 text-white' : ' bg-rose-700 text-white')}>
          {busy ? 'Guardando…' : approving ? 'Verificar y renovar' : 'Confirmar rechazo'}
        </button>
        <button type="button" disabled={busy} onClick={() => choose(null)} className={button}>Cancelar</button>
      </div>
    </form>
  );
}

export function PaymentHistory({ ledger, tenantId, review = false }: {
  ledger: Ledger; tenantId: string; review?: boolean;
}) {
  const rows = ledger.rows.filter(row => row.tenant_id === tenantId);
  if(review) rows.sort((a,b)=>a.status==='pending'&&b.status==='pending' ? a.reported_at.localeCompare(b.reported_at) : a.status==='pending'?-1:b.status==='pending'?1:b.reported_at.localeCompare(a.reported_at));
  if (!rows.length) return ledger.loading || ledger.error ? null :
    <p className="text-sm opacity-75">Todavía no hay pagos reportados.</p>;
  return (
    <div className="space-y-3" aria-live="polite">
      {(ledger.loading||ledger.error)&&<p className="text-xs text-slate-400">Historial anterior, pendiente de actualizar.</p>}
      {rows.map(row => {
        const badge = badges[row.status];
        const Icon = badge.icon;
        return (
          <article key={row.id} className="space-y-2 rounded-xl border border-slate-500/30 p-3.5 text-xs">
            <div className="flex flex-wrap justify-between items-center gap-2">
              <strong className="text-base tabular-nums">Bs {money.format(row.amount)}</strong>
              <span className={'flex items-center gap-1 rounded-full px-2 py-1 font-semibold ' + badge.style}>
                <Icon className="size-3.5" /> {badge.label}
              </span>
            </div>
            <p>Abono bancario del {day(row.paid_on)} · Plan {row.plan_id.toUpperCase()} · Ciclo {row.cycle}</p>
            {review&&Number.isFinite(Date.parse(row.reported_at))&&<p className="text-xs opacity-80">Reportado el {day(bookingClock(Date.parse(row.reported_at)).today)} a las {bookingClock(Date.parse(row.reported_at)).time} (Bolivia){row.status==='pending'&&Date.now()-Date.parse(row.reported_at)>=86400000&&<span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-900">24 h o más por revisar</span>}</p>}
            <p className="break-all">Referencia bancaria <strong className="font-mono">{row.reference}</strong></p>
            {row.reviewed_at && <p className="opacity-80">Revisión del {day(bookingClock(Date.parse(row.reviewed_at)).today)}</p>}
            {row.period_started_on && <p>Período pagado desde el <time dateTime={row.period_started_on}>{day(row.period_started_on)}</time></p>}
            {row.status === 'verified' && row.renewal_on && (
              <p className="font-semibold">Renovación registrada para el <time dateTime={row.renewal_on}>{day(row.renewal_on)}</time></p>
            )}
            {row.rejection_reason && <p className="break-words rounded-lg bg-rose-100 p-2 text-rose-900">
              Motivo del rechazo · {row.rejection_reason}
            </p>}
            {review && row.status === 'pending' && <Decision payment={row} ledger={ledger} />}
          </article>
        );
      })}
    </div>
  );
}

type SubscriptionProps = { tenantId: string; plan: string };

export function StoreSubscription(props: SubscriptionProps) {
  return <React.Fragment key={props.tenantId}><StoreLedger {...props} /></React.Fragment>;
}

function StoreLedger({ tenantId, plan }: SubscriptionProps) {
  const ledger = usePaymentLedger(tenantId);
  const { today } = useBookingClock();
  const renewal = ledger.renewals.get(tenantId);
  const submitting = useRef(false);
  const [form, setForm] = useState<PaymentInput>(() => ({
    amount: '', reference: '', paidOn: bookingClock().today, cycle: 'mensual',
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (submitting.current || busy || ledger.loading || ledger.error) return;
    submitting.current = true;
    setBusy(true); setSent(false); setError('');
    try {
      const receipt = await reportPayment(tenantId, form);
      ledger.accept(receipt);
      setForm({ ...form, reference: '', amount: '' });
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar el pago.');
    } finally { submitting.current = false; setBusy(false); }
  }
  const card = 'rounded-2xl bg-white dark:bg-[#101B32] border border-slate-200 dark:border-slate-700 p-4 sm:p-6 space-y-4';
  return (
    <section className="space-y-5 text-slate-900 dark:text-slate-100">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-bold">Mi suscripción</h2>
        <span className="rounded-lg bg-blue-100 px-3 py-1 text-xs font-bold text-blue-900">Plan {plan.toUpperCase()}</span>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-blue-50 p-4 text-sm text-blue-950 dark:bg-blue-950 dark:text-blue-100">
        <PaymentBadge source={ledger} tenantId={tenantId} today={today} />
        <span>{renewal && renewal.renewal_on < today ? 'Fecha de renovación' : 'Próxima renovación'}</span>
        {renewal ? (
          <time className="font-bold tabular-nums" dateTime={renewal.renewal_on}>{day(renewal.renewal_on)}</time>
        ) : <span>{ledger.loading ? 'Consultando…' : ledger.error ? 'No disponible' : 'Sin fecha registrada'}</span>}
      </div>
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <form onSubmit={submit} className={card} onChange={() => { setSent(false); setError(''); }}>
          <h3 className="font-bold">Reportar un pago</h3>
          <p className="text-sm opacity-80">Ingresa los datos de un abono ya realizado a Maxinego. El equipo comprobará el movimiento en el banco. El período pagado comienza cuando el equipo confirma el abono, según la hora de Bolivia. Este formulario no realiza cobros.</p>
          <fieldset disabled={busy} className="grid gap-3 text-sm font-medium sm:grid-cols-2">
            <label>Fecha del pago
              <input className={inputStyle} type="date" max={bookingClock().today} required value={form.paidOn}
                onChange={e => setForm({ ...form, paidOn: e.target.value })} />
            </label>
            <label>Importe en Bs
              <input className={inputStyle} inputMode="decimal" required maxLength={13} placeholder="0,00" value={form.amount}
                onChange={e => setForm({ ...form, amount: e.target.value })} />
            </label>
            <label>Ciclo pagado
              <select className={inputStyle} value={form.cycle}
                onChange={e => setForm({ ...form, cycle: e.target.value as PlanBillingCycle })}>
                <option value="mensual">Mensual</option><option value="semestral">Semestral</option><option value="anual">Anual</option>
              </select>
            </label>
            <label>Referencia bancaria
              <input className={inputStyle} required minLength={3} maxLength={80} autoComplete="off" placeholder="N.º de operación" value={form.reference}
                onChange={e => setForm({ ...form, reference: e.target.value })} />
            </label>
          </fieldset>
          <p className="text-xs opacity-75">Usa solo el número de operación. Omite cuentas, tarjetas y claves.</p>
          {error && <p role="alert" className="rounded-lg bg-rose-100 p-3 text-sm text-rose-900">{error}</p>}
          {sent && <p role="status" className="rounded-lg bg-emerald-100 p-3 text-sm text-emerald-900">Pago reportado. Queda pendiente de verificación.</p>}
          <button type="submit" disabled={busy || ledger.loading || ledger.error} className={button + ' w-full bg-blue-700 py-3 text-white'}>
            {busy ? 'Enviando…' : ledger.error ? 'Actualiza los pagos para continuar' : 'Enviar reporte'}
          </button>
        </form>
        <div className={card}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold">Historial de pagos</h3>
            <PaymentRefresh ledger={ledger} />
          </div>
          <PaymentHistory ledger={ledger} tenantId={tenantId} />
        </div>
      </div>
    </section>
  );
}
