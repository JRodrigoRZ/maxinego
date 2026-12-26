# Tirce · transición controlada de Servicios a Salud

Este candidato conserva el identificador, slug, diseño, plan y servicio actual de Tirce. No duplica el comercio ni crea otra base. No se cambia ningún comercio en la migración preparatoria.

## Orden de despliegue
1. Revisar y guardar la rama. Aplicar únicamente la migración preparatoria: crea dos tablas privadas con RLS, una función de control y protección de las futuras citas históricas. Sin inserción de datos ni cambio de rubro.
2. Publicar el frontend compatible con ambos rubros y verificar la portada personalizada, CTA de reserva y ruta existente antes de convertir.
3. Confirmación separada del administrador y del responsable del establecimiento: contacto oficial, privacidad de agenda, plan y efectos comerciales. SuperAdmin con MFA y sesión vigente revisa la elegibilidad y escribe la confirmación de conversión de Tirce. La comprobación se repite en la misma transacción. No se ofrece conversión genérica.
4. Verificar rubro Salud, identidad del comercio y acceso público, agenda administrativa y bloqueo clínico.

## Seguridad y alcance
- Precondiciones: Tirce activa Pro, un servicio y profesional con horario, contacto válido, sin citas pendientes/futuras, pedidos, productos físicos ni registros que requieren conciliación comercial. Si cambia cualquier condición, se aborta antes de convertir. Ventana transaccional breve, con timeout en bloqueos de escritura de agenda y tablas comerciales; no se ejecuta durante la preparación.
- La transición atómica conserva cada cita anterior y registra solo sus IDs como historial administrativo inmutable. No las transforma en pacientes ni les atribuye un consentimiento clínico retroactivo. No cambia su contenido.
- El formulario de nuevas citas usa consentimiento de Salud, sin cuenta, correo o notas; no graba nuevas solicitudes en almacenamiento local ni envía detalles clínicos por WhatsApp. El historial público de citas se sustituye por contacto directo opcional; el histórico administrativo sigue en el panel autorizado, solo lectura. Caché administrativa antigua se limpia únicamente al cargar Salud; no se borran registros de la base.
- Los permisos de Clientes, Fideliza y Referidos se desactivan mediante la función existente y quedan auditados. Agente Max no se habilita en Salud, por la protección aprobada. No se modifica el plan Pro. No se cambia ningún otro comercio ni se desbloquean expedientes. Se requiere autorización independiente para cuentas clínicas reales, revisión de privacidad y apertura de expedientes.
- La conversión es de sentido único con este control. No se promete una reversión automática; si se requiere regresar a Servicios, se diseña y verifica una reversión específica antes de tocar producción. La UI compatible con ambos rubros permite mantener la portada.

## Validación
Pruebas SQL aisladas con datos ficticios: migración sin mutación, MFA y rol, rechazo de conversiones directas, precondiciones y rollback, conservación de identidad y agenda, desactivación auditada, bloqueo del histórico, nuevas citas con consentimiento y otro comercio intacto. No equivalen a una carga concurrente real ni a un acto de atención clínica. No se registra información clínica real.
