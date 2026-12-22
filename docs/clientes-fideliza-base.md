# Clientes 1D · Base administrativa para Fideliza

Piloto exclusivo del Laboratorio MaxiNego. No activa ningún programa de fidelización.

- La futura referencia interna es el par `tenant_id + merchant_customer_profiles.id`. El hash de contacto sirve únicamente para vincular fichas dentro del mismo comercio bajo las reglas conservadoras de Clientes; ni el hash, ni el teléfono, ni el identificador prueban identidad o autorizan acceso.
- Una ficha manual o etiquetada existente conserva su UUID y sus etiquetas. Un contacto declarado o de cuenta con historial puede preparar explícitamente una ficha sin etiquetas, sin duplicar datos personales y sin modificar pedidos/citas. Sin coincidencia suficiente se bloquea, incluso si se etiquetó antes.
- No hay afiliación automática, enlace público, QR, sellos, puntos, recompensas, mensajes, ni consentimiento implícito. La inexistencia de una ficha en otra tienda no se resuelve con fusiones entre comercios.
- El botón usa la sesión y membresía del administrador vigente, el límite por UUID del piloto y las políticas RLS existentes. Reintentos y carreras no sobrescriben etiquetas. No se requiere migración.
- Antes de habilitar Fideliza: definir inscripción y verificación de titularidad con consentimiento informado; token aleatorio revocable, ajeno al teléfono/hash, separado del UUID interno; reglas de crédito y canje y controles de fraude; compra completada como evento verificado, nunca una cita simplemente confirmada; revisión/corrección y eliminación de datos, incluyendo cómo tratar fichas huérfanas si cambia/desaparece el historial; respaldo recuperable y restauración aislada. Ningún comercio real debe activarse hasta probar esas condiciones.
