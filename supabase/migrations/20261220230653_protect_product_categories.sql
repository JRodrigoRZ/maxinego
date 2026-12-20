-- Las categorías en uso deben conservarse, incluso si se asigna un producto
-- después de la consulta del panel. La baja conjunta de una tienda mantiene
-- sus dos borrados en cascada al comprobar la referencia al final de la sentencia.
SET LOCAL lock_timeout = '4s';

ALTER TABLE public.products
  DROP CONSTRAINT products_category_id_fkey,
  ADD CONSTRAINT products_category_id_fkey
    FOREIGN KEY (category_id) REFERENCES public.categories(id) ON DELETE NO ACTION NOT DEFERRABLE;
