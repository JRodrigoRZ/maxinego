# MaxiNego 1.0 — M1B: registro privado de espacios
M1B materializa el contrato M1A aprobado en su rama de diseño. El sistema existente permanece sin cambios de datos, planes o precios.

## Modelo aprobado
- Tiendas continúa siendo el producto Basic/Pro con seis rubros, incluidas Salud y Billar. No se separan en suscripciones independientes. Agente Max permanece exclusivo de Pro.
- Un espacio solo módulos es una identidad empresarial privada, independiente de escaparates. En M1B se crean únicamente referencias ficticias con UUID propios, sin usuarios, sin filas en stores, sin plan, ni cobro. En M1C se podrá introducir un ancla técnica inactiva con el mismo UUID para compatibilidad de tablas; la barrera de M1B impide crear o convertir cualquier tienda con ese UUID por ahora.
- Cinco complementos registrables: Fideliza, Referidos, CRM y Marketing, Conversa y Connect. Clientes se incluye como base de Fideliza o CRM, no es un segundo cobro. La asignación de derechos no concede permisos operativos ni significa aprobación de Meta. No se activa un derecho legacy ni un servicio externo.
- El registro dispone de estados borrador, configurado (sin operación) y suspendido. Cambios de derechos tras configurar vuelven a borrador. Suspensión conserva derechos e historial; reanudar exige revisión posterior. No existe una acción de borrado en M1B.

## Controles
Tres tablas del esquema privado existente con RLS, privilegios directos revocados a anon, authenticated y service_role. Función pública SECURITY INVOKER enlazada a función privada que exige SuperAdmin, sesión vigente AAL2 y TOTP verificado. Confirmación por acción, revisiones UUID ante concurrencia, paginación, auditoría inmutable. El mismo bloqueo transaccional por UUID evita colisión con una tienda. El registro de derechos no modifica store_module_entitlements.

## Próximo paso
M1C conecta el alta de cuentas reales y navegación sin tienda, con verificación integral de permisos, acceso público, SEO y flujos; M1D fideliza operaciones externas verificables; M1E Connect/Conversa, condicionado a Meta; M1F comercial y facturación sin alterar precios actuales. Marketplace, Gastronomía Pro y Envíos/Driver quedan para 2.0.

No se abre Salud por esta migración. La recuperación cifrada de CentralBo/Storage y la confirmación de Tirce son pasos aparte.
