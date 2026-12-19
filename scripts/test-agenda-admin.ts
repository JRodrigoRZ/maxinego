import test from 'node:test';
import assert from 'node:assert/strict';

test('Agenda administrativa: solo persistir cambios confirmados por Supabase', async t => {
  process.env.VITE_SUPABASE_URL = 'https://agenda.invalid';
  process.env.VITE_SUPABASE_ANON_KEY = 'test';
  const tenant = 'tienda-prueba';
  const prof = '11111111-1111-4111-8111-111111111111';
  const block = '22222222-2222-4222-8222-222222222222';
  const apt = '33333333-3333-4333-8333-333333333333';
  const when = { date: '2030-01-01', time: '10:00', professionalId: prof };
  const storage = new Map<string, string>();
  let mode = 'ok';
  let calls = 0;
  let filters = new URLSearchParams();
  let professional: Record<string, unknown> = {};
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    calls++;
    const url = new URL(input);
    filters = url.searchParams;
    if (mode === 'overlap') return Response.json({
      code: '23P01',
      message: url.pathname.endsWith('/appointment_blocks') ? 'OVERLAP_CONFLICT_APPOINTMENT' : 'OVERLAP_CONFLICT_BLOCK',
    }, { status: 409 });
    if (mode === 'missing') return Response.json({ code: 'PGRST205' }, { status: 404 });
    if (mode === 'denied') return Response.json({ code: '42501' }, { status: 403 });
    if (mode === 'empty') return new Response(null, { status: 204 });
    const body = JSON.parse(String(init.body || '{}'));
    const row = {
      id: filters.get('id')?.slice(3), tenant_id: tenant,
      created_at: new Date().toISOString(), ...body,
    };
    if (mode === 'tenant') row.tenant_id = 'otra';
    if (mode === 'id') row.id = 'otro';
    if (mode === 'status') row.status = 'pending';
    if (url.pathname.endsWith('/professionals')) {
      if (init.method === 'POST' && mode === 'ok') professional = row;
      if (init.method === 'PATCH') return Response.json([{ ...professional, ...row }]);
    }
    return Response.json(row);
  });
  const svc = await import('../src/lib/storeAdminService');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {} });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  } });
  const addProf = () => svc.createStoreProfessional(tenant, { id: prof, name: 'Prueba' });
  const addBlock = () => svc.createStoreAppointmentBlock(tenant, { id: block, ...when });
  const toggle = () => svc.updateStoreProfessional(tenant, prof, { isActive: false });
  const confirm = () => svc.updateAppointmentStatus(tenant, apt, 'confirmed');
  const reject = () => svc.updateAppointmentStatus(tenant, apt, 'rechazada');
  const release = () => svc.deleteStoreAppointmentBlock(tenant, block);
  const remove = () => svc.deleteStoreAppointment(tenant, apt);
  const removeProf = () => svc.deleteStoreProfessional(tenant, prof);

  assert.equal((await addProf()).success, true);
  assert.equal((await addBlock()).success, true);
  svc.saveStoreAppointments(tenant, [{ ...when, id: apt, status: 'pending' } as any]);
  assert.equal(svc.getStoreAppointments(tenant)[0].status, 'pending');
  assert.equal(svc.getStoreReservedTimeSlots(tenant)[0].id, block);
  await t.test('El conflicto en Supabase no se guarda en caché y explica el motivo', async () => {
    mode = 'overlap';
    const before = [...storage];
    const conflict = await addBlock();
    assert.equal(conflict.success, false);
    assert.equal(conflict.conflict, true);
    assert.match(conflict.error!, /cita pendiente o confirmada/);
    const decision = await confirm();
    assert.equal(decision.success, false);
    assert.match(decision.error!, /bloqueo/);
    assert.deepEqual([...storage], before);
  });

  await t.test('Una cita activa sigue visible ante bloqueos superpuestos en caché', () => {
    const person = { id: prof, schedule: [
      { dayOfWeek: 2, isOpen: true, startTime: '09:00', endTime: '13:00' },
    ] } as any;
    const slot = (status: string, time = '10:00', blockedAt = '09:30') =>
      svc.getProfessionalAgendaSlots(tenant, person, when.date, 60,
        [{ ...when, id: block, time: blockedAt, durationMinutes: 60 } as any],
        [{ ...when, id: apt, status, durationMinutes: 45 } as any]
      ).find(x => x.time === time)!;
    assert.equal(slot('confirmed').status, 'confirmada');
    assert.equal(slot('confirmada').appointment?.id, apt);
    assert.equal(slot('pending').status, 'pendiente');
    assert.equal(slot('rejected').status, 'bloqueada');
    assert.equal(slot('rechazada').status, 'bloqueada');
    assert.equal(slot('confirmed', '09:45', '09:00').status, 'bloqueada');
    assert.equal(slot('confirmed', '10:30', '10:45').status, 'confirmada');
    assert.equal(slot('confirmed', '10:45', '10:45').status, 'bloqueada');
    assert.equal(slot('confirmed', '11:45').status, 'disponible');
  });

  for (const failure of ['missing', 'denied', 'empty', 'tenant', 'id', 'status']) {
    await t.test(failure, async () => {
      mode = failure;
      const before = [...storage];
      for (const run of failure === 'status' ? [confirm, reject] :
        [addProf, addBlock, toggle, confirm, reject, release, remove, removeProf]) {
        const count = calls;
        assert.equal((await run()).success, false, run.name);
        assert.equal(calls, count + 1, run.name);
        assert.deepEqual([...storage], before, run.name);
      }
    });
  }
  mode = 'ok';
  assert.equal((await toggle()).success, true);
  assert.equal(svc.getStoreProfessionals(tenant)[0].isActive, false);
  assert.equal((await confirm()).success, true);
  assert.equal(filters.get('status'), 'eq.pending');
  assert.equal(svc.getStoreAppointments(tenant)[0].status, 'confirmed');
  for (const [run, id] of [[release, block], [remove, apt], [removeProf, prof]] as const) {
    assert.equal((await run()).success, true);
    assert.equal(filters.get('tenant_id'), 'eq.' + tenant);
    assert.equal(filters.get('id'), 'eq.' + id);
  }
  assert.equal(svc.getStoreAppointments(tenant).length, 0);
  assert.equal(svc.getStoreReservedTimeSlots(tenant).length, 0);
  assert.equal(svc.getStoreProfessionals(tenant).length, 0);
});
