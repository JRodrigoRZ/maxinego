import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { canUseAgenteMax, canUseAgenteMaxPro } from '../src/lib/agenteMaxAccess';

const legacy = '11111111-1111-4111-8111-111111111111';
const fresh = '22222222-2222-4222-8222-222222222222';
const legacyFixtures = new Set([createHash('sha256').update(legacy).digest('hex')]);

test('Preserva el acceso anterior y concede acceso Pro para cualquier plazo', async () => {
  for (const plan_id of ['basic', 'free', null, undefined]) {
    assert.equal(await canUseAgenteMax({ id: legacy, status: 'activo', plan_id }, legacyFixtures), true);
    assert.equal(await canUseAgenteMax({ id: fresh, status: 'activo', plan_id }, legacyFixtures), false);
  }
  for (const period of [1, 6, 12]) {
    const shop = { id: fresh, status: 'activo', plan_id: 'pro', period };
    assert.equal(await canUseAgenteMax(shop, legacyFixtures), true);
    assert.equal(canUseAgenteMaxPro(shop), true);
  }
  assert.equal(await canUseAgenteMax({ id: legacy, status: 'inactivo', plan_id: 'pro' }, legacyFixtures), false);
  assert.equal(await canUseAgenteMax({ id: legacy, status: 'prueba', plan_id: 'basic' }, legacyFixtures), true);
  assert.equal(await canUseAgenteMax({ id: fresh, status: 'prueba', plan_id: 'basic' }, legacyFixtures), false);
  assert.equal(await canUseAgenteMax({ id: fresh, status: 'prueba', plan_id: 'pro' }, legacyFixtures), true);
});

test('La API aplica el plan leído de la tienda antes de procesar el mensaje', async t => {
  process.env.VITE_SUPABASE_URL = 'https://fixtures.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'synthetic';
  let shop: Record<string, string | null> = { id: fresh, status: 'activo', store_type: 'general', plan_id: 'basic' };
  let queries = 0;
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    ++queries;
    assert.equal(url.origin, 'https://fixtures.invalid');
    assert.equal(url.pathname, '/rest/v1/stores');
    assert.ok(url.searchParams.get('select')?.split(',').map(s => s.trim()).includes('plan_id'));
    return Response.json([shop]);
  });
  const { default: chat } = await import('../api/chat');
  const ask = () => chat({method:'POST',body:{tenantId:fresh, message:'¿Cómo pago?', plan_id:'pro'}},
    {setHeader(){},status(code:number){return {json:(body:any)=>({code,body})};}});
  assert.equal((await ask()).code,403);
  assert.equal(queries,1);
  shop = {...shop,plan_id:'pro'};
  const allowed = await ask();
  assert.equal(allowed.code,200);
  assert.match(allowed.body.reply,/No pude confirmar métodos de pago/);assert.equal(allowed.body.previewQR,false);
  shop = {...shop,status:'inactivo'};
  assert.equal((await ask()).code,403);
  assert.equal(queries,3);
});
