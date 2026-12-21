-- El control positivo existente sigue aplicándose a ambos tipos de descuento.
-- La validación comprueba las filas existentes sin modificar ningún importe.
SET LOCAL lock_timeout = '4s';
ALTER TABLE public.promotions ADD CONSTRAINT promotions_percentage_limit CHECK (
    discount_value <> 'NaN'::numeric AND (discount_type <> 'percentage' OR discount_value <= 100)
  );
