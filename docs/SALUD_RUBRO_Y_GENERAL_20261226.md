# Consolidación 1.0 — Salud sexto rubro y auditoría Comercio General

Aprobación de Josh 26/12/2026 para preparar la integración y verificar Comercio General. No se autoriza automáticamente publicar, crear cuentas reales, cambiar datos ni admitir pacientes reales.

## Salud
- CentralBo ya contiene enum general/restaurante/moda/servicios/billar/salud; 17 comercios; cero de tipo salud. El trigger antiguo impedía cualquier alta Salud.
- Se prepara un alta de comercio Salud en Basic o Pro exclusivamente inactiva, por SuperAdmin. Bloqueo duplicado en formulario, API y DB de publicación activo/prueba/conversión de rubro; permite suspensión. No se crean comercios ni se cobran suscripciones en esta etapa.
- En panel: Configurar agenda, catálogo de consultas y productos, profesionales, horarios y bloqueos. No se ofrece enlace público ni acceso a solicitudes de pacientes reales. Guard SQL impide insertar/actualizar citas comerciales de Salud; las tablas clínicas/agenda piloto y sus permisos permanecen intactos. Alta privada no es alta clínica. No trasladar Tirce, Mi Salud, Laboratorio ni otros tenants.
- Antes de habilitar atención real: restauración aislada del respaldo cifrado, revisión de cumplimiento y aislamiento, controles de agenda, roles y datos clínicos, pruebas reales autorizadas. No se ofrece Agente Max con datos clínicos, no campañas ni reutilización de expedientes.

## Comercio General: auditoría solo lectura
- Código: CatalogoConfigEspecifica.tsx 1614–1664 permite cuadrícula/lista y distintivo de existencias; CatalogoProductos.tsx 302–326,479–512,825 controla disponibilidad manual y podría visualizar SKU existente, pero no tiene editor de stock real. storeAdminService.ts 181–186 preserva atributos opcionales SKU y stock_units. Despacho configurable, retiro, pedido programado, QR y gestión de pedidos son herramientas existentes.
- CentralBo: tres comercios generales (1 activo, 2 suspendidos), 4 productos y 2 pedidos. Ningún producto tiene SKU, stock_units ni variantes. No inventario cuantitativo ni descuento automático. Las funciones públicas create_order_atomic y create_buyer_order usan transacción/idempotencia, pero solo comprueban productos activos/disponibles y tenant, no unidades reales.
- Propuesta para cerrar 1.0: inventario opcional con SKU y cantidad, reposición/ajustes y trazabilidad, avisos de stock bajo; control transaccional contra sobreventa, cancelación/reversión idempotente. Productos actuales quedan sin seguimiento por defecto; nada de inventario inventado. No implementar POS, almacenes, Marketplace ni logística avanzada ahora. Plan de inventario sujeto a aprobación independiente.
