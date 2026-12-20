-- No modifica productos ni archivos. La API de Storage conserva la última decisión
-- aunque la página sea antigua o aparezca otra referencia entre la consulta y el borrado.
CREATE FUNCTION maxinego_internal.product_image_state(p_path text)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $image$
DECLARE
  file_name text := split_part(p_path, '/', 2);
BEGIN
  IF auth.uid() IS NULL OR p_path IS NULL OR length(p_path) > 160
     OR p_path !~ '^[a-f0-9-]{36}/[a-f0-9-]{36}(_slot[12])?(_[a-f0-9-]{36})?[.](png|jpg|jpeg|webp)$'
     OR NOT (maxinego_internal.is_superadmin() OR EXISTS (
       SELECT 1 FROM maxinego_internal.get_user_tenant_ids() t
       WHERE t.tenant_id::text = split_part(p_path, '/', 1)
     )) THEN
    RETURN 'denied';
  END IF;

  -- Buscar el nombre completo también en galerías heredadas, otras tiendas y
  -- comprobantes. La persona que consulta no recibe datos de esos registros.
  IF EXISTS (SELECT 1 FROM public.products p
             WHERE strpos(p.image_url, file_name) > 0 OR strpos(p.attributes::text, file_name) > 0)
     OR EXISTS (SELECT 1 FROM public.order_items i WHERE strpos(i.item_details::text, file_name) > 0)
     OR EXISTS (SELECT 1 FROM public.orders o WHERE strpos(o.checkout_details::text, file_name) > 0)
     OR EXISTS (SELECT 1 FROM public.stores s WHERE strpos(to_jsonb(s)::text, file_name) > 0)
     OR EXISTS (SELECT 1 FROM public.professionals r WHERE strpos(r.avatar_url, file_name) > 0) THEN
    RETURN 'referenced';
  END IF;
  RETURN 'unused';
END
$image$;
REVOKE ALL ON FUNCTION maxinego_internal.product_image_state(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION maxinego_internal.product_image_state(text) TO authenticated;

CREATE FUNCTION public.product_image_cleanup_state(p_path text)
RETURNS text LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog
AS $state$
DECLARE
  state text := maxinego_internal.product_image_state(p_path);
BEGIN
  IF state = 'unused' AND NOT EXISTS (
    SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'product-images' AND o.name = p_path
  ) THEN RETURN 'missing'; END IF;
  RETURN state;
END
$state$;
REVOKE ALL ON FUNCTION public.product_image_cleanup_state(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.product_image_cleanup_state(text) TO authenticated;

-- Se mantiene la política de pertenencia a la tienda. Esta condición adicional
-- no otorga acceso y solo afecta a la eliminación de imágenes de productos.
CREATE POLICY product_images_protect_references ON storage.objects
  AS RESTRICTIVE FOR DELETE TO authenticated
  USING (bucket_id <> 'product-images' OR maxinego_internal.product_image_state(name) = 'unused');
