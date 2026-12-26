// node --import tsx --test scripts/test-appointment-creation.ts
import assert from 'node:assert/strict';
import test from 'node:test';

const tenantId = '11111111-1111-4111-8111-111111111111';
const serviceId = '22222222-2222-4222-8222-222222222222';
const professionalId = '33333333-3333-4333-8333-333333333333';
const request = {
  id: '44444444-4444-4444-8444-444444444444', tenantId, serviceId, professionalId,
  date: '2030-01-07', time: '10:00', customerName: 'Prueba', customerPhone: '00000000',
};
const row = {
  id: request.id, tenant_id: tenantId, service_id: serviceId, professional_id: professionalId,
  service_name: 'Consulta', professional_name: 'Profesional', date: request.date,
  start_time: request.time, duration_minutes: 45, status: 'pending',
  customer_name: request.customerName, customer_phone: request.customerPhone,
  customer_email: '', notes: '', created_at: '2030-01-01T00:00:00Z', updated_at: '2030-01-01T00:00:00Z',
};
const saved = { success: true, appointment: row };

test('Alta de citas sin llamadas externas', async (t) => {
  process.env.VITE_SUPABASE_URL = 'https://appointments.invalid';
  process.env.VITE_SUPABASE_ANON_KEY = 'test-only';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-only';
  const reads = {
    stores: { id: tenantId, name: 'Tienda', status: 'activo',store_type:'servicios' },
    products: { id: serviceId, tenant_id: tenantId, name: row.service_name, status: 'activo', is_available: true,
      attributes: { is_service: true, duration_minutes: 45 } },
    professionals: { id: professionalId, tenant_id: tenantId, name: row.professional_name,
      is_active: true, service_ids: [serviceId],
      schedule: [{ dayOfWeek: 1, isOpen: true, startTime: '09:00', endTime: '17:00' }] },
  };
  const calls: string[] = [];
  let sentEmail: unknown;
  let rpc: () => Response = () => Response.json({ ...saved, appointment: { ...row, customer_email: sentEmail } });
  let clientReply: () => Response;
  t.mock.method(globalThis, 'fetch', async (url: string | URL | Request, init: RequestInit) => {
    if (String(url) === '/api/appointments/create-appointment') return clientReply();
    const { pathname: path, searchParams } = new URL(String(url));
    if (path === '/rest/v1/products') {
      assert.ok(searchParams.get('select')?.split(',').includes('is_available'));
    }
    calls.push(path);
    if (path === '/auth/v1/user') return new Headers(init.headers).get('authorization') === 'Bearer comprador'
      ? Response.json({ id: professionalId }) : Response.json({ message: 'expired' }, { status: 401 });
    if(path === '/rest/v1/rpc/create_salud_agenda_appointment'){const payload=JSON.parse(String(init.body));assert.equal(payload.p_consent_version,'SALUD-AGENDA-1');assert.equal(payload.p_customer_email,undefined);assert.equal(payload.p_notes,undefined);assert.equal(payload.p_customer_id,undefined);return Response.json({...saved,appointment:{...row,customer_id:null,health_consent_version:'SALUD-AGENDA-1'}});}
    if (path === '/rest/v1/rpc/create_buyer_appointment' || path === '/rest/v1/rpc/create_appointment_atomic') {
      sentEmail = JSON.parse(String(init.body)).p_customer_email;
    }
    if (path === '/rest/v1/rpc/create_buyer_appointment') {
      const payload = JSON.parse(String(init.body));
      return Response.json({ success: true, appointment: { ...row, customer_id: payload.p_customer_id, customer_email: sentEmail } });
    }
    if (path === '/rest/v1/rpc/create_appointment_atomic') return rpc();
    const table = path.split('/').pop() as keyof typeof reads;
    if (Object.hasOwn(reads, table)) return Response.json([reads[table]]);
    return Response.json({ code: 'PGRST205', message: 'Missing table' }, { status: 404 });
  });
  const { default: handler } = await import('../api/appointments/create-appointment');
  const { createStoreAppointment, getStoreAppointments } = await import('../src/lib/storeAdminService');
  const memory = new Map<string, string>();
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {} });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => memory.set(k, v),
  } });

  async function submit(authorization?: string, body: any = request) {
    calls.length = 0;
    const res = {
      code: 0, setHeader() {},
      status(code: number) { this.code = code; return this; },
      json(body: any) { return { code: this.code, body }; },
    };
    return handler({ method: 'POST', body, headers: { authorization } }, res);
  }

  await t.test('Salud exige consentimiento, no acepta datos clínicos ni cuenta y utiliza RPC exclusivo', async()=>{
    reads.stores.store_type='salud';
    for(const patch of [{},{healthConsentVersion:'SALUD-AGENDA-1',notes:'nota privada'},{healthConsentVersion:'SALUD-AGENDA-1',customerEmail:'demo@example.invalid'}]){
      const denied=await submit(undefined,{...request,...patch});assert.equal(denied.code,400);assert.ok(!calls.some(p=>p.includes('/rpc/')));
    }
    const linked=await submit('Bearer comprador',{...request,healthConsentVersion:'SALUD-AGENDA-1',requiresAccount:true});assert.equal(linked.code,400);
    const accepted=await submit(undefined,{...request,healthConsentVersion:'SALUD-AGENDA-1'});
    assert.equal(accepted.code,201);assert.ok(calls.includes('/rest/v1/rpc/create_salud_agenda_appointment'));
    assert.equal(accepted.body.appointment.health_consent_version,'SALUD-AGENDA-1');
    reads.stores.store_type='servicios';
  });
  await t.test('El nombre de la ficha no autoriza al profesional hasta asignarle el servicio', async () => {
    Object.assign(reads.products.attributes, { professional_name: row.professional_name, professional_id: professionalId });
    reads.professionals.service_ids = [];
    const denied = await submit();
    assert.equal(denied.code, 400);
    assert.match(denied.body.error, /no atiende/);
    assert.ok(!calls.some(path => path.includes('/rpc/')));
    reads.professionals.service_ids = [serviceId];
    assert.equal((await submit()).code, 201);
    assert.equal(calls.at(-1), '/rest/v1/rpc/create_appointment_atomic');
  });

  await t.test('La fila insertada llega como solicitud pendiente con su duración real', async () => {
    const { code, body } = await submit();
    assert.equal(code, 201);
    assert.deepEqual(body, saved);
    clientReply = () => Response.json(body, { status: code });
    const result = await createStoreAppointment(tenantId, request);
    assert.equal(result.success, true);
    assert.equal(result.appointment?.durationMinutes, 45);
    assert.equal(result.appointment?.createdAt, row.created_at);
    assert.equal(getStoreAppointments(tenantId)[0]?.id, request.id);
    memory.clear();
  });

  await t.test('La sesión decide el titular de la cita y un fallo no crea una reserva de invitado', async () => {
    const form = { ...request, requiresAccount: true, customerId: serviceId };
    assert.equal((await submit(undefined, form)).code, 401);
    assert.deepEqual(calls, []);
    assert.equal((await submit('Bearer caducado', form)).code, 401);
    assert.deepEqual(calls, ['/auth/v1/user']);
    const { code, body } = await submit('Bearer comprador', form);
    assert.equal(code, 201);
    assert.equal(body.appointment.customer_id, professionalId);
    assert.equal(calls.at(-1), '/rest/v1/rpc/create_buyer_appointment');
  });

  await t.test('Correo opcional en citas con cuenta y como invitado, incluidas versiones anteriores', async () => {
    for (const authorization of [undefined, 'Bearer comprador']) {
      for (const [value, expected] of [
        [undefined, ''], [null, ''], ['', ''], ['   ', ''],
        ['cliente@maxinego.app', ''], [' CLIENTE@MAXINEGO.APP ', ''],
        ['  Ana+turno@example.invalid  ', 'Ana+turno@example.invalid'],
      ]) {
        sentEmail = undefined;
        const { code, body } = await submit(authorization, {
          ...request, requiresAccount: !!authorization, customerEmail: value,
        });
        assert.equal(code, 201);
        assert.equal(sentEmail, expected);
        assert.equal(body.appointment.customer_email, expected);
        assert.equal(calls.filter(path => path.includes('/rpc/')).length, 1);
      }
    }
  });

  await t.test('El historial de invitado conserva el correo indicado y no inventa uno', async () => {
    const { getCustomerAppointments, recordCustomerAppointment } = await import('../src/components/publicStore/cartStorage');
    for (const [value, expected] of [[undefined, ''], ['', ''], ['cliente@maxinego.app', ''],
      ['  Ana+turno@example.invalid  ', 'Ana+turno@example.invalid']]) {
      recordCustomerAppointment({ ...request, tenant_id: tenantId, professionalName: 'Prueba',
        serviceName: 'Consulta', customerEmail: value, createdAt: row.created_at, status: 'pending' } as any);
      assert.equal(getCustomerAppointments(tenantId)[0].customerEmail, expected);
    }
    memory.clear();
  });

  async function verifyUnavailable() {
    const { code, body } = await submit();
    assert.equal(code, 409);
    assert.equal(body.success, false);
    assert.equal(body.appointment, undefined);
    assert.match(body.error, /servicio ya no está disponible/);
    clientReply = () => Response.json(body, { status: code });
    const result = await createStoreAppointment(tenantId, request);
    assert.equal(result.success, false);
    assert.equal(result.error, body.error);
    assert.equal(memory.size, 0);
  }

  await t.test('Formulario anterior a la pausa y reactivación posterior', async () => {
    reads.products.is_available = false;
    await verifyUnavailable();
    assert.deepEqual(calls, ['/rest/v1/stores', '/rest/v1/products']);
    reads.products.is_available = true;
    assert.equal((await submit()).code, 201);
  });

  await t.test('Pausa entre la lectura y el guardado sin segundo intento', async () => {
    rpc = () => Response.json({
      code: '23514', message: 'APPOINTMENT_SERVICE_UNAVAILABLE',
    }, { status: 400 });
    await verifyUnavailable();
    assert.deepEqual(calls.slice(3), ['/rest/v1/rpc/create_appointment_atomic']);
  });

  await t.test('Cambio de horario entre lectura y reserva devuelve un conflicto sin reintentar', async () => {
    rpc = () => Response.json({
      code: '23514', message: 'APPOINTMENT_SCHEDULE_CHANGED',
    }, { status: 400 });
    const { code, body } = await submit();
    assert.equal(code, 409);
    assert.equal(body.success, false);
    assert.equal(body.code, 'APPOINTMENT_SCHEDULE_CHANGED');
    clientReply = () => Response.json(body, { status: code });
    const result = await createStoreAppointment(tenantId, request);
    assert.equal(result.refreshDirectory, true);
    assert.deepEqual(calls.slice(3), ['/rest/v1/rpc/create_appointment_atomic']);
  });

  await t.test('Tres pendientes en el servidor bloquean la cuarta incluso en un navegador vacío', async () => {
    memory.clear();
    rpc = () => Response.json({
      success: false, error: 'PENDING_APPOINTMENT_LIMIT',
      message: 'detalle interno', appointments: [row],
    });
    const { code, body } = await submit();
    assert.equal(code, 409);
    assert.deepEqual(Object.keys(body).sort(), ['code', 'error', 'success']);
    assert.equal(body.success, false);
    assert.equal(body.code, 'PENDING_APPOINTMENT_LIMIT');
    assert.match(body.error, /3 solicitudes pendientes/);
    assert.doesNotMatch(body.error, /detalle interno|00000000/);
    assert.deepEqual(calls.slice(3), ['/rest/v1/rpc/create_appointment_atomic']);
    clientReply = () => Response.json(body, { status: code });
    const result = await createStoreAppointment(tenantId, request);
    assert.equal(result.success, false);
    assert.equal(result.limitReached, true);
    assert.equal(result.error, body.error);
    assert.equal(memory.size, 0);
  });

  await t.test('Un cambio de estado en otro dispositivo permite reservar con tres pendientes en caché', async () => {
    const { saveStoreAppointments } = await import('../src/lib/storeAdminService');
    saveStoreAppointments(tenantId, [tenantId, professionalId, serviceId].map(id => ({
      ...row, ...request, id, tenant_id: tenantId, status: 'pending', durationMinutes: 45,
      serviceName: row.service_name, professionalName: row.professional_name, createdAt: row.created_at,
    } as any)));
    assert.equal(getStoreAppointments(tenantId).filter(a => a.status === 'pending').length, 3);
    rpc = () => Response.json(saved);
    const { code, body } = await submit();
    assert.equal(code, 201);
    assert.deepEqual(calls.slice(3), ['/rest/v1/rpc/create_appointment_atomic']);
    clientReply = () => Response.json(body, { status: code });
    const result = await createStoreAppointment(tenantId, request);
    assert.equal(result.success, true);
    assert.equal(result.appointment?.id, request.id);
    assert.equal(getStoreAppointments(tenantId).length, 4);
    memory.clear();
  });

  for (const error of ['OVERLAP_CONFLICT_APPOINTMENT', 'OVERLAP_CONFLICT_BLOCK']) {
    await t.test(error, async () => {
      rpc = () => Response.json({ success: false, error });
      const { code, body } = await submit();
      assert.equal(code, 409);
      assert.equal(body.success, false);
    });
  }

  const failures: Record<string, () => Response> = {
    'otra restricción': () => Response.json({ code: '23514', message: 'OTHER_CHECK' }, { status: 400 }),
    'tabla ausente': () => Response.json({ code: 'PGRST205' }, { status: 404 }),
    'función ausente': () => Response.json({ code: 'PGRST202' }, { status: 404 }),
    'respuesta vacía': () => Response.json(null),
    'éxito sin fila': () => Response.json({ success: true }),
    'otra tienda': () => Response.json({ success: true, appointment: { ...row, tenant_id: serviceId } }),
    'otro turno': () => Response.json({ success: true, appointment: { ...row, start_time: '11:00' } }),
    'fallo de conexión': () => { throw new Error('Fallo simulado'); },
  };
  for (const [name, reply] of Object.entries(failures)) {
    await t.test(name + ' impide el éxito y una segunda escritura', async () => {
      rpc = reply;
      const { code, body } = await submit();
      assert.equal(code, 503);
      assert.equal(body.success, false);
      assert.equal(body.appointment, undefined);
      assert.deepEqual(calls.slice(3), ['/rest/v1/rpc/create_appointment_atomic']);
    });
  }

  await t.test('El navegador rechaza comprobantes incompletos o ajenos sin guardar en caché', async () => {
    memory.clear();
    for (const body of [
      { success: true }, { ...saved, warning: 'Tabla pendiente' },
      ...[{ created_at: null }, { id: tenantId }, { professional_id: serviceId }, { status: 'rejected' }]
        .map((patch) => ({ success: true, appointment: { ...row, ...patch } })),
    ]) {
      clientReply = () => Response.json(body, { status: 201 });
      const result = await createStoreAppointment(tenantId, request);
      assert.equal(result.success, false);
      assert.equal(result.appointment, undefined);
      assert.equal(memory.size, 0);
    }
  });
});
