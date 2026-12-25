# CRM y Marketing 6D — mando del piloto
- El módulo sigue aislado al UUID del Laboratorio. No cambia el catálogo, los planes, Clientes ni otros módulos. La migración conserva el estado activo existente; no activa CRM en otros comercios.
- SuperAdmin tiene una sección exclusiva para pausar/reactivar las operaciones de prueba, con revisión optimista y confirmación explícita. Conserva el historial; muestra totales agregados sin contactos ni contenido de mensajes. Se registra cada cambio, responsable y fecha en una tabla privada.
- RLS restrictiva adicional en las tres tablas CRM; el trigger y el RPC privilegiado bloquean escrituras bajo el mismo seguro de fila que usa el interruptor. Pausar bloquea nuevas simulaciones, borradores y decisiones, incluso llamadas directas al RPC y reintentos. Reactivar no cambia datos previos.
- El panel del comercio verifica el estado al abrir, enfocar y cada 30 segundos; cada consulta y operación vuelve a comprobarlo. No depende del navegador para imponer permisos.
- Sin mensajería real, sin Meta/WA Sender, sin métricas de entrega o conversión. Ninguna habilitación comercial real ni consentimiento inferido.
- Pruebas: `node --import tsx --test scripts/test-crm-pilot-control.ts` y `PGLITE_MODULE=/ruta/pglite/dist/index.js node scripts/check-crm-pilot-control-sql.mjs`.
