# Salud 1C — Cierre del piloto y protección operativa

Salud 1B y 1C solo para el Laboratorio, sin datos de pacientes reales ni altas comerciales de Salud. Prueba funcional de recepción, nutrición, odontología, medicina y estética médica con cuentas ficticias e individuales. No se crea otro proyecto Supabase.

## Protección 1C

`supabase/migrations/20261223134228_salud_1c_pilot_protection.sql` exige el Laboratorio inactivo y la versión exacta del cuerpo RPC 1B (MD5 31acaa1a69d7f3deab52b00bb7c7b9ca). Agrega dos tablas privadas RLS sin permisos directos para anon, authenticated, ni service_role. Un interruptor de emergencia administrado por el operador autorizado de base de datos permite suspender *todas* las solicitudes clínicas; no altera fichas, consultas, derivaciones, agenda comercial ni otros módulos. Cada solicitud clínica adquiere un bloqueo compartido sobre el estado para serializar con cambios de control. Estado faltante: denegación. La bitácora de bloqueo es de solo adición y registra la función de BD que ejecuta el cambio, no una identidad humana verificada. El administrador postgres debe quedar bajo custodia individual; RLS no protege frente a un administrador de infraestructura privilegiado.

El estado inicial sigue abierto SOLO para el piloto ficticio. La puerta de altas reales permanece cerrada. No se crea interfaz SuperAdmin para acceder a historias, ni API pública para interrumpir servicios. El bloqueo no cambia las sesiones del resto del sistema; la UI no puede recuperar datos en solicitudes nuevas. **Una página ya abierta puede conservar información en memoria hasta que se despeje, recargue o vuelva a consultar; no equivale a borrado remoto.** Para un incidente, revocar las sesiones clínicas por Auth oficial y cerrar dispositivos autorizados; la interfaz no debe conservar información fuera de la sesión. Antes de alta real, implementar expiración por inactividad en cliente y servidor, auditoría operativa y política de gestión de incidentes.

### Operación manual posterior a aprobación de migración
Revisar que el rol y proyecto sean los autorizados. Operaciones acotadas por ID fijo:
```sql
-- Detener operaciones ante incidente, sin borrar información.
update salud_private.pilot_protection set locked=true, reason='security_incident'
where centre_id='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12' and not locked;
-- Inspeccionar estado; no acceder a datos de pacientes.
select locked,reason,changed_at from salud_private.pilot_protection
where centre_id='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12';
-- Reabrir solo tras revisión documentada y autorización.
update salud_private.pilot_protection set locked=false, reason='review_complete'
where centre_id='87ca8cfb-2597-4cd3-9bd2-b75530c2ca12' and locked;
```
No usar reset, drop ni restore contra producción. Este interruptor no sustituye la revocación individual ni la custodia de llaves.

### Verificación
`scripts/check-salud-protection-pilot-sql.mjs` ejecuta migraciones 1A/1B y el candidato en PGlite aislado. 107 comprobaciones aprobadas: 73 de recorrido integral y 34 adicionales de control/accesos/respaldo. Simula claims de Auth exclusivamente en la base local; las pruebas de MFA y flujo en navegador real de 1B ya se realizaron. Prueba de restauración cifrada AES-256-GCM de la base sintética en entorno local: manipulación rechazada; seis huellas de datos coinciden; conserva bloqueo y no reabre derivación revocada. No es una copia ni restauración de CentralBo. No se han probado varias conexiones de Postgres concurrentes reales; realizar prueba específica antes de habilitar pacientes reales.

## Respaldo operativo (preparado, no ejecutado)

En un proyecto Supabase del plan Free, es necesaria una estrategia de respaldo independiente. Los dumps SQL no contienen los archivos Storage. Un respaldo de sólo Salud no permite recuperar FK de Auth ni dependencias con el comercio y cita; la copia integral debe contemplar roles/esquemas/datos, migraciones publicadas, metadatos y archivos Storage, configuración de servicios (no secretos dentro del repositorio), inventario de permisos y procedimientos de restablecimiento. Verificar explícitamente auth y storage gestionados porque el CLI filtra ciertos esquemas y configuraciones. No copiar contenidos clínicos al comercio, Gemini, WhatsApp, Slack o GitHub.

1. **Destino:** directorio cifrado controlado por propietario y segunda copia cifrada fuera de la misma máquina, con acceso exclusivo. No publicar ni guardar dumps en GitHub o chat. Custodia de clave de cifrado separada de copias, recuperación de clave verificada. Acordar destino y custodia antes del primer dump real.
2. **Extracción:** autorización del propietario, conexión a CentralBo validada por ID/motor, SSL y permisos mínimos viables. Usar Supabase CLI oficial versión verificada, flags de ayuda, exportar roles, esquema, datos por separado; incorporar inventario de migraciones, customizaciones Auth/Storage y archivos Storage por API oficial. No poner password SQL ni tokens en comandos, logs o texto; usar canal/configuración autorizada con secretos, sin resetear contraseñas sin aprobación. No ejecutar comandos contra producción que restauren o modifiquen información. Revisar consistencia entre objetos/metadata; preferir ventana tranquila, comprobar snapshot y hashes antes/después.
3. **Cifrado:** desde el principio carpeta temporal privada y almacenamiento cifrado; empaquetar con herramienta auditada (p.ej. age con clave pública del destinatario), manifiesto de integridad, fecha, conteos, versión y hash de archivos. Eliminar temporal de manera segura según soporte del medio; SSD no garantiza destrucción por sobrescritura. No guardar llave privada junto a copia. Nunca publicar artefactos sin cifrar.
4. **Frecuencia objetivo, aún propuesta:** diaria y antes de migración crítica; objetivo de pérdida máxima de 24 horas (RPO), objetivo de recuperación <4 horas a medir (RTO). Copias operativas rotativas 7 diarias y 4 semanales *como propuesta para el respaldo, no plazo de eliminación de expediente médico*. Ajustar a necesidades clínicas y norma con profesional. Verificar éxito y antigüedad, alertar si falla; no confundir backup con alta disponibilidad.
5. **Restauración:** simulacro inicial en PostgreSQL/Supabase local aislado, sin contratar un segundo proyecto; acceso restringido, sin red de salida ni endpoints públicos, sin notificaciones/Edge Functions activas, sin reutilizar tokens de producción. Usar datos ficticios o sanitizados siempre que el objetivo lo permita. Si se requiere verificar una copia real, obtener autorización expresa antes de restaurarla en entorno aislado y cifrado. Comparar roles, RLS, FKs, registros/hashes, archivos y permisos, MFA/estado de sesiones, integridad de expedientes y la no reapertura de derivaciones revocadas; registrar tiempos y resultado. Restauración de producción solo con confirmación explícita e incidente documentado.
6. **Antes de pacientes reales:** norma boliviana revisada por profesional jurídico y responsable sanitario (quién custodia expedientes, consentimiento y derecho de copia, conservación/aplicación de ley, accesos y baja de profesionales); autenticación individual con MFA, política de expiración e incidentes, consentimiento real sin datos de salud por WhatsApp, historias no vinculadas a CRM ni IA; cifrado y llaves, archivos privados si se aprueban, respaldo real recuperable, entorno de ensayo y revisión de seguridad. Las exportaciones clínicas contienen información altamente sensible. Conservar 1B y 1C como piloto hasta superar estos controles.

Fuentes oficiales:
- https://supabase.com/docs/guides/platform/backups
- https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore
- https://supabase.com/kb/faqs/platform/free-plan-backups
- https://www.minsalud.gob.bo/images/Documentacion/redes_salud/NORMA%20TECNICA%20PARA%20EL%20MANEJO%20DEL%20EXPEDIENTE%20CLINICO.pdf

No se declara cumplimiento clínico/legal integral. Ningún plazo clínico se fija sin revisión local.


Migración 1C aplicada en CentralBo con verificación de permisos y preservación de registros; no se activó el bloqueo de emergencia en producción. El respaldo integral real todavía requiere destino, custodia y ensayo recuperable.
