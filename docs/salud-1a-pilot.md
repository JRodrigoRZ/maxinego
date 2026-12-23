# MaxiNego Salud 1A: agenda piloto

## Alcance
- El sexto rubro `salud` se reserva en el enum de tiendas. El trigger rechaza creación o reclasificación hacia ese rubro mientras dure el piloto. No se convierte ninguna tienda existente.
- El panel autenticado muestra **Salud (piloto)** únicamente para el Laboratorio inactivo conocido, con acceso SuperAdmin o administración autorizada de ese Laboratorio. El servidor verifica nuevamente identidad, alcance y estado del comercio.
- Solicitudes de ejemplo sin cuenta del paciente, con cuatro especialidades y profesionales **ficticios predefinidos**, número de paciente automático, horarios demostrativos (lunes a viernes, 09:00–12:00 y 14:00–18:00, fechas civiles de Bolivia), duración 30/45 min. No hay entrada de nombres, teléfonos, correos, notas clínicas o archivos.
- Vista general diaria y agenda comparativa por profesional, bandeja de solicitudes, confirmación, rechazo, reprogramación sin duplicar, identidad verificada ficticia, llegada, no asistencia y atención realizada. Los roles recepción/profesional son **simulados**, no equivalen a perfiles clínicos reales.
- La persistencia es exclusiva de una tabla privada `maxinego_internal.salud_appointments_pilot` con RLS y sin grants directos. RPC autenticado con validación de tenant, estado, rol comercial, payload estricto, llave idempotente, revisión y bloqueo transaccional. Sin datos de catálogo, pedidos, clientes, pagos, citas comerciales ni Fideliza. Máximo 250 registros de prueba. No se precargan registros.
- Sin endpoint público, WhatsApp, correo, cobro, acceso de paciente, expedientes, IA, historias clínicas ni información de personas reales. No se modifica la agenda comercial de Servicios.

## Pruebas
`node --import tsx --test scripts/test-salud-agenda.ts`
`PGLITE_MODULE=/ruta/a/pglite/dist/index.js node scripts/check-salud-agenda-pilot-sql.mjs`

## Antes de liberar el rubro a comercios reales
Autorizar explícitamente una etapa posterior; adaptar el alta, catálogo, disponibilidad y citas a Salud con permisos distintos de Servicios; validar reglas de asistencia/reprogramación y horarios reales; evitar notas clínicas y caché de datos sensibles; revisar privacidad, consentimiento y límites del aviso WhatsApp, seguridad y respaldo. Identidad y permisos de personal sanitario reales, expediente aislado, auditoría y conservación se diseñarán en Salud 1B. No usar este piloto para atención de pacientes.

## Avisos bidireccionales de WhatsApp (piloto)
Después de registrar la solicitud, se presenta el texto que el paciente enviaría al profesional elegido, indicando fecha, hora de Bolivia y referencia ficticia, pendiente de confirmación. Tras confirmar en recepción o como profesional simulado, se presenta la respuesta administrativa al paciente con fecha y hora **confirmadas**; una reprogramación confirmada actualiza el texto. La vista también se puede consultar desde una cita confirmada. Ambos botones únicamente simulan el aviso, sin abrir WhatsApp, enviar o registrar un mensaje externo.

En la liberación real, validar por separado el teléfono oficial publicado del profesional (o contacto autorizado del centro) y el número aportado/verificado del paciente. Abrir el WhatsApp del destinatario con el texto prellenado solo mediante acción explícita del remitente, quien confirma el envío. No transmitir información clínica ni confundir abrir WhatsApp con entrega del mensaje. La notificación no crea otra cita, no modifica su estado y no es la fuente de confirmación: la cita debe estar registrada primero en el servidor.
