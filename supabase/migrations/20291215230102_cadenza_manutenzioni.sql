CREATE OR REPLACE FUNCTION public.manutenzione_registra_esecuzione(
  p_piano_id uuid,
  p_impianto_id uuid,
  p_operazione uuid,
  p_data date,
  p_esito text DEFAULT 'ok',
  p_note text DEFAULT NULL,
  p_da_elenco boolean DEFAULT false,
  p_ultima_attesa date DEFAULT NULL,
  p_scadenza_attesa date DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_piano public.piani_manutenzione%ROWTYPE;
  v_esecuzione public.esecuzioni_manutenzione%ROWTYPE;
  v_prossima date;
BEGIN
  IF auth.uid() IS NULL OR p_operazione IS NULL OR p_data IS NULL OR p_esito IS NULL THEN
    RAISE EXCEPTION 'Dati mancanti per registrare la manutenzione' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_piano FROM public.piani_manutenzione
    WHERE id = p_piano_id AND impianto_id = p_impianto_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Piano di manutenzione non disponibile per questo impianto' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_esecuzione FROM public.esecuzioni_manutenzione WHERE id = p_operazione;
  IF FOUND THEN
    IF (v_esecuzione.piano_id, v_esecuzione.data_esecuzione, v_esecuzione.esito, v_esecuzione.note)
       IS DISTINCT FROM (p_piano_id, p_data, p_esito, NULLIF(btrim(p_note), '')) THEN
      RAISE EXCEPTION 'Operazione già registrata con dati diversi' USING ERRCODE = '23505';
    END IF;
    RETURN v_esecuzione.id;
  END IF;

  IF p_da_elenco AND (v_piano.ultima_esecuzione, v_piano.prossima_scadenza)
      IS DISTINCT FROM (p_ultima_attesa, p_scadenza_attesa) THEN
    RAISE SQLSTATE 'PT409' USING MESSAGE = 'Il piano è cambiato. Aggiorna l’elenco prima di completare la manutenzione.';
  END IF;
  INSERT INTO public.esecuzioni_manutenzione(id, piano_id, tecnico_id, data_esecuzione, esito, note)
  VALUES (p_operazione, p_piano_id, CASE WHEN p_da_elenco THEN v_piano.tecnico_preferito ELSE auth.uid() END,
    p_data, p_esito, NULLIF(btrim(p_note), ''));

  -- Un intervento arretrato completa lo storico senza far retrocedere la scadenza.
  IF p_esito <> 'rinviata' AND (v_piano.ultima_esecuzione IS NULL OR p_data > v_piano.ultima_esecuzione) THEN
    -- I giorni espliciti hanno precedenza sulla cadenza di calendario.
    v_prossima := CASE
      WHEN v_piano.frequenza_giorni IS NOT NULL THEN p_data + v_piano.frequenza_giorni
      WHEN v_piano.frequenza_tipo = 'mensile' THEN (p_data + interval '1 month')::date
      WHEN v_piano.frequenza_tipo = 'trimestrale' THEN (p_data + interval '3 months')::date
      WHEN v_piano.frequenza_tipo = 'semestrale' THEN (p_data + interval '6 months')::date
      WHEN v_piano.frequenza_tipo = 'annuale' THEN (p_data + interval '1 year')::date
      ELSE p_data + 365 END;
    UPDATE public.piani_manutenzione
    SET ultima_esecuzione = p_data, prossima_scadenza = v_prossima
    WHERE id = v_piano.id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Impossibile aggiornare il piano di manutenzione' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN p_operazione;
END;
$$;
