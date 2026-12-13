-- Allegare un documento a una commessa era rifiutato: il guardiano di lettura pretendeva
-- che il file fosse già citato da un allegato che non esisteva ancora.
--
-- Nei log del 02/12/2026: 13 × «new row violates row-level security policy
-- "office_attachment_file_read" for table "objects"» più 5 × 403 su
-- POST /rest/v1/order_attachments, fra le 14:25 e le 14:34 (Innovasol srl, Sergio Urzì,
-- che ha tutti i permessi: can_edit_orders, importi, costi, margini, non sola lettura).
--
-- `office_attachment_file_read` è una regola RESTRITTIVA di SELECT su storage.objects, e
-- `private.office_attachment_file_allowed` chiede:
--
--   exists(select 1 from public.order_attachments a where a.file_url = <percorso> …)
--
-- Il caricamento però avviene PRIMA della riga in `order_attachments`: l'INSERT in
-- storage.objects passa dalla regola di SELECT per la sua RETURNING, nessun allegato cita
-- ancora quel percorso, e il caricamento viene rifiutato. È la stessa famiglia di difetti
-- di 20290801124000 / 20290801150000 — «la riga appena creata non esiste ancora» — vista
-- qui dal lato del file: il riferimento arriva dopo, non prima.
--
-- Effetto collaterale già sul database: cinque file orfani in `order-attachments`, caricati
-- oggi e rimasti senza riga di allegato.
--
-- Correzione: si accetta anche il file ANCORA NON CITATO da nessun allegato, e solo a chi
-- potrebbe comunque crearlo. Il percorso porta la commessa nel secondo segmento in
-- entrambi i bucket (`orders/<commessa>/…` e `<azienda>/<commessa>/…`), quindi si
-- richiedono le stesse condizioni del WITH CHECK di `office_attachment_write_guard`:
-- commessa visibile, ambito operativo, `can_edit_orders` su quell'azienda, non sola
-- lettura, non cliente esterno, utente non bloccato.
--
-- Provato in transazione annullata con Sergio Urzì: caricamento riuscito; caricamento su
-- una commessa di un'altra azienda ancora rifiutato; file visibili da 8 a 13, e i 5 in più
-- sono esattamente gli orfani delle sue commesse — zero file di altre aziende prima e dopo.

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
    -- Solo la finestra fra il caricamento e la riga dell'allegato: appena l'allegato
    -- esiste, comanda di nuovo `office_attachment_file_allowed` con i suoi ambiti.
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
