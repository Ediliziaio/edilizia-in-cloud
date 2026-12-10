-- ════════════════════════════════════════════════════════════════════════════
-- L'avviso porta la causale della banca, parola per parola (30/11/2026)
-- ════════════════════════════════════════════════════════════════════════════
-- `20290707840000_quadratura_porta_la_causale` (lotto dei RID) aggiunge a
-- `riba_quadratura_distinte` la colonna `causale`: la descrizione del movimento
-- come l'ha scritta la banca. Sulle tre righe Mercedes di Vulcano è «ADDEBITO
-- SDD FINANZIAMENTI MercedesBenzFiSerIT S.p.A.».
--
-- Serve perché un avviso che dice «1.593,87 € e nessuna rata» fa cercare; uno
-- che riporta la riga dell'estratto conto si riconosce al volo.
--
-- NON è il nome del fornitore e non va presentata come tale: su
-- `bank_transactions` `creditor_name` è vuota su tutti e 56 gli addebiti SDD di
-- Vulcano, e nella descrizione il nome a volte c'è («Wind Tre S.p.A.») e a
-- volte no («SEPA 21015 LONATE POZZOLO», che è un paese; «RID 7098927 CTR 1»,
-- che è un numero). Un estrattore scriverebbe «21015 LONATE POZ» come fornitore
-- nell'email al titolare: lo stesso difetto degli scarti al +5935%, un dato che
-- sembra preciso e non lo è. Quindi si passa grezza, e l'email la mostra come
-- citazione (`causaleBreve` in `_shared/quadraturaAllarmeTesti.ts` le toglie
-- solo la frase ripetuta e la coda dei numeri di contratto).
--
-- È opzionale: c'è sempre per i RID (un addebito è una riga sua), per le Ri.Ba.
-- solo quando quel giorno la distinta è una — due distinte fanno una riga a
-- totale e una delle due causali sarebbe una mezza verità.
-- ════════════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.ops_quadratura_aziende()
RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_righe jsonb := '[]'::jsonb;
  r record;
  v_soglie jsonb;
  v_fuori record;
  v_q jsonb;
BEGIN
  -- `riba_quadratura_distinte` e `scadenzario_quadratura` chiedono il permesso
  -- sui costi dell'azienda, che nessun utente ha quando il controllo gira da
  -- solo. Qui si dichiara il service role per la durata della transazione
  -- (`true` = solo locale): questa funzione è di sola lettura e il GRANT di
  -- EXECUTE è solo del service role, quindi non apre niente a nessun altro.
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);

  FOR r IN
    SELECT c.id, c.name FROM public.companies c
     WHERE c.deleted_at IS NULL ORDER BY c.name
  LOOP
    v_soglie := public.quadratura_soglie(r.id);
    -- Spento per questa azienda: non si guarda nemmeno.
    CONTINUE WHEN NOT coalesce((v_soglie->>'attiva')::boolean, true);

    SELECT count(*)::int AS quante,
           count(*) FILTER (WHERE coalesce(d.strumento, 'riba') = 'riba')::int AS quante_riba,
           count(*) FILTER (WHERE d.strumento = 'rid')::int AS quante_rid,
           max(abs(coalesce(d.scarto, 0))) AS scarto_massimo,
           sum(coalesce(d.importo_banca, 0)) AS banca,
           sum(coalesce(d.importo_nostro, 0)) AS nostre,
           min(d.data_distinta) AS dalla,
           jsonb_agg(jsonb_build_object(
             'data', d.data_distinta, 'strumento', coalesce(d.strumento, 'riba'),
             'banca', d.importo_banca, 'nostre', d.importo_nostro, 'riba', d.riba_nostre,
             'scarto', d.scarto, 'scarto_pct', d.scarto_pct,
             -- La riga dell'estratto conto, parola per parola: non è il nome del
             -- fornitore e l'email la cita, non la interpreta.
             'causale', d.causale
           ) ORDER BY d.data_distinta) AS elenco
      INTO v_fuori
      FROM public.riba_quadratura_distinte(r.id) d
     WHERE d.riga = 'distinta'
       AND abs(coalesce(d.scarto, 0))     > coalesce((v_soglie->>'scarto_euro')::numeric, 500)
       AND abs(coalesce(d.scarto_pct, 0)) > coalesce((v_soglie->>'scarto_pct')::numeric, 1);

    CONTINUE WHEN coalesce(v_fuori.quante, 0) = 0;

    v_q := public.scadenzario_quadratura(r.id);
    v_righe := v_righe || jsonb_build_object(
      'company_id', r.id,
      'azienda', r.name,
      'distinte', v_fuori.quante,
      'distinte_riba', v_fuori.quante_riba,
      'distinte_rid', v_fuori.quante_rid,
      'scarto_massimo', v_fuori.scarto_massimo,
      'banca', v_fuori.banca,
      'nostre', v_fuori.nostre,
      'dalla', v_fuori.dalla,
      'elenco', v_fuori.elenco,
      'soglia_pct', (v_soglie->>'scarto_pct')::numeric,
      'soglia_euro', (v_soglie->>'scarto_euro')::numeric,
      -- L'impronta cambia quando cambiano le righe che non quadrano (una nuova,
      -- una sistemata, uno scarto diverso): è il segnale per avvisare subito
      -- invece di aspettare il promemoria.
      'impronta', md5(r.id::text || coalesce(v_fuori.elenco::text, '')),
      'altro', v_q
    );
  END LOOP;

  RETURN v_righe;
END;
$function$;

REVOKE ALL ON FUNCTION public.ops_quadratura_aziende() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ops_quadratura_aziende() TO service_role;

COMMENT ON FUNCTION public.ops_quadratura_aziende() IS
  'Una riga per azienda con almeno un addebito (distinta Ri.Ba. o RID) fuori soglia rispetto alla banca, con l''elenco, lo strumento, la causale della banca, lo scarto più grosso e gli altri numeri dello scadenzario. Soglie da quadratura_soglie; le aziende che hanno spento gli avvisi non compaiono.';
