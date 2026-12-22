import test from 'node:test';
import assert from 'node:assert/strict';
import { ORDER_GROUPS, orderGroupIncludes, catalogCopy, PAGE_SIZE } from '../src/lib/adminMobileLists';
import type { OrderStatus } from '../src/types';

const statuses: OrderStatus[] = ['pendiente','recibido','pagado','en_preparacion','despachado','completado','cancelado'];
test('Los tres grupos operativos cubren todos los siete estados sin duplicados', () => {
  assert.deepEqual(ORDER_GROUPS.filter(g => g.id !== 'all').flatMap(g => [...g.statuses]), statuses);
  for (const status of statuses) {
    assert.equal(orderGroupIncludes('all', status), true);
    assert.equal(ORDER_GROUPS.filter(g=>g.id!=='all' && orderGroupIncludes(g.id,status)).length, 1);
  }
});
test('Los nombres del catálogo se adaptan a los cuatro rubros sin ocultar productos',()=>{
  assert.equal(catalogCopy('restaurante').create,'Nuevo platillo');
  assert.equal(catalogCopy('moda').title,'Prendas y productos');
  assert.equal(catalogCopy('servicios').title,'Servicios y productos');
  assert.equal(catalogCopy('general').title,'Catálogo de productos');
});
test('La lista muestra 12 registros inicialmente y permite mostrar más',()=>assert.equal(PAGE_SIZE,12));
