# Avisos del panel: sonido y Web Push

Estado: piloto local del sonido; Web Push en diseño. No desplegar ambos juntos.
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
