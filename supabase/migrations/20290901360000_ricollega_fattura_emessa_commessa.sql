-- Correggere la commessa di una fattura emessa già collegata.
--
-- collega_emessa_commessa gestisce solo il primo collegamento: se la fattura è già
-- legata a un'altra commessa, rifiuta («gestisci la ripartizione dal detaglio»). Non
-- esisteva nessun modo, nemmeno in UI, di correggere un collegamento sbagliato su una
-- fattura emessa (per le fatture ricevute esiste già commessa_collega_fattura_ricevuta,
-- che permette di ricollegare in qualsiasi momento).
--
-- A livello di database la correzione era già permessa: ordine_id è tra i campi che
-- documento_fiscale_campi_modificabili() lascia scrivibili anche dopo l'emissione
-- (20280904020000_fattura_emessa_immutabile.sql) — è il collegamento anagrafico/CRM,
-- non il cliente stampato in fattura (quello resta in cliente_snapshot, bloccato).
-- Mancava solo la funzione che lo facesse con gli stessi controlli di
-- collega_emessa_commessa, più idempotente.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE OR REPLACE FUNCTION public.ricollega_fattura_emessa_commessa(p_company uuid, p_documento uuid, p_ordine uuid)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE
  d public.documenti_fiscali%rowtype;
  updated_id uuid;
  v_righe integer;
BEGIN
  IF auth.uid() IS NULL OR public.utente_bloccato() OR NOT public.puo_gestire_documento_fiscale(p_company,'fattura') THEN
    RAISE EXCEPTION 'Non puoi ricollegare questa fattura' USING ERRCODE='42501';
  END IF;

  SELECT * INTO d FROM public.documenti_fiscali WHERE id=p_documento AND company_id=p_company AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Fattura non disponibile' USING ERRCODE='42501';
  END IF;

  IF d.tipo NOT IN('fattura','fattura_pa','parcella','fattura_accompagnatoria','fattura_riepilogativa','nota_debito')
     OR d.stato IN('bozza','annullata','stornata') THEN
    RAISE EXCEPTION 'Ricollega solo una fattura emessa, non in bozza, annullata o stornata';
  END IF;

  IF NOT EXISTS(SELECT 1 FROM public.orders_visibili WHERE id=p_ordine AND company_id=p_company AND deleted_at IS NULL) THEN
    RAISE EXCEPTION 'Commessa non disponibile per questa azienda' USING ERRCODE='42501';
  END IF;

  -- Già su quella commessa: nessun effetto, ripetere la richiesta è innocuo.
  IF d.ordine_id = p_ordine THEN
    RETURN;
  END IF;

  SELECT count(*) INTO v_righe FROM public.fattura_ordine WHERE fattura_id=d.id AND company_id=p_company;
  IF v_righe > 1 THEN
    RAISE EXCEPTION 'Fattura ripartita su più commesse: gestisci la ripartizione dal dettaglio, senza duplicare gli importi';
  END IF;

  IF v_righe = 1 THEN
    UPDATE public.fattura_ordine SET ordine_id=p_ordine WHERE fattura_id=d.id AND company_id=p_company;
  ELSE
    INSERT INTO public.fattura_ordine(company_id,fattura_id,ordine_id,importo_associato,created_by)
    VALUES(p_company,d.id,p_ordine,d.totale_da_pagare,auth.uid());
  END IF;

  UPDATE public.documenti_fiscali SET ordine_id=p_ordine WHERE id=d.id AND company_id=p_company RETURNING id INTO updated_id;
  IF updated_id IS NULL THEN
    RAISE EXCEPTION 'Ricollegamento non salvato' USING ERRCODE='42501';
  END IF;
END $$;

REVOKE ALL ON FUNCTION public.ricollega_fattura_emessa_commessa(uuid,uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.ricollega_fattura_emessa_commessa(uuid,uuid,uuid) TO authenticated;
