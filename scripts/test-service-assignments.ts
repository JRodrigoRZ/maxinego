import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Product, ProfessionalItem } from '../src/types';
import { assignmentChanges, staffForService } from '../src/lib/serviceAssignments';
import { CatalogView } from '../src/components/publicStore/CatalogView';
import { ProductDetailModal } from '../src/components/publicStore/ProductDetailModal';

const tenant = '11111111-1111-4111-8111-111111111111';
const id = '22222222-2222-4222-8222-222222222222';
const prof = '33333333-3333-4333-8333-333333333333';
const other = '44444444-4444-4444-8444-444444444444';
const version = '2026-12-01T10:00:00+00:00';
const service: Product = {
  id, tenant_id: tenant, status: 'activo', name: 'Sesión', price: 25, description: null,
  image_url: null, category_id: null, is_available: true, created_at: version, updated_at: version,
  attributes: { is_service: true, professional_id: prof, professional_name: 'Nombre anterior', duration_minutes: 45 },
};
const person: ProfessionalItem = {
  id: prof, tenant_id: tenant, isActive: true, name: 'Especialista A', updated_at: version,
  avatarUrl: '', specialty: '', phone: '', workDays: [], shiftHours: '', serviceIds: [other],
  schedule: Array.from({ length: 7 }, (_, dayOfWeek) => ({
    dayOfWeek, dayName: String(dayOfWeek), isOpen: dayOfWeek === 1, startTime: '10:00', endTime: '10:45',
  })),
};
const assigned = { ...person, serviceIds: [other, id] };
const change = { id: prof, updated_at: version, assigned: true };

test('Solo atienden profesionales de la tienda, activos, asignados y con una jornada suficiente', () => {
  const short = { ...assigned, schedule: assigned.schedule.map(s => ({ ...s, startTime: '10:01' })) };
  const staff = [person, { ...assigned, tenant_id: other }, { ...assigned, isActive: false }, short, assigned];
  assert.deepEqual(staffForService(service, staff), [assigned]);
  assert.deepEqual(staffForService({ ...service, attributes: { is_service: false } }, staff), []);
  assert.deepEqual(staffForService(service, [{ ...assigned, schedule: [] }]), []);
});

test('Solo cambia selecciones explícitas y exige versiones sin tocar otros servicios', () => {
  assert.deepEqual(assignmentChanges(service, [person], {}), []);
  assert.deepEqual(assignmentChanges(service, [person], { [prof]: true }), [change]);
  assert.deepEqual(assignmentChanges(service, [assigned], { [prof]: true }), []);
  assert.deepEqual(assignmentChanges(service, [assigned], { [prof]: false }), [{ ...change, assigned: false }]);
  assert.deepEqual(assigned.serviceIds, [other, id]);
  assert.throws(() => assignmentChanges(service, [{ ...person, updated_at: undefined }], { [prof]: true }));
  assert.throws(() => assignmentChanges(service, [{ ...person, isActive: false }], { [prof]: true }));
});

test('El catálogo y la ficha usan la agenda y ocultan referencias antiguas', () => {
  function render(serviceStaff: ProfessionalItem[]) {
    const props = { storeType: 'servicios' as const, serviceStaff, categories: [], onRequestAppointment() {} };
    return [
      renderToStaticMarkup(h(CatalogView, { ...props, products: [service], onSelectProduct() {}, onQuickAddToCart() {} })),
      renderToStaticMarkup(h(ProductDetailModal, { ...props, product: service, onAddToCart() {}, onClose() {} })),
    ];
  }
  for (const html of render([person])) {
    assert.doesNotMatch(html, /Nombre anterior|Especialista A/);
    assert.match(html, /Sin reservas|Reservas no disponibles/);
  }
  for (const html of render([assigned])) {
    assert.match(html, /Especialista A/);
    assert.doesNotMatch(html, /Nombre anterior|Sin reservas|Reservas no disponibles/);
  }
});

test('Servicio, asignación y turnos en Supabase simulado', async t => {
  process.env.VITE_SUPABASE_URL = 'https://agenda.invalid';
  process.env.VITE_SUPABASE_ANON_KEY = 'test';
  let conflict = false;
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    const url = new URL(input);
    assert.equal(url.origin, 'https://agenda.invalid');
    calls.push(url.pathname);
    if (url.pathname === '/rest/v1/products') {
      assert.equal(init.method, 'GET');
      return Response.json(service);
    }
    assert.equal(url.pathname, '/rest/v1/rpc/save_service_assignments');
    const body = JSON.parse(String(init.body));
    assert.equal(body.p_product.id, id);
    assert.equal(body.p_product.tenant_id, tenant);
    assert.deepEqual(body.p_changes, [change]);
    assert.equal(body.p_expected_updated_at, conflict ? version : null);
    if (conflict) return Response.json({ code: 'P0001', message: 'ASSIGNMENT_CHANGED' }, { status: 400 });
    return Response.json(service);
  });
  const svc = await import('../src/lib/storeAdminService');
  const created = await svc.createStoreProduct(tenant, service, [change]);
  assert.equal(created.product?.id, id);
  conflict = true;
  const edited = await svc.updateStoreProduct(tenant, id, { ...service, images: [] }, [change]);
  assert.equal(edited.success, false);
  assert.deepEqual(calls, ['/rest/v1/rpc/save_service_assignments', '/rest/v1/products', '/rest/v1/rpc/save_service_assignments']);
  const slots = svc.computePublicAgendaSlotsFromIntervals(assigned, '2030-01-07', 45, []);
  assert.deepEqual(slots.map(s => [s.time, s.status]), [['10:00', 'disponible']]);
  assert.deepEqual(svc.computePublicAgendaSlotsFromIntervals(assigned, '2030-01-08', 45, []), []);
});
