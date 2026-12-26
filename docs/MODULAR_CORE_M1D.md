# MaxiNego M1D · Fideliza y Clientes independientes
El nuevo espacio conserva su UUID independiente y sigue sin escaparate, plan, cobros o permisos de tienda. Las tablas legacy de Fideliza y Clientes dependen de public.stores; no se altera esa relación ni se duplican datos existentes. Cinco tablas privadas nuevas, con claves compuestas por espacio, almacenan exclusivamente simulaciones de M1D. El registro de Clientes es compartido entre Fideliza y CRM dentro del mismo espacio.

## Flujo piloto
1. Configurar un programa de 2 a 10 sellos, elegir recompensa ficticia y activar simulación.
2. Crear cliente ficticio numerado sin nombre, correo ni teléfono. Marcar consentimiento simulado; emitir QR M1D exclusivo (hash guardado; código en memoria, no URL pública).
3. Verificar QR por cámara, imagen o código manual (lector compartido, espacio de códigos separado), registrar una venta o servicio ficticio con referencia LAB-M1D de seis dígitos, confirmar verificación de ejemplo y después otorgar sello. No se aceptan identificadores de pedidos/citas comerciales ni se afirma que exista una conexión externa.
4. Cada operación puede acreditar un solo sello; los reintentos con la misma operación no duplican. Canje solo con saldo suficiente y meta original de tarjeta. Las reversiones son compensaciones en libro mayor inmutable, nunca eliminaciones; la reversión no permite saldo negativo ni repetir crédito.
5. Pausar, revocar QR o suspender el espacio bloquea operaciones. Retirar derechos obliga a revisar; acceso de miembro revocado corta su uso. SuperAdmin con AAL2 puede probar exclusivamente espacios ficticios configurados.

La misma pantalla está disponible desde Mis módulos (miembro) y SuperAdmin (prueba privada). CRM sin Fideliza solo puede crear/leer clientes ficticios. No hay envíos, cuentas de clientes reales ni canjes monetarios. Una integración con operaciones externas reales requerirá credencial de proveedor, contrato de origen, validación y autorización independientes; la confirmación de demo nunca equivale a una prueba de compra real.

M1E: preparar acceso independiente de Connect/Conversa y CRM sin tráfico real; Meta sigue condicionado al NIT, verificación empresarial y revisión. M1F: condiciones comerciales y facturación. Salud continúa separado y bloqueado hasta restauración verificada.
