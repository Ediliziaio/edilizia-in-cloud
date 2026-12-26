-- PROPOSTA, NON APPLICATA. Eliminare, annullare e riaprire una richiesta d'offerta a una ditta.
--
-- Oggi il registro sa creare, inviare e quotare, ma non tornare indietro: una richiesta sbagliata resta per sempre.
--  - «elimina»: solo una bozza mai uscita (né inviata, né pubblicata, né con offerta).
--  - «annulla»: una richiesta già uscita. Resta nello storico col motivo e sparisce dal portale della ditta.
--  - «riapri»: torna com'era, ma non sul portale: per ripubblicarla serve un gesto esplicito.
-- Una richiesta annullata rifiuta invio, offerta, contratto e pubblicazione. Con un contratto collegato non si tocca.
--
-- Cambia solo `private.gestisci_richieste`, l'ingresso di `public.registro_subappalto`; permessi e firma restano.
-- La risposta porta `annullabili: true`: l'app mostra i comandi solo se lo trova, quindi l'ordine con il deploy è libero.
--
-- Prima di applicarla: spostarla in supabase/migrations con una versione libera, `apply_migration`, riallineare il registro.
-- Prova: src/test/security/subappaltoAnnullaRichiesta.test.ts.
SET LOCAL lock_timeout = '3s';

CREATE OR REPLACE FUNCTION private.gestisci_richieste(p_azienda uuid, p_commessa uuid, p_operazione jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE
  archivio jsonb;
  elemento jsonb;
  base jsonb;
  destinatario_id uuid;
  richiesta_id uuid;
  tipo text := p_operazione->>'tipo';
  puo jsonb := '{"annullabili":true}';
BEGIN
  IF tipo IN ('elimina','annulla','riapri','invia','offerta','contratto','pubblica') THEN
    -- Prima i controlli di lettura (azienda, commessa, permessi), poi il blocco della riga.
    PERFORM private.registro_subappalto(p_azienda,p_commessa,NULL);
    IF coalesce(public.utente_sola_lettura(p_azienda), true)
      OR NOT coalesce(public.has_permission_for_company(auth.uid(), 'can_edit_orders', p_azienda), false)
    THEN RAISE EXCEPTION 'Modifica del subappalto non consentita.' USING ERRCODE = '42501'; END IF;
    richiesta_id := (p_operazione->>'id')::uuid;
    PERFORM 1 FROM private.registro_subappalto_commessa WHERE order_id=p_commessa FOR UPDATE;
    SELECT r INTO base FROM private.registro_subappalto_commessa a, jsonb_array_elements(a.richieste) r
      WHERE a.order_id=p_commessa AND r->>'id'=richiesta_id::text;
    IF tipo NOT IN ('elimina','annulla','riapri') THEN
      IF base->>'annullataIl' IS NOT NULL THEN
        RAISE EXCEPTION 'Questa richiesta è stata annullata. Riaprila per continuare.' USING ERRCODE='PT409';
      END IF;
    ELSE
      IF base IS NULL THEN
        -- Eliminare due volte dà lo stesso risultato.
        IF tipo='elimina' THEN RETURN private.registro_subappalto(p_azienda,p_commessa,NULL) || puo; END IF;
        RAISE EXCEPTION 'Richiesta non disponibile nella commessa.' USING ERRCODE='P0002';
      END IF;
      IF base->>'contrattoId' IS NOT NULL OR base#>>'{offerta,contrattoId}' IS NOT NULL THEN
        RAISE EXCEPTION 'Questa richiesta ha già un contratto collegato.' USING ERRCODE='PT409';
      END IF;
      IF tipo='elimina' AND (base->>'inviataIl' IS NOT NULL OR base ? 'offerta' OR base->>'annullataIl' IS NOT NULL) THEN
        RAISE EXCEPTION 'La richiesta è già uscita: si può annullare, non eliminare.' USING ERRCODE='PT409';
      END IF;
      IF tipo='annulla' AND base->>'inviataIl' IS NULL AND NOT base ? 'offerta' THEN
        RAISE EXCEPTION 'Questa è una bozza: si può eliminare.' USING ERRCODE='PT409';
      END IF;
      IF length(p_operazione->>'motivo') > 500 THEN RAISE EXCEPTION 'Motivo troppo lungo.' USING ERRCODE='22023'; END IF;
      IF (tipo='annulla') = (base->>'annullataIl' IS NOT NULL) AND tipo<>'elimina' THEN
        RETURN private.registro_subappalto(p_azienda,p_commessa,NULL) || puo;
      END IF;
      base := CASE tipo
        WHEN 'annulla' THEN (base - 'pubblicata') || jsonb_build_object('annullataIl',pg_catalog.clock_timestamp(),
          'motivoAnnullo',nullif(trim(p_operazione->>'motivo'),''))
        WHEN 'riapri' THEN base - 'annullataIl' - 'motivoAnnullo' END;
      UPDATE private.registro_subappalto_commessa SET versione=versione+1, richieste=coalesce((
        SELECT jsonb_agg(CASE WHEN r->>'id'=richiesta_id::text THEN base ELSE r END ORDER BY pos)
        FROM jsonb_array_elements(richieste) WITH ORDINALITY AS x(r,pos)
        WHERE tipo<>'elimina' OR r->>'id'<>richiesta_id::text),'[]')
        WHERE order_id=p_commessa;
      -- Dopo l'aggiornamento: il segnale alla ditta parte leggendo l'invito.
      IF tipo IN ('annulla','elimina') THEN
        DELETE FROM private.inviti_preventivo WHERE ordine=p_commessa AND richiesta=richiesta_id;
      END IF;
      RETURN private.registro_subappalto(p_azienda,p_commessa,NULL) || puo;
    END IF;
  END IF;

  IF tipo = 'multiple' THEN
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
    RETURN archivio || puo;
  ELSIF tipo = 'pubblica' THEN
    archivio := private.registro_subappalto(p_azienda,p_commessa,jsonb_build_object('tipo','invia','id',richiesta_id));
    SELECT r INTO base FROM jsonb_array_elements(archivio->'richieste') r WHERE r->>'id'=richiesta_id::text;
    IF base IS NULL OR base ? 'offerta' OR base ? 'contrattoId' THEN RAISE EXCEPTION 'Richiesta già chiusa.'; END IF;
    SELECT user_id INTO destinatario_id FROM public.subappaltatori
      WHERE company_id=p_azienda AND id=(base->>'dittaId')::uuid AND is_active IS NOT FALSE;
    IF destinatario_id IS NULL THEN RAISE EXCEPTION 'La ditta non ha un accesso attivo al portale.'; END IF;
    IF nullif(base->>'scadenza','')::date < (now() at time zone 'Europe/Rome')::date THEN RAISE EXCEPTION 'Richiesta scaduta.'; END IF;
    INSERT INTO private.inviti_preventivo VALUES(p_commessa,richiesta_id,(base->>'dittaId')::uuid,destinatario_id)
      ON CONFLICT (ordine,richiesta) DO NOTHING;
    UPDATE private.registro_subappalto_commessa SET richieste=(
      SELECT jsonb_agg(CASE WHEN r->>'id'=richiesta_id::text THEN r || '{"pubblicata":true}'::jsonb ELSE r END ORDER BY pos)
      FROM jsonb_array_elements(richieste) WITH ORDINALITY AS x(r,pos))
      WHERE order_id=p_commessa;
    RETURN private.registro_subappalto(p_azienda,p_commessa,NULL) || puo;
  END IF;
  RETURN private.registro_subappalto(p_azienda,p_commessa,p_operazione) || puo;
END $function$;
