# Piloto aislado · Reservas de mesas que cruzan medianoche

La agenda publicada en la revisión base `4271565` parte de las horas de apertura y cierre del mismo día. Al ejecutar su generador con jornada 15:00–03:00 y duración de una hora, dio **0 turnos**, frente a 32 para el control 15:00–23:45. Se reprodujo con datos ficticios, sin acceder a tiendas ni a Supabase.

Este piloto implementa la alternativa para **mesas físicas**, no profesionales renombrados. Se reserva por club y mesa. Las horas son civiles de Bolivia y se guardan con fecha y hora de inicio y fin; una jornada se identifica por la fecha de apertura. El solapamiento se comprueba en PostgreSQL también al guardar, no solo al dibujar el calendario. Una reserva pendiente, una confirmada y un bloqueo compiten por la misma mesa. El extremo final de un turno queda libre para el siguiente. Si el domingo no tiene jornada propia, la madrugada de la jornada del sábado igual está disponible.

## Cómo verificar

Dentro de esta carpeta: `npm ci` y `npm test` con Node 20 o posterior. La dependencia queda acotada al experimento. Se ejecuta PostgreSQL embebido (PGlite) en memoria o en un directorio temporal; la prueba no consulta variables de entorno ni conecta con servicios externos. No se necesita una cuenta, una clave, un comercio o Supabase.

Escenario: sábado 5 de enero de 2030, apertura 15:00 y cierre domingo 03:00. Resultados esperados:

- Aparecen 45 inicios de una hora cada 15 minutos. 21:00 está disponible; 02:00 es el último; 02:15 se rechaza.
- Una solicitud para Mesa 01 de sábado 23:30 a domingo 00:30 devuelve su ID y estado pendiente. Tras cerrar y reabrir la base, una nueva sesión recupera el mismo ID y las dos fechas.
- A las 00:00, Mesa 01 está bloqueada y Mesa 02 sigue libre. En Mesa 01 se puede volver a reservar a las 00:30; otro club conserva su disponibilidad.
- Un bloqueo también impide guardar una cita solapada. Dos solicitudes al mismo tramo dejan una sola fila; este ensayo usa una sola instancia embebida, no dos conexiones simultáneas.
- El esquema del piloto no admite acceso público directo.

## Límite del piloto

Estos archivos son un experimento, no una migración de Supabase. No están conectados a la web, al panel de MaxiNego ni a WhatsApp; tampoco cambian la agenda de profesionales o las tiendas existentes. El piloto recibe una fecha de jornada y no pretende implementar reglas comerciales de reserva anticipada, cancelaciones, clientes o roles reales.

Para integrar: elegir un comercio ficticio de billar y una base de pruebas distinta de CentralBo; mapear el club a su tenant autenticado; mantener un directorio de mesas; exponer disponibilidad sin datos de clientes; incorporar credenciales y permisos de propietario en el servidor; conectar la interfaz pública y el panel. En staging, probar dos conexiones que escriben al mismo tiempo, el ID del comprobante leído desde un panel en otra sesión y el manejo de fallo de escritura. No publicar hasta verificar esos pasos.
