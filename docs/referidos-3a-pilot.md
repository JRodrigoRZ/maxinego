# Referidos 3A — invitación exclusiva del Laboratorio

- Solo el Laboratorio (UUID autorizado, no slug editable); administrador vigente o SuperAdmin con sesión real. La UI es lazy y el permiso se valida también en el backend.
- El sistema genera una invitación aleatoria compartible persistente por tienda de prueba, de forma explícita e idempotente. No es un secreto, credencial ni un código de pago. La tabla interna tiene RLS sin permisos directos; el RPC invoker se limita a read/issue y llama al helper privado con autorización.
- URL de prueba en /demos/referidos-piloto con fragmento; QR local PNG descargable, sin enviar información a proveedores de QR. La página noindex comprueba solo formato, no consulta el backend ni guarda información. No aparece en galería/sitemap ni en tiendas reales.
- No hay leads, envío de WhatsApp, verificación de pago, atribución real, créditos, cambios de plan, renovación, recompensas ni activación pública en 3A.
- 3B incorporará atribución con consentimiento, validación de código en servidor y altas/pagos confirmados; 3C créditos y prevención de abuso; 3D administración/reportes. Antes de ampliar a comercios reales, respaldos recuperables, política de tratamiento de datos y validación del incentivo final.
