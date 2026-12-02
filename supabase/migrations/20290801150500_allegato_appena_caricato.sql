SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION private.office_attachment_file_in_arrivo(p_bucket text, p_path text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $fn$
 select p_bucket in ('order-attachments','order-variation-documents')
    and auth.uid() is not null and not public.utente_bloccato() and not public.utente_e_cliente_esterno()
    and split_part(p_path,'/',2) ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    and not exists (select 1 from public.order_attachments a
       where a.file_url = case when p_bucket='order-variation-documents' then p_bucket||'/'||p_path else p_path end
          or (p_bucket='order-attachments' and a.thumb_path = p_path))
    and private.office_attachment_allowed(split_part(p_path,'/',2)::uuid, 'operativo')
    and coalesce(public.has_permission_for_company(auth.uid(),'can_edit_orders',public.get_order_company_id(split_part(p_path,'/',2)::uuid)),false)
    and not public.utente_sola_lettura(public.get_order_company_id(split_part(p_path,'/',2)::uuid))
$fn$;

REVOKE ALL ON FUNCTION private.office_attachment_file_in_arrivo(text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.office_attachment_file_in_arrivo(text,text) TO authenticated, service_role;

ALTER POLICY office_attachment_file_read ON storage.objects
  USING ((bucket_id <> ALL (ARRAY['order-attachments'::text, 'order-variation-documents'::text]))
      OR private.office_attachment_file_allowed(bucket_id, name)
      OR private.office_attachment_file_in_arrivo(bucket_id, name)
      OR ((bucket_id = 'order-attachments'::text) AND private.campo_documento_leggibile(name)));