# Inventario opcional · Comercio General

Alcance 1A: stock por producto, SKU opcional (único por tienda), umbral de reposición, movimientos auditables y reservas atómicas de existencias al crear pedidos. Los comercios y productos existentes conservan su disponibilidad manual hasta una activación expresa; el módulo no se habilita por migración.

- SuperAdmin habilita solo una tienda de Comercio General. El administrador de dicha tienda selecciona los productos que desea controlar.
- Pedido pendiente: reserva y resta del disponible. Cancelación: devuelve una sola vez. Completado: consolida, impide reabrir una operación finalizada. Reposición y corrección tienen motivo, versión e identificador de operación.
- Catálogo y Agente Max excluyen artículos agotados; checkout valida las existencias en el servidor. Las cantidades y SKU no son públicos.
- Cuatro tablas privadas con RLS y funciones con permisos explícitos; ningún registro inicial. No se aplica a Moda, Gastronomía, Servicios, Billar ni Salud.
- El piloto usa exclusivamente datos ficticios. No incluye stock por variantes, importación masiva, devoluciones tras finalización ni automatización de pagos.

Verificación: pruebas unitarias de aplicación, compilación y pruebas SQL en PostgreSQL embebido con datos ficticios: aislamiento, SKU duplicado, movimientos repetidos, reserva, cancelación, agotado y reversión de transacciones fallidas. Estas pruebas no sustituyen una prueba de carga concurrente o una validación funcional en un comercio de prueba.

Despliegue controlado: revisar y aplicar la migración sin activar registros; publicar el frontend y verificar rutas existentes; habilitar un comercio ficticio privado mediante autorización independiente. Para deshabilitar en el futuro, resolver reservas pendientes, detener seguimiento de productos y desactivar control. Conservar historial; no borrar tablas ni registros de producción como parte de la desactivación.
