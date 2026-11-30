-- L14 — Lo split payment resta fuori dal VP4, e nel registro si vede (30/11/2026)
--
-- Art. 17-ter DPR 633/1972 (dal 1° gennaio 2027: art. 65 del Testo unico IVA,
-- D.Lgs. 19 gennaio 2026 n. 10, che abroga l'art. 17-ter con l'art. 170). Per le
-- cessioni verso la pubblica amministrazione e gli enti elencati l'imposta «è in ogni
-- caso versata dalle medesime»: il DM 23 gennaio 2015, art. 2 c. 2, dice che il
-- fornitore «non è tenuto al pagamento dell'imposta ed opera la registrazione delle
-- fatture emesse ai sensi degli articoli 23 e 24 del decreto n. 633 del 1972 senza
-- computare l'imposta ivi indicata nella liquidazione periodica».
--
-- Letto su fonte primaria il 30/11/2026, e con due precisazioni che le nostre carte
-- non avevano:
--   · il DEBITORE dell'imposta resta il cedente (circolare AdE 15/E del 13/04/2015:
--     «non fa venire meno in capo al fornitore la qualifica di debitore dell'imposta»).
--     Il cessionario la VERSA. Qui conta perché il nostro VP4 è «imposta dovuta nel
--     periodo»: l'imposta in scissione non vi concorre, ma non perché non sia nostra.
--   · le istruzioni ufficiali della Comunicazione liquidazioni periodiche nominano
--     l'art. 17-ter proprio nel riquadro del VP4/VP5, con la condizione «se la relativa
--     imposta ha partecipato alla liquidazione periodica»: è il lato della PA che
--     acquista nell'esercizio di attività commerciale (DM 23/1/2015 art. 5 c. 2). Noi
--     siamo sempre il cedente — imprese edili, nessuna PA fra gli utenti — quindi la
--     regola «fuori dal VP4» è quella giusta per noi. Chi un giorno facesse liquidare
--     una PA da questo prodotto deve rileggere questa riga.
--
-- Il motore già escludeva l'imposta con esigibilità «S» dal totale che alimenta il
-- VP4, e già lasciava l'imponibile nel VP2 (che non filtra l'esigibilità): era giusto,
-- ma non c'era una prova e la regola era un letterale `<> 'S'` sparso in tre punti.
-- Qui diventa una funzione con un nome, provabile da sola e citabile; e il riepilogo
-- per registri prende la colonna che la circolare 15/E chiede («annotare in modo
-- distinto … senza far concorrere la medesima nella liquidazione di periodo»).
--
-- L'autorizzazione UE è prorogata al 30 giugno 2029 dalla Decisione di esecuzione (UE)
-- 2026/1728 del 10 luglio 2026, art. 1 n. 2. NON copre più le società quotate
-- nell'indice FTSE MIB: la lettera d) del comma 1-bis è soppressa dal D.L. 17 giugno
-- 2025 n. 84, art. 10, per le operazioni fatturate dal 1° luglio 2025. Il prodotto non
-- ha un elenco di categorie soggette — lo split payment si accende sul cliente
-- (`split_payment` in anagrafica) e sull'azienda (`split_payment_pa`) — quindi non c'è
-- niente da togliere: è chi compila l'anagrafica a decidere, e fa bene.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

-- ───────────────────────────────────────────────────────────────────────────────
-- 1. La regola, con un nome
-- ───────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.iva_imposta_versata_dal_cessionario(p_esigibilita text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $function$
  -- «S» nel tracciato della fattura elettronica è la scissione dei pagamenti:
  -- l'imposta la versa il cessionario (art. 17-ter DPR 633/72; DM 23/1/2015 art. 1
  -- c. 2 e art. 4 c. 1), quindi non concorre all'imposta dovuta da noi nel periodo.
  -- «I» (immediata) e «D» (differita) restano nostre: la «D» entra nel VP4 quando
  -- l'imposta diventa esigibile, non è esclusa.
  SELECT upper(btrim(coalesce(p_esigibilita, ''))) = 'S';
$function$;

COMMENT ON FUNCTION public.iva_imposta_versata_dal_cessionario(text) IS
  'Vero quando l''imposta della riga è versata dal cessionario in scissione dei pagamenti (esigibilità «S», art. 17-ter DPR 633/72 → art. 65 Testo unico IVA dal 2027): l''imponibile concorre al volume d''affari e al VP2, l''imposta NON concorre al VP4.';

REVOKE ALL ON FUNCTION public.iva_imposta_versata_dal_cessionario(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.iva_imposta_versata_dal_cessionario(text) TO authenticated, service_role;

-- ───────────────────────────────────────────────────────────────────────────────
-- 2. Il motore: la regola passa dalla funzione, e dice anche l'imponibile escluso
-- ───────────────────────────────────────────────────────────────────────────────
-- Sostituzione testuale sul corpo di produzione, con la guardia che ferma la
-- migrazione se il punto non c'è più (idioma di 20290721170000).

DO $motore$
DECLARE
  d text := pg_get_functiondef('public.liquidazione_iva_periodo(uuid,text,integer,integer,integer)'::regprocedure);
  n text;
  a1 text := '(SELECT coalesce(sum(imposta)    FILTER (WHERE esigibilita <> ''S''), 0) FROM vend_tutte) AS iva_vendite,';
  a2 text := '(SELECT coalesce(sum(imponibile) FILTER (WHERE esigibilita <> ''S''), 0) FROM vend_tutte) AS imp_vendite,';
  a3 text := '(SELECT coalesce(sum(imposta)    FILTER (WHERE esigibilita =  ''S''), 0) FROM vend_tutte) AS iva_split,';
  a4 text := '''split_payment'', round(t.iva_split, 2),';
BEGIN
  -- Già applicata: la migrazione si rigioca senza fare niente.
  IF position('iva_imposta_versata_dal_cessionario' in d) > 0
     AND position('imp_split' in d) > 0 THEN
    RETURN;
  END IF;
  IF position(a1 in d) = 0 OR position(a2 in d) = 0 OR position(a3 in d) = 0 OR position(a4 in d) = 0 THEN
    RAISE EXCEPTION 'liquidazione_iva_periodo: il punto dello split payment non è più quello atteso. Rileggere la funzione prima di sostituire.';
  END IF;
  n := replace(d, a1,
    '(SELECT coalesce(sum(imposta)    FILTER (WHERE NOT public.iva_imposta_versata_dal_cessionario(esigibilita)), 0) FROM vend_tutte) AS iva_vendite,');
  n := replace(n, a2,
    '(SELECT coalesce(sum(imponibile) FILTER (WHERE NOT public.iva_imposta_versata_dal_cessionario(esigibilita)), 0) FROM vend_tutte) AS imp_vendite,');
  n := replace(n, a3,
    '(SELECT coalesce(sum(imposta)    FILTER (WHERE public.iva_imposta_versata_dal_cessionario(esigibilita)), 0) FROM vend_tutte) AS iva_split,'
    || E'\n      (SELECT coalesce(sum(imponibile) FILTER (WHERE public.iva_imposta_versata_dal_cessionario(esigibilita)), 0) FROM vend_tutte) AS imp_split,');
  n := replace(n, a4,
    '''split_payment'', round(t.iva_split, 2),'
    || E'\n      ''imponibile_split_payment'', round(t.imp_split, 2),');
  EXECUTE n;
END $motore$;

-- I righi portano fuori anche l'imposta esclusa: senza, la quadratura del registro
-- vendite contro il VP4 non sa spiegare la differenza che lei stessa misura.
DO $righi$
DECLARE
  d text := pg_get_functiondef('public.liquidazione_iva_righi(uuid,integer,integer,jsonb)'::regprocedure);
  a text := E'    ''documenti'', b -> ''documenti'',\n    ''ipotesi'', b -> ''ipotesi'',';
BEGIN
  IF position(a in d) = 0 THEN
    RAISE EXCEPTION 'liquidazione_iva_righi: l''uscita non è più quella attesa. Rileggere la funzione prima di sostituire.';
  END IF;
  IF position('''escluso'', b -> ''escluso''' in d) > 0 THEN
    RETURN; -- già applicata
  END IF;
  EXECUTE replace(d, a,
    E'    ''documenti'', b -> ''documenti'',\n    ''escluso'', b -> ''escluso'',\n    ''ipotesi'', b -> ''ipotesi'',');
END $righi$;

-- ───────────────────────────────────────────────────────────────────────────────
-- 3. Il riepilogo per registri: una colonna per lo split payment
-- ───────────────────────────────────────────────────────────────────────────────
--
-- `imposta_split_payment` è un SOTTOINSIEME di `imposta`, come
-- `imposta_differita`: non si somma ai totali, si legge accanto. Sul foglio dello
-- studio l'imposta in scissione dei pagamenti non va confusa con quella dovuta, e la
-- differenza legittima fra il totale imposta del registro vendite e il VP4 è
-- esattamente questa colonna.
--
-- Sostituzione testuale sul corpo di produzione, come per il motore: otto punti, con
-- la guardia che ferma la migrazione se uno di essi non è più quello atteso.

DO $registri$
DECLARE
  d text := pg_get_functiondef('public.iva_riepilogo_registri(uuid,integer,integer)'::regprocedure);
  n text;
  coppie text[][] := ARRAY[
    -- 1. `mov`, ramo del registro acquisti: una colonna in piu', sempre zero.
    ARRAY[E'           0::numeric AS differita\n      FROM acq_tutte',
          E'           0::numeric AS differita,\n           0::numeric AS split\n      FROM acq_tutte'],
    -- 2. `mov`, ramo del registro vendite: qui la colonna si riempie.
    ARRAY[E'           CASE WHEN esigibilita = ''D'' THEN imposta ELSE 0 END\n      FROM vend_tutte',
          E'           CASE WHEN esigibilita = ''D'' THEN imposta ELSE 0 END,\n'
          || E'           CASE WHEN public.iva_imposta_versata_dal_cessionario(esigibilita) THEN imposta ELSE 0 END\n'
          || E'      FROM vend_tutte'],
    -- 3. `mov`, doppio passaggio (autofatture e reverse charge): mai in scissione.
    ARRAY[E'           a.imposta, 0, 0, 0\n      FROM acq_tutte a',
          E'           a.imposta, 0, 0, 0, 0\n      FROM acq_tutte a'],
    -- 4. la somma per codice.
    ARRAY[E'           round(coalesce(sum(m.non_imp) FILTER (WHERE m.nel_periodo), 0), 2) AS non_imp,\n'
          || E'           max(ic.descrizione) AS descrizione',
          E'           round(coalesce(sum(m.non_imp) FILTER (WHERE m.nel_periodo), 0), 2) AS non_imp,\n'
          || E'           round(coalesce(sum(m.split) FILTER (WHERE m.nel_periodo), 0), 2) AS split,\n'
          || E'           max(ic.descrizione) AS descrizione'],
    -- 5. il totale del registro.
    ARRAY[E'             ''imposta_differita'', coalesce(d.differita, 0), ''non_imponibile_esente'', coalesce(d.non_imp, 0))',
          E'             ''imposta_differita'', coalesce(d.differita, 0), ''non_imponibile_esente'', coalesce(d.non_imp, 0),\n'
          || E'             ''imposta_split_payment'', coalesce(d.split, 0))'],
    -- 6. la riga del registro, e le somme del laterale.
    ARRAY[E'               ''imposta_differita'', r.differita, ''non_imponibile_esente'', r.non_imp)',
          E'               ''imposta_differita'', r.differita, ''non_imponibile_esente'', r.non_imp,\n'
          || E'               ''imposta_split_payment'', r.split)'],
    ARRAY[E'             sum(r.differita) AS differita, sum(r.non_imp) AS non_imp',
          E'             sum(r.differita) AS differita, sum(r.non_imp) AS non_imp, sum(r.split) AS split'],
    -- 7. i totali di lato.
    ARRAY[E'               ''non_imponibile_esente'', round(sum((reg #>> ''{totale,non_imponibile_esente}'')::numeric), 2)) AS tot',
          E'               ''non_imponibile_esente'', round(sum((reg #>> ''{totale,non_imponibile_esente}'')::numeric), 2),\n'
          || E'               ''imposta_split_payment'', round(sum((reg #>> ''{totale,imposta_split_payment}'')::numeric), 2)) AS tot']
  ];
  i integer;
BEGIN
  IF to_regclass('public.iva_codici') IS NULL THEN
    RAISE EXCEPTION 'manca public.iva_codici: applica prima 20290720100000_iva_codici_anagrafica';
  END IF;
  -- Gia' applicata: la migrazione si rigioca senza fare niente.
  IF position('imposta_split_payment' in d) > 0 THEN
    RETURN;
  END IF;
  n := d;
  FOR i IN 1 .. array_length(coppie, 1) LOOP
    IF position(coppie[i][1] in n) = 0 THEN
      RAISE EXCEPTION 'iva_riepilogo_registri: il punto % non e'' piu'' quello atteso. Rileggere la funzione prima di sostituire.', i;
    END IF;
    n := replace(n, coppie[i][1], coppie[i][2]);
  END LOOP;
  EXECUTE n;
END $registri$;

REVOKE ALL ON FUNCTION public.iva_riepilogo_registri(uuid, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.iva_riepilogo_registri(uuid, integer, integer) TO authenticated, service_role;
