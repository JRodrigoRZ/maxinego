# CRM y Marketing 6C — seguimiento comercial
- Solo Laboratorio; mismo control y consultas de 6A/6B. No migración, tablas nuevas, mensajes, escrituras ni cambios de permisos. El reporte vuelve a verificar acceso y consulta la cartera y el historial completo (hasta los límites existentes del servicio).
- Períodos 7, 30, 90 días y todo el historial, en días civiles America/La_Paz, contando fechas hasta el instante de consulta. Borradores actuales, campañas distintas simuladas en el período, número de simulaciones y selecciones ficticias acumuladas (no contactos únicos). Actividad diaria e historial paginados.
- Seguimiento de la revisión actual: las pruebas de una revisión antigua nunca se consideran prueba de una nueva. El nombre actual puede cambiar y se identifica como tal para versiones anteriores; no se reconstruyen textos ni audiencias históricas. 
- Segmentos actuales (nuevos, recurrentes, VIP, recuperación), con autorizaciones ficticias y exclusiones actuales; se superponen. No se atribuyen ventas, entregas, respuestas, deduplicación histórica ni conversión sin evidencia.
- Canal no conectado: 0 mensajes reales enviados; no significa cero ventas o respuestas medibles.
- Pruebas: `node --import tsx --test scripts/test-crm-campaign-reports.ts`.
