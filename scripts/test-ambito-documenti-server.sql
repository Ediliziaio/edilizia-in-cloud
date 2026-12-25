-- Chi legge i documenti di commessa registrati dal server (24/12/2026). Si lancia DOPO la migrazione
-- …_ambito_documenti_dal_server.sql, o nella stessa transazione. Solo azienda Demo 2, tutto annullato:
-- finisce sempre con un'eccezione, «PROVA RIUSCITA» o il primo controllo che non torna.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '50s';
CREATE TEMP TABLE prova_persone(nome text primary key, id uuid) ON COMMIT DROP;
INSERT INTO prova_persone VALUES
  ('titolare', 'e592255e-0c82-86cd-7f7b-d3046317f9cd'),
  ('pieno',    'd773222d-aada-2fcd-3f24-337340da2b93'),
  ('costi',    '74dde6aa-9a58-c0a0-6d6c-0c96f70f77ec'),
  ('importi',  'ef724933-95c6-5f6e-316a-54950729a325'),
  ('commesse', '13e2ca50-d885-abaf-e847-adebbe582452'),
  ('cliente',  '0525687e-31e2-43b4-92d2-d59520775eb3');
UPDATE public.staff_permissions s SET can_view_orders = true, can_edit_orders = true, can_manage_purchasing = false,
    can_view_costs = p.nome IN ('pieno', 'costi'), can_view_order_amounts = p.nome IN ('pieno', 'importi')
  FROM prova_persone p WHERE p.id = s.user_id AND p.nome NOT IN ('titolare', 'cliente')
   AND s.company_id = 'd2000000-0000-4000-a000-000000000002';
-- In Demo 2 nessun cliente ha un accesso attivo: questo si apre solo dentro la prova, a trigger spenti.
SET LOCAL session_replication_role = replica;
UPDATE public.profiles SET is_blocked = false WHERE id = '0525687e-31e2-43b4-92d2-d59520775eb3' AND company_id = 'd2000000-0000-4000-a000-000000000002';
SET LOCAL session_replication_role = origin;
DO $prova$
DECLARE
  az constant uuid := 'd2000000-0000-4000-a000-000000000002';
  ordine constant uuid := '8cb06e25-98e2-47fd-ac5c-92fad0e45319';
  chi record; caso record; bozza uuid; v text; atteso text; esito text := ''; letti text; n integer;
  vid uuid := gen_random_uuid(); doc uuid := gen_random_uuid(); alle uuid := gen_random_uuid(); evid uuid := gen_random_uuid();
  base_net numeric; ctx jsonb; terms jsonb; cartella text;
  -- righe = chi scrive; per ogni ambito voluto, quello che deve restare ('no' = rifiutato).
  attesi constant jsonb := '{
    "titolare": {"operativo":"operativo","vendita":"vendita","costi":"costi","riservato":"riservato","senza":"vendita"},
    "pieno":    {"operativo":"operativo","vendita":"vendita","costi":"costi","riservato":"costi","senza":"vendita"},
    "costi":    {"operativo":"operativo","vendita":"operativo","costi":"costi","riservato":"costi","senza":"operativo"},
    "importi":  {"operativo":"operativo","vendita":"vendita","costi":"vendita","riservato":"no","senza":"vendita"},
    "commesse": {"operativo":"operativo","vendita":"operativo","costi":"operativo","riservato":"no","senza":"operativo"}}';
BEGIN
  IF (SELECT company_id FROM public.orders WHERE id = ordine) IS DISTINCT FROM az THEN RAISE EXCEPTION 'Ordine fuori da Demo 2'; END IF;
  PERFORM set_config('request.method', 'POST', true), set_config('request.path', '/rpc/commessa_bozza_allega', true);

  -- 1. La bozza di Silvio: ogni persona registra dall'ingresso pubblico, con ogni ambito.
  FOR chi IN SELECT * FROM prova_persone WHERE nome <> 'cliente' LOOP
    INSERT INTO public.commessa_bozze(company_id, created_by, order_id, stato, eseguita_il) VALUES (az, chi.id, ordine, 'creata', now()) RETURNING id INTO bozza;
    FOR caso IN SELECT key AS voluto, value AS giusto FROM jsonb_each_text(attesi->chi.nome) LOOP
      PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', chi.id, 'role', 'authenticated')::text, true);
      BEGIN
        SET LOCAL ROLE authenticated;
        PERFORM public.commessa_bozza_allega(bozza, jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
          'path', 'orders/'||ordine||'/prova-'||chi.nome||'-'||caso.voluto||'.pdf', 'nome', 'prova-'||chi.nome||'-'||caso.voluto||'.pdf',
          'dimensione', 10, 'ambito', nullif(caso.voluto, 'senza')))));
        RESET ROLE;
        SELECT access_scope INTO v FROM public.order_attachments WHERE file_url = 'orders/'||ordine||'/prova-'||chi.nome||'-'||caso.voluto||'.pdf';
      EXCEPTION WHEN insufficient_privilege THEN
        RESET ROLE; v := 'no'; letti := sqlerrm;
      END;
      IF v IS DISTINCT FROM caso.giusto THEN RAISE EXCEPTION 'Bozza: % chiede %, atteso %, avuto % (%)', chi.nome, caso.voluto, caso.giusto, v, letti; END IF;
      n := coalesce(n, 0) + 1;
    END LOOP;
  END LOOP;
  esito := 'bozza '||n||' casi; ';

  -- 2. Un ambito inventato si rifiuta.
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', 'e592255e-0c82-86cd-7f7b-d3046317f9cd', 'role', 'authenticated')::text, true);
  SELECT id INTO bozza FROM public.commessa_bozze WHERE created_by = 'e592255e-0c82-86cd-7f7b-d3046317f9cd' AND order_id = ordine LIMIT 1;
  BEGIN
    PERFORM public.commessa_bozza_allega(bozza, jsonb_build_array(jsonb_build_object('path', 'orders/'||ordine||'/x.pdf', 'nome', 'x.pdf', 'ambito', 'tutti')));
    RAISE EXCEPTION 'Ambito inventato accettato';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;

  -- 3. La variante: PDF, allegato del modello e copia caricata, scritti dal service role.
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  SELECT o.total_amount + coalesce((SELECT sum(impatto_economico) FROM public.ordini_variazione WHERE order_id = ordine AND status = 'approvato'), 0) INTO base_net FROM public.orders o WHERE id = ordine;
  ctx := jsonb_build_object('currentNet', base_net, 'companyName', 'PROVA', 'customerName', 'PROVA');
  terms := jsonb_build_object('titolo', 'PROVA ANNULLATA', 'descrizione', 'Prova', 'impatto_economico', 50, 'impatto_giorni', 0);
  PERFORM public.variation_workflow_commit('save', 'e592255e-0c82-86cd-7f7b-d3046317f9cd', ordine, vid, 0, jsonb_build_object('context', ctx, 'terms', terms,
    'content', '{"title":"PROVA","description":"Prova","kind":"aggiunta","amount":"50","days":"0","dayUnit":"calendario","internalNotes":"","lines":[]}'::jsonb));
  cartella := az||'/'||ordine||'/'||vid||'/';
  FOR i IN 1..2 LOOP -- due volte: la ripetizione non deve essere rifiutata né cambiare niente
    PERFORM public.variation_workflow_commit('document', 'e592255e-0c82-86cd-7f7b-d3046317f9cd', ordine, vid, 1, jsonb_build_object('id', doc, 'pdf_path', cartella||doc||'/proposal.pdf',
      'pdf_name', 'PROVA.pdf', 'pdf_size', 100, 'document_hash', repeat('a', 64), 'public_terms', terms,
      'attachments', jsonb_build_array(jsonb_build_object('id', alle, 'name', 'Allegato.pdf', 'path', cartella||doc||'/'||alle||'.pdf', 'size', 10))));
  END LOOP;
  PERFORM public.variation_workflow_commit('evidence', 'e592255e-0c82-86cd-7f7b-d3046317f9cd', ordine, vid, 0, jsonb_build_object('id', evid, 'pdf_path', cartella||'evidence/'||evid||'.pdf',
    'file_name', 'firmata.pdf', 'file_size', 100, 'document_hash', repeat('c', 64), 'proposal_hash', repeat('a', 64)));
  SELECT string_agg(access_scope, ',') INTO v FROM public.order_attachments WHERE id IN (doc, alle, evid);
  IF v IS DISTINCT FROM 'vendita,vendita,vendita' THEN RAISE EXCEPTION 'Variante: ambiti %', v; END IF;

  -- 4. Chi legge i tre documenti della variante; poi, reso visibile, anche il cliente.
  FOR i IN 1..2 LOOP
    letti := '';
    FOR chi IN SELECT * FROM prova_persone ORDER BY nome LOOP
      PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', chi.id, 'role', 'authenticated')::text, true),
              set_config('request.method', 'GET', true), set_config('request.path', '/order_attachments', true);
      SET LOCAL ROLE authenticated;
      SELECT count(*) INTO n FROM public.order_attachments WHERE id IN (doc, alle, evid);
      RESET ROLE;
      letti := letti||chi.nome||'='||n||' ';
    END LOOP;
    atteso := 'cliente='||CASE i WHEN 1 THEN 0 ELSE 3 END||' commesse=0 costi=0 importi=3 pieno=3 titolare=3 ';
    IF letti IS DISTINCT FROM atteso THEN RAISE EXCEPTION 'Variante, lettura %: %, atteso %', i, letti, atteso; END IF;
    PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
    UPDATE public.order_attachments SET visible_to_customer = true WHERE id IN (doc, alle, evid);
  END LOOP;
  esito := esito||'variante: '||letti;

  -- 5. L'archiviazione della chat scrive col service role: il cliente legge «vendita», non il valore di partenza.
  FOR caso IN SELECT * FROM (VALUES ('chat-vendita.pdf', 'vendita'), ('chat-riservato.pdf', 'riservato')) x(nome, ambito) LOOP
    INSERT INTO public.order_attachments(order_id, file_name, file_url, file_type, file_size, uploaded_by, visible_to_customer, access_scope)
      VALUES (ordine, caso.nome, 'orders/'||ordine||'/'||caso.nome, 'application/pdf', 10, 'e592255e-0c82-86cd-7f7b-d3046317f9cd', true, caso.ambito);
  END LOOP;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', '0525687e-31e2-43b4-92d2-d59520775eb3', 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT string_agg(file_name, ',') INTO letti FROM public.order_attachments WHERE file_url LIKE 'orders/'||ordine||'/chat-%';
  RESET ROLE;
  IF letti IS DISTINCT FROM 'chat-vendita.pdf' THEN RAISE EXCEPTION 'Chat, il cliente legge: %', letti; END IF;
  -- Il percorso «<commessa>/<file>» il database lo rifiuta: lo prende per il materiale di un'altra tabella.
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  BEGIN
    INSERT INTO public.order_attachments(order_id, file_name, file_url, file_type, file_size, uploaded_by, access_scope)
      VALUES (ordine, 'corto.pdf', ordine||'/corto.pdf', 'application/pdf', 10, 'e592255e-0c82-86cd-7f7b-d3046317f9cd', 'vendita');
    RAISE EXCEPTION 'Percorso corto accettato';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- 6. Niente di aperto per sbaglio.
  IF has_function_privilege('anon', 'private.ambito_documento_consentito(uuid,text)', 'execute') THEN RAISE EXCEPTION 'Aperta ad anon'; END IF;
  IF has_function_privilege('authenticated', 'public.variation_workflow_commit(text,uuid,uuid,uuid,integer,jsonb)', 'execute') THEN RAISE EXCEPTION 'Variante aperta agli utenti'; END IF;
  SELECT count(*) INTO n FROM private.commessa_importi_lettori_scoperti;
  IF n <> 0 THEN RAISE EXCEPTION 'Lettori degli importi non verificati: %', n; END IF;
  RAISE EXCEPTION 'PROVA RIUSCITA — %', esito;
END
$prova$;
ROLLBACK;
