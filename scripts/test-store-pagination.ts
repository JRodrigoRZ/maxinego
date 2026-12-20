import test from 'node:test';
import assert from 'node:assert/strict';
import { completedSales } from '../src/lib/storeSales';

test('Panel del comercio con límites de respuesta variables', async t => {
  process.env.VITE_SUPABASE_URL = 'https://panel.invalid';
  process.env.VITE_SUPABASE_ANON_KEY = 'test';
  const tenant = '11111111-1111-4111-8111-111111111111';
  const svc = await import('../src/lib/storeAdminService');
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

  const sources = {
    orders: {
      order: 'created_at.desc,id.desc',
      load: (signal?: AbortSignal) => svc.fetchStoreOrders(tenant, true, signal),
      cached: () => svc.getStoreOrders(tenant),
    },
    appointments: {
      order: 'date.desc,start_time.asc,id.asc',
      load: (signal?: AbortSignal) => svc.fetchStoreAppointments(tenant, signal),
      cached: () => svc.getStoreAppointments(tenant),
    },
    appointment_blocks: {
      order: 'date.asc,start_time.asc,id.asc',
      load: (signal?: AbortSignal) => svc.fetchStoreAppointmentBlocks(tenant, signal),
      cached: () => svc.getStoreReservedTimeSlots(tenant),
    },
    professionals: {
      order: 'created_at.asc,id.asc',
      load: (signal?: AbortSignal) => svc.fetchAgendaProfessionals(tenant, signal),
      cached: () => svc.getStoreProfessionals(tenant),
    },
  };
  let limit = 1000;
  let total = 1001;
  let fault = '';
  let controller: AbortController;
  const offsets: number[] = [];
  const id = (i: number) => String(i).padStart(8, '0') + '-1111-4111-8111-111111111111';
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    const url = new URL(input);
    const table = url.pathname.split('/').pop() as keyof typeof sources;
    const q = url.searchParams;
    assert.equal(url.hostname, 'panel.invalid');
    assert.equal(init.method, 'GET');
    assert.equal(q.get('tenant_id'), 'eq.' + tenant);
    assert.equal(q.get('order'), sources[table].order);
    assert.match(new Headers(init.headers).get('prefer') || '', /count=exact/);
    const start = Number(q.get('offset'));
    const count = Math.min(Number(q.get('limit')), limit, total - start);
    offsets.push(start);
    const rows = Array.from({ length: count }, (_, i) => {
      const n = start + i;
      const base = { id: id(table === 'orders' ? total - n : n + 1), tenant_id: tenant,
        created_at: '2030-01-01T10:00:00Z' };
      if (table === 'orders') return { ...base, total: '1.25', status: n === 0 ? 'cancelado' : 'completado' };
      if (table === 'professionals') return { ...base, name: 'Prueba', schedule: [] };
      return { ...base, professional_id: tenant, date: '2030-01-01', start_time: '10:00',
        duration_minutes: 30, status: 'pending', customer_name: 'Prueba' };
    });
    let expected = total;
    if (start > 0) {
      if (fault === 'error') return Response.json({ message: 'fallo simulado' }, { status: 403 });
      if (fault === 'sin total') return Response.json(rows);
      if (fault === 'total cambiado') expected++;
      if (fault === 'vacía') rows.length = 0;
      if (fault === 'repetida') rows[0].id = id(table === 'orders' ? total : 1);
      if (fault === 'otro comercio') rows[0].tenant_id = 'ajeno';
      if (fault === 'importe') Object.assign(rows[0], { total: null });
      if (fault === 'cancelación') controller.abort();
    }
    const range = rows.length ? start + '-' + (start + rows.length - 1) : '*';
    return Response.json(rows, { headers: { 'Content-Range': range + '/' + expected } });
  });

  for (const cap of [1000, 100]) {
    await t.test('1.001 registros con límite ' + cap + ' y fechas idénticas', async () => {
      limit = cap;
      for (const [table, source] of Object.entries(sources)) {
        offsets.length = 0;
        const rows = await source.load();
        assert.equal(rows.length, 1001, table);
        assert.equal(new Set(rows.map(row => row.id)).size, 1001);
        assert.deepEqual(source.cached().map(row => row.id), rows.map(row => row.id));
        assert.equal(offsets[0], 0);
        if (cap === 100) assert.deepEqual(offsets, Array.from({ length: 11 }, (_, i) => i * 100));
      }
      assert.deepEqual(completedSales(sources.orders.cached()), { completedOrders: 1000, completedAmount: 1250 });
    });
  }

  for (const [table, source] of Object.entries(sources)) {
    await t.test(table + ' descarta lecturas parciales y permite reintentar', async () => {
      total = 3;
      limit = 1;
      const before = [...storage];
      const faults = ['error', 'sin total', 'total cambiado', 'vacía', 'repetida', 'otro comercio', 'cancelación'];
      if (table === 'orders') faults.push('importe');
      for (fault of faults) {
        controller = new AbortController();
        offsets.length = 0;
        await assert.rejects(source.load(controller.signal), fault);
        assert.deepEqual(offsets, [0, 1], fault);
        assert.deepEqual([...storage], before, fault);
      }
      fault = '';
      assert.equal((await source.load()).length, 3);
      assert.equal(source.cached().length, 3);
      total = 0;
      assert.deepEqual(await source.load(), []);
      assert.deepEqual(source.cached(), []);
    });
  }
});
