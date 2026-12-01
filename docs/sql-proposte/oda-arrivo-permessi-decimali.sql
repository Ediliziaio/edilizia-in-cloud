-- Proposta locale: non applicata al database remoto.
-- Conserva il contratto dell'RPC esistente, ma verifica i permessi prima di
-- qualunque effetto e non arrotonda le quantità nei movimenti di magazzino.
DO $patch$
DECLARE
  firma regprocedure := to_regprocedure('public.oda_registra_arrivo(uuid,jsonb,text,date,uuid,text,text,uuid)');
  sorgente text;
  ancora text := $a$IF v_company_id IS NULL THEN RAISE EXCEPTION 'Nessuna azienda attiva'; END IF;$a$;
  guardia text := $g$
  -- ODA_ARRIVO_PERMESSI_V1
  IF NOT coalesce(public.has_permission_for_company(auth.uid(), 'can_manage_purchasing', v_company_id), false)
     AND NOT coalesce(public.has_permission_for_company(auth.uid(), 'can_edit_orders', v_company_id), false)
     AND NOT coalesce(public.has_permission_for_company(auth.uid(), 'can_edit_warehouse', v_company_id), false)
     AND NOT coalesce(public.e_super_admin_dentro(v_company_id), false) THEN
    RAISE EXCEPTION 'Non hai il permesso di registrare questa ricezione.' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_righe) = 'array'
     AND EXISTS (SELECT 1 FROM jsonb_array_elements(p_righe) r WHERE nullif(r->>'stock_item_id', '') IS NOT NULL)
     AND NOT coalesce(public.has_permission_for_company(auth.uid(), 'can_edit_warehouse', v_company_id), false)
     AND NOT coalesce(public.e_super_admin_dentro(v_company_id), false) THEN
    RAISE EXCEPTION 'Non hai il permesso di caricare il magazzino.' USING ERRCODE = '42501';
  END IF;
  $g$;
BEGIN
  IF firma IS NULL THEN RAISE EXCEPTION 'RPC arrivo OdA non trovata'; END IF;
  SELECT pg_get_functiondef(firma) INTO sorgente;
  IF position('ODA_ARRIVO_PERMESSI_V1' IN sorgente) = 0 THEN
    IF position(ancora IN sorgente) = 0 THEN RAISE EXCEPTION 'RPC arrivo OdA diversa dalla versione attesa'; END IF;
    sorgente := replace(sorgente, ancora, ancora || guardia);
  END IF;
  sorgente := replace(sorgente, 'v_qty::integer', 'v_qty');
  EXECUTE sorgente;
END
$patch$;
