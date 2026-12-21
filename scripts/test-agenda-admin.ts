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

test('Lecturas de la agenda de servicios', async t => {
  process.env.VITE_SUPABASE_URL = 'https://agenda.invalid';
  process.env.VITE_SUPABASE_ANON_KEY = 'test';
  const svc = await import('../src/lib/storeAdminService');
  const tenant = 'tienda-prueba';
  const prof = '11111111-1111-4111-8111-111111111111';
  const when = { date: '2030-01-01', start_time: '10:00', professional_id: prof, tenant_id: tenant, duration_minutes: 45 };
  const appointment = { ...when, id: '22222222-2222-4222-8222-222222222222', status: 'pending',
    service_name: 'Consulta', customer_name: 'Prueba', customer_phone: '00000000' };
  const block = { ...when, id: '33333333-3333-4333-8333-333333333333', reason: 'Ausencia' };
  const staff = { id: prof, tenant_id: tenant, name: 'Profesional', schedule: svc.createDefaultProfessionalSchedule() };
  const storage = new Map<string, string>();
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {} });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  } });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'window');
    Reflect.deleteProperty(globalThis, 'localStorage');
  });
  const page = (rows: unknown[]) => Response.json(rows, {
    headers: { 'Content-Range': rows.length ? '0-' + (rows.length - 1) + '/' + rows.length : '*/0' },
  });
  const replies: Record<string, () => Response> = {};
  const calls: string[] = [];
  const fail = () => Response.json({ code: '42501' }, { status: 403 });
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    const url = new URL(input);
    assert.equal(init.method, 'GET');
    assert.equal(url.hostname, 'agenda.invalid');
    assert.equal(url.searchParams.get('tenant_id'), 'eq.' + tenant);
    const name = url.pathname.split('/').pop()!;
    calls.push(name);
    return (replies[name] ?? fail)();
  });
  const read = () => Promise.allSettled([
    svc.fetchStoreAppointments(tenant), svc.fetchStoreAppointmentBlocks(tenant), svc.fetchAgendaProfessionals(tenant),
  ]);

  await t.test('Sin copia, un fallo de permisos no equivale a tres listas vacías', async () => {
    assert.deepEqual((await read()).map(x => x.status), ['rejected', 'rejected', 'rejected']);
    assert.equal(storage.size, 0);
  });

  await t.test('Carga correcta y conservación de la última copia ante un fallo parcial', async () => {
    replies.appointments = () => page([appointment]);
    replies.appointment_blocks = () => page([block]);
    replies.professionals = () => page([staff]);
    assert.deepEqual((await read()).map(x => x.status), ['fulfilled', 'fulfilled', 'fulfilled']);
    replies.appointments = fail;
    replies.appointment_blocks = () => page([]);
    assert.deepEqual((await read()).map(x => x.status), ['rejected', 'fulfilled', 'fulfilled']);
    assert.equal(svc.getStoreAppointments(tenant)[0].id, appointment.id);
    assert.deepEqual(svc.getStoreReservedTimeSlots(tenant), []);
    replies.appointments = () => page([]);
    replies.appointment_blocks = fail;
    assert.deepEqual((await read()).map(x => x.status), ['fulfilled', 'rejected', 'fulfilled']);
    assert.deepEqual(svc.getStoreAppointments(tenant), []);
  });

  await t.test('Reintentar solo bloqueos actualiza su copia y respeta una respuesta vacía real', async () => {
    calls.length = 0;
    replies.appointment_blocks = () => page([block]);
    assert.equal((await svc.fetchStoreAppointmentBlocks(tenant))[0].reason, block.reason);
    assert.deepEqual(calls, ['appointment_blocks']);
    assert.equal(svc.getStoreReservedTimeSlots(tenant)[0].id, block.id);
    replies.appointment_blocks = () => page([]);
    assert.deepEqual(await svc.fetchStoreAppointmentBlocks(tenant), []);
    assert.deepEqual(svc.getStoreReservedTimeSlots(tenant), []);
  });

  await t.test('Error de red, respuesta incompleta, duplicada o ajena conservan ambas copias', async () => {
    replies.appointments = () => page([appointment]);
    replies.appointment_blocks = () => page([block]);
    await Promise.all([svc.fetchStoreAppointments(tenant), svc.fetchStoreAppointmentBlocks(tenant)]);
    const old = [...storage];
    for (const [name, row, load] of [
      ['appointments', appointment, svc.fetchStoreAppointments],
      ['appointment_blocks', block, svc.fetchStoreAppointmentBlocks],
    ] as const) {
      for (const reply of [
        () => { throw new TypeError('Sin red'); },
        () => new Response(null, { status: 204 }),
        () => Response.json([row], { headers: { 'content-range': '0-0/2' } }),
        () => page([{ ...row, tenant_id: 'otro-comercio' }]),
        () => page([{ ...row, start_time: null }]),
        () => page([row, row]),
      ]) {
        replies[name] = reply;
        await assert.rejects(load(tenant));
        assert.deepEqual([...storage], old);
      }
    }
  });

  await t.test('Una lectura cancelada no reemplaza la agenda con una respuesta tardía', async () => {
    const controller = new AbortController();
    replies.appointments = () => {
      controller.abort();
      return page([]);
    };
    await assert.rejects(svc.fetchStoreAppointments(tenant, controller.signal));
    assert.equal(svc.getStoreAppointments(tenant)[0].id, appointment.id);
  });

  await t.test('El horario incompleto no genera turnos libres ni sustituye la copia', async () => {
    const old = [...storage];
    replies.professionals = () => page([{ ...staff, schedule: staff.schedule.slice(0, 3) }]);
    const [incomplete] = await svc.fetchAgendaProfessionals(tenant);
    assert.equal(incomplete.scheduleNeedsReview, true);
    assert.equal(incomplete.schedule.filter(d => d.isOpen).length, 3);
    assert.deepEqual([...storage], old);
    replies.professionals = () => page([{ ...staff, schedule: [] }]);
    const [closed] = await svc.fetchAgendaProfessionals(tenant);
    assert.ok(closed.schedule.every(day => !day.isOpen));
    replies.professionals = () => page([staff]);
    await svc.fetchAgendaProfessionals(tenant);
  });

  await t.test('La agenda distingue un correo real del ejemplo histórico sin modificar la cita', async () => {
    const { createElement: h } = await import('react');
    const { renderToStaticMarkup: render } = await import('react-dom/server');
    const { CatalogoConfigEspecifica } = await import('../src/components/storeadmin/CatalogoConfigEspecifica');
    for (const email of ['', 'cliente@maxinego.app', 'Ana+turno@example.invalid']) {
      replies.appointments = () => page([{ ...appointment, customer_email: email }]);
      await svc.fetchStoreAppointments(tenant);
      const before = [...storage];
      const html = render(h(CatalogoConfigEspecifica, { store: { id: tenant, store_type: 'servicios' } as any }));
      assert.doesNotMatch(html, /cliente@maxinego\.app/i);
      assert.equal(html.includes('Sin correo registrado'), email !== 'Ana+turno@example.invalid');
      assert.equal(html.includes('Ana+turno@example.invalid'), email === 'Ana+turno@example.invalid');
      assert.equal(svc.getStoreAppointments(tenant)[0].customerEmail, email);
      assert.deepEqual([...storage], before);
    }
  });

  await t.test('La agenda distingue carga, errores con o sin copia y turnos verificados', async () => {
    const { createElement: h } = await import('react');
    const { renderToStaticMarkup: render } = await import('react-dom/server');
    const { AgendaReadNotice, AgendaAvailability } = await import('../src/components/storeadmin/AgendaRead');
    const { CatalogoConfigEspecifica } = await import('../src/components/storeadmin/CatalogoConfigEspecifica');
    const markup = () => render(h(CatalogoConfigEspecifica, { store: { id: tenant, store_type: 'servicios' } as any }));
    const old = markup();
    assert.match(old, /Disponibilidad sin verificar/);
    assert.match(old, /desactualizada/);
    assert.match(old, /Ausencia/);
    assert.doesNotMatch(old, /Confirmar Cita|No hay bloqueos|No hay solicitudes|>Disponible</);
    storage.clear();
    const empty = markup();
    assert.match(empty, /Verificando citas/);
    assert.match(empty, /Verificando bloqueos/);
    assert.doesNotMatch(empty, /No hay bloqueos|No hay solicitudes|0 Pendientes|desactualizada/);
    const ready = { status: 'ready' as const, retry() {} };
    const error = { status: 'error' as const, retry() {} };
    for (const label of ['citas', 'bloqueos', 'profesionales'] as const) {
      const notice = (items: unknown[]) => render(h(AgendaReadNotice, { label, source: { ...error, items } }));
      assert.ok(notice([]).includes('Reintentar ' + label));
      assert.doesNotMatch(notice([]), /desactualizada/);
      assert.match(notice([{}]), /desactualizada/);
      assert.equal(render(h(AgendaReadNotice, { label, source: { ...ready, items: [] } })), '');
    }
    for (let i = 0; i < 3; i++) {
      const sources = [ready, ready, ready].map((r, j) => i === j ? error : r);
      const grid = render(h(AgendaAvailability, { sources, children: 'Disponible' }));
      assert.match(grid, /Disponibilidad sin verificar/);
      assert.doesNotMatch(grid, /Disponible/);
    }
    assert.equal(render(h(AgendaAvailability, { sources: [ready, ready, ready], children: 'Disponible' })), 'Disponible');
  });
});

test('Una tarjeta por evento y turnos libres según la duración del servicio', async () => {
  const { agendaEntries, createDefaultProfessionalSchedule } = await import('../src/lib/storeAdminService');
  const date = '2030-01-01';
  const person = { id: 'p', isActive: true, schedule: createDefaultProfessionalSchedule([2], '09:00', '11:00') } as any;
  const a = { id: 'a', professionalId: 'p', date, time: '10:00', durationMinutes: 45, status: 'pending' } as any;
  const entries = agendaEntries('shop', person, date, 45, [], [a, a]);
  assert.deepEqual(entries.map(s => s.time), ['09:00', '09:15', '10:00']);
  assert.equal(entries.filter(s => s.appointment).length, 1);
  person.schedule = createDefaultProfessionalSchedule([2], '00:00', '02:00');
  const block = { id: 'b', professionalId: 'p', date: '2029-12-31', time: '23:30', durationMinutes: 60 } as any;
  const night = agendaEntries('shop', person, date, 45, [block], []);
  assert.equal(night[0].reservedSlot?.id, 'b');
  assert.deepEqual(night.map(s => s.time), ['00:00', '00:30', '00:45', '01:00', '01:15']);
  person.isActive = false;
  assert.deepEqual(agendaEntries('shop', person, date, 45, [block], [a]).map(s => s.time), ['00:00', '10:00']);
});

test('Horarios abiertos y bloqueos requieren fechas y horas válidas', async () => {
  const { createStoreAppointmentBlock, validProfessionalSchedule, createDefaultProfessionalSchedule } =
    await import('../src/lib/storeAdminService');
  for (const start of ['', '11:00', '19:00', '09:65']) {
    assert.equal(validProfessionalSchedule(createDefaultProfessionalSchedule([2], start, '11:00')), false);
  }
  const initial = { date: '2030-01-01', time: '09:00', professionalId: 'p' };
  for (const invalid of [{date:''}, {time:''}, {date:'2030-02-30'}, {time:'24:00'}, {durationMinutes:0}]) {
    const result = await createStoreAppointmentBlock('shop', { ...initial, ...invalid });
    assert.equal(result.success, false);
    assert.match(result.error ?? '', /fecha, una hora/);
  }
});
