import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import type { Product, ProfessionalItem } from '../src/types';
import { isTirceStorefront, isTirceServiceBookable, listTirceServices, tirceContact, tirceHours, tircePrice } from '../src/components/publicStore/tirce/model';

const target = { id: '9e371582-a1a4-4bcf-bc8a-f389906c51a8', slug: 'tirce', store_type: 'servicios' as const };
const product: Product = {
  id: '3abf3137-0d4e-4102-bbad-5f7c7c310d70', tenant_id: target.id, category_id: null,
  name: 'Consulta', description: null, price: 100, is_available: true, image_url: null,
  status: 'activo', attributes: { is_service: true, duration_minutes: 45 }, created_at: '', updated_at: '',
};
const professional: ProfessionalItem = {
  id: 'fixture', tenant_id: target.id, name: 'Profesional ficticia', specialty: 'Nutrición',
  phone: '', avatarUrl: '', isActive: true, workDays: [], shiftHours: '',
  serviceIds: [product.id],
  schedule: [1, 2, 3, 4, 5].map((dayOfWeek) => ({ dayOfWeek, dayName: '', isOpen: true, startTime: '10:00', endTime: '18:00' })),
};

test('activates only for the exact Tirce tenant and can roll back to S1', () => {
  assert.equal(isTirceStorefront(target), true);
  assert.equal(isTirceStorefront(target, true), false);
  assert.equal(isTirceStorefront({ ...target, id: 'another-shop' }), false);
  assert.equal(isTirceStorefront({ ...target, slug: 'mi-salud' }), false);
  assert.equal(isTirceStorefront({ ...target, store_type: 'general' }), false);
  assert.equal(isTirceStorefront({...target,store_type:'salud'}),true);
  assert.equal(isTirceStorefront({...target,id:'another-shop',store_type:'salud'}),false);
  assert.equal(isTirceStorefront({...target,store_type:'salud'},true),false);
});

test('only lists active services for this tenant and books only with an assigned active professional', () => {
  const draft = { ...product, id: 'draft', status: 'borrador' as const };
  const foreignService = { ...product, tenant_id: 'another-shop' };
  const notService = { ...product, id: 'not-service', attributes: { is_service: false } };
  assert.deepEqual(listTirceServices(target.id, [draft, foreignService, notService, product]), [product]);
  assert.equal(isTirceServiceBookable(product, [professional]), true);
  assert.equal(isTirceServiceBookable(product, [{ ...professional, serviceIds: [] }]), false);
  assert.equal(isTirceServiceBookable(product, [{ ...professional, isActive: false }]), false);
  assert.equal(isTirceServiceBookable(product, [{ ...professional, tenant_id: 'another-shop' }]), false);
  assert.equal(isTirceServiceBookable({ ...product, is_available: false }, [professional]), false);
});

test('formats actual clinic hours, price and hides example contacts', () => {
  assert.equal(tircePrice(product.price), 'Bs 100');
  assert.deepEqual(tirceHours(professional.schedule), ['Lun a Vie · 10:00 a 18:00']);
  assert.deepEqual(tirceHours(professional.schedule.filter((entry) => entry.dayOfWeek !== 3)), [
    'Lun a Mar · 10:00 a 18:00', 'Jue a Vie · 10:00 a 18:00',
  ]);
  assert.equal(tirceContact('+591 70000000', '70000000'), '');
});

test('Tirce custom route uses Salud consent after conversion and hides customer history in Salud only',()=>{
 const source=readFileSync(new URL('../src/components/PublicStoreView.tsx',import.meta.url),'utf8');
 const custom=source.slice(source.indexOf('if (customTirce) {'),source.indexOf('const isRestaurant',source.indexOf('if (customTirce) {')));
 assert.match(custom,/healthAgenda=\{store.store_type==='salud'\}/);
 assert.match(custom,/onHistory=\{store.store_type==='salud'\?undefined/);
 assert.match(custom,/isOrdersHistoryOpen && store.store_type!=='salud'/);
 assert.match(custom,/showAgenteMax&&/);
});
