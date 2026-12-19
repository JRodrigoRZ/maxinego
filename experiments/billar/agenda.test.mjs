import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';

const saturday = '2030-01-05';
const sunday = '2030-01-06';
const club = 'club-demo';
const otherClub = 'club-control';

test('PostgreSQL aislado: jornada nocturna y reservas por mesa física', async (t) => {
  // No remote connection, env configuration, credentials or personal data.
  const db = new PGlite({ extensions: { btree_gist } });
  t.after(() => db.close());
  await db.exec(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
  await db.exec(`
    INSERT INTO billar_pilot.mesas VALUES
      ('club-demo','01','Mesa 01'),('club-demo','02','Mesa 02'),
      ('club-control','01','Mesa 01');
    INSERT INTO billar_pilot.jornadas
      SELECT club, mesa, DATE '2030-01-05', TIME '15:00', TIME '03:00'
      FROM billar_pilot.mesas;
    CREATE ROLE visitante_piloto;
  `);

  const slots = async (mesa, dia = saturday, negocio = club) => (
    await db.query(
      `SELECT to_char(inicio, 'YYYY-MM-DD HH24:MI') AS inicio,
              to_char(fin, 'YYYY-MM-DD HH24:MI') AS fin, disponible
       FROM billar_pilot.disponibilidad($1,$2,$3,60) ORDER BY inicio`,
      [negocio, mesa, dia],
    )
  ).rows;
  const reserve = async (mesa, inicio, negocio = club, dia = saturday, id = randomUUID()) => (
    await db.query(
      `SELECT id, mesa, to_char(inicio, 'YYYY-MM-DD HH24:MI') AS inicio,
              to_char(fin, 'YYYY-MM-DD HH24:MI') AS fin, estado
       FROM billar_pilot.reservar($1,$2,$3,$4,$5,60)`,
      [id, negocio, mesa, dia, inicio],
    )
  ).rows[0];
  const at = (list, time) => list.find(s => s.inicio === time);

  await t.test('45 turnos, incluido el de las 21:00; el último empieza a las 02:00', async () => {
    const all = await slots('01');
    assert.equal(all.length, 45);
    assert.equal(at(all, saturday + ' 21:00').disponible, true);
    assert.deepEqual(all.at(-1), { inicio: sunday + ' 02:00', fin: sunday + ' 03:00', disponible: true });
    assert.deepEqual(await slots('01', sunday), []); // No jornada propia el domingo.
    await assert.rejects(reserve('01', sunday + ' 02:15'), { code: '22023' });
    await assert.rejects(reserve('01', sunday + ' 00:07'), { code: '22023' });
    await assert.rejects(reserve('03', saturday + ' 21:00'), { code: '22023' });
  });

  await t.test('guardar sábado 23:30 → domingo 00:30 y leer el ID por separado', async () => {
    const receipt = await reserve('01', saturday + ' 23:30');
    assert.deepEqual(receipt, {
      id: receipt.id, mesa: '01', inicio: saturday + ' 23:30', fin: sunday + ' 00:30', estado: 'pendiente',
    });
    const stored = await db.query(
      `SELECT id, to_char(lower(tramo), 'YYYY-MM-DD HH24:MI') AS inicio,
              to_char(upper(tramo), 'YYYY-MM-DD HH24:MI') AS fin
       FROM billar_pilot.agenda WHERE club=$1 AND mesa=$2 AND id=$3`,
      [club, '01', receipt.id],
    );
    assert.deepEqual(stored.rows, [{ id: receipt.id, inicio: receipt.inicio, fin: receipt.fin }]);
    await assert.rejects(reserve('01', saturday + ' 23:30', club, saturday, receipt.id), (error) =>
      ['23505', '23P01'].includes(error.code));
  });

  await t.test('solapamiento tras medianoche solo bloquea esa mesa y ese club', async () => {
    assert.equal(at(await slots('01'), sunday + ' 00:00').disponible, false);
    assert.equal(at(await slots('02'), sunday + ' 00:00').disponible, true);
    assert.equal(at(await slots('01', saturday, otherClub), sunday + ' 00:00').disponible, true);
    assert.equal(at(await slots('01'), sunday + ' 00:30').disponible, true);
    await assert.rejects(reserve('01', sunday + ' 00:00'), { code: '23P01' });
    assert.equal((await reserve('02', sunday + ' 00:00')).estado, 'pendiente');
    assert.equal((await reserve('01', sunday + ' 00:30')).estado, 'pendiente');
  });

  await t.test('bloqueos y solicitudes compiten; una rechazada libera el turno', async () => {
    const blockId = randomUUID();
    await db.query(
      "INSERT INTO billar_pilot.agenda VALUES ($1, $2, '02', tsrange($3,$4,'[)'), 'bloqueo')",
      [blockId, club, sunday + ' 01:30', sunday + ' 02:30'],
    );
    await assert.rejects(reserve('02', sunday + ' 02:00'), { code: '23P01' });
    await db.query("UPDATE billar_pilot.agenda SET estado='rechazada' WHERE id=$1", [blockId]);
    assert.equal((await reserve('02', sunday + ' 02:00')).fin, sunday + ' 03:00');
  });

  await t.test('dos solicitudes para el mismo tramo solo dejan una fila', async () => {
    // PGlite has a single backend, so this tests two competing submissions,
    // not two independent Postgres connections.
    const results = await Promise.allSettled([reserve('01', saturday + ' 21:00'), reserve('01', saturday + ' 21:00')]);
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
    assert.deepEqual(results.filter(r => r.status === 'rejected').map(r => r.reason.code), ['23P01']);
    const count = await db.query("SELECT count(*)::int FROM billar_pilot.agenda WHERE club=$1 AND mesa='01' AND lower(tramo)=$2", [club, saturday + ' 21:00']);
    assert.equal(count.rows[0].count, 1);
  });

  await t.test('sin acceso público directo a los registros del piloto', async () => {
    await db.exec('SET ROLE visitante_piloto');
    try {
      await assert.rejects(db.query('SELECT id FROM billar_pilot.agenda'), { code: '42501' });
    } finally {
      await db.exec('RESET ROLE');
    }
  });
});

test('una nueva sesión de base de datos recupera la reserva', async () => {
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = await mkdtemp(join(tmpdir(), 'maxinego-billar-'));
  const id = randomUUID();
  const options = { extensions: { btree_gist } };
  let db;
  try {
    db = new PGlite(dir, options);
    await db.exec(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
    await db.exec(`
      INSERT INTO billar_pilot.mesas VALUES ('club-demo','01','Mesa 01');
      INSERT INTO billar_pilot.jornadas VALUES
        ('club-demo','01','2030-01-05','15:00','03:00'),
        ('club-demo','01','2030-01-06','00:00','06:00');
    `);
    await db.query('SELECT * FROM billar_pilot.reservar($1,$2,$3,$4,$5,60)',
      [id, club, '01', saturday, saturday + ' 23:30']);
    await db.close();
    db = undefined;

    // Fresh connection with no browser/app cache and no reused DB session.
    db = new PGlite(dir, options);
    const record = await db.query(
      `SELECT id, mesa, estado,
              to_char(lower(tramo), 'YYYY-MM-DD HH24:MI') AS inicio,
              to_char(upper(tramo), 'YYYY-MM-DD HH24:MI') AS fin
       FROM billar_pilot.agenda WHERE club=$1 AND id=$2`,
      [club, id],
    );
    assert.deepEqual(record.rows, [{
      id, mesa: '01', estado: 'pendiente',
      inicio: saturday + ' 23:30', fin: sunday + ' 00:30',
    }]);
    // Even when the Sunday has its own opening, the reservation made on the
    // Saturday must also block the overlapping part of the Sunday schedule.
    await assert.rejects(
      db.query('SELECT * FROM billar_pilot.reservar($1,$2,$3,$4,$5,60)',
        [randomUUID(), club, '01', sunday, sunday + ' 00:00']),
      { code: '23P01' },
    );
  } finally {
    if (db) await db.close();
    await rm(dir, { recursive: true, force: true });
  }
});
