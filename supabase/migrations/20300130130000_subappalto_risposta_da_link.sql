-- La ditta risponde a una richiesta d'offerta da un link personale, senza account. Applicata in produzione il 26/12/2026.
--
--  - `link_preventivo` (ufficio): crea un link. Nel database resta solo l'impronta del gettone, mai il gettone.
--  - `preventivo_da_link` (SOLO service role, la chiama la funzione edge `preventivo-ditta`): legge o risponde.
--  - `portale_preventivi`: stesse regole del link, quindi anche prezzi parziali e «Non partecipo».
-- Annullare la richiesta chiude il link senza toccarlo: riaprendola torna a funzionare. Eliminarla lo chiude per sempre.
--
-- Una risposta della ditta scrive `offerta` (come quella registrata a mano) e accanto `risposta`: note, voci che non fa,
-- messaggio, allegato. Il rifiuto scrive solo `rifiuto`, e finché il termine è aperto può diventare un'offerta.
--
-- Prova: src/test/security/subappaltoRispostaDaLink.test.ts.
SET LOCAL lock_timeout = '3s';

CREATE TABLE IF NOT EXISTS private.link_preventivo (
  impronta text PRIMARY KEY CHECK (impronta ~ '^[0-9a-f]{64}$'),
  numero bigint GENERATED ALWAYS AS IDENTITY,
  ordine uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  richiesta uuid NOT NULL,
  creato_da uuid,
  creato_il timestamptz NOT NULL DEFAULT now(),
  scade_il timestamptz NOT NULL,
  aperto_il timestamptz
);
CREATE INDEX IF NOT EXISTS link_preventivo_richiesta_idx ON private.link_preventivo (ordine, richiesta);
ALTER TABLE private.link_preventivo ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.link_preventivo FROM PUBLIC, anon, authenticated;

-- Il documento allegato dalla ditta. Nessuna regola sugli oggetti: ci arriva solo la funzione edge.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('preventivi-ditte', 'preventivi-ditte', false, 15728640, ARRAY['application/pdf','image/jpeg','image/png'])
ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION private.link_preventivo_crea(p_azienda uuid, p_commessa uuid, p_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE
  r jsonb;
  gettone text;
  oggi date := (now() AT TIME ZONE 'Europe/Rome')::date;
BEGIN
  SELECT x INTO r FROM jsonb_array_elements(private.registro_subappalto(p_azienda,p_commessa,NULL)->'richieste') x
    WHERE x->>'id'=p_id::text;
  IF coalesce(public.utente_sola_lettura(p_azienda), true)
    OR NOT coalesce(public.has_permission_for_company(auth.uid(), 'can_edit_orders', p_azienda), false)
  THEN RAISE EXCEPTION 'Modifica del subappalto non consentita.' USING ERRCODE='42501'; END IF;
  IF r IS NULL THEN RAISE EXCEPTION 'Richiesta non disponibile nella commessa.' USING ERRCODE='P0002'; END IF;
  IF r->>'annullataIl' IS NOT NULL OR r ? 'offerta' OR r->>'contrattoId' IS NOT NULL
    OR nullif(r->>'scadenza','')::date < oggi
  THEN RAISE EXCEPTION 'Questa richiesta è chiusa o scaduta: il link non serve più.' USING ERRCODE='PT409'; END IF;
  -- Due uuid casuali: 244 bit, non indovinabile.
  gettone := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  -- Restano validi gli ultimi dieci: un link copiato non spegne quello già spedito per email.
  DELETE FROM private.link_preventivo WHERE impronta IN (
    SELECT impronta FROM private.link_preventivo WHERE ordine=p_commessa AND richiesta=p_id ORDER BY numero DESC OFFSET 9);
  -- Dopo il termine non si risponde più, ma la ditta può ancora rileggere cosa ha mandato.
  INSERT INTO private.link_preventivo(impronta, ordine, richiesta, creato_da, scade_il)
  VALUES (encode(sha256(convert_to(gettone,'UTF8')),'hex'), p_commessa, p_id, auth.uid(),
    (coalesce(nullif(r->>'scadenza','')::date, oggi + 60) + 31)::timestamp AT TIME ZONE 'Europe/Rome');
  RETURN gettone;
END $function$;
REVOKE ALL ON FUNCTION private.link_preventivo_crea(uuid,uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.link_preventivo_crea(uuid,uuid,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.link_preventivo(p_azienda uuid, p_commessa uuid, p_id uuid)
RETURNS text LANGUAGE sql SET search_path TO '' AS $function$ SELECT private.link_preventivo_crea(p_azienda,p_commessa,p_id) $function$;
REVOKE ALL ON FUNCTION public.link_preventivo(uuid,uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.link_preventivo(uuid,uuid,uuid) TO authenticated;

-- La risposta della ditta, controllata una volta sola per link e portale. Chi la chiama ha già bloccato la riga
-- del registro e verificato chi risponde.
CREATE OR REPLACE FUNCTION private.applica_risposta_ditta(r jsonb, p jsonb, p_da text)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO '' AS $function$
DECLARE
  oggi date := (now() AT TIME ZONE 'Europe/Rome')::date;
  prezzi jsonb := coalesce(p->'prezzi','{}');
  note jsonb := coalesce(p->'note','{}');
  escluse jsonb := coalesce(p->'escluse','[]');
  messaggio text := nullif(trim(p->>'messaggio'),'');
BEGIN
  IF r IS NULL OR r->>'annullataIl' IS NOT NULL OR r ? 'offerta' OR r->>'contrattoId' IS NOT NULL
    OR nullif(r->>'scadenza','')::date < oggi
  THEN RAISE EXCEPTION 'Richiesta scaduta, già chiusa o non disponibile.' USING ERRCODE='PT409'; END IF;
  IF jsonb_typeof(p) IS DISTINCT FROM 'object' OR pg_column_size(p) > 300000 OR length(messaggio) > 1000
  THEN RAISE EXCEPTION 'Controlla i dati della risposta.' USING ERRCODE='22023'; END IF;

  IF p->'rifiuto' = 'true'::jsonb THEN
    RETURN r || jsonb_build_object('rifiuto', jsonb_build_object('il',clock_timestamp(),'motivo',messaggio,'da',p_da));
  END IF;

  IF jsonb_typeof(prezzi) <> 'object' OR jsonb_typeof(note) <> 'object' OR jsonb_typeof(escluse) <> 'array'
  THEN RAISE EXCEPTION 'Controlla i dati della risposta.' USING ERRCODE='22023'; END IF;
  IF prezzi = '{}'::jsonb THEN RAISE EXCEPTION 'Inserisci almeno un prezzo.' USING ERRCODE='22023'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_each(prezzi) x WHERE jsonb_typeof(x.value) <> 'number'
      OR x.value::text !~ '^[0-9]{1,9}([.][0-9]{1,2})?$' OR x.value::text::numeric <= 0)
  THEN RAISE EXCEPTION 'Un prezzo non è valido: deve essere maggiore di zero, con due decimali al massimo.' USING ERRCODE='22023'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_each(note) x WHERE jsonb_typeof(x.value) <> 'string' OR length(x.value #>> '{}') > 500)
  THEN RAISE EXCEPTION 'Una nota è troppo lunga.' USING ERRCODE='22023'; END IF;
  IF EXISTS (
      SELECT k FROM (SELECT jsonb_object_keys(prezzi) k UNION ALL SELECT jsonb_object_keys(note)
        UNION ALL SELECT jsonb_array_elements_text(escluse)) c
      WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r->'righe') v WHERE v->>'id'=c.k))
    OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(escluse) e WHERE prezzi ? e)
  THEN RAISE EXCEPTION 'Una voce della risposta non appartiene a questa richiesta.' USING ERRCODE='22023'; END IF;

  RETURN (r - 'rifiuto') || jsonb_build_object(
    'offerta', jsonb_build_object('prezzi',prezzi,'data',oggi,
      'riferimento',CASE p_da WHEN 'portale' THEN 'Portale ditta' ELSE 'Risposta online' END),
    'risposta', jsonb_strip_nulls(jsonb_build_object('il',clock_timestamp(),'da',p_da,'messaggio',messaggio,
      'allegato',CASE WHEN jsonb_typeof(p->'allegato')='object'
        THEN jsonb_build_object('percorso',p#>>'{allegato,percorso}','nome',left(p#>>'{allegato,nome}',200)) END))
      || jsonb_build_object('prezzi',prezzi,'note',note,'escluse',escluse));
END $function$;
REVOKE ALL ON FUNCTION private.applica_risposta_ditta(jsonb,jsonb,text) FROM PUBLIC, anon, authenticated;

-- Quello che la ditta può leggere: le sue righe e le condizioni. Mai costi, venduto o altre ditte.
CREATE OR REPLACE FUNCTION private.richiesta_per_ditta(r jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path TO '' AS $function$
  SELECT jsonb_build_object('id',r->>'id','commessa',r->>'commessa','luogo',r->>'luogo','scadenza',r->>'scadenza',
    'istruzioni',r->>'istruzioni','attivita',r->>'attivita','dal',r#>>'{periodo,dal}','al',r#>>'{periodo,al}',
    'righe',(SELECT jsonb_agg(jsonb_build_object('id',v->>'id','descrizione',v->>'descrizione','fase',v->>'fase',
      'unita',v->>'unita','quantita',v->'quantita','comprende',v->>'comprende') ORDER BY n)
      FROM jsonb_array_elements(r->'righe') WITH ORDINALITY z(v,n)))
$function$;
REVOKE ALL ON FUNCTION private.richiesta_per_ditta(jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.preventivo_da_link(p_impronta text, p_risposta jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE
  l private.link_preventivo%ROWTYPE;
  azienda uuid;
  nome_ditta text;
  r jsonb;
  pos integer;
  stato text;
BEGIN
  SELECT * INTO l FROM private.link_preventivo WHERE impronta=p_impronta AND scade_il > now();
  IF l.impronta IS NULL THEN RETURN NULL; END IF;
  SELECT company_id INTO azienda FROM public.orders WHERE id=l.ordine AND deleted_at IS NULL;
  IF azienda IS NULL THEN RETURN NULL; END IF;
  IF p_risposta IS NOT NULL THEN
    PERFORM 1 FROM private.registro_subappalto_commessa WHERE order_id=l.ordine FOR UPDATE;
  END IF;
  SELECT x.v, (x.n - 1)::integer INTO r, pos FROM private.registro_subappalto_commessa a,
    jsonb_array_elements(a.richieste) WITH ORDINALITY x(v,n) WHERE a.order_id=l.ordine AND x.v->>'id'=l.richiesta::text;
  IF r IS NULL THEN RETURN NULL; END IF;
  SELECT ragione_sociale INTO nome_ditta FROM public.subappaltatori
    WHERE id=(r->>'dittaId')::uuid AND company_id=azienda AND is_active IS NOT FALSE;
  IF nome_ditta IS NULL THEN RETURN NULL; END IF;

  IF p_risposta IS NOT NULL THEN
    r := private.applica_risposta_ditta(r, p_risposta, 'link');
    UPDATE private.registro_subappalto_commessa
      SET versione=versione+1, richieste=jsonb_set(richieste, ARRAY[pos::text], r) WHERE order_id=l.ordine;
  ELSIF l.aperto_il IS NULL THEN
    UPDATE private.link_preventivo SET aperto_il=now() WHERE impronta=l.impronta;
  END IF;

  stato := CASE
    WHEN r->>'annullataIl' IS NOT NULL THEN 'annullata'
    WHEN r ? 'risposta' AND r ? 'offerta' THEN 'risposta'
    WHEN r ? 'offerta' OR r->>'contrattoId' IS NOT NULL THEN 'chiusa'
    WHEN nullif(r->>'scadenza','')::date < (now() AT TIME ZONE 'Europe/Rome')::date THEN 'scaduta'
    WHEN r ? 'rifiuto' THEN 'rifiutata'
    ELSE 'aperta' END;
  RETURN jsonb_build_object('stato',stato,'azienda',azienda,'ordine',l.ordine,'ditta',nome_ditta)
    || CASE WHEN stato IN ('aperta','rifiutata','risposta') THEN jsonb_build_object('richiesta',private.richiesta_per_ditta(r)) ELSE '{}' END
    -- Rilegge solo quello che ha mandato lei: i prezzi che l'ufficio corregge dopo stanno in `offerta` e qui non si mostrano.
    || CASE WHEN stato='risposta' THEN jsonb_build_object('risposta',
      (r->'risposta') #- '{allegato,percorso}') ELSE '{}' END;
END $function$;
REVOKE ALL ON FUNCTION public.preventivo_da_link(text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.preventivo_da_link(text,jsonb) TO service_role;

-- Il portale con accesso: `p_prezzi` resta la mappa voce → prezzo di prima, oppure la risposta completa
-- ({prezzi, note, escluse, messaggio} o {rifiuto:true}), riconosciuta dalle sue chiavi.
CREATE OR REPLACE FUNCTION private.portale_preventivi(p_ordine uuid, p_id uuid, p_prezzi jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE
  uid uuid := auth.uid();
  rig record;
  risultato jsonb := '[]';
  r jsonb;
BEGIN
  IF uid IS NULL OR coalesce(public.utente_bloccato(),true) THEN RAISE EXCEPTION 'Accesso negato.' USING ERRCODE='42501'; END IF;
  IF p_prezzi IS NOT NULL THEN
    IF p_ordine IS NULL OR p_id IS NULL OR jsonb_typeof(p_prezzi)<>'object' OR p_prezzi='{}' THEN RAISE EXCEPTION 'Verifica i prezzi.'; END IF;
    PERFORM 1 FROM private.registro_subappalto_commessa a JOIN private.inviti_preventivo i ON i.ordine=a.order_id
      WHERE i.ordine=p_ordine AND i.richiesta=p_id AND i.destinatario=uid FOR UPDATE OF a;
  END IF;
  FOR rig IN
    SELECT i.ordine, x.voce, x.pos FROM private.inviti_preventivo i
    JOIN public.orders o ON o.id=i.ordine AND o.deleted_at IS NULL
    JOIN public.subappaltatori s ON s.id=i.ditta AND s.company_id=o.company_id AND s.user_id=uid AND s.is_active IS NOT FALSE
    JOIN private.registro_subappalto_commessa a ON a.order_id=i.ordine
    CROSS JOIN LATERAL jsonb_array_elements(a.richieste) WITH ORDINALITY x(voce,pos)
    WHERE i.destinatario=uid AND o.company_id=public.get_my_company_id()
      AND x.voce->>'id'=i.richiesta::text AND x.voce->>'dittaId'=i.ditta::text
      AND (p_prezzi IS NULL OR (i.ordine=p_ordine AND i.richiesta=p_id))
    ORDER BY x.voce->>'creataIl' DESC
  LOOP
    r := rig.voce;
    IF p_prezzi IS NOT NULL THEN
      r := private.applica_risposta_ditta(r, CASE WHEN p_prezzi ?| ARRAY['prezzi','rifiuto'] THEN p_prezzi - 'allegato'
        ELSE jsonb_build_object('prezzi',p_prezzi) END, 'portale');
      UPDATE private.registro_subappalto_commessa SET versione=versione+1,
        richieste=jsonb_set(richieste,ARRAY[(rig.pos-1)::text],r) WHERE order_id=rig.ordine;
      RETURN 'true';
    END IF;
    IF r ? 'offerta' OR r ? 'contrattoId' OR r->>'annullataIl' IS NOT NULL
      OR nullif(r->>'scadenza','')::date < (now() AT TIME ZONE 'Europe/Rome')::date THEN CONTINUE; END IF;
    risultato := risultato || jsonb_build_array(private.richiesta_per_ditta(r) || jsonb_build_object('ordine',rig.ordine,'parziali',true,'rifiutata',r ? 'rifiuto'));
  END LOOP;
  IF p_prezzi IS NOT NULL THEN RAISE EXCEPTION 'Richiesta scaduta, già chiusa o non disponibile.' USING ERRCODE='PT409'; END IF;
  RETURN risultato;
END $function$;
REVOKE ALL ON FUNCTION private.portale_preventivi(uuid,uuid,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.portale_preventivi(uuid,uuid,jsonb) TO authenticated;
