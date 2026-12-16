-- PROPOSTA, NON APPLICATA. Prima nota e fatture importate leggibili dallo studio delegato.
-- Si applica DOPO 20291216190000_studio_contabilita_e_iva.sql, da cui prende
-- private.studio_aziende_delegate: senza quella funzione si ferma e non cambia niente.
--
-- Le regole che danno allo studio la lettura ci sono già (…_accountant_select), ma una regola
-- restrittiva, commercial_ancestor_select, lascia passare solo i membri dell'azienda: lo studio
-- vedeva 0 fatture importate e 0 movimenti, senza nessun errore.
--
-- Si apre SOLO la lettura, solo con delega ATTIVA, solo su queste quattro tabelle. Le altre oltre
-- duecento con la stessa regola (preventivi, cantieri, foto, ticket…) restano come sono: per
-- questo NON si tocca commercial_ancestor_access, che è comune a tutte.
--
-- invoices è confrontata parola per parola da private.scadenze_saldi_policy_contract: se la regola
-- cambia e il controllo no, lo scadenzario si ferma a TUTTE le aziende. Qui cambiano insieme,
-- nella stessa transazione, e alla fine il controllo viene eseguito: se non torna, si annulla tutto.
--
-- Da applicare fuori orario: ALTER POLICY blocca per un attimo le tabelle.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
-- Con lo stesso percorso del controllo, le regole si leggono scritte allo stesso modo.
SET LOCAL search_path = pg_catalog, public;

DO $do$
DECLARE
  r record; p record; v_qual text; v_nuova text; v_def text; v_vecchia_riga text; v_nuova_riga text;
  v_controllo regprocedure := 'private.scadenze_saldi_policy_contract()'::regprocedure;
BEGIN
  PERFORM 'private.studio_aziende_delegate(boolean)'::regprocedure;
  -- Se lo scadenzario fosse già fuori contratto, non è questa la migrazione che lo aggiusta.
  PERFORM private.scadenze_saldi_policy_contract();

  FOR r IN SELECT * FROM (VALUES ('invoices'), ('invoice_lines'), ('invoice_payments'), ('prima_nota_entries')) t(tabella) LOOP
    SELECT pol.polcmd, pol.polpermissive, pg_get_expr(pol.polqual, pol.polrelid) AS qual INTO p
      FROM pg_policy pol WHERE pol.polrelid = ('public.' || r.tabella)::regclass AND pol.polname = 'commercial_ancestor_select';
    IF NOT FOUND OR p.polcmd <> 'r' OR p.polpermissive THEN
      RAISE EXCEPTION 'Regola commercial_ancestor_select inattesa su %', r.tabella;
    END IF;
    CONTINUE WHEN strpos(p.qual, 'studio_aziende_delegate') > 0;

    v_qual := CASE r.tabella WHEN 'invoice_lines' THEN 'commercial_ancestor_access(NULL::uuid, to_jsonb(invoice_lines.*))'
                             ELSE format('commercial_ancestor_access(company_id, to_jsonb(%I.*))', r.tabella) END;
    IF p.qual IS DISTINCT FROM v_qual THEN
      RAISE EXCEPTION 'La regola su % è cambiata: rivedere la proposta. Trovata: %', r.tabella, p.qual;
    END IF;

    -- I membri dell'azienda passano dalla prima metà, come oggi. L'elenco delle aziende dello
    -- studio si calcola una volta per query, non per riga.
    EXECUTE format('ALTER POLICY commercial_ancestor_select ON public.%I USING (%s OR %s)', r.tabella, v_qual,
      CASE r.tabella
        -- Le righe non hanno l'azienda: seguono la loro fattura, che ha già la sua regola.
        WHEN 'invoice_lines' THEN 'EXISTS (SELECT 1 FROM public.invoices f WHERE f.id = invoice_lines.invoice_id AND f.company_id = ANY ((SELECT private.studio_aziende_delegate(false))::uuid[]))'
        ELSE 'company_id = ANY ((SELECT private.studio_aziende_delegate(false))::uuid[])' END);

    IF r.tabella = 'invoices' THEN
      SELECT pg_get_expr(pol.polqual, pol.polrelid) INTO v_nuova
        FROM pg_policy pol WHERE pol.polrelid = 'public.invoices'::regclass AND pol.polname = 'commercial_ancestor_select';
      v_def := pg_get_functiondef(v_controllo);
      v_vecchia_riga := '(''invoices'',''commercial_ancestor_select'',''r'',false,''{authenticated}''::text[],' || quote_literal(v_qual) || ')';
      v_nuova_riga := '(''invoices'',''commercial_ancestor_select'',''r'',false,''{authenticated}''::text[],' || quote_literal(v_nuova) || ')';
      IF (length(v_def) - length(replace(v_def, v_vecchia_riga, ''))) / length(v_vecchia_riga) <> 1 THEN
        RAISE EXCEPTION 'Il controllo dello scadenzario è cambiato: rivedere la proposta';
      END IF;
      EXECUTE replace(v_def, v_vecchia_riga, v_nuova_riga);
    END IF;
  END LOOP;

  PERFORM private.scadenze_saldi_policy_contract();
END $do$;
