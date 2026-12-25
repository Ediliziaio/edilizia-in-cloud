-- Registro F24: l'acconto IVA di chi liquida ogni mese, e una registrazione che si può correggere fino in fondo.
--
--   1. Il codice 6013 (acconto IVA di dicembre per chi liquida ogni mese) mancava dall'elenco: il programma lo rifiutava e
--      proponeva solo il 6035, che è quello di chi liquida ogni trimestre.
--   2. I codici IVA valgono per un mese preciso: 6031-6034 per l'ultimo mese del trimestre, 6013 e 6035 per dicembre, come
--      già 6001-6012. Con un altro mese la stessa imposta finiva nel registro due volte, a mano e dalla liquidazione.
--   3. Un F24 annullato occupava per sempre il posto di quel tributo e di quel mese: rifarlo giusto era rifiutato.
--   4. A mese chiuso non si poteva segnare il pagamento, ma l'imposta di un mese si versa sempre nel mese dopo.
--   5. Un F24 segnato pagato per sbaglio non si poteva più correggere, e si poteva scrivere un pagamento futuro.
--   6. Un F24 pagato dalla Prima nota o dalla banca restava «da pagare» nel registro, e nel previsionale usciva due volte.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE OR REPLACE FUNCTION public.f24_codice_ammesso(p_codice text)
 RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO ''
AS $function$
  select p_codice in (
    '1001', '1040', '1012', '1712', '1713',
    '3802', '3847', '3848',
    '6001', '6002', '6003', '6004', '6005', '6006', '6007', '6008', '6009', '6010', '6011', '6012',
    '6013', '6031', '6032', '6033', '6034', '6035', '6099',
    '2001', '2002', '2003',
    '3812', '3813', '3800',
    'DM10'
  );
$function$;

/** Il mese a cui si riferisce un codice IVA, o NULL se il codice vale per qualunque mese. */
CREATE OR REPLACE FUNCTION private.f24_mese_del_tributo(p_codice text)
 RETURNS integer LANGUAGE sql IMMUTABLE SET search_path TO ''
AS $function$
  SELECT CASE WHEN p_codice ~ '^60(0[1-9]|1[0-2])$' THEN p_codice::int - 6000
              WHEN p_codice ~ '^603[1-4]$' THEN (p_codice::int - 6030) * 3
              WHEN p_codice IN ('6013', '6035') THEN 12 END;
$function$;
REVOKE ALL ON FUNCTION private.f24_mese_del_tributo(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.f24_mese_del_tributo(text) TO service_role;

-- Un solo F24 vivo per tributo e mese: quelli annullati non contano.
CREATE UNIQUE INDEX IF NOT EXISTS ux_f24_entries_periodo_tributo_vivo
  ON public.f24_entries (company_id, anno, mese, tributo_code) WHERE stato <> 'annullato';
DROP INDEX IF EXISTS public.ux_f24_entries_periodo_tributo;

-- Il controllo del registro e i due punti che lo riempiono: cambiano solo le condizioni qui sotto. Se il testo non è
-- quello atteso ci si ferma, invece di indovinare.
DO $innesti$
DECLARE
  r record; v_def text;
  v_pagamento constant text := 'array[''stato'',''data_pagamento'',''note'',''pdf_url'',''updated_at'']';
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('private.fiscalita_guard()',
     'if new.tributo_code between ''6001'' and ''6012'' and new.tributo_code::integer-6000<>new.mese then raise exception ''Codice IVA e mese di riferimento non coerenti''; end if;',
     'if private.f24_mese_del_tributo(new.tributo_code)<>new.mese then raise exception ''Codice IVA e mese di riferimento non coerenti: il % va sul mese %'',new.tributo_code,private.f24_mese_del_tributo(new.tributo_code); end if;'),
    ('private.fiscalita_guard()',
     'if tg_op=''UPDATE'' and old.stato=''pagato'' and (to_jsonb(new)-''updated_at'')<>(to_jsonb(old)-''updated_at'') then raise exception ''Versamento registrato immutabile''; end if;',
     'if tg_op=''UPDATE'' and old.stato=''pagato'' and new.stato=''da_pagare'' and new.data_pagamento is null and new.note is distinct from old.note'
       || E'\n   and to_jsonb(new)-' || v_pagamento || '=to_jsonb(old)-' || v_pagamento || ' then'
       || E'\n   -- Segnato pagato per sbaglio: torna da pagare col motivo, ma non se il pagamento sta in Prima nota.'
       || E'\n   if pg_trigger_depth()<2 and private.f24_pagato_in_prima_nota(old.id) is not null then'
       || E'\n    raise exception ''Questo F24 è pagato con un movimento di Prima nota: elimina o storna quello''; end if;'
       || E'\n  elsif tg_op=''UPDATE'' and old.stato=''pagato'' and (to_jsonb(new)-''updated_at'')<>(to_jsonb(old)-''updated_at'') then raise exception ''Versamento registrato immutabile: riportalo prima a «da pagare»''; end if;'),
    ('private.fiscalita_guard()',
     'then raise exception ''Serve una quietanza con data e riferimento specifico''; end if;',
     'then raise exception ''Serve una quietanza con data e riferimento specifico''; end if;'
       || E'\n  if new.stato=''pagato'' and new.data_pagamento>(now() at time zone ''Europe/Rome'')::date then raise exception ''La data del pagamento non può essere futura''; end if;'),
    ('private.fiscalita_guard()',
     'if tg_op=''UPDATE'' and old.mese between 1 and 12 then old_month:=make_date(old.anno,old.mese,1); end if;',
     'if tg_op=''UPDATE'' and old.mese between 1 and 12 then old_month:=make_date(old.anno,old.mese,1); end if;'
       || E'\n  -- Segnare o togliere il pagamento non cambia il debito del mese: si fa anche quando il mese è chiuso.'
       || E'\n  if tg_op=''UPDATE'' and ''annullato'' not in(old.stato,new.stato) and to_jsonb(new)-' || v_pagamento || '=to_jsonb(old)-' || v_pagamento || ' then new_month:=null; old_month:=null; end if;'),
    ('private.fiscalita_guard()',
     E'if tg_table_name <> ''f24_entries'' or private.fisco_puo_scrivere(c) is not true or public.utente_bloccato() or public.utente_sola_lettura(c)\n   then',
     E'if (tg_table_name <> ''f24_entries'' or private.fisco_puo_scrivere(c) is not true or public.utente_bloccato() or public.utente_sola_lettura(c))\n'
       || E'   -- Il pagamento registrato in Prima nota lo segna private.f24_segue_prima_nota, per conto di chi può scrivere lì.\n'
       || E'   and not (tg_table_name=''f24_entries'' and tg_op=''UPDATE'' and pg_trigger_depth()>1) then'),
    ('public.fiscalita_f24_conferma(uuid,integer,integer,text,jsonb,text)',
     'and mese=p_mese and tributo_code=v_code) then raise exception ''Tributo già registrato',
     'and mese=p_mese and tributo_code=v_code and stato<>''annullato'') then raise exception ''Tributo già registrato'),
    ('private.f24_iva_sincronizza(public.fiscal_reports,boolean,uuid)',
     'AND f.tributo_code=v_codice AND f.id IS DISTINCT FROM v.id) THEN',
     'AND f.tributo_code=v_codice AND f.stato<>''annullato'' AND f.id IS DISTINCT FROM v.id) THEN')
  ) AS x(funzione, prima, dopo) LOOP
    v_def := pg_get_functiondef(r.funzione::regprocedure);
    CONTINUE WHEN strpos(v_def, r.dopo) > 0;
    IF (length(v_def) - length(replace(v_def, r.prima, ''))) / length(r.prima) <> 1 THEN
      RAISE EXCEPTION '% è cambiata, rileggere prima di correggerla: %', r.funzione, left(r.prima, 80);
    END IF;
    EXECUTE replace(v_def, r.prima, r.dopo);
  END LOOP;
END $innesti$;

/** Il giorno in cui un F24 risulta pagato in Prima nota (il movimento vivo che lo cita), o NULL. */
CREATE OR REPLACE FUNCTION private.f24_pagato_in_prima_nota(p_f24 uuid)
 RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT pn.entry_date FROM public.prima_nota_entries pn JOIN public.f24_entries f ON f.id = pn.f24_id AND f.company_id = pn.company_id
   WHERE pn.f24_id = p_f24 AND pn.direction = 'uscita' AND pn.reversal_of IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.prima_nota_entries st WHERE st.reversal_of = pn.id)
   ORDER BY pn.entry_date, pn.id LIMIT 1;
$function$;

/** Il registro segue la Prima nota: registrato il movimento l'F24 è pagato quel giorno, tolto o stornato torna da pagare. */
CREATE OR REPLACE FUNCTION private.f24_segue_prima_nota()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_id uuid; v_data date; f public.f24_entries;
  c_pagato constant text := 'Pagato in Prima nota il ';
BEGIN
  FOR v_id IN
    SELECT DISTINCT x FROM unnest(ARRAY[
      CASE WHEN TG_OP <> 'DELETE' THEN NEW.f24_id END, CASE WHEN TG_OP <> 'INSERT' THEN OLD.f24_id END,
      (SELECT o.f24_id FROM public.prima_nota_entries o WHERE o.id = CASE WHEN TG_OP = 'DELETE' THEN OLD.reversal_of ELSE NEW.reversal_of END)
    ]) x WHERE x IS NOT NULL ORDER BY x
  LOOP
    SELECT * INTO f FROM public.f24_entries WHERE id = v_id FOR UPDATE;
    CONTINUE WHEN NOT FOUND OR f.stato = 'annullato';
    v_data := private.f24_pagato_in_prima_nota(v_id);
    -- Tolto il movimento, o cambiata la sua data: si torna da pagare, ma solo se a pagarlo era stata la Prima nota.
    IF f.stato = 'pagato' AND v_data IS DISTINCT FROM f.data_pagamento AND f.note ~ (c_pagato || '[0-9/]{10}$') THEN
      UPDATE public.f24_entries SET stato = 'da_pagare', data_pagamento = NULL, updated_at = now(),
             note = coalesce(nullif(regexp_replace(note, '( · )?' || c_pagato || '[0-9/]{10}$', ''), ''), 'Movimento di Prima nota tolto')
       WHERE id = v_id RETURNING * INTO f;
    END IF;
    IF f.stato = 'da_pagare' AND v_data IS NOT NULL THEN
      UPDATE public.f24_entries SET stato = 'pagato', data_pagamento = least(v_data, (now() AT TIME ZONE 'Europe/Rome')::date), updated_at = now(),
             note = concat_ws(' · ', nullif(btrim(note), ''), c_pagato || to_char(v_data, 'DD/MM/YYYY'))
       WHERE id = v_id;
    END IF;
  END LOOP;
  RETURN NULL;
END
$function$;

DO $permessi$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['f24_pagato_in_prima_nota(uuid)', 'f24_segue_prima_nota()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION private.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private.%s TO service_role', f);
  END LOOP;
END $permessi$;

DROP TRIGGER IF EXISTS f24_segue_prima_nota_scritta ON public.prima_nota_entries;
CREATE TRIGGER f24_segue_prima_nota_scritta AFTER INSERT ON public.prima_nota_entries FOR EACH ROW
  WHEN (NEW.f24_id IS NOT NULL OR NEW.reversal_of IS NOT NULL) EXECUTE FUNCTION private.f24_segue_prima_nota();
DROP TRIGGER IF EXISTS f24_segue_prima_nota_cambiata ON public.prima_nota_entries;
CREATE TRIGGER f24_segue_prima_nota_cambiata AFTER UPDATE OF f24_id, entry_date, direction ON public.prima_nota_entries FOR EACH ROW
  WHEN (OLD.f24_id IS NOT NULL OR NEW.f24_id IS NOT NULL) EXECUTE FUNCTION private.f24_segue_prima_nota();
DROP TRIGGER IF EXISTS f24_segue_prima_nota_tolta ON public.prima_nota_entries;
CREATE TRIGGER f24_segue_prima_nota_tolta AFTER DELETE ON public.prima_nota_entries FOR EACH ROW
  WHEN (OLD.f24_id IS NOT NULL OR OLD.reversal_of IS NOT NULL) EXECUTE FUNCTION private.f24_segue_prima_nota();
