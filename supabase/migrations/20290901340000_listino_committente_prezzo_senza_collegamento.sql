-- Listino del committente: il prezzo vale anche quando la riga non è collegata a mano alla voce del listino
-- generale, e il salvataggio del rendiconto trova da solo la voce delle ore e quella del mezzo.
--
-- Il difetto (10/12/2026, Impresa Vulcano, listino Techbau): il prezzo del committente si trovava solo
-- attraverso il collegamento riga → voce generale (appalto_tariffe.tariffa_id). Nel listino Techbau 19 noli
-- su 20 e 6 materiali su 7 non erano collegati, e ogni mezzo prendeva il prezzo generale (Takeuchi 20 €/h
-- invece di 18, Volvo 25 invece di 22, Midlum 30 invece di 33...). Gli operai, senza la voce delle ore
-- scelta sulla commessa, restavano «prezzo da definire» anche dopo il salvataggio, che rifà i prezzi.
--
-- Ora:
-- 1. prezzo_voce_commessa_raw (il prezzo di una voce per una commessa: rendiconti, rapportini, voci
--    predefinite) prende anche la riga del committente NON collegata che ha lo stesso nome della voce
--    generale, a meno di maiuscole, spazi e punteggiatura («ESCAVATORE 16 QLI - A FREDDO» =
--    «Escavatore 16qli - a freddo»). La riga collegata resta preferita.
-- 2. Il salvataggio del rendiconto giornaliero, per un operaio senza voce: prima la voce delle ore della
--    commessa, poi quella del listino del committente se le righe di manodopera ne usano una sola (come
--    già fanno le voci predefinite, 20290901330000).
-- 3. Lo stesso salvataggio, per un mezzo senza voce nella riga: la voce scritta sulla scheda del mezzo,
--    come per le ditte.
-- Le righe già salvate prendono il prezzo nuovo al salvataggio successivo (il prezzo scritto a mano no).

CREATE OR REPLACE FUNCTION private.nome_voce_normale(p text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO 'public'
AS $f$ select nullif(lower(regexp_replace(coalesce(p, ''), '[^[:alnum:]]', '', 'g')), '') $f$;
REVOKE ALL ON FUNCTION private.nome_voce_normale(text) FROM PUBLIC, anon;

-- La voce generale delle ore del contratto che vale per la commessa, se le righe di manodopera ne usano una sola.
CREATE OR REPLACE FUNCTION private.voce_ore_committente(p_order uuid, p_data date)
RETURNS uuid LANGUAGE sql STABLE SET search_path TO 'public'
AS $f$
  select case when count(distinct at.tariffa_id) = 1 then min(at.tariffa_id::text)::uuid end
    from public.orders o
    join public.appalto_tariffe at on at.company_id = o.company_id
   where o.id = p_order and o.deleted_at is null
     and at.tipo = 'manodopera' and at.attivo and at.tariffa_id is not null
     and (at.valido_dal is null or at.valido_dal <= coalesce(p_data, current_date))
     and (at.valido_al is null or at.valido_al >= coalesce(p_data, current_date))
     and at.contratto_id = (
       select c.id from public.appalto_contratti c
        where c.company_id = o.company_id
          and (c.id = o.appalto_contratto_id
               or (o.customer_id is not null and c.committente_id = o.customer_id and c.attivo
                   and (c.valido_dal is null or c.valido_dal <= coalesce(p_data, current_date))
                   and (c.valido_al is null or c.valido_al >= coalesce(p_data, current_date))))
        order by coalesce(c.id = o.appalto_contratto_id, false) desc, c.valido_dal desc nulls last, c.id
        limit 1)
$f$;
REVOKE ALL ON FUNCTION private.voce_ore_committente(uuid, date) FROM PUBLIC, anon;

DO $mig$
DECLARE
  v_def text; v_firma text;
  p_where constant text := E'   where at.tariffa_id = t.id\n';
  p_where_n constant text := E'   where (at.tariffa_id = t.id\n          -- Riga del committente non collegata: vale se ha lo stesso nome della voce generale.\n          or (at.tariffa_id is null and private.nome_voce_normale(at.descrizione) = private.nome_voce_normale(t.nome)))\n';
  p_order constant text := 'order by coalesce(c.id = o.appalto_contratto_id, false) desc, c.valido_dal desc nulls last, at.ordine, at.id';
  p_order_n constant text := 'order by coalesce(c.id = o.appalto_contratto_id, false) desc, c.valido_dal desc nulls last, (at.tariffa_id is not distinct from t.id) desc, at.ordine, at.id';
  s_man constant text := E'      select o.tariffa_manodopera_id into v_listino from public.orders o where o.id = v_order;\n    end if;\n';
  s_man_n constant text := E'      select o.tariffa_manodopera_id into v_listino from public.orders o where o.id = v_order;
      -- Senza la voce delle ore della commessa: quella del listino del committente, se è una sola (10/12/2026).
      v_listino := coalesce(v_listino, private.voce_ore_committente(v_order, v_data));
    end if;
    -- Mezzo senza voce nella riga: quella scritta sulla scheda del mezzo, come per le ditte (10/12/2026).
    if v_listino is null and v_atar is null and not coalesce((v_r->>''prezzo_a_mano'')::boolean, false)
       and nullif(v_r->>''mezzo_id'', '''') is not null then
      select m.tariffa_id into v_listino from public.mezzi m
       where m.id = (v_r->>''mezzo_id'')::uuid and m.company_id = v_company;
    end if;
';
BEGIN
  -- 1. Il prezzo di una voce per una commessa.
  IF to_regprocedure('private.prezzo_voce_commessa_raw(uuid,uuid,date)') IS NOT NULL THEN
    SELECT pg_get_functiondef('private.prezzo_voce_commessa_raw(uuid,uuid,date)'::regprocedure) INTO v_def;
    IF position('nome_voce_normale' in v_def) = 0 THEN
      IF (length(v_def) - length(replace(v_def, p_where, ''))) / length(p_where) <> 1
         OR (length(v_def) - length(replace(v_def, p_order, ''))) / length(p_order) <> 1 THEN
        RAISE EXCEPTION 'prezzo_voce_commessa_raw: punti di aggancio non trovati o non unici, la funzione è cambiata';
      END IF;
      EXECUTE replace(replace(v_def, p_where, p_where_n), p_order, p_order_n);
    END IF;
  END IF;

  -- 2 e 3. Il salvataggio del rendiconto giornaliero (copie con accessi per riga e senza).
  FOREACH v_firma IN ARRAY ARRAY[format('private.commercial_rls_rpc_%s(jsonb)', to_regprocedure('public.rendiconto_giornaliero_salva(jsonb)')::oid), format('private.commercial_raw_rpc_%s(jsonb)', to_regprocedure('public.rendiconto_giornaliero_salva(jsonb)')::oid)] LOOP
    -- Le copie nascono nel database di produzione, non dalle migrazioni: su un database nuovo non ci sono.
    IF to_regprocedure(v_firma) IS NULL THEN RAISE NOTICE '% non esiste: niente da correggere', v_firma; CONTINUE; END IF;
    SELECT pg_get_functiondef(v_firma::regprocedure) INTO v_def;
    IF position('voce_ore_committente' in v_def) > 0 THEN RAISE NOTICE '% già aggiornata', v_firma; CONTINUE; END IF;
    IF (length(v_def) - length(replace(v_def, s_man, ''))) / length(s_man) <> 1 THEN
      RAISE EXCEPTION 'punto di aggancio non trovato o non unico in %: la funzione è cambiata', v_firma;
    END IF;
    EXECUTE replace(v_def, s_man, s_man_n);
  END LOOP;
END
$mig$;
