import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup as render } from 'react-dom/server';
import { createHash } from 'node:crypto';
import type { StoreStatistics, Store } from '../src/types';

const tenant = '11111111-1111-4111-8111-111111111111';
const summary: StoreStatistics = { todayVisits: 1, last7DaysVisits: 3, last30DaysVisits: 7, convertedVisits: 2, conversionRate: 28.6,
  mostViewedProducts: [{ id: 'item-1', name: 'Ficha ficticia', views: 2 }], totalOrders: 7, completedOrders: 1, completedAmount: 100, appointments: 3 };

test('Estadísticas: lectura íntegra de estados, sin datos personales ni escrituras', async t => {
  process.env.VITE_SUPABASE_URL = 'https://statistics.invalid';
  process.env.VITE_SUPABASE_ANON_KEY = 'test';
  const { getOrderBreakdown, getAppointmentBreakdown } = await import('../src/lib/storeStatisticsActivity');
  const { getStoreStatistics } = await import('../src/lib/storeAdminService');
  let mode = 'ok', rpc: unknown = summary;
  const orders = ['pendiente', 'recibido', 'pagado', 'en_preparacion', 'despachado', 'completado', 'cancelado'];
  const appointments = ['pending', 'confirmed', 'rejected'];
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    const url = new URL(String(input));
    assert.equal(url.host, 'statistics.invalid');
    if (url.pathname.endsWith('/rpc/store_analytics')) {
      assert.equal(init.method, 'POST'); // función STABLE de solo lectura
      assert.deepEqual(JSON.parse(String(init.body)), {p_tenant_id:tenant});
      return Response.json(rpc);
    }
    calls++;
    assert.equal(init.method, 'GET');
    assert.equal(url.searchParams.get('tenant_id'), 'eq.' + tenant);
    assert.equal(url.searchParams.get('select'), 'id,tenant_id,status');
    const statuses = url.pathname.endsWith('/orders') ? orders : appointments;
    const start = Number(url.searchParams.get('offset'));
    if (mode === 'error' && start > 0) return Response.json({message:'fallo'}, {status:403});
    const page = statuses.slice(start, start + 2).map((status,i)=>({id:String(start+i), tenant_id:tenant, status}));
    if (mode === 'mismatch' && start === 0) page[0].tenant_id='otro-comercio';
    if (mode === 'unknown' && start === 0) page[0].status='inventado';
    return Response.json(page,{headers:{'Content-Range':(page.length?start+'-'+(start+page.length-1):'*')+'/'+statuses.length}});
  });
  const signal = new AbortController().signal;
  assert.deepEqual(await getOrderBreakdown(tenant, summary, signal), { attention:2, progress:3, completed:1, cancelled:1 });
  assert.deepEqual(await getAppointmentBreakdown(tenant, summary, signal), { pending:1, confirmed:1, rejected:1 });
  assert.equal(calls,6);
  for (mode of ['error','mismatch','unknown']) {
    await assert.rejects(getOrderBreakdown(tenant, summary, signal));
    await assert.rejects(getAppointmentBreakdown(tenant, summary, signal));
  }
  mode='ok';
  await assert.rejects(getOrderBreakdown(tenant,{...summary,completedOrders:2},signal),/cambió/);
  await assert.rejects(getAppointmentBreakdown(tenant,{appointments:4},signal),/cambió/);
  for (const invalid of [{ ...summary, todayVisits:4 }, {...summary, completedOrders:8}, {...summary, completedAmount:-1}]) {
    rpc=invalid;
    await assert.rejects(getStoreStatistics(tenant),/verificar/);
  }
  rpc=summary;
  assert.equal((await getStoreStatistics(tenant)).conversionRate,28.6);
});

test('Cada rubro prioriza sus propios indicadores, sin inventar ingresos por citas', async () => {
  const { StatisticsReport } = await import('../src/components/storeadmin/StoreAdminEstadisticas');
  for(const [type,label] of [['general','Productos más consultados'],['moda','Prendas y productos más consultados'],['restaurante','Platillos y productos más consultados'],['servicios','Servicios y productos más consultados']] as const){
    const html=render(h(StatisticsReport,{stats:summary,storeType:type,orderBreakdown:{attention:2,progress:3,completed:1,cancelled:1},appointmentBreakdown:{pending:1,confirmed:1,rejected:1}}));
    assert.ok(html.includes(label));
    assert.match(html,/Importe de pedidos completados/);
    assert.match(html,/Ticket promedio/);
    assert.match(html,/Bs 100/);
    assert.match(html,/Confirmar una cita no registra un cobro/);
    assert.equal(html.indexOf('aria-label="Historial de citas"') < html.indexOf('aria-label="Historial de pedidos"'),type==='servicios');
  }
  const shop=render(h(StatisticsReport,{stats:{...summary,appointments:0},storeType:'restaurante'}));
  assert.doesNotMatch(shop,/Historial de citas/);
  const failed=render(h(StatisticsReport,{stats:summary,storeType:'servicios',orderBreakdown:'error',appointmentBreakdown:'error'}));
  assert.match(failed,/No se pudo verificar el desglose/);
  assert.doesNotMatch(failed,/>Pendientes<|>Por atender</);
});

test('Matriz Basic/Pro: modelos reales por rubro y acceso anterior conservado', async () => {
  const { getIndustryTemplates, isTemplateAllowedForPlan, resolveStoreTemplate } = await import('../src/components/publicStore/storeTemplateSystem');
  const { getStorePlan } = await import('../src/lib/storePlan');
  const { canUseAgenteMax } = await import('../src/lib/agenteMaxAccess');
  const { isStorePaidPlan } = await import('../src/lib/storeAdminService');
  const legacy = new Set([createHash('sha256').update(tenant).digest('hex')]);
  for (const industry of ['general','gastronomia','moda','servicios','billar'] as const) {
    const templates=getIndustryTemplates(industry);
    for (const plan of ['basic','pro'] as const) {
      assert.equal(templates.filter(x=>isTemplateAllowedForPlan(x.id,plan,industry)).length,plan==='basic'?2:industry==='gastronomia'?8:4);
      assert.equal(getStorePlan({plan_id:plan}),plan);
      assert.equal(isStorePaidPlan({plan_id:plan} as Store),true);
    }
  }
  const old={id:tenant,status:'activo',plan_id:'basic'};
  assert.equal(await canUseAgenteMax(old,legacy),true);
  assert.equal(await canUseAgenteMax({...old,id:'22222222-2222-4222-8222-222222222222'},legacy),false);
  assert.equal(await canUseAgenteMax({...old,id:'22222222-2222-4222-8222-222222222222',plan_id:'pro'},legacy),true);
  assert.equal(await canUseAgenteMax({...old,status:'suspendido',plan_id:'pro'},legacy),false);
  assert.equal(resolveStoreTemplate({id:tenant,plan_id:'basic',store_type:'servicios'} as Store,{templateId:'s2'} as any),'free');
});

test('La galería informa los modelos habilitados reales de gastronomía', async () => {
  const { StoreTemplateGallery } = await import('../src/components/storeadmin/StoreTemplateGallery');
  const store = {id:tenant, name:'Restaurante ficticio', slug:'ficticio', store_type:'restaurante', status:'activo', plan_id:'basic'} as Store;
  const appearance={theme:'dark',templateId:'free',brandPrimaryColor:'#1769FF'} as any;
  const html=(plan:'basic'|'pro')=>render(h(StoreTemplateGallery,{store:{...store,plan_id:plan},appearance,onSelectTemplate(){},onProAttempt(){},onUpdateAppearance:async()=>false}));
  assert.match(html('basic'),/2 modelos base/);
  assert.match(html('basic'),/6 modelos adicionales/);
  assert.match(html('pro'),/8 modelos especiales/);
});
