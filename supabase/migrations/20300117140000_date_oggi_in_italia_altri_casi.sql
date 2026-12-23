-- La data di oggi subito dopo mezzanotte: gli altri casi, dopo i pagamenti di 20300117131500.
--
-- Il database lavora in UTC: tra mezzanotte e l'una (le due con l'ora legale) `current_date` è ancora ieri.
-- Il giorno giusto è quello italiano, `(now() at time zone 'Europe/Rome')::date`. Tre difetti, stessa causa:
--
--  1. RIFIUTI. Un carico di materiale, una bolla con matricole, l'offerta di una ditta, la stampa definitiva del
--     giornale con la data di oggi passavano per «futuri»; lo storno di un anticipo compensato, che va registrato
--     alla data di oggi, veniva rifiutato proprio perché datato oggi.
--  2. ANTICIPI. Una compensazione di oggi non si vedeva: il debito risultava intero nello scadenzario, nelle rate,
--     nei saldi e nelle proposte di abbinamento, e pagare il resto veniva rifiutato. Le funzioni che calcolano gli
--     anticipi cambiano tutte insieme allo storno: cambiando solo il controllo, il debito non si riaprirebbe.
--  3. DATE MESSE DAL DATABASE. Acconti, incassi, assegni, stipendi, storni e compensazioni senza una data scelta
--     nascevano datati ieri.
--
-- Cambia soltanto il giorno: messaggi, importi, permessi e dati restano com'erano, e domani resta vietato. Le ancore
-- sono righe di codice, mai commenti: in produzione alcune funzioni sono salvate senza. Rilanciarla non cambia niente.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $date$
DECLARE
  r record; v_base oid; v_oid oid; v_testo text; v_dopo text; v_giuste int; v_def text;
  v_oggi constant text := $g$(now() at time zone 'Europe/Rome')::date$g$;
  v_fonti constant regprocedure := 'public.scadenzario_fonti(uuid)';
  v_periodo constant regprocedure := 'public.scadenzario_periodo(uuid,date,date)';
  v_impronta text; v_nuova text;
BEGIN
  SELECT md5(prosrc) INTO v_impronta FROM pg_proc WHERE oid = v_fonti;

  -- `minime`: quante copie devono risultare corrette. Dietro un involucro commerciale sono due, quella piena e
  -- quella con le regole di riga: il loro numero cambia da un database all'altro, quindi si riconoscono dagli
  -- argomenti e dalla riga da correggere. Zero vuol dire copia rimasta senza involucro: si corregge se c'è.
  FOR r IN SELECT * FROM (VALUES
    -- 1. Rifiuti della data di oggi.
    ('public.warehouse_receive_oda_autonoma(uuid,uuid,jsonb,date,uuid,text)', 2,
     $r$IF p_received_date IS NULL OR p_received_date > current_date THEN$r$),
    ('private.magazzino_matricole_documento(uuid,text,jsonb,uuid,text)', 1,
     $r$if arrivo is null or not isfinite(arrivo) or arrivo>current_date or residuo<n then$r$),
    ('private.registro_subappalto(uuid,uuid,jsonb)', 1,
     $r$OR (offerta->>'data')::date > CURRENT_DATE$r$),
    ('public.contabilita_stampa_definitiva(uuid,integer,date)', 1,
     $r$IF p_al IS NULL OR extract(year FROM p_al) <> p_anno OR p_al > current_date THEN$r$),
    ('public.hr_sistema_giornate_mese(uuid,date,text,jsonb)', 1,
     $r$or p_mese > now()::date then raise exception 'Mese non valido'; end if;$r$),
    ('private.contabilita_storno_anticipo()', 1,
     $r$SELECT 1 FROM private.anticipi_compensazioni_al(NEW.company_id, current_date) a$r$),
    ('private.contabilita_storno_anticipo()', 1,
     $r$IF NEW.data_registrazione<>current_date THEN$r$),

    -- 2. Anticipi compensati, visti alla stessa data da chi legge, chi paga e chi storna.
    ('public.dettaglio_pagamento_costo(uuid)', 1,
     $r$compensato:=public.anticipi_compensati_costo(c.company_id,c.id,current_date);$r$),
    ('public.bank_candidati_movimento(uuid,uuid,text,boolean)', 2,
     $r$FROM private.anticipi_compensazioni_al(p_company,current_date) a$r$),
    ('public.fatture_ricevute_saldi(uuid,integer)', 1,
     $r$union select costo_id from private.anticipi_compensazioni_al(p_company_id,current_date)$r$),
    ('public.uscite_senza_documento(uuid,integer)', 2,
     $r$from private.anticipi_compensazioni_al(p_company_id, current_date) a$r$),
    ('private.fatture_ricevute_calcola_saldi(uuid,integer,uuid)', 1,
     $r$from private.anticipi_compensazioni_al(p_company_id, current_date) a join costi c on c.id = a.costo_id$r$),
    ('private.fatture_ricevute_calcola_saldi(uuid,integer,uuid)', 1,
     $r$and t.reconciliation_status='reconciled' and t.booking_date<=current_date$r$),
    ('private.fatture_ricevute_netto_originario(uuid,integer,uuid)', 1,
     $r$from private.anticipi_compensazioni_al(p_company_id, current_date) a join costi c on c.id = a.costo_id$r$),
    ('private.pagamento_costo_rimuovi(uuid,timestamptz)', 1,
     $r$public.anticipi_compensati_costo(c.company_id,c.id,current_date)<>0 then$r$),
    ('private.pagamento_costo_rimuovi(uuid,timestamptz)', 1,
     $r$public.anticipi_compensati_costo(c.company_id,c.id,current_date)=0 then$r$),
    ('private.rate_copertura_visibile(uuid)', 1,
     $r$from public.anticipi_compensazioni_costo(c.company_id,c.id,current_date) x$r$),
    ('private.ricevuta_pagamento_tracciato(public.fatture_ricevute)', 1,
     $r$or exists (select 1 from private.anticipi_compensazioni_al(p_fattura.company_id, current_date) a$r$),
    ('private.scadenzario_intervallo(uuid,date,date)', 1,
     $r$from public.previsionale_compensazioni_anticipi(p_company_id,current_date) a$r$),
    ('public.scadenzario_fonti(uuid)', 1,
     $r$from public.previsionale_compensazioni_anticipi(p_company_id,current_date) a$r$),
    ('public.scadenzario_rate_fornitori(uuid)', 1,
     $r$from public.previsionale_compensazioni_anticipi(p_company_id,current_date) a$r$),
    ('private.storna_pagamenti_costo_autorizzato(uuid,date)', 1,
     $r$pagato := pagato + public.anticipi_compensati_costo(c.company_id,c.id,current_date);$r$),
    ('public.registra_pagamento_costo(uuid,uuid,numeric,date,text,text,uuid,uuid)', 1,
     $r$v_compensato:=public.anticipi_compensati_costo(c.company_id,c.id,current_date);$r$),
    ('public.spesa_pagamento_sincronizza(uuid)', 1,
     $r$pagato:=pagato+public.anticipi_compensati_costo(c.company_id,c.id,current_date);$r$),
    ('public.spesa_pagamento_sincronizza(uuid)', 1,
     $r$from public.anticipi_compensazioni_costo(c.company_id,c.id,current_date) a));$r$),
    ('private.anticipi_fornitore_disponibili(uuid,uuid)', 1,
     $r$AND private.contabilita_conto_anticipi(c) AND s.data_registrazione<=current_date AND r.dare>coalesce(usato.totale,0)$r$),
    ('public.compensa_costo_con_anticipo(uuid,uuid,uuid,numeric,uuid)', 2,
     $r$v_efficace date:=current_date;$r$),
    ('public.contabilita_storna_scrittura(uuid,date,text)', 1,
     $r$v_data := coalesce(p_data, greatest(current_date, s.data_registrazione));$r$),

    -- 3. Date messe dal database quando chi registra non le sceglie.
    ('public.acconto_incassa(uuid,numeric,text,date,text,text)', 2,
     $r$date := coalesce(p_data, CURRENT_DATE);$r$),
    ('public.auto_reconcile_invoice_payment()', 1,
     $r$COALESCE(NEW.payment_date, now()::date)$r$),
    ('public.riconcilia_uscita_scadenza(uuid,uuid,text,integer)', 1,
     $r$coalesce(t.booking_date,current_date)$r$),
    ('private.effetto_segna_esito(uuid,text,date,uuid,uuid)', 1,
     $r$data_esito = case when p_esito = 'pagato' then p_data else coalesce(p_data, current_date) end,$r$),
    ('public.chiudi_effetto(uuid,text,date,uuid,uuid,uuid)', 1,
     $r$private.effetto_chiusura_concludi(p_effetto,p_esito,coalesce(p_data,current_date),p_richiesta,null,v_payload);$r$),
    ('private.stipendio_cedolino_segue_scadenza()', 1,
     $r$data_pagamento = coalesce(new.paid_date, current_date)$r$),
    ('private.stipendio_scadenza_allinea()', 1,
     $r$paid_date = coalesce(new.data_pagamento, current_date) where id = s.id;$r$),
    -- La stessa data nelle due: servono a riconoscere lo stesso incasso.
    ('public.contabilita_genera_da_documenti(uuid,integer,uuid)', 2,
     $r$greatest(least(coalesce(i.payment_date, i.due_date, i.issue_date), current_date), i.issue_date)$r$),
    ('public.contabilita_prima_nota_gemelle(uuid)', 1,
     $r$greatest(least(coalesce(i.payment_date, i.due_date, i.issue_date), current_date), i.issue_date)$r$),
    ('public.annulla_saldo_fattura_ricevuta(uuid,uuid)', 2,
     $r$'Storno saldo fattura ricevuta', movimento.amount, current_date,$r$),
    ('public.sync_scadenza_da_documento_fiscale()', 1,
     $r$COALESCE(NEW.pagato_at::date, CURRENT_DATE)$r$),
    ('public.sync_scadenza_da_documento_fiscale()', 1,
     $r$NEW.data_emissione + 30, CURRENT_DATE + 30);$r$),
    ('private.prima_nota_divisa_esegui(uuid,uuid,jsonb,jsonb,uuid)', 1,
     $r$'data',coalesce(v_tx.booking_date,current_date),'bank_account_id'$r$),
    ('public.banca_registra_divisa(uuid,uuid,jsonb,jsonb)', 0,
     $r$'data', coalesce(t.booking_date, current_date),$r$)
  ) AS x(firma, minime, riga) LOOP
    v_base := to_regprocedure(r.firma);
    CONTINUE WHEN v_base IS NULL AND r.minime = 0;
    IF v_base IS NULL THEN RAISE EXCEPTION '% non esiste più: rileggere la migrazione prima di applicarla', r.firma; END IF;
    v_dopo := regexp_replace(replace(r.riga, 'NEW.pagato_at::date', $g$(NEW.pagato_at at time zone 'Europe/Rome')::date$g$),
                             'current_date|now\(\)::date', v_oggi, 'gi');

    v_giuste := 0;
    FOR v_oid, v_testo IN
      SELECT p.oid, p.prosrc FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE p.oid = v_base
          OR (n.nspname = 'private' AND p.proname ~ '^commercial_(raw|rls)_rpc_[0-9]+$'
              AND p.proargtypes = (SELECT b.proargtypes FROM pg_proc b WHERE b.oid = v_base))
    LOOP
      IF strpos(v_testo, r.riga) > 0 THEN
        EXECUTE replace(pg_get_functiondef(v_oid), r.riga, v_dopo);
        v_giuste := v_giuste + 1;
      ELSIF strpos(v_testo, v_dopo) > 0 THEN
        v_giuste := v_giuste + 1;
      END IF;
    END LOOP;
    IF v_giuste < r.minime THEN
      RAISE EXCEPTION '% è cambiata (% copie riconosciute su %): rileggerla prima di correggerla', r.firma, v_giuste, r.minime;
    END IF;

    UPDATE private.commercial_rpc_versions v SET original_definition = replace(v.original_definition, r.riga, v_dopo)
     WHERE v.signature = split_part(r.firma, '.', 2) AND strpos(v.original_definition, r.riga) > 0;
  END LOOP;

  -- Chi registra un pagamento senza dire la data riceve quella italiana.
  FOR r IN SELECT * FROM (VALUES
    ('public.mark_scadenza_paid(uuid,numeric,text,date,text,text)', 'p_payment_date'),
    ('public.mark_scadenza_paid_con_richiesta(uuid,numeric,text,date,text,text,uuid)', 'p_payment_date'),
    ('private.scadenza_incasso_comando(uuid,numeric,text,date,text,text,uuid)', 'p_payment_date'),
    ('public.registra_pagamento_costo(uuid,uuid,numeric,date,text,text,uuid,uuid)', 'p_data')
  ) AS x(firma, parametro) LOOP
    v_def := pg_get_functiondef(r.firma::regprocedure);
    IF strpos(v_def, r.parametro || ' date DEFAULT CURRENT_DATE') > 0 THEN
      EXECUTE replace(v_def, r.parametro || ' date DEFAULT CURRENT_DATE', r.parametro || ' date DEFAULT ' || v_oggi);
    ELSIF strpos(pg_get_function_arguments(r.firma::regprocedure), 'Europe/Rome') = 0 THEN
      RAISE EXCEPTION '% non ha più la data predefinita attesa: rileggerla prima di correggerla', r.firma;
    END IF;
    UPDATE private.commercial_rpc_versions v
       SET original_definition = replace(v.original_definition, r.parametro || ' date DEFAULT CURRENT_DATE', r.parametro || ' date DEFAULT ' || v_oggi)
     WHERE v.signature = split_part(r.firma, '.', 2) AND strpos(v.original_definition, r.parametro || ' date DEFAULT CURRENT_DATE') > 0;
  END LOOP;

  -- Lo scadenzario di un periodo usa la strada veloce solo se riconosce l'impronta di `scadenzario_fonti`, che qui è
  -- cambiata di una riga: senza aggiornarla tornerebbe, in silenzio, a rileggere tutta l'azienda.
  SELECT md5(prosrc) INTO v_nuova FROM pg_proc WHERE oid = v_fonti;
  v_def := pg_get_functiondef(v_periodo);
  IF v_nuova <> v_impronta AND strpos(v_def, v_impronta) > 0 THEN
    EXECUTE replace(v_def, v_impronta, v_nuova);
  END IF;
END $date$;
