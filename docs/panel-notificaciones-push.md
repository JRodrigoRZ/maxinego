# Avisos del panel: sonido y Web Push

Estado: sonido en producción; Web Push en rama piloto, deshabilitado por defecto.
El sonido se habilita por clic en cada sesión de una pestaña enfocada. Solo lee
identificadores y fechas de eventos recientes del comercio autenticado; un ciclo
agrupa por tipo y un evento ya reproducido no repite en esa sesión. No cambia
pedidos, citas, autenticación ni el service worker. Una pestaña sin foco no suena.
La prueba debe cubrir cambios de comercio/cuenta, pérdida de foco, reintentos,
pedidos y citas nuevos, y que al abrir no se reproduzcan pendientes previos.

## Segunda fase: aviso con el panel cerrado

1. Extender el service worker existente sin reemplazar su caché ni las rutas de
   instalación. Hoy una sola raíz sirve varias PWAs de comercio; una suscripción
   del navegador puede cubrir varios comercios autorizados. No asignarla por el
   mero slug o el manifiesto.
2. Pedir permiso solo al pulsar «Activar avisos en este dispositivo». Mantener
   registro privado de suscripciones y preferencias por usuario/comercio. El
   servidor verifica vínculo vigente al alta y al envío. Quitar vínculo al
   desactivar, desvincular la tienda o revocar acceso; tratar 404/410 como baja.
3. Encolar al confirmar la persistencia, no al abrir WhatsApp, en una escritura
   idempotente que se verifique con la transacción. Clave por tipo, evento y
   destinatario; reintentos acotados, sin duplicar avisos. Usar Web Push
   estándar mediante librería mantenida; secretos solo del servidor.
4. Notificación discreta: «Nuevo pedido» o «Nueva solicitud de cita». No enviar
   nombres, teléfonos, servicios clínicos, notas ni importes al dispositivo.
   Al tocar el aviso, abrir el panel y comprobar la sesión y el vínculo antes
   de mostrar el detalle. El sonido de fondo lo decide el sistema operativo.
5. Puerta de salida: compras y citas sintéticas en entorno separado, panel
   cerrado en Windows/Android y PWA instalada en iPhone; probar permisos
   rechazados, instalación, reintento, revocación y sin acceso entre comercios.
   No habilitar permisos, migraciones ni envíos reales hasta verificar este flujo.

## Rama piloto
- Dos controles sin dependencia: campana del panel (pestaña visible y enfocada) y
  Web Push por comercio, cuenta y navegador. Ambos comienzan apagados. Tocar el
  control Web Push es lo único que solicita permiso. Desactivar este comercio
  conserva las preferencias de otros comercios del mismo navegador.
- En un dispositivo compartido, desactivá Web Push antes de dejarlo. Cerrar
  sesión no equivale a desuscribirse; los avisos son genéricos y al abrirlos
  el panel vuelve a exigir la sesión y la membresía.
- La rama no configura ni invoca el despachador. Configurar **solo para el
  entorno aislado** `VITE_PANEL_PUSH_UI=1`, `PANEL_PUSH_ENABLED=1`,
  `PANEL_PUSH_SUPABASE_URL`, `PANEL_PUSH_SERVICE_ROLE_KEY`,
  `PANEL_PUSH_PUBLIC_KEY`, `PANEL_PUSH_PRIVATE_KEY`, `PANEL_PUSH_CONTACT`
  y `PANEL_PUSH_DISPATCH_TOKEN`. Las claves privadas no van en el cliente.
  Usar el mismo proyecto de pruebas para la autenticación del navegador y de
  la API; establecer explícitamente VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY
  del proyecto de pruebas. Nunca probar con el fallback de producción.
- Después de revisar y aplicar la migración en la base aislada, programar un
  POST autenticado a `/api/notifications/panel`, cuerpo
  `{"action":"dispatch"}`, usando el token exclusivo del despachador.
  Una notificación visible se agrupa por su identificador; el envío HTTP se
  puede reintentar, por lo que no se garantiza entrega exactamente una vez.
- Antes de habilitar esto en producción falta comprobar la entrega real en
  segundo plano y el retorno al panel en dispositivos compatibles, con cuentas
  sintéticas. El sonido que emite el sistema por una notificación Web Push
  depende de sus ajustes, no de la campana del panel.

## Límite del piloto en producción
Laboratorio MaxiNego (slug `laboratorio-push-dic26`) debe seguir **inactivo**.
La interfaz solo muestra Web Push para el Laboratorio; en el servidor,
configurá `PANEL_PUSH_PILOT_TENANT_ID` con su identificador. Otro
comercio no puede registrar un dispositivo, y sus filas nuevas no cumplen
los predicados de los disparadores. El almacén de suscripciones también
rechaza otros comercios. No reactivar la tienda ni usar flujos públicos de
checkout; las órdenes y citas del piloto deberán ser sintéticas, dirigidas
solo a esa tienda y verificadas antes de intentar un envío.

Orden de salida: aplicar solo tras revisión explícita, con límite corto de
bloqueo y sin cambiar filas existentes; verificar estructuras y permisos.
Después desplegar y dejar el envío apagado hasta aprobar una prueba con una
cuenta y un dispositivo de ese Laboratorio. Para parar envíos, desactivar
el despachador; para retirar los disparadores, usar una reversión revisada.
No se necesita cambiar la campana que ya está en producción.

### Desde SuperAdmin
Elegí el comercio en **Comercios → Administrar**. La campana solo lee avisos
del comercio seleccionado en esa pestaña. Web Push conserva el límite del
Laboratorio. Su suscripción pertenece a la cuenta que inició sesión y al
dispositivo que aceptó el permiso; no puede activarse a nombre del comerciante.
Cuando se use el perfil global, el servidor exige su cuenta configurada y su
rol activo tanto al registrar como al enviar. La segunda migración guarda
el vínculo con el rol existente y nunca asigna permisos de comercio nuevos.
El servicio todavía requiere activación explícita en el servidor.
