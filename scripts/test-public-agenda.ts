// node --import tsx --test scripts/test-public-agenda.ts
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Product } from '../src/types';
import assert from 'node:assert/strict';
import { isTirceStorefront } from '../src/components/publicStore/tirce/model';

const shop = '10000000-0000-4000-8000-000000000001';
const staff = '10000000-0000-4000-8000-000000000002';
const service = '10000000-0000-4000-8000-000000000003';
const foreign = '10000000-0000-4000-8000-000000000004';
const product = '10000000-0000-4000-8000-000000000005';
const schedule = Array.from({ length: 7 }, (_, dayOfWeek) => ({
  dayOfWeek, isOpen: dayOfWeek === 1, startTime: '09:00', endTime: '11:00', notes: 'privado',
}));

test('Agenda pública sin sesión ni acceso a datos reales', async t => {
  process.env.VITE_SUPABASE_URL = 'https://agenda.invalid';
  process.env.VITE_SUPABASE_ANON_KEY = 'test';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'server-test';
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => null } });
  t.after(() => {
    if (storage) Object.defineProperty(globalThis, 'localStorage', storage);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
  let mode = 'ok';
  let projections: string[] = [];
  const { default: handler } = await import('../api/appointments/availability');
  const { TENANT_ID: tirce } = await import('../api/appointments/tirce-professionals');
  const { fetchPublicProfessionals, fetchProfessionalAgendaSlots } = await import('../src/lib/storeAdminService');

  async function invoke(query: Record<string, string>, method = 'GET') {
    let status = 0;
    let body: any;
    const headers = new Headers();
    await handler({ query, method }, {
      setHeader(k: string, v: string) { headers.set(k, v); },
      status(code: number) { status = code; return this; },
      json(payload: unknown) { body = payload; },
    });
    assert.equal(headers.get('Cache-Control'), 'no-store');
    assert.ok(!JSON.stringify(body).includes('privado'));
    return Response.json(body, { status });
  }

  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    const url = new URL(String(input), 'https://app.invalid');
    const q = Object.fromEntries(url.searchParams);
    if (url.host === 'app.invalid') {
      assert.equal(url.pathname, '/api/appointments/availability');
      assert.equal(init.cache, 'no-store');
      assert.equal(init.headers, undefined);
      return invoke(q);
    }
    assert.equal(url.host, 'agenda.invalid');
    const table = url.pathname.split('/').pop();
    if (table === 'get_public_occupied_intervals') {
      if (mode === 'offline') return Response.json({ code: 'error' }, { status: 400 });
      return Response.json([{ start_time: '09:30', duration_minutes: 30, notes: 'privado' }]);
    }
    assert.equal(init.method, 'GET');
    projections.push(q.select);
    if (table === 'stores') {
      if (q.select === 'id' || q.select === 'id,store_type,status') {
        assert.equal(q.store_type, 'in.(servicios,salud)');
        assert.equal(q.status, 'in.(activo,prueba)');
      }
      return Response.json(mode === 'inactive' ? [] : [{ id: q.id.slice(3), status: mode === 'health-trial' ? 'prueba' : 'activo', store_type: mode.startsWith('health') ? 'salud' : 'servicios' }]);
    }
    if (table === 'appointments' || table === 'appointment_blocks') {
      return Response.json({ message: 'privado' }, { status: 400 });
    }
    const page = <T extends { id: string }>(rows: T[]) => Response.json(rows, {
      headers: { 'Content-Range': '0-' + (rows.length - 1) + '/' + rows.length },
    });
    const id = q.tenant_id.slice(3);
    assert.ok(id === shop || id === tirce);
    if (table === 'products') {
      assert.equal(q.status, 'eq.activo');
      assert.equal(q.is_available, 'eq.true');
      return page([{ id: service, tenant_id: id, is_service: mode === 'health-missing-service' ? null : true },
        { id: product, tenant_id: id, is_service: false }, { id: foreign, tenant_id: foreign }]);
    }
    assert.equal(table, 'professionals');
    if (q.select === 'id,is_active') return Response.json([{ id: staff, is_active: true }]);
    assert.equal(q.is_active, 'eq.true');
    if (mode === 'error') return Response.json({ message: 'privado' }, { status: 400 });
    const person = {
      id: staff, tenant_id: id, name: 'Especialista A', phone: 'privado', is_active: true,
      service_ids: [service, foreign, product], schedule,
    };
    if (id === tirce) {
      assert.equal(q.id, 'eq.1f301142-0ca8-4f3b-84b0-832f52c01259');
      return Response.json([{ ...person, name: mode === 'other' ? 'Otra persona' : 'Jacqueline Gutiérrez Quiroga',
        service_ids: [service] }]);
    }
    return page([person, { ...person, tenant_id: foreign }, { ...person, is_active: false },
      { ...person, service_ids: [foreign,product] }, { ...person, schedule: [] },
      { ...person, schedule: [schedule[1],schedule[1]] }].map((row, i) =>
        i === 0 ? row : { ...row, id: '20000000-0000-4000-8000-' + String(i).padStart(12, '0') }));
  });

  await t.test('Tienda estándar, profesionales y servicios aislados, sin campos privados', async () => {
    const list = await fetchPublicProfessionals(shop);
    assert.equal(list.length, 1);
    const [person] = list;
    assert.equal(person.tenant_id, shop);
    assert.equal(person.name, 'Especialista A');
    assert.deepEqual(person.serviceIds, [service]);
    assert.equal(person.phone, '');
    const { AuthProvider } = await import('../src/context/AuthContext');
    const { ServiceBookingModal } = await import('../src/components/publicStore/ServiceBookingModal');
    const props = {
      tenantId: shop, storeName: 'Demo', storeWhatsapp: '', onClose() {}, professionals: list,
      services: [{ id: service, tenant_id: shop, name: 'Servicio', price: 15, attributes: {} } as Product],
    };
    const html = renderToStaticMarkup(createElement(AuthProvider, null, createElement(ServiceBookingModal, props)));
    assert.match(html, /Especialista A/);
    assert.match(html, /Consultando horarios/);
    assert.doesNotMatch(html, /Seleccionar turno de las/);
    const health = renderToStaticMarkup(createElement(AuthProvider,null,createElement(ServiceBookingModal,{...props,healthAgenda:true})));
    assert.match(health,/únicamente para coordinar esta cita/);assert.doesNotMatch(health,/Notas o Requerimientos Especiales|booking-contact-email/);
    const failed = renderToStaticMarkup(createElement(AuthProvider, null, createElement(ServiceBookingModal, {
      ...props, directoryState: 'error', professionals: [],
    })));
    assert.match(failed, /Reintentar/);
    assert.doesNotMatch(failed, /No hay profesionales/);
    assert.ok(projections.every(p => !/phone|avatar|notes|email|\*/.test(p)));
    const slots = await fetchProfessionalAgendaSlots(shop, person, '2030-01-07', 30);
    assert.equal(slots.find(s => s.time === '09:15')?.status, 'bloqueada');
    assert.equal(slots.find(s => s.time === '10:00')?.status, 'disponible');
    assert.deepEqual(await fetchProfessionalAgendaSlots(shop, person, '2030-01-08', 30), []);
    assert.deepEqual(await fetchProfessionalAgendaSlots(foreign, person, '2030-01-07'), []);
    mode = 'offline';
    await assert.rejects(fetchProfessionalAgendaSlots(shop, person, '2030-01-07'));
    mode = 'ok';
  });

  await t.test('Tirce mantiene la misma lista limitada al volver a la vista estándar', async () => {
    const store = { id: tirce, store_type: 'servicios' as const, slug: 'tirce' };
    assert.equal(isTirceStorefront(store, true), false);
    const list = await fetchPublicProfessionals(store.id);
    assert.equal(list.length, 1);
    assert.equal(list[0].specialty, 'Nutrición');
    mode = 'other';
    assert.deepEqual(await fetchPublicProfessionals(store.id), []);
    mode = 'ok';
  });

  await t.test('Tirce Salud activa conserva su ficha profesional sin admitir servicios ambiguos o prueba', async () => {
    mode = 'health';
    const list = await fetchPublicProfessionals(tirce);
    assert.equal(list.length, 1);
    assert.deepEqual(list[0].serviceIds,[service]);
    assert.equal(list[0].specialty,'Nutrición');
    mode = 'health-trial';
    assert.deepEqual(await fetchPublicProfessionals(tirce),[]);
    mode = 'health-missing-service';
    assert.deepEqual(await fetchPublicProfessionals(tirce),[]);
    mode = 'ok';
  });

  await t.test('Entrada inválida, comercio desactivado y fallo de consulta', async () => {
    const query = { view: 'professionals', tenantId: shop };
    projections = [];
    assert.equal((await invoke({ ...query, tenantId: 'inválido' })).status, 400);
    assert.equal((await invoke(query, 'POST')).status, 405);
    assert.deepEqual(projections, []);
    mode = 'inactive';
    assert.deepEqual(await fetchPublicProfessionals(shop), []);
    assert.deepEqual(projections, ['id']);
    mode = 'error';
    await assert.rejects(fetchPublicProfessionals(shop));
  });
});
