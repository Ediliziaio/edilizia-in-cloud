BEGIN;
CREATE TABLE private.inviti_preventivo (
  ordine uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  richiesta uuid NOT NULL,
  ditta uuid NOT NULL REFERENCES public.subappaltatori(id) ON DELETE CASCADE,
  destinatario uuid NOT NULL,
  PRIMARY KEY (ordine,richiesta)
);
ALTER TABLE private.inviti_preventivo ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.inviti_preventivo FROM PUBLIC,anon,authenticated;

CREATE FUNCTION private.gestisci_richieste(p_azienda uuid,p_commessa uuid,p_operazione jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  archivio jsonb;
  elemento jsonb;
  base jsonb;
  destinatario_id uuid;
  richiesta_id uuid;
BEGIN
  IF p_operazione->>'tipo' = 'multiple' THEN
    base := p_operazione->'richiesta';
    IF jsonb_typeof(p_operazione->'altre') IS DISTINCT FROM 'array'
       OR jsonb_array_length(p_operazione->'altre') NOT BETWEEN 1 AND 49 THEN
      RAISE EXCEPTION 'Seleziona da 2 a 50 ditte.';
    END IF;
    IF (SELECT count(DISTINCT (r->>'dittaId')::uuid) FROM jsonb_array_elements((p_operazione->'altre') || jsonb_build_array(base)) r)
       <> 1 + jsonb_array_length(p_operazione->'altre')
       OR (SELECT count(DISTINCT (r->>'id')::uuid) FROM jsonb_array_elements((p_operazione->'altre') || jsonb_build_array(base)) r)
       <> 1 + jsonb_array_length(p_operazione->'altre') THEN RAISE EXCEPTION 'Controlla le ditte duplicate.'; END IF;
    FOR elemento IN SELECT value FROM jsonb_array_elements((p_operazione->'altre') || jsonb_build_array(base)) LOOP
      archivio := private.registro_subappalto(p_azienda,p_commessa,jsonb_build_object('tipo','crea','richiesta',
        base || jsonb_build_object('id',elemento->>'id','dittaId',elemento->>'dittaId')));
    END LOOP;
    RETURN archivio;
  ELSIF p_operazione->>'tipo' = 'pubblica' THEN
    richiesta_id := (p_operazione->>'id')::uuid;
    archivio := private.registro_subappalto(p_azienda,p_commessa,jsonb_build_object('tipo','invia','id',richiesta_id));
    SELECT r INTO base FROM jsonb_array_elements(archivio->'richieste') r WHERE r->>'id'=richiesta_id::text;
    IF base IS NULL OR base ? 'offerta' OR base ? 'contrattoId' THEN RAISE EXCEPTION 'Richiesta già chiusa.'; END IF;
    SELECT user_id INTO destinatario_id FROM public.subappaltatori
      WHERE company_id=p_azienda AND id=(base->>'dittaId')::uuid AND is_active IS NOT FALSE;
    IF destinatario_id IS NULL THEN RAISE EXCEPTION 'La ditta non ha un accesso attivo al portale.'; END IF;
    IF nullif(base->>'scadenza','')::date < CURRENT_DATE THEN RAISE EXCEPTION 'Richiesta scaduta.'; END IF;
    INSERT INTO private.inviti_preventivo VALUES(p_commessa,richiesta_id,(base->>'dittaId')::uuid,destinatario_id)
      ON CONFLICT (ordine,richiesta) DO NOTHING;
    UPDATE private.registro_subappalto_commessa SET richieste=(
      SELECT jsonb_agg(CASE WHEN r->>'id'=richiesta_id::text THEN r || '{"pubblicata":true}'::jsonb ELSE r END ORDER BY pos)
      FROM jsonb_array_elements(richieste) WITH ORDINALITY AS x(r,pos))
      WHERE order_id=p_commessa;
    RETURN private.registro_subappalto(p_azienda,p_commessa,NULL);
  END IF;
  RETURN private.registro_subappalto(p_azienda,p_commessa,p_operazione);
END $$;
CREATE OR REPLACE FUNCTION public.registro_subappalto(p_azienda uuid,p_commessa uuid,p_operazione jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT private.gestisci_richieste(p_azienda,p_commessa,p_operazione)
$$;

CREATE FUNCTION private.portale_preventivi(p_ordine uuid,p_id uuid,p_prezzi jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  uid uuid := auth.uid();
  rig record;
  risultato jsonb := '[]';
  r jsonb;
BEGIN
  IF uid IS NULL OR coalesce(public.utente_bloccato(),true) THEN RAISE EXCEPTION 'Accesso negato.' USING ERRCODE='42501'; END IF;
  IF p_prezzi IS NOT NULL THEN
    IF p_ordine IS NULL OR p_id IS NULL OR jsonb_typeof(p_prezzi)<>'object' OR p_prezzi='{}' OR pg_column_size(p_prezzi)>100000 THEN RAISE EXCEPTION 'Verifica i prezzi.'; END IF;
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
    IF r ? 'offerta' OR r ? 'contrattoId' OR nullif(r->>'scadenza','')::date < CURRENT_DATE THEN CONTINUE; END IF;
    IF p_prezzi IS NOT NULL THEN
      IF EXISTS(SELECT 1 FROM jsonb_each(p_prezzi) p WHERE jsonb_typeof(p.value)<>'number' OR p.value::text !~ '^[0-9]{1,9}([.][0-9]{1,2})?$'
        OR (p.value::text)::numeric<=0 OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(r->'righe') v WHERE v->>'id'=p.key))
        OR jsonb_array_length(r->'righe')<>(SELECT count(*) FROM jsonb_object_keys(p_prezzi))
        THEN RAISE EXCEPTION 'Inserisci un prezzo positivo per ogni voce.'; END IF;
      UPDATE private.registro_subappalto_commessa SET versione=versione+1,
        richieste=jsonb_set(richieste,ARRAY[(rig.pos-1)::text,'offerta'],jsonb_build_object('prezzi',p_prezzi,'riferimento','Portale ditta','data',CURRENT_DATE))
        WHERE order_id=rig.ordine;
      RETURN 'true';
    END IF;
    risultato := risultato || jsonb_build_array(jsonb_build_object('ordine',rig.ordine,'id',r->>'id','commessa',r->>'commessa',
      'scadenza',r->>'scadenza','istruzioni',r->>'istruzioni','attivita',r->>'attivita','dal',r#>>'{periodo,dal}','al',r#>>'{periodo,al}',
      'righe',(SELECT jsonb_agg(jsonb_build_object('id',v->>'id','descrizione',v->>'descrizione','fase',v->>'fase','unita',v->>'unita',
        'quantita',v->'quantita','comprende',v->>'comprende') ORDER BY n) FROM jsonb_array_elements(r->'righe') WITH ORDINALITY z(v,n))));
  END LOOP;
  IF p_prezzi IS NOT NULL THEN RAISE EXCEPTION 'Richiesta scaduta, già chiusa o non disponibile.' USING ERRCODE='PT409'; END IF;
  RETURN risultato;
END $$;
CREATE FUNCTION public.portale_preventivi(p_ordine uuid DEFAULT NULL,p_id uuid DEFAULT NULL,p_prezzi jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT private.portale_preventivi(p_ordine,p_id,p_prezzi) $$;
REVOKE ALL ON FUNCTION private.gestisci_richieste(uuid,uuid,jsonb), private.portale_preventivi(uuid,uuid,jsonb), public.portale_preventivi(uuid,uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.gestisci_richieste(uuid,uuid,jsonb), private.portale_preventivi(uuid,uuid,jsonb), public.portale_preventivi(uuid,uuid,jsonb) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
