# MaxiNego 1.0 — M1A · contrato de modularización

Fecha: 26 de diciembre de 2026. Alcance: diseño validado con datos ficticios; no despliegue, migración, autorización comercial ni cambios de plan. Los puntos 11–18 del plan maestro se reservan para v2. La independencia de los módulos es requisito de v1, no un cobro separado hoy.

## Evidencia del diagnóstico
- CentralBo aloja 17 comercios, 6 activos, 10 suspendidos y 1 inactivo; no se consultó PII. El identificador `public.stores.id` es la raíz del tenant: 24 tablas tienen FK directa a él, incluyendo `public.store_users`, catálogo, pedidos, citas, cartera, pagos y los registros de módulos/especialidades.
- Las políticas `stores_public_read` y `products_public_read` permiten público según estados activo/prueba. Los endpoints con privilegios de servidor también comprueban estos estados (checkout, disponibilidad, citas, promociones, chat y SEO); no basta ocultar un botón.
- `maxinego_internal.module_enabled` exige rol administrativo, comercio activo/prueba, Basic o Pro y derecho explícito. Fideliza requiere Clientes e impone que los sellos vivos deriven de pedido o cita realizados dentro del sistema. El registro de sellos externo necesita un flujo real de operaciones verificadas; no se reutilizan ni habilitan simulaciones LAB.
- Connect y Conversa se restringen por UUID de Laboratorio; CRM también. Migraciones y API privada actuales no admiten una cuenta comercial independiente real todavía.
- `src/components/StoreAdminArea.tsx` construye menú y rutas con Mi Tienda, Catálogo y Pedidos visibles por defecto. `src/components/superadmin/CreateStoreWizard.tsx` requiere rubro y plan de tienda, y `api/superadmin/create-store-owner.ts` crea una fila stores y vínculo. `src/lib/multiTenantService.ts` usa store_users y stores para la selección autorizada. Separar presentación, permisos y suscripción es indispensable.

## Decisión arquitectónica
Conservar CentralBo y los UUID de los 17 comercios; no migrarlos ni duplicar datos. La identidad administrativa deberá poder existir sin escaparate público. Diseño incremental: aprovechar el registro stores como ancla interna de compatibilidad, con un registro privado de modo de negocio y derechos por módulo. En modo solo módulos, mantener el registro técnico inactivo para todas las rutas de tienda y negar activación de escaparate por triggers/RPC. NO usar estado público de tienda como estado de vigencia para servicios independientes. No asignar Basic/Pro como cobro a una cuenta sin tienda.

Diseño de paquetes: tienda Basic/Pro; Fideliza (incluye cartera Clientes), CRM (incluye cartera), Referidos, Connect, Conversa. Billar y Salud son rubros; no confundirlos con complementos. Agente Max exige Pro de tienda; no se concede a una cuenta solo módulos. Connect y Conversa no envían hasta verificación empresarial, permisos, pruebas, consentimiento y aprobación. Salud clínica no admite datos reales hasta restauración, permisos y cumplimiento. Marketplace, Envíos y Gastronomía Pro aún pendientes.

## Etapas propuestas
| Etapa | Resultado | Barrera antes de publicar |
|---|---|---|
| M1A | Contrato de menú/visibilidad en prototipo privado: Fideliza independiente, Connect/Conversa independiente, tienda completa | 11 casos del contrato; pruebas de producción anteriores intactas. Sin migración. |
| M1B | Registro administrativo privado y catálogo de derechos por workspace, habilitable SuperAdmin, sin publicar escaparate | Autorización explícita de migración, RLS y permisos; no backfill necesario. Crear solo nuevas cuentas ficticias. |
| M1C | Alta independiente y navegación real; no URL pública ni publicaciones para modo módulos; interrupción segura | Probar anónimo, comercio ajeno, admin y SuperAdmin; verificar endpoints service-role, SEO/sitemap, catálogo, pedidos, citas, agente y fallback PWA. |
| M1D | Fideliza independiente: inscripción voluntaria, sellos de operación externa verificable, canje y reversos auditados; no requiere tienda | Bloques transaccionales, evitar duplicados, impedir uso ficticio y acceso ajeno, pruebas piloto. |
| M1E | Connect/Conversa independiente tras autorización oficial y CRM opcional | Secretos de servidor, consentimientos, validación de activos/firmas, límites, pruebas sin mensajes no autorizados. |
| M1F | Facturación, convenios de activación, suspensiones sin eliminar saldos/historial, matriz de plan/rubro/módulo y verificación comercial | No modificar precios Basic/Pro ni añadir cobros sin aprobación; evitar cobro duplicado y preservar operaciones abiertas. |

## Contrato preliminar de navegación
`docs/prototypes/modular-core-1a.ts` es un contrato de diseño TypeScript que fuerza separación conceptual entre tienda y acceso administrativo. Los fixtures son sintéticos, se excluyen de los módulos de producción. El resolver no autoriza operaciones ni sustituye RLS; M1B/M1C deberán implementar la decisión en servidor, no confiar en valores del navegador.

Criterio: un comercio solo Fideliza ve Inicio, Mis módulos, Clientes y Fideliza, sin tienda. Un comercio solo Connect y Conversa ve Inicio, Mis módulos y ambos canales en piloto/pending. Una tienda Pro conserva catálogo/pedidos/promociones y Agente Max. Cuenta suspendida no obtiene herramientas operativas. Ningún comprador tiene que iniciar sesión para comprar/reservar.

## Límites
No hay nuevos comercios creados, cambios en CentralBo, cambios en main ni activación Meta. No se fija precio de complementos. Se recomienda completar respaldo recuperable y pruebas de aislamiento antes de cualquier alta comercial. El diseño no constituye evidencia de permisos de producción.
