-- Pagamenti con la data di oggi, registrati subito dopo mezzanotte.
--
-- Il database lavora in UTC: tra mezzanotte e l'una (le due con l'ora legale) `current_date` è ancora ieri, e le
-- funzioni qui sotto rifiutavano come «futuro» un pagamento datato oggi, spesso con un messaggio generico.
-- Il giorno giusto è quello italiano, `(now() at time zone 'Europe/Rome')::date`: oggi passa sempre, domani resta
-- vietato e il messaggio adesso dice perché.
--
-- Stesso difetto, senza rifiuto:
--  · il saldo rapido di una fattura ricevuta scriveva il movimento con la data di ieri;
--  · lo storno dei pagamenti di un costo, che il browser chiede senza data, nasceva datato ieri: cioè prima del
--    pagamento di oggi che andava a stornare.
--
-- Cambiano solo i corpi delle funzioni e quattro valori predefiniti: nessuna riga aziendale, nessun permesso,
-- nessuna funzione nuova. Le ancore sono righe di codice, mai commenti: in produzione alcune funzioni sono salvate
-- senza. Rilanciarla non cambia niente.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $date$
DECLARE
  r record; v_base oid; v_famiglia oid[]; v_oid oid; v_testo text; v_giuste int; v_firma text; v_def text;
BEGIN
  -- `minime`: quante copie devono risultare corrette. Dietro un involucro commerciale sono due, quella piena e
  -- quella con le regole di riga: il loro numero cambia da un database all'altro, quindi si riconoscono dagli
  -- argomenti e dalla riga da correggere, partendo dalla firma scritta in `private.commercial_rpc_versions`.
  FOR r IN SELECT * FROM (VALUES
    ('public.mark_scadenza_paid_con_richiesta(uuid,numeric,text,date,text,text,uuid)', 2,
$p$  or p_payment_date is null or p_payment_date>current_date then raise exception 'Dati pagamento non validi'; end if;$p$,
$d$  or p_payment_date is null then raise exception 'Dati pagamento non validi'; end if;
  if p_payment_date>(now() at time zone 'Europe/Rome')::date then raise exception 'La data non può essere nel futuro.'; end if;$d$),

    ('public.registra_pagamento_sal_sub(uuid,uuid,numeric,date,text,text,uuid,uuid)', 2,
$p$ or p_data is null or p_data>current_date or length(coalesce(p_riferimento,''))>500 then raise exception 'Dati pagamento non validi'; end if;$p$,
$d$ or p_data is null or length(coalesce(p_riferimento,''))>500 then raise exception 'Dati pagamento non validi'; end if;
 if p_data>(now() at time zone 'Europe/Rome')::date then raise exception 'La data non può essere nel futuro.'; end if;$d$),

    -- `giorno` è già stato confrontato con la data italiana in testa alla funzione.
    ('public.registra_saldo_fattura_ricevuta(uuid,uuid,date)', 2,
$p$public.registra_pagamento_costo(f.company_cost_id, p_richiesta, null, least(giorno, current_date),$p$,
$d$public.registra_pagamento_costo(f.company_cost_id, p_richiesta, null, giorno,$d$),

    -- Le due copie di questa sono rimaste senza involucro: si correggono lo stesso, se ci sono.
    ('private.effetto_segna_esito(uuid,text,date,uuid,uuid)', 1,
$p$    if p_data is null or p_data > current_date then raise exception 'Data di pagamento non valida'; end if;$p$,
$d$    if p_data is null then raise exception 'Data di pagamento non valida'; end if;
    if p_data > (now() at time zone 'Europe/Rome')::date then raise exception 'La data non può essere nel futuro.'; end if;$d$),

    ('private.storna_pagamenti_costo_autorizzato(uuid,date)', 1,
$p$  if p_data is null or p_data > current_date then raise exception 'Data storno non valida'; end if;$p$,
$d$  if p_data is null then raise exception 'Data storno non valida'; end if;
  if p_data > (now() at time zone 'Europe/Rome')::date then raise exception 'La data non può essere nel futuro.'; end if;$d$),

    ('public.registra_pagamento_costo(uuid,uuid,numeric,date,text,text,uuid,uuid)', 1,
$p$ if p_richiesta is null or p_data is null or p_data>current_date or length(coalesce(p_riferimento,''))>500$p$,
$d$ if p_data>(now() at time zone 'Europe/Rome')::date then raise exception 'La data non può essere nel futuro.'; end if;
 if p_richiesta is null or p_data is null or length(coalesce(p_riferimento,''))>500$d$),

    ('public.chiudi_effetto(uuid,text,date,uuid,uuid,uuid)', 1,
$p$    if p_data is null or p_data > current_date then$p$,
$d$    if p_data is null or p_data > (now() at time zone 'Europe/Rome')::date then$d$),

    ('public.chiudi_effetto_quote_commesse(uuid,date,uuid,jsonb)', 1,
$p$ or p_data is null or p_data>current_date or jsonb_typeof(p_quote) is distinct from 'array' then raise exception 'Richiesta non valida' using errcode='22023';end if;$p$,
$d$ or p_data is null or jsonb_typeof(p_quote) is distinct from 'array' then raise exception 'Richiesta non valida' using errcode='22023';end if;
 if p_data>(now() at time zone 'Europe/Rome')::date then raise exception 'La data non può essere nel futuro.' using errcode='22023';end if;$d$),

    ('public.proposta_sal_invia(uuid,uuid,date,numeric,text)', 1,
$p$ if p_data>current_date or p_data<date '2000-01-01' or$p$,
$d$ if p_data>(now() at time zone 'Europe/Rome')::date then raise exception 'La data non può essere nel futuro.'; end if;
 if p_data<date '2000-01-01' or$d$)
  ) AS x(firma, minime, prima, dopo) LOOP
    v_base := r.firma::regprocedure;
    SELECT array_agg(p.oid) INTO v_famiglia
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE p.oid = v_base
        OR (n.nspname = 'private' AND p.proname ~ '^commercial_(raw|rls)_rpc_[0-9]+$'
            AND p.proargtypes = (SELECT b.proargtypes FROM pg_proc b WHERE b.oid = v_base));

    v_giuste := 0;
    FOREACH v_oid IN ARRAY v_famiglia LOOP
      SELECT prosrc INTO v_testo FROM pg_proc WHERE oid = v_oid;
      IF strpos(v_testo, r.prima) > 0 THEN
        EXECUTE replace(pg_get_functiondef(v_oid), r.prima, r.dopo);
        v_giuste := v_giuste + 1;
      ELSIF strpos(v_testo, r.dopo) > 0 THEN
        v_giuste := v_giuste + 1;
      END IF;
    END LOOP;
    IF v_giuste < r.minime THEN
      RAISE EXCEPTION '% è cambiata (% copie riconosciute su %): rileggerla prima di correggerla', r.firma, v_giuste, r.minime;
    END IF;

    UPDATE private.commercial_rpc_versions v SET original_definition = replace(v.original_definition, r.prima, r.dopo)
     WHERE v.signature = split_part(r.firma, '.', 2) AND strpos(v.original_definition, r.prima) > 0;
  END LOOP;

  -- Chi storna senza dire la data (il browser, la differenza di banca) deve ricevere quella italiana.
  FOREACH v_firma IN ARRAY ARRAY[
    'public.storna_pagamenti_costo(uuid,date)', 'private.storna_pagamenti_costo_autorizzato(uuid,date)',
    'public.registra_pagamenti_costi(uuid[],date,boolean)', 'private.registra_pagamenti_costi_autorizzato(uuid[],date,boolean)'
  ] LOOP
    v_def := pg_get_functiondef(v_firma::regprocedure);
    IF strpos(v_def, 'p_data date DEFAULT CURRENT_DATE') > 0 THEN
      EXECUTE replace(v_def, 'p_data date DEFAULT CURRENT_DATE', 'p_data date DEFAULT (now() at time zone ''Europe/Rome'')::date');
    ELSIF strpos(pg_get_function_arguments(v_firma::regprocedure), 'Europe/Rome') = 0 THEN
      RAISE EXCEPTION '% non ha più la data predefinita attesa: rileggerla prima di correggerla', v_firma;
    END IF;
  END LOOP;
END $date$;
