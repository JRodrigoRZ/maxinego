// Prueba aislada: usa PGlite en memoria. No acepta URL ni credenciales.
// Instala @electric-sql/pglite por separado para ejecutar esta prueba de migración.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const tenant = '10000000-0000-4000-8000-000000000001';
const clerk = '10000000-0000-4000-8000-000000000011';
const reviewer = '10000000-0000-4000-8000-000000000012';
const files = new URL('../supabase/migrations/', import.meta.url);
async function migrate(file) {
  await db.transaction(tx => tx.exec(readFileSync(new URL(file, files), 'utf8')));
}
async function actor(id) {
  await db.query("SELECT set_config('test.actor',$1,false)", [id]);
}
async function report(reference, cycle = 'mensual') {
  await actor(clerk);
  const { rows } = await db.query(`INSERT INTO subscription_payments(tenant_id,cycle,amount,paid_on,reference)
    VALUES ($1,$2,49,(now() AT TIME ZONE 'America/La_Paz')::date-1,$3)
    RETURNING id,paid_on::text,renewal_on::text`, [tenant, cycle, reference]);
  return rows[0];
}
async function confirm(id, fixed = false) {
  await actor(reviewer);
  const { rows } = await db.query(`UPDATE subscription_payments SET status='verified',bank_confirmed=true WHERE id=$1
    RETURNING status,paid_on::text,(reviewed_at AT TIME ZONE 'America/La_Paz')::date::text AS confirmed_on,
    renewal_on::text${fixed ? ',period_started_on::text' : ''}`, [id]);
  return rows[0];
}
try {
  // Solo se reemplazan las dependencias de identidad y tienda. La tabla, permisos,
  // trigger de confirmación y cálculo son los de las migraciones del repositorio.
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth; CREATE SCHEMA maxinego_internal;
    CREATE TABLE public.stores(id uuid primary key, plan_id text not null);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT current_setting('test.actor')::uuid $$;
    CREATE FUNCTION maxinego_internal.is_tenant_admin(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
    CREATE FUNCTION maxinego_internal.is_superadmin() RETURNS boolean LANGUAGE sql STABLE AS $$
       SELECT auth.uid()='10000000-0000-4000-8000-000000000012'::uuid
    $$;
  `);
  await db.query("INSERT INTO stores VALUES ($1,'basic')", [tenant]);
  await migrate('20261219163153_record_subscription_payment.sql');
  await migrate('20261219164334_renew_verified_subscription.sql');
  const previous = await report('FICTICIO-HISTORICO');
  assert.equal(previous.renewal_on, null);
  const previousResult = await confirm(previous.id);
  assert.notEqual(previousResult.paid_on, previousResult.confirmed_on);

  await migrate('20261221090019_start_subscription_on_payment_confirmation.sql');
  const preserved = (await db.query('SELECT period_started_on::text,renewal_on::text FROM subscription_payments WHERE id=$1', [previous.id])).rows[0];
  assert.deepEqual(preserved, { period_started_on: null, renewal_on: previousResult.renewal_on });

  for (const [cycle, interval] of [['mensual','1 month'],['semestral','6 months'],['anual','12 months']]) {
    const pending = await report('FICTICIO-' + cycle, cycle);
    assert.equal(pending.renewal_on, null);
    const now = await confirm(pending.id, true);
    assert.equal(now.status, 'verified');
    assert.notEqual(now.paid_on, now.confirmed_on);
    assert.equal(now.period_started_on, now.confirmed_on);
    const expected = (await db.query('SELECT ($1::date + $2::interval)::date::text AS date', [now.confirmed_on, interval])).rows[0].date;
    assert.equal(now.renewal_on, expected);
    if (cycle === 'mensual') {
      assert.notEqual(now.renewal_on, previousResult.renewal_on);
      console.log('Mensual, antes:', previousResult);
      console.log('Mensual, después:', now);
    }
  }
  const pending = await report('FICTICIO-RECHAZO');
  await actor(reviewer);
  const { rows: [rejected] } = await db.query(`UPDATE subscription_payments SET status='rejected',rejection_reason='No coincide'
    WHERE id=$1 RETURNING period_started_on::text,renewal_on::text`, [pending.id]);
  assert.deepEqual(rejected, { period_started_on: null, renewal_on: null });

  const { rows: [grants] } = await db.query(`SELECT
    has_column_privilege('authenticated','public.subscription_payments','period_started_on','SELECT') AS can_read,
    has_column_privilege('authenticated','public.subscription_payments','period_started_on','INSERT') AS can_insert,
    has_column_privilege('authenticated','public.subscription_payments','period_started_on','UPDATE') AS can_update,
    has_column_privilege('anon','public.subscription_payments','period_started_on','SELECT') AS anon_read`);
  assert.deepEqual(grants, { can_read: true, can_insert: false, can_update: false, anon_read: false });
  console.log('OK: tres ciclos, histórico intacto, pendiente/rechazo sin período y permisos sin cambios.');
} finally {
  await db.close();
}
