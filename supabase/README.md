# Maxinego · Estructura de Supabase

Referencia de CentralBo tomada el 18 de diciembre de 2026 en PostgreSQL 17.6. Esta revisión documenta el esquema existente. **No hay que aplicar una migración en producción.**

## Qué archivo usar

| Archivo | Uso |
|---|---|
| [01_schema.sql](01_schema.sql) | Definición consolidada para revisar y ensayar exclusivamente sobre una base vacía. Se detiene si hay tablas, vistas o secuencias en `public`. Termina con `ROLLBACK` para descartar el ensayo. |
| [04_validation_tests.sql](04_validation_tests.sql) | Una consulta de solo lectura para contrastar el catálogo y la configuración de los buckets. Cada fila devuelta señala un control que se debe revisar. Cero filas significa que estos controles concretos coinciden. No certifica todos los detalles de cada función o política. |
| [historico/](historico/) | Copias sin cambios de los 18 SQL anteriores, archivadas como texto para conservar su historia. No ejecutar. Incluyen definiciones incompatibles con el esquema vigente y una prueba antigua que escribía datos. |

El SQL de referencia exige Auth y Storage, sus roles y funciones, PostgreSQL 17 o posterior y permisos para crear los objetos de plataforma que falten. El disparador de eventos de RLS y su función se conservan si ya existen. Los buckets se administran por Storage. El verificador especifica la configuración de los cuatro sin escribir directamente en tablas del servicio.

## Cambios que recoge la referencia

- Diez tablas con RLS y 108 columnas, seis tipos enumerados, 40 restricciones de clave, unicidad o validación y 38 índices, incluidos los 13 implícitos de claves primarias y unicidad.
- Ocho funciones de `public`, once disparadores de tabla, un disparador de eventos, 37 políticas de aplicación y nueve de `storage.objects`.
- `stores.plan_id` permite nulos históricos. Dos disparadores exigen un plan válido y una operación autorizada al insertar o cambiarlo. El esquema no rellena valores históricos.
- Los profesionales y las promociones no tienen una política de lectura anónima directa. Los campos opcionales de profesionales admiten nulos. La modificación de profesionales distingue al administrador del personal de la tienda.
- La reserva utiliza el bloqueo por profesional y fecha de la función activa y devuelve la fila insertada. Las concesiones representan el catálogo observado, incluidos los permisos de ejecución de `create_appointment_atomic` para `anon`, `authenticated` y `service_role`. El endurecimiento de permisos requiere una revisión aparte. No se ha cambiado ningún privilegio de producción.
- Los permisos de imágenes, comprobantes y métricas reflejan el catálogo actual. No se incorporan las políticas antiguas de modificación de imágenes ni la función retirada `is_tenant_member`.

## Comprobación y próximos cambios

Se compararon las definiciones del catálogo con una reconstrucción local en PostgreSQL 18, con sustitutos mínimos de Auth y Storage. Se normalizaron el formato de las definiciones y la representación de las restricciones de nulabilidad y dos conversiones de arreglos entre versiones. Se verificaron aislamiento de pedidos entre dos tiendas, denegación de cambios de plan, alta de cita, rechazo de solapamiento y protección de una base con una fila preexistente. Los datos de prueba eran ficticios. Los usuarios, objetos de Storage, archivos y registros comerciales de producción quedan fuera de esta referencia.

Para una modificación futura, revisar la diferencia frente al catálogo activo y preparar un cambio incremental específico. Actualizar la referencia y sus comprobaciones en el mismo cambio. Nunca concatenar los archivos históricos ni usar la reconstrucción como actualización. La instantánea documenta los objetos de Maxinego, no sustituye un respaldo de datos ni exporta la configuración privada del proyecto.
