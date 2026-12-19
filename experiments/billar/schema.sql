-- Prototype for a disposable database. Not a MaxiNego/Supabase migration.
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE SCHEMA billar_pilot;
REVOKE ALL ON SCHEMA billar_pilot FROM PUBLIC;

CREATE TABLE billar_pilot.mesas (
  club text NOT NULL,
  mesa text NOT NULL,
  nombre text NOT NULL,
  PRIMARY KEY (club, mesa)
);

-- One opening window, on the day when the business opens.
-- A close earlier than the opening belongs to the following day.
CREATE TABLE billar_pilot.jornadas (
  club text NOT NULL,
  mesa text NOT NULL,
  dia date NOT NULL,
  abre time NOT NULL,
  cierra time NOT NULL,
  FOREIGN KEY (club, mesa) REFERENCES billar_pilot.mesas,
  PRIMARY KEY (club, mesa, dia),
  CHECK (abre <> cierra AND abre < TIME '24:00' AND cierra < TIME '24:00')
);

-- A confirmed/pending booking and an operator block compete for the same
-- physical resource. [start,end) allows another booking exactly at the end.
CREATE TABLE billar_pilot.agenda (
  id uuid PRIMARY KEY,
  club text NOT NULL,
  mesa text NOT NULL,
  tramo tsrange NOT NULL,
  estado text NOT NULL CHECK (estado IN ('pendiente', 'confirmada', 'bloqueo', 'rechazada')),
  FOREIGN KEY (club, mesa) REFERENCES billar_pilot.mesas,
  CHECK (NOT isempty(tramo) AND NOT lower_inf(tramo) AND NOT upper_inf(tramo)
    AND lower_inc(tramo) AND NOT upper_inc(tramo)),
  EXCLUDE USING gist (club WITH =, mesa WITH =, tramo WITH &&)
    WHERE (estado IN ('pendiente', 'confirmada', 'bloqueo'))
);

-- Civil timestamps (America/La_Paz), never the browser/device time zone.
-- Starts are anchored to the opening date; a closed next day does not hide
-- the part of the preceding business day that falls after midnight.
CREATE FUNCTION billar_pilot.turnos(p_club text, p_mesa text, p_dia date, p_duracion integer)
RETURNS TABLE (inicio timestamp, fin timestamp)
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT g.inicio, g.inicio + make_interval(mins => p_duracion)
  FROM billar_pilot.jornadas j
  CROSS JOIN LATERAL generate_series(
    j.dia + j.abre,
    j.dia + j.cierra + CASE WHEN j.cierra < j.abre THEN INTERVAL '1 day' ELSE INTERVAL '0' END
      - make_interval(mins => p_duracion),
    INTERVAL '15 minutes'
  ) g(inicio)
  WHERE j.club = p_club AND j.mesa = p_mesa AND j.dia = p_dia
    AND p_duracion BETWEEN 15 AND 180 AND p_duracion % 15 = 0
  ORDER BY g.inicio
$$;

CREATE FUNCTION billar_pilot.disponibilidad(p_club text, p_mesa text, p_dia date, p_duracion integer)
RETURNS TABLE (inicio timestamp, fin timestamp, disponible boolean)
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT t.inicio, t.fin, NOT EXISTS (
    SELECT 1 FROM billar_pilot.agenda a
    WHERE a.club = p_club AND a.mesa = p_mesa
      AND a.estado IN ('pendiente', 'confirmada', 'bloqueo')
      AND a.tramo && tsrange(t.inicio, t.fin, '[)')
  )
  FROM billar_pilot.turnos(p_club, p_mesa, p_dia, p_duracion) t
$$;

-- No success without a committed INSERT/receipt. On a conflict the driver
-- receives PostgreSQL 23P01; the read path is not the write-side guarantee.
CREATE FUNCTION billar_pilot.reservar(
  p_id uuid, p_club text, p_mesa text, p_dia date, p_inicio timestamp, p_duracion integer
)
RETURNS TABLE (id uuid, mesa text, inicio timestamp, fin timestamp, estado text)
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog AS $$
DECLARE
  hora_fin timestamp;
BEGIN
  SELECT t.fin INTO hora_fin
  FROM billar_pilot.turnos(p_club, p_mesa, p_dia, p_duracion) t
  WHERE t.inicio = p_inicio;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Horario fuera de jornada';
  END IF;

  RETURN QUERY
  INSERT INTO billar_pilot.agenda AS a (id, club, mesa, tramo, estado)
  VALUES (p_id, p_club, p_mesa, tsrange(p_inicio, hora_fin, '[)'), 'pendiente')
  RETURNING a.id, a.mesa, lower(a.tramo), upper(a.tramo), a.estado;
END;
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA billar_pilot FROM PUBLIC;
