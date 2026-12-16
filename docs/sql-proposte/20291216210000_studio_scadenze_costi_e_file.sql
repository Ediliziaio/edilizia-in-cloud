-- PROPOSTA, NON APPLICATA. Scadenze, costi e file originali leggibili dallo studio delegato.
-- Si applica DOPO 20291216190000 (da cui prende private.studio_aziende_delegate) e 20291216200000
-- (fatture importate: senza, i saldi delle loro scadenze e i loro XML resterebbero chiusi).
--
-- Solo lettura, solo con delega ATTIVA. Per le tabelle vale lo stesso motivo della proposta
-- precedente: la lettura c'era, ma commercial_ancestor_select lascia passare solo i membri.
--
-- Tre funzioni calcolano i saldi ricontrollando da sé i permessi: senza aggiornarle, la pagina
-- dello scadenzario darebbe errore allo studio invece dell'elenco vuoto di oggi. Due controlli
-- confrontano parola per parola le regole (scadenze_saldi_policy_contract, usato dallo scadenzario,
-- e ricevute_reader_policy_contract, usato dai pagamenti ai fornitori) e, se non tornano, fermano
-- quelle pagine a TUTTE le aziende. Qui cambia tutto insieme e alla fine i due controlli vengono
-- eseguiti: se qualcosa non torna, si annulla tutto.
--
-- Da applicare fuori orario: creare o cambiare una regola blocca per un attimo anche gli accessi
-- (supautils tiene auth fino alla fine della transazione).

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';
SET LOCAL search_path = pg_catalog, public;

DO $do$
DECLARE
  r record; p record; v_qual text; v_nuova text; v_def text; v_vecchia_riga text; v_nuova_riga text;
BEGIN
  PERFORM 'private.studio_delega_attiva(uuid)'::regprocedure;
  IF NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'public.invoices'::regclass AND polname = 'commercial_ancestor_select'
                   AND strpos(pg_get_expr(polqual, polrelid), 'studio_aziende_delegate') > 0) THEN
    RAISE EXCEPTION 'Prima va applicata 20291216200000_studio_prima_nota_e_importate';
  END IF;
  PERFORM private.scadenze_saldi_policy_contract();
  PERFORM private.ricevute_reader_policy_contract();

  -- 1. Le due tabelle, ognuna insieme alla sua riga nel controllo.
  FOR r IN SELECT * FROM (VALUES
      ('scadenze', 'private.scadenze_saldi_policy_contract()', '(''scadenze'',''commercial_ancestor_select'',''r'',false,''{authenticated}''::text[],'),
      ('company_costs', 'private.ricevute_reader_policy_contract()', '(''company_costs'',''commercial_ancestor_select'',''r'',false,array[''authenticated'']::text[],')
    ) t(tabella, controllo, inizio) LOOP
    SELECT pol.polcmd, pol.polpermissive, pg_get_expr(pol.polqual, pol.polrelid) AS qual INTO p
      FROM pg_policy pol WHERE pol.polrelid = ('public.' || r.tabella)::regclass AND pol.polname = 'commercial_ancestor_select';
    IF NOT FOUND OR p.polcmd <> 'r' OR p.polpermissive THEN
      RAISE EXCEPTION 'Regola commercial_ancestor_select inattesa su %', r.tabella;
    END IF;
    CONTINUE WHEN strpos(p.qual, 'studio_aziende_delegate') > 0;
    v_qual := format('commercial_ancestor_access(company_id, to_jsonb(%I.*))', r.tabella);
    IF p.qual IS DISTINCT FROM v_qual THEN
      RAISE EXCEPTION 'La regola su % è cambiata: rivedere la proposta. Trovata: %', r.tabella, p.qual;
    END IF;
    EXECUTE format('ALTER POLICY commercial_ancestor_select ON public.%I USING (%s OR company_id = ANY ((SELECT private.studio_aziende_delegate(false))::uuid[]))', r.tabella, v_qual);
    SELECT pg_get_expr(pol.polqual, pol.polrelid) INTO v_nuova
      FROM pg_policy pol WHERE pol.polrelid = ('public.' || r.tabella)::regclass AND pol.polname = 'commercial_ancestor_select';

    v_def := pg_get_functiondef(r.controllo::regprocedure);
    v_vecchia_riga := r.inizio || quote_literal(v_qual) || ')';
    v_nuova_riga := r.inizio || quote_literal(v_nuova) || ')';
    IF (length(v_def) - length(replace(v_def, v_vecchia_riga, ''))) / length(v_vecchia_riga) <> 1 THEN
      RAISE EXCEPTION 'Il controllo % è cambiato: rivedere la proposta', r.controllo;
    END IF;
    EXECUTE replace(v_def, v_vecchia_riga, v_nuova_riga);
  END LOOP;

  -- 2. Le funzioni dei saldi: accanto a «membro dell'azienda», «studio con delega attiva».
  FOR r IN SELECT * FROM (VALUES
      ('private.scadenza_saldo_native_read(public.scadenze)',
       'public.commercial_ancestor_access(r.company_id,to_jsonb(r))',
       '(public.commercial_ancestor_access(r.company_id,to_jsonb(r))or private.studio_delega_attiva(r.company_id))'),
      ('private.costo_saldo_native_read(public.company_costs)',
       'public.commercial_ancestor_access((r).company_id,to_jsonb(r))',
       '(public.commercial_ancestor_access((r).company_id,to_jsonb(r))or private.studio_delega_attiva((r).company_id))'),
      ('private.scadenze_saldi_autorizzati(uuid,uuid[])',
       'public.commercial_ancestor_access(i.company_id,to_jsonb(i))is not true',
       '(public.commercial_ancestor_access(i.company_id,to_jsonb(i))or private.studio_delega_attiva(i.company_id))is not true')
    ) t(funzione, prima, dopo) LOOP
    v_def := pg_get_functiondef(r.funzione::regprocedure);
    CONTINUE WHEN strpos(v_def, 'studio_delega_attiva') > 0;
    IF (length(v_def) - length(replace(v_def, r.prima, ''))) / length(r.prima) <> 1 THEN
      RAISE EXCEPTION 'La funzione % è cambiata: rivedere la proposta', r.funzione;
    END IF;
    EXECUTE replace(v_def, r.prima, r.dopo);
  END LOOP;

  PERFORM private.scadenze_saldi_policy_contract();
  PERFORM private.ricevute_reader_policy_contract();
END $do$;

-- 3. Si legge e basta. Su queste due tabelle la scrittura era fermata solo dal fatto che lo studio
--    non vedeva il costo o la scadenza: vedendoli, la delega operativa avrebbe potuto cambiare le
--    rate dei fornitori e le date concordate. Chi ha anche un permesso nell'azienda resta com'è.
DROP POLICY IF EXISTS studio_non_modifica ON public.rate_fornitori;
CREATE POLICY studio_non_modifica ON public.rate_fornitori AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (company_id <> ALL ((SELECT private.studio_aziende_delegate(false))::uuid[])
         OR company_id = ANY ((SELECT public.aziende_con_uno_dei_permessi(ARRAY['can_view_costs', 'can_manage_purchasing']))::uuid[]));
DROP POLICY IF EXISTS studio_non_modifica ON public.scadenze_date_concordate;
CREATE POLICY studio_non_modifica ON public.scadenze_date_concordate AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (company_id <> ALL ((SELECT private.studio_aziende_delegate(false))::uuid[])
         OR company_id = ANY ((SELECT public.aziende_con_uno_dei_permessi(ARRAY['can_view_billing']))::uuid[]));
DROP POLICY IF EXISTS studio_non_inserisce ON public.scadenze_date_concordate;
CREATE POLICY studio_non_inserisce ON public.scadenze_date_concordate AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (company_id <> ALL ((SELECT private.studio_aziende_delegate(false))::uuid[])
         OR company_id = ANY ((SELECT public.aziende_con_uno_dei_permessi(ARRAY['can_view_billing']))::uuid[]));

-- 4. File originali: XML delle fatture (emesse importate e ricevute) e allegati della Prima nota.
--    L'azienda è la prima cartella del percorso. Le regole restrittive già presenti (uffici,
--    completezza dell'originale) restano e valgono anche per lo studio. Nessun altro archivio.
DROP POLICY IF EXISTS studio_file_originali ON storage.objects;
CREATE POLICY studio_file_originali ON storage.objects FOR SELECT TO authenticated
  USING (CASE WHEN bucket_id IN ('fatture-xml', 'prima-nota-attachments')
              THEN public.azienda_del_percorso(name) = ANY ((SELECT private.studio_aziende_delegate(false))::uuid[])
              ELSE false END);
