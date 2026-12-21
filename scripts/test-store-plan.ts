// node --import tsx --test scripts/test-store-plan.ts
import assert from 'node:assert/strict';
import test from 'node:test';
import type { PlanId } from '../src/types';

test('Plan de Supabase en la tienda, su panel y superadministración', async t => {
  process.env.VITE_SUPABASE_URL = 'https://plans.invalid';
  process.env.VITE_SUPABASE_ANON_KEY = 'test';
  const id = '11111111-1111-4111-8111-111111111111';
  const store = { id, slug: 'ejemplo', store_type: 'servicios', status: 'activo', name: 'Ejemplo' };
  let plan: PlanId | null = 'pro';
  let writes = 0;
  let conflict = false;
  let publicRead = 'active';
  let saved: any;
  const appearance = {
    templateId: 's2', brandPrimaryColor: '#002233', stories: [{ id: 'story' }],
    banners: [{ id: 'banner' }], customDomain: 'ejemplo.invalid', other: { untouched: true },
  };
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    const url = new URL(String(input));
    assert.equal(url.host, 'plans.invalid');
    if (url.searchParams.has('slug') && publicRead !== 'active') {
      if (publicRead === 'offline') return Response.json({message:'Fallo simulado'}, {status:403});
      return Response.json([]);
    }
    const row = { ...store, plan_id: plan };
    if (init.method === 'PATCH') {
      writes++;
      assert.equal(url.searchParams.get('id'), 'eq.' + id);
      assert.equal(url.searchParams.get('plan_id'), plan ? 'eq.' + plan : 'is.null');
      saved = JSON.parse(String(init.body));
      return Response.json(conflict ? [] : [{ id }]);
    }
    assert.equal(init.method, 'GET');
    const fields = url.searchParams.get('select') || '';
    if (url.pathname.endsWith('/store_users') && fields.includes('stores(')) {
      assert.equal(url.searchParams.get('user_id'), 'eq.test');
      assert.equal(url.searchParams.get('is_active'), 'eq.true');
      return Response.json([{ stores: row, tenant_id: id, role: 'admin', user_id: 'test', is_active: true }]);
    }
    if (!url.pathname.endsWith('/stores')) return Response.json([], { headers: { 'Content-Range': '*/0' } });
    assert.ok(fields.split(',').includes('plan_id'));
    return Response.json([fields.includes('appearance') ? { ...row, appearance } : row], { headers: { 'Content-Range': '0-0/1' } });
  });

  const admin = await import('../src/lib/storeAdminService');
  const tenant = await import('../src/lib/multiTenantService');
  const { fetchSuperAdminStores } = await import('../src/lib/superadminService');
  const { resolveStoreTemplate } = await import('../src/components/publicStore/storeTemplateSystem');
  const { normalizePlanId } = await import('../src/lib/storePlan');
  const devices = [new Map<string,string>(), new Map<string,string>()];
  const useDevice = (device: Map<string, string>) => {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
      getItem: (k: string) => device.get(k) ?? null,
      setItem: (k: string, v: string) => device.set(k, v),
      removeItem: (k: string) => device.delete(k),
    } });
    Object.defineProperty(globalThis, 'window', { configurable: true, value: {
      localStorage, dispatchEvent() {},
    } });
  };
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'window');
    Reflect.deleteProperty(globalThis, 'localStorage');
  });

  await t.test('Dos sesiones, planes distintos, caché anterior y tiendas sin plan', async () => {
    assert.equal(normalizePlanId(' Pro '), 'pro');
    for (const next of ['pro', 'free', 'basic', 'pro', null] as const) {
      plan = next;
      const expected = next ?? 'basic';
      for (const device of devices) {
        useDevice(device);
        const publicStore = await tenant.resolveStoreBySlug('Ejemplo');
        const panel = await tenant.resolveStoreById(id);
        const [portal] = await tenant.getPublicStores();
        const user = await tenant.resolveUserProfile('test', 'test@example.invalid');
        const [globalStore] = await fetchSuperAdminStores();
        assert.ok(publicStore && panel && portal && user.store && globalStore);
        for (const source of [publicStore, panel, portal, user.store, globalStore]) {
          assert.equal(source.plan_id, plan);
          assert.equal(admin.getStorePlan(source), expected);
          assert.equal(admin.isStorePaidPlan(source), expected !== 'free');
          assert.equal(admin.isStoreProPlan(source), expected === 'pro');
        }
        assert.equal(globalStore.subscription.planId, expected);
        assert.equal(globalStore.subscription.planName, { free: 'Free', basic: 'Basic', pro: 'Pro' }[expected]);
        const look = await admin.getStoreAppearance(panel);
        assert.equal(resolveStoreTemplate(publicStore, look), expected === 'pro' ? 's2' : 'free');
        assert.equal(resolveStoreTemplate(publicStore, { ...look, templateId: 's1' }), expected === 'free' ? 'free' : 's1');
        assert.equal(look.stories?.length, expected === 'pro' ? 1 : 0);
        assert.equal(look.banners?.length, expected === 'free' ? 0 : 1);
        device.set('maxinego_store_plan_' + id, next === 'free' ? 'basic' : 'pro');
      }
    }
    assert.equal(writes, 0);
  });

  await t.test('Un cambio de plan impide guardar con permisos anteriores', async () => {
    plan = 'pro';
    const store = (await tenant.resolveStoreById(id))!;
    const look = await admin.getStoreAppearance(store);
    plan = 'basic';
    assert.equal((await admin.saveStoreAppearance(store, look)).success, false);
    assert.equal(writes, 0);
    plan = 'pro';
    conflict = true;
    assert.equal((await admin.saveStoreAppearance(store, look)).success, false);
    assert.equal(writes, 1);
    conflict = false;
  });

  await t.test('Editar con un plan inferior conserva los ajustes inactivos y no escribe el plan', async () => {
    for (const next of ['free', 'basic', null] as const) {
      plan = next;
      const store = (await tenant.resolveStoreById(id))!;
      const look = await admin.getStoreAppearance(store);
      assert.equal((await admin.saveStoreAppearance(store, { ...look, templateId: 's3' })).success, false);
      assert.equal((await admin.saveStoreAppearance(store, { ...look, theme: 'light' })).success, true);
      assert.deepEqual(Object.keys(saved).sort(), ['appearance','updated_at']);
      for (const key of ['stories', 'brandPrimaryColor', 'templateId', 'customDomain', 'other'] as const) {
        assert.deepEqual(saved.appearance[key], appearance[key]);
      }
      if (next === 'free') assert.deepEqual(saved.appearance.banners, appearance.banners);
    }
    assert.equal(writes, 4);
  });
  await t.test('Una copia administrativa activa no sustituye una ausencia ni una consulta fallida', async () => {
    const { getSuperAdminStores } = await import('../src/lib/superadminService');
    useDevice(devices[0]);
    await fetchSuperAdminStores();
    assert.ok(getSuperAdminStores().some(s => s.slug === store.slug && s.status === 'activo'));
    try {
      assert.equal((await tenant.resolveStoreBySlug('Ejemplo'))?.id, id);
      publicRead = 'empty';
      assert.equal(await tenant.resolveStoreBySlug('ejemplo'), null);
      publicRead = 'offline';
      await assert.rejects(tenant.resolveStoreBySlug('ejemplo'), /verificar/);
      publicRead = 'active';
      assert.equal((await tenant.resolveStoreBySlug('ejemplo'))?.id, id);
    } finally {
      publicRead = 'active';
    }
  });
});
