# Tirce: apertura clínica controlada (candidata)

La migración prepara controles, no concede acceso por sí sola. No se cambia el plan, la base ni otro comercio. La clínica de Tirce permanece bloqueada hasta tres acciones separadas.

1. La profesional asignada y con doble factor vigente revisa el procedimiento clínico, confidencialidad, conservación, consentimiento y entrega de copias con el asesor correspondiente. La versión `TIRCE-SALUD-PRIV-1` identifica el protocolo revisado, no una certificación legal del proveedor. La profesional debe conservar su procedimiento y aviso/consentimiento firmado aplicable, así como formularios o documentos que el sistema todavía no soporte.
2. El administrador con doble factor registra evidencia de la recuperación aislada de la base y archivos actualizados y de custodia de la clave. El SHA-256 identifica la evidencia, no reemplaza su comprobación. No se ingresa una clave ni una contraseña en este control. La evidencia debe ser posterior a la preparación de los esquemas y no superar siete días al abrir.
3. El SuperAdmin autoriza explícitamente la apertura para Tirce. El servidor valida un solo profesional de nutrición, la identidad clínica individual verificada, MFA vigente, roles comerciales y piloto ausentes y la agenda activa autorizada; habilita cuenta y centro en una transacción. Otros centros continúan bloqueados. Los registros requieren una nueva sesión AAL2 creada después de la apertura. El bloqueo inmediato cierra localmente el acceso y desactiva la cuenta clínica sin borrar registros.

## Límites y revisión previa

- No es una certificación de conformidad legal ni un expediente médico oficial completo. La profesional debe confirmar qué documentación, identificación y firmas, retención, copias y consentimiento son necesarios para su ejercicio, y mantener los documentos exigidos fuera de este módulo si no están soportados.
- No se habilitan adjuntos clínicos, publicidad, mensajería con contenido clínico, IA clínica, cuentas compartidas, ni acceso SuperAdmin a historias.
- No se importan citas anteriores como expedientes. La atención de pacientes reales comienza solo después de autorización y validación documentada.
- El mecanismo de recuperación preserva los datos y archivos; el ensayo local comprueba esquema, datos y hashes, pero no reproduce todos los componentes administrados por Supabase ni sus permisos de entorno. Los permisos efectivos de producción se verifican separadamente.
- Referencias oficiales para revisar con el profesional y asesor local: Ministerio de Salud, Norma Técnica para el Manejo del Expediente Clínico; Ley 3131 del ejercicio profesional médico, en cuanto corresponda al ámbito de atención.

## Pruebas

Pruebas aisladas con PGlite y datos ficticios: bloqueo inicial, ningún centro externo habilitable, separación de revisores, evidencia de recuperación reciente, permisos denegados a roles no autorizados, apertura exacta, nueva sesión con TOTP, bloqueo y desactivación sin eliminar registros.
