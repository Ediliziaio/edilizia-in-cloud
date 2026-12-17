BEGIN;
-- Solo invalidazioni. Il registro e le offerte restano privati.
CREATE TABLE public.subappalto_segnali (
  ordine uuid PRIMARY KEY REFERENCES public.orders(id) ON DELETE CASCADE,
  aggiornato timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.preventivi_segnali (
  destinatario uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  aggiornato timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.subappalto_segnali ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.preventivi_segnali ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.subappalto_segnali,public.preventivi_segnali FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.subappalto_segnali,public.preventivi_segnali TO authenticated;
CREATE POLICY propria_casella ON public.preventivi_segnali FOR SELECT TO authenticated
 USING(destinatario=(select auth.uid()) AND NOT public.utente_bloccato());
CREATE POLICY segnale_ufficio ON public.subappalto_segnali FOR SELECT TO authenticated
 USING(NOT public.utente_bloccato() AND private.office_visible_order(ordine)
 AND EXISTS (SELECT 1 FROM public.orders o WHERE o.id=ordine AND o.deleted_at IS NULL
 AND public.can_see_order(o.id,o.assigned_to,o.destination_warehouse_id)
 AND public.has_permission_for_company(auth.uid(),'can_view_costs',o.company_id)
 AND public.has_permission_for_company(auth.uid(),'can_view_orders',o.company_id)
 AND public.has_permission_for_company(auth.uid(),'can_view_subappaltatori_amministrazione',o.company_id)));
CREATE FUNCTION private.avvisa_subappalto() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF TG_TABLE_NAME='inviti_preventivo' THEN
   INSERT INTO public.preventivi_segnali(destinatario) VALUES(NEW.destinatario)
    ON CONFLICT(destinatario) DO UPDATE SET aggiornato=clock_timestamp();
 ELSE
   INSERT INTO public.subappalto_segnali(ordine) VALUES(NEW.order_id)
    ON CONFLICT(ordine) DO UPDATE SET aggiornato=clock_timestamp();
   IF TG_OP='UPDATE' AND NEW.richieste IS DISTINCT FROM OLD.richieste THEN
     INSERT INTO public.preventivi_segnali(destinatario)
     SELECT DISTINCT i.destinatario FROM private.inviti_preventivo i
     JOIN auth.users u ON u.id=i.destinatario
     WHERE i.ordine=NEW.order_id AND
       (SELECT v FROM jsonb_array_elements(NEW.richieste) v WHERE v->>'id'=i.richiesta::text LIMIT 1)
       IS DISTINCT FROM
       (SELECT v FROM jsonb_array_elements(OLD.richieste) v WHERE v->>'id'=i.richiesta::text LIMIT 1)
     ORDER BY 1 ON CONFLICT(destinatario) DO UPDATE SET aggiornato=clock_timestamp();
   END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.avvisa_subappalto() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER notifica_registro AFTER INSERT OR UPDATE ON private.registro_subappalto_commessa
 FOR EACH ROW EXECUTE FUNCTION private.avvisa_subappalto();
CREATE TRIGGER notifica_invito AFTER INSERT OR UPDATE ON private.inviti_preventivo
 FOR EACH ROW EXECUTE FUNCTION private.avvisa_subappalto();
ALTER PUBLICATION supabase_realtime ADD TABLE public.subappalto_segnali,public.preventivi_segnali;
COMMIT;
