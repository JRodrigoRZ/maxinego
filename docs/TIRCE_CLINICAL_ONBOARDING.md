# Tirce · validación de cuenta clínica individual

La cuenta existente debe estar bajo control exclusivo de la profesional, confirmada por correo, sin permisos comerciales activos, cuentas piloto ni historial de comprador asociado. El cambio de contraseña y el autenticador son personales; no se comparten contraseñas ni claves QR. El personal se asigna desde SuperAdmin con doble factor y autorización explícita, exclusivamente al profesional ya configurado de Tirce, nutrición. El ID de usuario no se cambia y la cuenta permanece inactiva.

El acceso clínico independiente, sin sesión comercial ni persistencia local, permite confirmar la identidad de la cuenta asignada, configurar su autenticador y demostrar doble factor con una nueva sesión. Solo registra el estado y la bitácora de validación, no devuelve pacientes ni información clínica. La clínica sigue bloqueada incluso al confirmar MFA.

Antes de la liberación clínica, aún deben verificarse las revisiones de privacidad, consentimiento y recuperación, la vigencia del autenticador y la autorización específica de la clínica. Este código no incluye desbloqueo ni una operación de alta de pacientes reales.
