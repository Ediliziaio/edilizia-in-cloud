-- Studio del commercialista: quanti movimenti bancari ha ancora da lavorare ogni cliente.
--
-- PROPOSTA, NON APPLICATA. Resta in docs/sql-proposte/: un file in supabase/migrations/ va in produzione
-- al primo push. Dipende da private.studio_ruolo e private.studio_aziende (20291216180000).
--
-- «Da lavorare» è la stessa regola del filtro «Riconciliazione» di Tesoreria (stato `work` di
-- bank_movimenti_workspace, 20290316140000): movimento contabilizzato dalla banca (status = 'booked'),
-- in attesa, parziale o con una proposta, e non chiuso senza documento. Così il numero dello studio è
-- quello che il commercialista ritrova aprendo la Tesoreria dell'azienda.
--
-- Restituisce solo conteggi e somme, mai le righe: chi vuole vedere i movimenti apre l'azienda, dove valgono
-- i permessi della Tesoreria. Solo deleghe attive (private.studio_aziende); un'azienda senza movimenti da
-- lavorare non compare.
--
-- `p_al` (facoltativo) conta solo i movimenti fino a quel giorno: la revisione di novembre non si riapre per
-- un movimento di dicembre. Senza, li conta tutti (il cruscotto «Oggi»).
--
-- Costo: un passaggio su bank_transactions per le aziende dello studio, con l'indice (company_id, booking_date)
-- di 20290325120000. Nessuna scrittura.

CREATE OR REPLACE FUNCTION public.studio_movimenti_da_riconciliare(p_studio uuid, p_al date DEFAULT NULL)
RETURNS TABLE (company_id uuid, da_lavorare bigint, con_proposta bigint, importo numeric, piu_vecchio date)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_aziende uuid[];
BEGIN
  PERFORM private.studio_ruolo(p_studio);
  v_aziende := private.studio_aziende(p_studio);
  RETURN QUERY
  SELECT t.company_id,
         count(*),
         count(*) FILTER (WHERE t.reconciliation_status = 'suggestion'),
         round(sum(abs(coalesce(t.amount_eur, t.amount))), 2),
         min(coalesce(t.booking_date, t.value_date))
    FROM public.bank_transactions t
   WHERE t.company_id = ANY (v_aziende)
     AND t.status = 'booked'
     AND t.reconciliation_status IN ('pending', 'parziale', 'suggestion')
     AND t.chiuso_senza_documento IS NULL
     AND (p_al IS NULL OR coalesce(t.booking_date, t.value_date) <= p_al)
   GROUP BY t.company_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.studio_movimenti_da_riconciliare(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.studio_movimenti_da_riconciliare(uuid, date) TO authenticated;

-- Prova, in transazione annullata, con un membro attivo dello studio:
--
-- begin;
-- set local request.jwt.claims = '{"sub":"<membro dello studio>","role":"authenticated"}';
-- set local role authenticated;
-- select * from public.studio_movimenti_da_riconciliare('<studio>');      -- solo aziende con delega attiva
-- select * from public.studio_movimenti_da_riconciliare('<altro studio>'); -- deve dare 42501
-- rollback;
--
-- E il confronto con la Tesoreria di una delle aziende: il numero deve coincidere con il totale del filtro
-- «Riconciliazione» (stato `work`) di bank_movimenti_workspace per la stessa azienda.
