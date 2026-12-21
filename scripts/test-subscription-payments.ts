// node --import tsx --test scripts/test-subscription-payments.ts
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { SubscriptionPayment } from '../src/lib/subscriptionPayments';

process.env.VITE_SUPABASE_URL = 'https://payments.invalid';
process.env.VITE_SUPABASE_ANON_KEY = 'test';
const form = { amount: '49,50', paidOn: '2024-02-29', reference: ' ABC-123 ', cycle: 'mensual' as const };
const payload = { tenant_id: 'store', amount: 49.5, paid_on: form.paidOn, reference: 'ABC-123', cycle: form.cycle };
const row: SubscriptionPayment = {
  ...payload, id: 'p1', plan_id: 'basic', status: 'pending', renewal_on: null, rejection_reason: null,
  reported_at: '2024-03-01T12:00:00Z', reviewed_at: null, period_started_on: null,
};

test('El comercio solo puede enviar los datos del abono', async t => {
  const api = await import('../src/lib/subscriptionPayments');
  const input = { ...form, status: 'verified', plan_id: 'pro', renewal_on: '2099-12-31', bank_confirmed: true, reported_by: 'otro' };
  assert.deepEqual(api.reportFields('store', input), payload);
  for (const change of [{ amount: '-1' }, { amount: '0' }, { amount: '0.001' },
    { paidOn: '2999-01-01' }, { paidOn: '2025-02-29' }, { reference: '  ' }]) {
    assert.throws(() => api.reportFields('store', { ...form, ...change }));
  }
  let response = Response.json(row);
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    assert.equal(new URL(input).hostname, 'payments.invalid');
    assert.equal(new URL(input).pathname, '/rest/v1/subscription_payments');
    assert.equal(init.method, 'POST');
    assert.deepEqual(JSON.parse(String(init.body)), payload);
    return response;
  });
  assert.deepEqual(await api.reportPayment('store', input), row);
  response = Response.json({ code: '23505' }, { status: 409 });
  await assert.rejects(api.reportPayment('store', input), /referencia/);
  response = Response.json({ ...row, tenant_id: 'otra' });
  await assert.rejects(api.reportPayment('store', input), /confirmar/);
});

test('Revisión bancaria sobre un único pendiente y detección de decisiones simultáneas', async t => {
  const api = await import('../src/lib/subscriptionPayments');
  const checked = { status: 'verified' as const, bankConfirmed: true };
  const rejected = { status: 'rejected' as const, reason: 'Importe diferente' };
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls++;
    const query = new URL(url).searchParams;
    assert.equal(query.get('tenant_id'), 'eq.store');
    if (init.method === 'GET') return Response.json([row], { headers: { 'Content-Range': '0-0/1' } });
    assert.equal(init.method, 'PATCH');
    assert.equal(query.get('id'), 'eq.p1');
    assert.equal(query.get('status'), 'eq.pending');
    const body = JSON.parse(String(init.body));
    const verifying = body.status === 'verified';
    assert.deepEqual(body, { status: body.status, bank_confirmed: verifying, rejection_reason: verifying ? null : rejected.reason });
    assert.ok(query.get('select')?.split(',').includes('renewal_on'));
    if (calls === 4) return Response.json({ ...row, ...body, reviewed_at: '2024-03-02T03:59:59.999Z', period_started_on: '2024-02-29', renewal_on: '2024-03-29' });
    if (calls > 4) return Response.json({ code: 'PGRST116' }, { status: 406 });
    return Response.json({ ...row, ...body, period_started_on: verifying ? '2024-03-01' : null, renewal_on: verifying ? '2024-04-01' : null, reviewed_at: '2024-03-02T03:59:59.999Z' });
  });
  await assert.rejects(api.reviewPayment(row, { ...checked, bankConfirmed: false }), /banco/);
  await assert.rejects(api.reviewPayment(row, { ...rejected, reason: ' ' }), /motivo/);
  assert.equal(calls, 0);
  assert.deepEqual(await api.listPayments('store'), [row]);
  const result = await api.reviewPayment(row, checked);
  assert.equal(result.status, 'verified');
  assert.equal(result.paid_on, '2024-02-29');
  assert.equal(result.period_started_on, '2024-03-01'); // En Bolivia todavía es el día anterior al UTC.
  assert.equal(result.renewal_on, '2024-04-01');
  await assert.rejects(api.reviewPayment(result, rejected), /revisado/);
  assert.equal((await api.reviewPayment(row, rejected)).rejection_reason, rejected.reason);
  await assert.rejects(api.reviewPayment(row, checked), /confirmar/);
  await assert.rejects(api.reviewPayment(row, checked), /pendiente/);
});

test('Pantallas de comercio y revisión muestran solo el historial correspondiente', async () => {
  const { PaymentHistory, StoreSubscription } = await import('../src/components/SubscriptionLedger');
  const report = renderToStaticMarkup(createElement(StoreSubscription, { tenantId: 'store', plan: 'basic' }));
  for (const label of ['Fecha del pago','Importe en Bs','Ciclo pagado','Referencia bancaria','Enviar reporte']) assert.ok(report.includes(label));
  assert.match(report, /<button[^>]*type="submit"[^>]*disabled[^>]*>Enviar reporte/);
  assert.doesNotMatch(report, /Sin pago verificado/);
  assert.match(report, /Próxima renovación/);
  const ledger = { renewals: new Map(), rows: [row, { ...row, id: 'p2', tenant_id: 'otra', reference: 'PRIVADO' },
    { ...row, id: 'p3', status: 'rejected' as const, rejection_reason: 'Importe diferente' }],
    loading: false, error: false, refresh: async () => {}, accept: () => {} };
  const render = (review: boolean) => renderToStaticMarkup(createElement(PaymentHistory, { ledger, tenantId: 'store', review }));
  const html = render(false);
  assert.match(html, /Pendiente/);
  assert.match(html, /Importe diferente/);
  assert.doesNotMatch(html, /PRIVADO|Verificar abono|Rechazar/);
  assert.equal(render(true).match(/Verificar abono/g)?.length, 1);
  assert.match(render(true), /Rechazar/);
});

test('La renovación se obtiene de pagos verificados de cada comercio, sin depender del orden de reporte', async () => {
  const { renewalByStore } = await import('../src/lib/subscriptionPayments');
  const { PaymentHistory } = await import('../src/components/SubscriptionLedger');
  const verified = { ...row, status: 'verified' as const, reviewed_at: '2027-03-02T12:00:00Z', renewal_on: '2028-02-29' };
  const rows: SubscriptionPayment[] = [
    verified, { ...verified, id: 'p2', reviewed_at: '2027-03-01T12:00:00Z', renewal_on: '2028-03-01' },
    { ...verified, id: 'p3', tenant_id: 'otra', renewal_on: '2030-12-31' },
    { ...row, id: 'p4', renewal_on: '2031-01-01' },
    { ...verified, id: 'p5', status: 'rejected', renewal_on: '2032-01-01' },
    { ...verified, id: 'p6', tenant_id: 'sinFecha', renewal_on: null },
    { ...verified, id: 'p7', tenant_id: 'sinFecha', renewal_on: '2027-02-29' },
  ];
  const renewals = renewalByStore(rows);
  assert.equal(renewals.size, 2);
  assert.equal(renewals.get('store')?.renewal_on, '2028-02-29');
  assert.equal(renewalByStore([...rows].reverse()).get('store')?.renewal_on, '2028-02-29');
  assert.equal(renewals.get('otra')?.renewal_on, '2030-12-31');
  const ledger = { renewals, rows, loading: false, error: false, refresh: async () => {}, accept: () => {} };
  const html = renderToStaticMarkup(createElement(PaymentHistory, { ledger, tenantId: 'store' }));
  assert.match(html, /29\/02\/2028/);
  assert.doesNotMatch(html, /2030|2031|2032/);
});

test('Vista previa desde el inicio del período, incluidos fines de mes y años bisiestos', async () => {
  const { renewalPreview } = await import('../src/lib/subscriptionPayments');
  assert.equal(renewalPreview('2024-01-31', 'mensual'), '2024-02-29');
  assert.equal(renewalPreview('2025-01-31', 'mensual'), '2025-02-28');
  assert.equal(renewalPreview('2024-02-29', 'anual'), '2025-02-28');
  assert.equal(renewalPreview('2025-03-31', 'semestral'), '2025-09-30');
  assert.equal(renewalPreview('2026-12-12', 'mensual'), '2027-01-12');
  assert.throws(() => renewalPreview('2025-02-29', 'mensual'));
});
