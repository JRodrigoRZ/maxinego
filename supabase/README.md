# Maxinego · Estructura de Supabase

Referencia de CentralBo tomada el 18 de diciembre de 2026 en PostgreSQL 17.6. La referencia consolidada incluye la ampliación de pedidos. Las migraciones incrementales están en `migrations/`. No volver a ejecutar cambios ya registrados.

## Qué archivo usar

| Archivo | Uso |
|---|---|
| [01_schema.sql](01_schema.sql) | Definición consolidada para revisar y ensayar exclusivamente sobre una base vacía. Se detiene si hay tablas, vistas o secuencias en `public`. Termina con `ROLLBACK` para descartar el ensayo. |
| [04_validation_tests.sql](04_validation_tests.sql) | Una consulta de solo lectura para contrastar el catálogo y la configuración de los buckets. Cada fila devuelta señala un control que se debe revisar. Cero filas significa que estos controles concretos coinciden. No certifica todos los detalles de cada función o política. |
| [historico/](historico/) | Copias sin cambios de los 18 SQL anteriores, archivadas como texto para conservar su historia. No ejecutar. Incluyen definiciones incompatibles con el esquema vigente y una prueba antigua que escribía datos. |

El SQL de referencia exige Auth y Storage, sus roles y funciones, PostgreSQL 17 o posterior y permisos para crear los objetos de plataforma que falten. El disparador de eventos de RLS y su función se conservan si ya existen. Los buckets se administran por Storage. El verificador especifica la configuración de los cuatro sin escribir directamente en tablas del servicio.

## Cambios que recoge la referencia

- Doce tablas con RLS y 130 columnas, seis tipos enumerados, 51 restricciones de clave, unicidad o validación y 45 índices, incluidos los 15 implícitos de claves primarias y unicidad.
- Ocho funciones de `public`, tres auxiliares de RLS, dos funciones de agenda y una de pagos en `maxinego_internal`, quince disparadores de tabla, un disparador de eventos, 41 políticas de aplicación y nueve de `storage.objects`.
- `stores.plan_id` es obligatorio. La migración `formalize_basic_store_plans` registra `basic` únicamente en las tiendas que tenían el plan nulo y ya usaban Basic. Conserva los planes explícitos, las fechas originales y los demás campos. Se ejecuta en una transacción y comprueba el contenido de cada tienda antes de confirmar. Los dos disparadores de autorización permanecen activos. Las nuevas altas deben indicar un plan explícito (`free`, `basic` o `pro`).
- Los profesionales y las promociones no tienen una política de lectura anónima directa. Los campos opcionales de profesionales admiten nulos. La modificación de profesionales distingue al administrador del personal de la tienda.
- El servidor valida cada solicitud antes de llamar a `create_appointment_atomic` o `get_public_occupied_intervals` con `service_role`. Se conserva el bloqueo por profesional y fecha.
- La migración `limit_pending_appointments` limita a tres las solicitudes públicas pendientes por comercio y teléfono, entre todas las fechas y profesionales. Al reservar, la misma transacción bloquea esa combinación y busca la tercera pendiente. Las confirmadas y rechazadas dejan de contar. Se ignoran separadores y se equiparan los ocho dígitos locales con su formato +591, conservando el teléfono escrito. Al alcanzar el límite se devuelve `PENDING_APPOINTMENT_LIMIT` sin listar citas. El historial local no decide si se puede reservar.
- La migración `guard_appointment_service` comprueba la tienda y la disponibilidad del servicio al crear o reactivar una cita y al cambiar de servicio. La lectura con `FOR SHARE` coordina la reserva con las pausas del catálogo. Se mantiene la compatibilidad con servicios antiguos sin el atributo `is_service`. Una pausa posterior permite confirmar o rechazar citas ya recibidas. La API traduce `23514` con `APPOINTMENT_SERVICE_UNAVAILABLE` a HTTP 409.
- La migración `guard_appointment_block_overlap` protege ambas tablas sin actualizar filas anteriores. Los bloqueos y las citas pendientes o confirmadas comparten el bloqueo transaccional de `create_appointment_atomic` por profesional y fecha. Se permiten intervalos contiguos y las citas rechazadas dejan libre la franja. El error `23P01` señala un cruce. Mantener la misma clave en la función de reserva y los disparadores.
- La migración `restrict_function_access` mantiene las políticas existentes y mueve sus tres auxiliares a `maxinego_internal`. Mantener este esquema fuera de los esquemas expuestos por la API. La política de comprobantes necesita ejecutar `get_user_tenant_ids` también como `anon`. Sin sesión, la función no devuelve tiendas.
- La protección de Supabase Auth frente a contraseñas filtradas se configura por separado en el panel y requiere Pro o superior.
- Los permisos de imágenes, comprobantes y métricas reflejan el catálogo actual. No se incorporan las políticas antiguas de modificación de imágenes ni la función retirada `is_tenant_member`.

## Pedidos completos

La migración `persist_order_details` añade dos campos JSONB opcionales, sin rellenar ni reescribir filas existentes. Las compras anteriores conservan sus importes y referencias. Un detalle nulo significa que esa información no se registró originalmente.

- `orders.checkout_details` guarda la versión, el número comercial, la tienda, la entrega o el retiro, las indicaciones, la programación, el medio de pago seleccionado, los importes y el cupón. El medio elegido no acredita un pago. Los datos de contacto y el total permanecen en las columnas de la cabecera.
- `order_items.item_details` conserva la posición, nombre y precio base al comprar, la imagen de referencia, las variantes, extras, instrucciones de cocina, composición de combos y datos de servicio. Las cantidades y precios unitarios permanecen en sus columnas.
- `create_order_atomic` se ejecuta con los permisos de quien la invoca. Solo el servidor de la aplicación tiene acceso entre los tres roles de la API. El servidor comprueba el comercio, los precios y las opciones. Si falla alguna línea la operación se revierte entera. Un reintento idéntico con el mismo UUID devuelve el recibo existente. Uno distinto se rechaza.
- La consulta desde el panel usa la sesión del comercio, el identificador de la tienda y las políticas RLS existentes. No existe una búsqueda pública de pedidos por número o teléfono.

## Estadísticas de tienda

La migración `measure_store_traffic` inicia la medición sin importar cifras locales. Cada visita usa una clave aleatoria por tienda y navegador durante 30 minutos. Una ficha o la apertura de una reserva cuentan una vez por servicio o producto y sesión. No se registran datos de contacto en esta tabla. El tráfico automatizado y el borrado del almacenamiento del navegador pueden afectar el conteo.

El servidor comprueba que el pedido o la cita se hayan creado en el comercio en los últimos cinco minutos. Una sesión se convierte como máximo una vez. Se guarda una huella del identificador del primer comprobante para evitar duplicados. Las cancelaciones posteriores no cambian la apertura ni el registro inicial. Las ventas completadas se calculan por separado a partir del estado actual de los pedidos.

Los periodos incluyen el día actual en Bolivia. La consulta del comercio aplica los permisos de la sesión y las políticas por fila. Solo superadministración puede consultar los totales globales. El portal comercial mantiene su circuito independiente.

## Comprobación y próximos cambios

Se compararon las definiciones del catálogo con una reconstrucción local en PostgreSQL 18, con sustitutos mínimos de Auth y Storage. Se normalizaron el formato de las definiciones y la representación de las restricciones de nulabilidad y dos conversiones de arreglos entre versiones. Se verificaron aislamiento de pedidos entre dos tiendas, denegación de cambios de plan, alta de cita, rechazo de solapamiento y protección de una base con una fila preexistente. Los datos de prueba eran ficticios. Los usuarios, objetos de Storage, archivos y registros comerciales de producción quedan fuera de esta referencia.

Para una modificación futura, revisar la diferencia frente al catálogo activo y preparar un cambio incremental específico. Actualizar la referencia y sus comprobaciones en el mismo cambio. Nunca concatenar los archivos históricos ni usar la reconstrucción como actualización. La instantánea documenta los objetos de Maxinego, no sustituye un respaldo de datos ni exporta la configuración privada del proyecto.

## Registro manual de pagos de suscripción

La migración `record_subscription_payment` añade la tabla `public.subscription_payments` sin trasladar datos locales. En «Mi suscripción» el administrador activo del comercio informa la fecha de abono, el importe en Bs, el ciclo y la referencia bancaria. Se guarda el plan que tenía la tienda en ese momento. El personal y las sesiones anónimas no tienen acceso.

En «Suscripciones», superadministración coteja los datos con el banco antes de marcar el abono como verificado. Los rechazos requieren un motivo visible para el comercio y permiten enviar un reporte corregido. Los reportes y las decisiones se conservan con autor y fecha de servidor. Cada reporte admite una sola decisión. La misma referencia, sin distinguir espacios o mayúsculas, solo se puede verificar una vez. No hay débitos, cambios de plan ni suspensiones automáticas.

Las referencias bancarias se consultan con la sesión de Supabase y RLS. No se guardan en el historial local de la interfaz. Los registros históricos del navegador siguen separados.

## Fecha de renovación

La columna generada `renewal_on` solo tiene valor para pagos verificados. Desde `start_subscription_on_payment_confirmation`, una nueva verificación fija `period_started_on` con la fecha civil del servidor en Bolivia, sin cambiar `paid_on`. El vencimiento suma uno, seis o doce meses a ese inicio y ajusta al último día del mes si corresponde. Los abonos ya verificados conservan su vencimiento histórico. La migración requiere PostgreSQL 17 o posterior y reescribe la tabla de abonos. Aplicar y validar primero en un entorno aislado; coordinar el reemplazo del panel con la migración y no procesar verificaciones durante el corte, para que un panel antiguo no contraste la fecha nueva con la regla anterior.

En ambos paneles se muestra el resultado de la última verificación del comercio, ordenada por `reviewed_at` y después por `id` en caso de empate. No se acumulan días de ciclos anteriores. Antes de confirmar, el panel muestra la nueva fecha y avisa si adelanta el vencimiento. Los pagos anteriores conservan su propia fecha. Un rechazo no sustituye la renovación vigente y los comercios sin pagos verificados siguen sin fecha registrada.

## Historial del comprador

La migración `buyer_history` mantiene el acceso de invitados. Solo las altas nuevas con sesión verificada por el servidor guardan el identificador de Supabase Auth en `orders.customer_id` o `appointments.customer_id`. Las funciones de alta de invitado llaman a la misma lógica con titular nulo. La propiedad se establece dentro de la transacción y no puede reasignarse. Las compras sin cuenta no se importan por teléfono ni correo.

La consulta `buyer_history` se ejecuta con los permisos del usuario y filtra por `auth.uid()` incluso para administradores. Devuelve 20 registros por página, ordenados por fecha e identificador. El comprador puede filtrar por comercio. Para registrarse se usa el proveedor de correo y contraseña de Supabase Auth. Si el proyecto requiere confirmación, el comprador debe completar ese paso antes de comprar con la cuenta.
