// node --import tsx --test scripts/test-commercial-clock.ts
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { bookingClock } from '../src/lib/bookingTime';
import type { Store, StoreScheduleDay } from '../src/types';

process.env.VITE_SUPABASE_URL = 'https://commercial-clock.invalid';
process.env.VITE_SUPABASE_ANON_KEY = 'test';

test('Horarios comerciales y reloj de 24 horas comparten el día y minuto de Bolivia', async t => {
  const { DEFAULT_WEEK_SCHEDULE, calculateScheduleStatus, getStoreSchedule, saveStoreSchedule } =
    await import('../src/lib/storeAdminService');
  const { MiTiendaHorarios } = await import('../src/components/storeadmin/MiTiendaHorarios');
  const schedule = structuredClone(DEFAULT_WEEK_SCHEDULE);
  const original = structuredClone(schedule);
  const store = {
    id: '11111111-1111-4111-8111-111111111111', name: 'Comercio ficticio', slug: 'ejemplo',
    store_type: 'restaurante', status: 'activo', logo_url: null, created_at: '', updated_at: '',
  } as Store;
  const scenarios = [
    ['2026-12-22T03:36:00Z', '23:36', false, 'Próxima apertura: mañana a las 08:30'],
    ['2026-12-22T04:00:00Z', '00:00', false, 'Abre hoy a las 08:30'],
    ['2026-12-22T12:29:00Z', '08:29', false, 'Abre hoy a las 08:30'],
    ['2026-12-22T12:30:00Z', '08:30', true, 'Cierra hoy a las 13:00'],
    ['2026-12-22T16:00:00Z', '12:00', true, 'Cierra hoy a las 13:00'],
    ['2026-12-22T17:01:00Z', '13:01', false, 'Abre hoy a las 15:30'],
    ['2026-12-22T19:30:00Z', '15:30', true, 'Cierra hoy a las 20:30'],
    ['2026-12-23T00:31:00Z', '20:31', false, 'Próxima apertura: mañana a las 08:30'],
  ] as const;
  let now = Date.parse(scenarios[0][0]);
  t.mock.method(Date, 'now', () => now);
  const oldZone = process.env.TZ;
  t.after(() => { if (oldZone === undefined) delete process.env.TZ; else process.env.TZ = oldZone; });
  for (const tz of ['America/La_Paz', 'UTC', 'Asia/Tokyo']) {
    process.env.TZ = tz;
    await t.test('Mismo resultado en dispositivo '+tz, () => {
      for (const [instant, time, isOpenNow, nextOpeningInfo] of scenarios) {
        now = Date.parse(instant);
        const clock = bookingClock();
        assert.equal(clock.time,time);
        const status = calculateScheduleStatus(schedule);
        assert.equal(status.isOpenNow,isOpenNow,instant);
        assert.equal(status.nextOpeningInfo,nextOpeningInfo,instant);
        assert.deepEqual(calculateScheduleStatus(schedule,clock),status);
        const html = renderToStaticMarkup(createElement(MiTiendaHorarios, {store}));
        assert.ok(html.replace(/<!--.*?-->/g,'').includes('Hora local (Bolivia): '+time),html.match(/Hora local.{0,60}/g)?.join());
        assert.ok(html.includes(status.statusLabel),status.statusLabel);
        assert.ok(html.includes(nextOpeningInfo),nextOpeningInfo);
        assert.ok(html.includes('value="15:30"'));
        assert.ok(html.includes('value="20:30"'));
        assert.doesNotMatch(html,/a\.\s*m\.|p\.\s*m\./);
      }
      assert.deepEqual(schedule,original);
    });
  }

  await t.test('Guardado y lectura de turnos permanecen en HH:mm, sin conversiones', async () => {
    let remote: StoreScheduleDay[] = structuredClone(schedule);
    let writes = 0;
    t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
      const url = new URL(String(input));
      assert.equal(url.host,'commercial-clock.invalid');
      assert.equal(url.pathname,'/rest/v1/stores');
      assert.equal(url.searchParams.get('id'),'eq.'+store.id);
      if (init.method === 'PATCH') {
        writes++;
        const payload = JSON.parse(String(init.body));
        assert.deepEqual(Object.keys(payload).sort(),['schedule','updated_at']);
        remote = payload.schedule;
        return Response.json([{id:store.id}]);
      }
      assert.equal(init.method,'GET');
      return Response.json([{id:store.id,schedule:remote}]);
    });
    const edited=structuredClone(schedule);
    edited[0].periods[1]={open:'18:00',close:'23:59'};
    assert.deepEqual(await getStoreSchedule(store.id),schedule);
    assert.equal(writes,0);
    assert.equal((await saveStoreSchedule(store.id,edited)).success,true);
    assert.equal(writes,1);
    assert.deepEqual(await getStoreSchedule(store.id),edited);
    assert.deepEqual(remote,edited);
  });
});
