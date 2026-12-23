-- Le funzioni della contabilità che nascono da un pulsante, col corpo della produzione del 22/12/2026, prima di

-- 20300115092000. Permessi, collisioni fra fatture e valore del magazzino sono finti: qui si provano i conti.

create function public.contabilita_puo_scrivere(p_company uuid) returns boolean language sql stable as $$ select coalesce(current_setting('test.scrive',true),'si')='si' $$;

create function public.contabilita_puo_leggere(p_company uuid) returns boolean language sql stable as $$ select coalesce(current_setting('test.legge',true),'si')='si' $$;

create function public.utente_bloccato() returns boolean language sql stable as $$ select false $$;

create function private.fattura_collisioni_prepara_contabilita(p_company uuid, p_anno integer, p_anteprima boolean, p_genera boolean) returns void language sql as $$ select $$;

create function public.magazzino_valore_al(p_company uuid, p_al date) returns numeric language sql as $$ select 0::numeric $$;

CREATE OR REPLACE FUNCTION private.contabilita_tfr_mensile(p_company uuid, p_anno integer)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select coalesce(sum(r.dare-r.avere),0) from public.contabilita_scritture s
 join public.contabilita_righe r on r.scrittura_id=s.id and r.company_id=s.company_id
 join public.contabilita_conti k on k.id=r.conto_id and k.company_id=s.company_id
 where s.company_id=p_company and s.esercizio=p_anno and s.origine='cedolini' and coalesce(k.codice_standard,k.codice)='30.12'
  and not exists(select from public.contabilita_scritture t where t.storno_di=s.id)
$function$;

CREATE OR REPLACE FUNCTION private.contabilita_tfr_da_accantonare(p_company uuid, p_anno integer)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 with quote as (
  select p.employee_id, extract(month from m.data)::int mese, sum(m.importo) importo, count(*) n,
   -- Una quota di dicembre scritta a mano, non presa dal cedolino, vale per tutto l'anno della persona.
   bool_or(extract(month from m.data)=12 and m.riferimento !~ '^Cedolino ') annuale
  from public.hr_paghe_movimenti m left join public.hr_profili p on p.id=m.profilo_id and p.company_id=m.company_id
  where m.company_id=p_company and m.tipo='tfr_quota' and m.storno_di is null and extract(year from m.data)=p_anno
   and not exists(select from public.hr_paghe_movimenti s where s.storno_di=m.id)
  group by 1,2), buste as (
  select c.employee_id, c.mese, c.lordo,
   row_number() over(partition by c.employee_id,c.mese order by c.mensilita<>'ordinaria', c.id) posto
  from public.hr_cedolini c where c.company_id=p_company and c.anno=p_anno and c.stato in ('emesso','pagato'))
 select greatest(
  coalesce((select sum(importo) from quote),0)
  + round(coalesce((select sum(b.lordo) from buste b
     where not exists(select from quote q where q.employee_id=b.employee_id and ((q.mese=b.mese and b.posto<=q.n) or q.annuale))),0)/13.5,2)
  - private.contabilita_tfr_mensile(p_company,p_anno), 0)
$function$;

CREATE OR REPLACE FUNCTION public.azienda_ancora_esiste(p_company_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT p_company_id IS NULL
      OR EXISTS (SELECT 1 FROM public.companies WHERE id = p_company_id);
$function$;

CREATE OR REPLACE FUNCTION public.contabilita_conti_per_ruolo(p_company uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT coalesce(jsonb_object_agg(chiave, id), '{}'::jsonb) FROM (
    SELECT DISTINCT ON (chiave) chiave, id FROM (
      SELECT coalesce(codice_standard, codice) AS chiave, id, codice_standard IS NOT NULL AS esplicito, codice
        FROM public.contabilita_conti WHERE company_id = p_company AND movimentabile AND attivo
    ) x ORDER BY chiave, esplicito DESC, codice
  ) y;
$function$;

CREATE OR REPLACE FUNCTION public.contabilita_documento_registrato(p_company uuid, p_origine text, p_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.contabilita_scritture s
     WHERE s.company_id = p_company AND s.origine = p_origine AND s.origine_id = p_id
       AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id));
$function$;

CREATE OR REPLACE FUNCTION public.contabilita_cespite_aliquota(c cespiti)
 RETURNS numeric
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT coalesce(nullif(c.aliquota_amm, 0), CASE WHEN c.vita_utile_mesi > 0 THEN round(1200.0 / c.vita_utile_mesi, 4) END);
$function$;

CREATE OR REPLACE FUNCTION public.contabilita_cespite_quota(c cespiti, p_anno integer, p_fondo numeric, p_fino_al date DEFAULT NULL::date)
 RETURNS numeric
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  SELECT CASE WHEN a IS NULL THEN 0 ELSE greatest(0, least(c.costo_storico - p_fondo, round(
    CASE WHEN p_fino_al IS NOT NULL
      THEN c.costo_storico * a / 100 * (p_fino_al - greatest(make_date(p_anno, 1, 1), c.data_acquisto) + 1)::numeric
           / (make_date(p_anno + 1, 1, 1) - make_date(p_anno, 1, 1))
      WHEN extract(year FROM c.data_acquisto)::int = p_anno THEN c.costo_storico * a / 200
      ELSE c.costo_storico * a / 100 END, 2))) END
  FROM (SELECT public.contabilita_cespite_aliquota(c) AS a) x;
$function$;

CREATE OR REPLACE FUNCTION public.contabilita_cespite_fondo(c cespiti, p_anno integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE v_aliq numeric := public.contabilita_cespite_aliquota(c); v_piena numeric; v_base int; v_fondo numeric;
  v_acq int := extract(year FROM c.data_acquisto)::int; v_stimato boolean; y int; v_q numeric;
BEGIN
  v_piena := round(c.costo_storico * coalesce(v_aliq, 0) / 100, 2);
  v_base := coalesce(c.fondo_iniziale_anno,
    (SELECT min(esercizio) FROM public.contabilita_cespiti_quote q WHERE q.cespite_id = c.id), p_anno);
  IF p_anno < v_base THEN v_base := p_anno; END IF;
  IF c.fondo_iniziale_anno IS NOT NULL AND v_base = c.fondo_iniziale_anno THEN
    v_fondo := c.fondo_iniziale; v_stimato := false;
  ELSE
    -- Stima con le regole di sempre: metà quota il primo anno, poi quote piene.
    v_fondo := CASE WHEN v_base - v_acq <= 0 THEN 0 ELSE least(c.costo_storico, round(v_piena * (v_base - v_acq - 0.5), 2)) END;
    v_stimato := v_acq < v_base;
  END IF;
  -- Da lì in poi le quote registrate; un anno in mezzo senza quota si stima, e lo si dice.
  FOR y IN greatest(v_base, v_acq) .. p_anno - 1 LOOP
    SELECT quota INTO v_q FROM public.contabilita_cespiti_quote q WHERE q.cespite_id = c.id AND q.esercizio = y;
    IF NOT FOUND THEN
      v_q := public.contabilita_cespite_quota(c, y, v_fondo);
      IF v_q > 0 THEN v_stimato := true; END IF;
    END IF;
    v_fondo := least(c.costo_storico, v_fondo + v_q);
  END LOOP;
  RETURN jsonb_build_object('fondo', v_fondo, 'stimato', v_stimato);
END $function$;

CREATE OR REPLACE FUNCTION public.contabilita_cespite_ruoli(p_categoria text, p_sottocategoria text, p_descrizione text)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
  SELECT CASE
    WHEN lower(coalesce(p_categoria, '')) LIKE 'immater%' THEN
      -- Le immateriali si ammortizzano in diretta: il fondo è il conto del bene.
      jsonb_build_object('bene', b, 'fondo', b, 'ammortamento', '30.20')
    ELSE jsonb_build_object('ammortamento', '30.21',
      'bene', CASE WHEN t ~ '(fabbricat|immobil|capannon|terren)' THEN '02.01'
                   WHEN t ~ '(impiant|macchin|gru|escavat)' THEN '02.02'
                   WHEN t ~ '(automezz|autocarr|furgon|veicol|auto )' THEN '02.04'
                   WHEN t ~ '(mobil|arred|ufficio|computer|pc |stampant)' THEN '02.05'
                   ELSE '02.03' END,
      'fondo', CASE WHEN t ~ '(fabbricat|immobil|capannon|terren)' THEN '02.90'
                    WHEN t ~ '(impiant|macchin|gru|escavat)' THEN '02.91'
                    WHEN t ~ '(attrezz|ponteggi|utensil)' THEN '02.92'
                    ELSE '02.93' END) END
  FROM (SELECT lower(coalesce(p_sottocategoria, '') || ' ' || coalesce(p_descrizione, '') || ' ') AS t,
               CASE WHEN lower(coalesce(p_sottocategoria, '') || ' ' || coalesce(p_descrizione, '')) ~ '(software|licenz)' THEN '01.01' ELSE '01.02' END AS b) x;
$$;

CREATE OR REPLACE FUNCTION public.contabilita_cespite_conti(c cespiti, k jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE r jsonb := public.contabilita_cespite_ruoli(c.categoria, c.sottocategoria, c.descrizione); v_out jsonb := '{}'::jsonb;
  v_mancano text[] := '{}'; x text; v_id uuid;
BEGIN
  FOREACH x IN ARRAY ARRAY['bene', 'fondo', 'ammortamento'] LOOP
    v_id := CASE x WHEN 'bene' THEN c.conto_bene_id WHEN 'fondo' THEN c.conto_fondo_id ELSE c.conto_ammortamento_id END;
    -- Un'immateriale senza fondo proprio usa il conto del bene che le è stato dato.
    IF v_id IS NULL AND x = 'fondo' AND lower(coalesce(c.categoria, '')) LIKE 'immater%' THEN v_id := c.conto_bene_id; END IF;
    IF v_id IS NULL AND k ? (r->>x) THEN v_id := (k->>(r->>x))::uuid; END IF;
    IF v_id IS NULL THEN v_mancano := array_append(v_mancano, r->>x); END IF;
    v_out := v_out || jsonb_build_object(x, v_id);
  END LOOP;
  RETURN v_out || jsonb_build_object('ruoli', r, 'mancanti', to_jsonb(v_mancano));
END $function$;

CREATE OR REPLACE FUNCTION public.contabilita_riga(p_conto text, p_lato text, p_importo numeric, p_descrizione text)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT CASE WHEN coalesce(round(p_importo, 2), 0) = 0 THEN '[]'::jsonb
    ELSE jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('conto_id', p_conto,
      CASE WHEN (p_importo > 0) = (p_lato = 'dare') THEN 'dare' ELSE 'avere' END, abs(round(p_importo, 2)),
      'descrizione', p_descrizione))) END;
$function$;

CREATE OR REPLACE FUNCTION public.contabilita_righe_uguali(p_scrittura uuid, p_righe jsonb)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  SELECT (SELECT jsonb_agg(jsonb_build_object('conto_id', conto_id, 'dare', round(dare, 2), 'avere', round(avere, 2))
                           ORDER BY conto_id, round(dare, 2), round(avere, 2))
            FROM public.contabilita_righe WHERE scrittura_id = p_scrittura)
         IS NOT DISTINCT FROM
         (SELECT jsonb_agg(jsonb_build_object('conto_id', (y->>'conto_id')::uuid, 'dare', round(coalesce((y->>'dare')::numeric, 0), 2), 'avere', round(coalesce((y->>'avere')::numeric, 0), 2))
                           ORDER BY (y->>'conto_id')::uuid, round(coalesce((y->>'dare')::numeric, 0), 2), round(coalesce((y->>'avere')::numeric, 0), 2))
            FROM jsonb_array_elements(coalesce(p_righe, '[]'::jsonb)) y);
$function$;

CREATE OR REPLACE FUNCTION public.contabilita_inserisci_scrittura(p_company uuid, p_data date, p_causale text, p_descrizione text, p_documento_numero text, p_documento_data date, p_righe jsonb, p_origine text, p_origine_id uuid, p_storno_di uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
 SET lock_timeout TO '3s'
AS $function$
DECLARE v_id uuid; v_num integer; v_es integer; r jsonb; i integer := 0; v_dare numeric; v_avere numeric;
BEGIN
  IF p_data IS NULL OR btrim(coalesce(p_causale, '')) = '' THEN
    RAISE EXCEPTION 'Data e causale sono obbligatorie' USING ERRCODE = '22023';
  END IF;
  IF coalesce(p_origine, 'manuale') <> 'manuale' AND p_origine_id IS NOT NULL AND p_storno_di IS NULL
     AND EXISTS (SELECT 1 FROM public.contabilita_escluse x
                  WHERE x.company_id = p_company AND x.origine = p_origine AND x.origine_id = p_origine_id) THEN
    RETURN NULL;
  END IF;
  IF jsonb_typeof(p_righe) <> 'array' OR jsonb_array_length(p_righe) < 2 THEN
    RAISE EXCEPTION 'Servono almeno due righe' USING ERRCODE = '22023';
  END IF;
  v_es := extract(year FROM p_data)::int;
  PERFORM pg_advisory_xact_lock(hashtextextended('contabilita-numero:' || p_company || ':' || v_es, 0));
  SELECT coalesce(max(numero), 0) + 1 INTO v_num FROM public.contabilita_scritture WHERE company_id = p_company AND esercizio = v_es;
  INSERT INTO public.contabilita_scritture (company_id, esercizio, numero, data_registrazione, causale, descrizione,
                                            documento_numero, documento_data, origine, origine_id, storno_di, created_by)
  VALUES (p_company, v_es, v_num, p_data, btrim(p_causale), nullif(btrim(coalesce(p_descrizione, '')), ''),
          nullif(btrim(coalesce(p_documento_numero, '')), ''), p_documento_data,
          coalesce(p_origine, 'manuale'), p_origine_id, p_storno_di, auth.uid())
  RETURNING id INTO v_id;
  FOR r IN SELECT value FROM jsonb_array_elements(p_righe) LOOP
    i := i + 1;
    v_dare := round(coalesce((r->>'dare')::numeric, 0), 2);
    v_avere := round(coalesce((r->>'avere')::numeric, 0), 2);
    IF NOT EXISTS (SELECT 1 FROM public.contabilita_conti WHERE id = (r->>'conto_id')::uuid AND company_id = p_company AND movimentabile AND attivo) THEN
      RAISE EXCEPTION 'Riga %: conto non valido (va scelto un conto, non un mastro)', i USING ERRCODE = '22023';
    END IF;
    IF (v_dare > 0) = (v_avere > 0) THEN
      RAISE EXCEPTION 'Riga %: indica un importo in dare oppure in avere', i USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.contabilita_righe (scrittura_id, company_id, riga, conto_id, dare, avere, descrizione)
    VALUES (v_id, p_company, i, (r->>'conto_id')::uuid, v_dare, v_avere, nullif(btrim(coalesce(r->>'descrizione', '')), ''));
  END LOOP;
  SELECT sum(dare), sum(avere) INTO v_dare, v_avere FROM public.contabilita_righe WHERE scrittura_id = v_id;
  IF v_dare <> v_avere THEN
    RAISE EXCEPTION 'La scrittura non quadra: dare % e avere %', v_dare, v_avere USING ERRCODE = '23514';
  END IF;
  RETURN v_id;
END $function$;

CREATE OR REPLACE FUNCTION public.contabilita_data_utile(p_company uuid, p_data date)
 RETURNS date
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT CASE WHEN e.stampato_fino_al IS NOT NULL AND p_data <= e.stampato_fino_al
                   AND e.stampato_fino_al < make_date(extract(year FROM p_data)::int, 12, 31)
              THEN e.stampato_fino_al + 1 ELSE p_data END
    FROM (SELECT p_data AS d) x
    LEFT JOIN public.contabilita_esercizi e ON e.company_id = p_company AND e.anno = extract(year FROM p_data)::int;
$function$;

CREATE OR REPLACE FUNCTION public.contabilita_ammortamenti(p_company uuid, p_anno integer, p_anteprima boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  k jsonb := public.contabilita_conti_per_ruolo(p_company);
  v_id uuid := md5('ammortamenti:' || p_company || ':' || p_anno)::uuid;
  c public.cespiti; v_conti jsonb; v_f jsonb; v_q numeric; v_quote jsonb := '[]'::jsonb; v_righe jsonb := '[]'::jsonb;
  v_tot numeric := 0; v_mancano text[] := '{}'; v_vecchia record; v_registrati boolean; v_da_aggiornare boolean := false;
  v_per_cespite jsonb := '[]'::jsonb; x text;
BEGIN
  IF NOT (CASE WHEN p_anteprima THEN public.contabilita_puo_leggere(p_company) ELSE public.contabilita_puo_scrivere(p_company) END)
     AND coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  -- Una registrazione alla volta per azienda: con il giro automatico e un'altra scheda aperta non nascono doppioni.
  IF NOT p_anteprima THEN PERFORM pg_advisory_xact_lock(hashtextextended('contabilita-genera:' || p_company, 0)); END IF;
  IF p_anno IS NULL OR p_anno NOT BETWEEN 2000 AND 2100 THEN RAISE EXCEPTION 'Esercizio non valido' USING ERRCODE = '22023'; END IF;

  FOR c IN
    SELECT * FROM public.cespiti ce
     WHERE ce.company_id = p_company AND ce.data_acquisto IS NOT NULL AND extract(year FROM ce.data_acquisto) <= p_anno
       AND coalesce(ce.costo_storico, 0) > 0
       -- Dismesso prima dell'anno: niente. Ceduto nell'anno in contabilità: la quota sta nella cessione.
       AND (ce.data_dismissione IS NULL OR extract(year FROM ce.data_dismissione) >= p_anno)
       AND NOT (coalesce(extract(year FROM ce.data_dismissione) = p_anno, false) AND public.contabilita_documento_registrato(p_company, 'cessione_cespite', ce.id))
     ORDER BY ce.codice NULLS LAST, ce.descrizione, ce.id
  LOOP
    IF public.contabilita_cespite_aliquota(c) IS NULL THEN CONTINUE; END IF;
    v_f := public.contabilita_cespite_fondo(c, p_anno);
    v_q := public.contabilita_cespite_quota(c, p_anno, (v_f->>'fondo')::numeric);
    v_conti := public.contabilita_cespite_conti(c, k);
    v_quote := v_quote || jsonb_build_array(jsonb_build_object('id', c.id, 'cespite', c.descrizione, 'codice', c.codice,
      'categoria', c.categoria, 'costo', c.costo_storico, 'aliquota', public.contabilita_cespite_aliquota(c),
      'fondo_inizio', (v_f->>'fondo')::numeric, 'fondo_stimato', (v_f->>'stimato')::boolean, 'quota', v_q,
      'residuo', c.costo_storico - (v_f->>'fondo')::numeric - v_q,
      'conto_bene', v_conti->>'bene', 'conto_fondo', v_conti->>'fondo', 'conto_ammortamento', v_conti->>'ammortamento',
      'ruoli', v_conti->'ruoli'));
    IF v_q <= 0 THEN CONTINUE; END IF;
    FOR x IN SELECT jsonb_array_elements_text(v_conti->'mancanti') LOOP
      IF NOT x = ANY (v_mancano) AND x IN (v_conti->'ruoli'->>'fondo', v_conti->'ruoli'->>'ammortamento') THEN
        v_mancano := array_append(v_mancano, x);
      END IF;
    END LOOP;
    IF v_conti->>'fondo' IS NOT NULL AND v_conti->>'ammortamento' IS NOT NULL THEN
      v_righe := v_righe || public.contabilita_riga(v_conti->>'ammortamento', 'dare', v_q, c.descrizione)
                         || public.contabilita_riga(v_conti->>'fondo', 'avere', v_q, c.descrizione);
      v_per_cespite := v_per_cespite || jsonb_build_array(jsonb_build_object('id', c.id, 'quota', v_q));
    END IF;
    v_tot := v_tot + v_q;
  END LOOP;

  SELECT * INTO v_vecchia FROM public.contabilita_scritture s
   WHERE s.company_id = p_company AND s.origine = 'ammortamenti' AND s.origine_id = v_id
     AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id)
   ORDER BY s.created_at DESC LIMIT 1;
  v_registrati := v_vecchia.id IS NOT NULL;
  v_da_aggiornare := v_registrati AND cardinality(v_mancano) = 0 AND NOT public.contabilita_righe_uguali(v_vecchia.id, v_righe);

  IF NOT p_anteprima THEN
    IF cardinality(v_mancano) > 0 THEN
      RAISE EXCEPTION 'Manca il conto per: % (indicalo nel registro dei cespiti o in Fine anno)', array_to_string(v_mancano, ', ') USING ERRCODE = '22023';
    END IF;
    IF NOT v_registrati OR v_da_aggiornare THEN
      IF v_registrati THEN
        PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, v_vecchia.data_registrazione), 'Storno n. ' || v_vecchia.numero || '/' || v_vecchia.esercizio,
          'Ammortamenti cambiati', NULL, NULL,
          (SELECT jsonb_agg(jsonb_build_object('conto_id', conto_id, 'dare', avere, 'avere', dare, 'descrizione', descrizione) ORDER BY riga)
             FROM public.contabilita_righe WHERE scrittura_id = v_vecchia.id), 'storno', v_vecchia.id, v_vecchia.id);
      END IF;
      IF jsonb_array_length(v_righe) > 0 THEN
        PERFORM public.contabilita_inserisci_scrittura(p_company, make_date(p_anno, 12, 31), 'Ammortamenti',
          'Quote di ammortamento ' || p_anno, NULL, NULL, v_righe, 'ammortamenti', v_id, NULL);
      END IF;
      -- Il registro segue il giornale: le quote dell'anno sono quelle appena scritte.
      DELETE FROM public.contabilita_cespiti_quote WHERE company_id = p_company AND esercizio = p_anno AND origine = 'ammortamenti';
      INSERT INTO public.contabilita_cespiti_quote (cespite_id, company_id, esercizio, quota, origine)
      SELECT (y->>'id')::uuid, p_company, p_anno, (y->>'quota')::numeric, 'ammortamenti' FROM jsonb_array_elements(v_per_cespite) y;
      v_registrati := jsonb_array_length(v_righe) > 0;
      v_da_aggiornare := false;
    END IF;
  END IF;
  RETURN jsonb_build_object('quote', v_quote, 'totale', v_tot, 'registrati', v_registrati,
    'da_aggiornare', v_da_aggiornare, 'conti_mancanti', to_jsonb(v_mancano));
END $function$;

CREATE OR REPLACE FUNCTION public.contabilita_cespite_annulla_cessione(p_cespite uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE c public.cespiti; s record; v_anno int;
BEGIN
  SELECT * INTO c FROM public.cespiti WHERE id = p_cespite;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cespite non trovato' USING ERRCODE = 'P0002'; END IF;
  IF NOT public.contabilita_puo_scrivere(c.company_id) AND coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  -- Una registrazione alla volta per azienda: con il giro automatico e un'altra scheda aperta non nascono doppioni.
  PERFORM pg_advisory_xact_lock(hashtextextended('contabilita-genera:' || c.company_id, 0));
  SELECT * INTO s FROM public.contabilita_scritture x
   WHERE x.company_id = c.company_id AND x.origine = 'cessione_cespite' AND x.origine_id = c.id
     AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = x.id)
   ORDER BY x.created_at DESC LIMIT 1;
  IF s.id IS NULL THEN RAISE EXCEPTION 'Nessuna cessione registrata per questo cespite' USING ERRCODE = '22023'; END IF;
  v_anno := extract(year FROM s.data_registrazione)::int;
  PERFORM public.contabilita_inserisci_scrittura(c.company_id, public.contabilita_data_utile(c.company_id, s.data_registrazione), 'Storno n. ' || s.numero || '/' || s.esercizio,
    'Cessione annullata', NULL, NULL,
    (SELECT jsonb_agg(jsonb_build_object('conto_id', conto_id, 'dare', avere, 'avere', dare, 'descrizione', descrizione) ORDER BY riga)
       FROM public.contabilita_righe WHERE scrittura_id = s.id), 'storno', s.id, s.id);
  DELETE FROM public.contabilita_cespiti_quote WHERE cespite_id = c.id AND esercizio = v_anno AND origine = 'cessione';
  -- Il cespite torna com'era prima della cessione, anche nel Controllo di gestione.
  UPDATE public.cespiti SET
         data_dismissione = CASE WHEN prima_della_cessione ? 'data_dismissione' THEN (prima_della_cessione->>'data_dismissione')::date END,
         is_active = coalesce((prima_della_cessione->>'is_active')::boolean, true),
         fondo_amm = coalesce((prima_della_cessione->>'fondo_amm')::numeric, fondo_amm),
         prezzo_cessione = NULL, prima_della_cessione = NULL, updated_at = now()
   WHERE id = c.id;
  IF public.contabilita_documento_registrato(c.company_id, 'ammortamenti', md5('ammortamenti:' || c.company_id || ':' || v_anno)::uuid) THEN
    PERFORM public.contabilita_ammortamenti(c.company_id, v_anno, false);
  END IF;
END $function$;

CREATE OR REPLACE FUNCTION public.contabilita_cespite_cessione(p_cespite uuid, p_data date, p_prezzo numeric, p_conto_prezzo uuid DEFAULT NULL::uuid, p_anteprima boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  c public.cespiti; k jsonb; v_anno int; v_f jsonb; v_fondo numeric; v_q numeric; v_residuo numeric; v_diff numeric;
  v_conti jsonb; v_righe jsonb; v_mancano text[] := '{}'; v_desc text; v_amm_reg boolean; v_data date;
BEGIN
  SELECT * INTO c FROM public.cespiti WHERE id = p_cespite;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cespite non trovato' USING ERRCODE = 'P0002'; END IF;
  IF NOT (CASE WHEN p_anteprima THEN public.contabilita_puo_leggere(c.company_id) ELSE public.contabilita_puo_scrivere(c.company_id) END)
     AND coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  -- Una registrazione alla volta per azienda: con il giro automatico e un'altra scheda aperta non nascono doppioni.
  IF NOT p_anteprima THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('contabilita-genera:' || c.company_id, 0));
    SELECT * INTO STRICT c FROM public.cespiti WHERE id = p_cespite FOR UPDATE;
  END IF;
  IF p_data IS NULL OR p_data < c.data_acquisto THEN RAISE EXCEPTION 'La data di cessione non può precedere l''acquisto' USING ERRCODE = '22023'; END IF;
  IF coalesce(p_prezzo, -1) < 0 THEN RAISE EXCEPTION 'Il prezzo di cessione non è negativo (zero per una rottamazione)' USING ERRCODE = '22023'; END IF;
  IF public.contabilita_documento_registrato(c.company_id, 'cessione_cespite', c.id) THEN
    RAISE EXCEPTION 'La cessione di questo cespite è già registrata: annullala prima di rifarla' USING ERRCODE = '22023';
  END IF;
  k := public.contabilita_conti_per_ruolo(c.company_id);
  v_anno := extract(year FROM p_data)::int;
  v_f := public.contabilita_cespite_fondo(c, v_anno);
  v_fondo := (v_f->>'fondo')::numeric;
  v_q := public.contabilita_cespite_quota(c, v_anno, v_fondo, p_data);
  v_residuo := c.costo_storico - v_fondo - v_q;
  v_diff := round(p_prezzo - v_residuo, 2);
  v_conti := public.contabilita_cespite_conti(c, k);
  SELECT array_agg(x) INTO v_mancano FROM jsonb_array_elements_text(v_conti->'mancanti') x;
  v_mancano := coalesce(v_mancano, '{}');
  IF v_diff > 0 AND NOT k ? '20.04' THEN v_mancano := array_append(v_mancano, '20.04'); END IF;
  IF v_diff < 0 AND NOT k ? '30.40' THEN v_mancano := array_append(v_mancano, '30.40'); END IF;
  v_amm_reg := public.contabilita_documento_registrato(c.company_id, 'ammortamenti', md5('ammortamenti:' || c.company_id || ':' || v_anno)::uuid);

  IF NOT p_anteprima THEN
    IF cardinality(v_mancano) > 0 THEN
      RAISE EXCEPTION 'Manca il conto per: % (indicalo nel registro dei cespiti o in Fine anno)', array_to_string(v_mancano, ', ') USING ERRCODE = '22023';
    END IF;
    IF p_prezzo > 0 AND (p_conto_prezzo IS NULL OR NOT EXISTS (
         SELECT 1 FROM public.contabilita_conti WHERE id = p_conto_prezzo AND company_id = c.company_id AND movimentabile AND attivo)) THEN
      RAISE EXCEPTION 'Indica su quale conto sta il prezzo di vendita' USING ERRCODE = '22023';
    END IF;
    v_desc := 'Cessione ' || c.descrizione;
    v_righe := public.contabilita_riga(v_conti->>'ammortamento', 'dare', v_q, 'Quota ' || v_anno || ' fino alla cessione')
            || public.contabilita_riga(v_conti->>'fondo', 'avere', v_q, 'Quota ' || v_anno || ' fino alla cessione')
            || public.contabilita_riga(v_conti->>'fondo', 'dare', v_fondo + v_q, 'Chiusura del fondo')
            || public.contabilita_riga(v_conti->>'bene', 'avere', c.costo_storico, 'Uscita del bene')
            || public.contabilita_riga(p_conto_prezzo::text, 'dare', p_prezzo, 'Prezzo di cessione')
            || CASE WHEN v_diff > 0 THEN public.contabilita_riga(k->>'20.04', 'avere', v_diff, 'Plusvalenza')
                    ELSE public.contabilita_riga(k->>'30.40', 'dare', -v_diff, 'Minusvalenza') END;
    -- Giornale già stampato fino a quella data: si registra il primo giorno libero, con la data della cessione nel documento.
    v_data := public.contabilita_data_utile(c.company_id, p_data);
    PERFORM public.contabilita_inserisci_scrittura(c.company_id, v_data, 'Cessione cespite', v_desc, NULL, p_data,
      v_righe, 'cessione_cespite', c.id, NULL);
    UPDATE public.cespiti SET data_dismissione = p_data, is_active = false, prezzo_cessione = p_prezzo,
           prima_della_cessione = jsonb_build_object('fondo_amm', fondo_amm, 'data_dismissione', data_dismissione, 'is_active', is_active),
           fondo_amm = least(costo_storico, v_fondo + v_q), updated_at = now()
     WHERE id = c.id;
    INSERT INTO public.contabilita_cespiti_quote (cespite_id, company_id, esercizio, quota, origine)
    VALUES (c.id, c.company_id, v_anno, v_q, 'cessione')
    ON CONFLICT (cespite_id, esercizio) DO UPDATE SET quota = EXCLUDED.quota, origine = EXCLUDED.origine, created_at = now();
    -- Ammortamenti dell'anno già registrati: si rifanno senza questo cespite, che ha la quota nella cessione.
    IF v_amm_reg THEN PERFORM public.contabilita_ammortamenti(c.company_id, v_anno, false); END IF;
  END IF;
  RETURN jsonb_build_object('fondo_inizio', v_fondo, 'fondo_stimato', (v_f->>'stimato')::boolean, 'quota', v_q,
    'residuo', v_residuo, 'prezzo', p_prezzo, 'plusvalenza', greatest(v_diff, 0), 'minusvalenza', greatest(-v_diff, 0),
    'conti_mancanti', to_jsonb(v_mancano), 'registrata', NOT p_anteprima);
END $function$;

CREATE OR REPLACE FUNCTION public.contabilita_fine_anno(p_company uuid, p_anno integer, p_anteprima boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  k jsonb; v_amm jsonb; v_lordo numeric; v_tfr numeric; v_id_tfr uuid; v_fatte jsonb := '[]'::jsonb; v_prima boolean;
  v_tfr_viva public.contabilita_scritture; v_tfr_registrato numeric;
BEGIN
  IF NOT (CASE WHEN p_anteprima THEN public.contabilita_puo_leggere(p_company) ELSE public.contabilita_puo_scrivere(p_company) END)
     AND coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  -- Una registrazione alla volta per azienda: con il giro automatico e un'altra scheda aperta non nascono doppioni.
  IF NOT p_anteprima THEN PERFORM pg_advisory_xact_lock(hashtextextended('contabilita-genera:' || p_company, 0)); END IF;
  k := public.contabilita_conti_per_ruolo(p_company);
  v_id_tfr := md5('tfr:' || p_company || ':' || p_anno)::uuid;

  v_amm := public.contabilita_ammortamenti(p_company, p_anno, true);
  -- Anche a totale zero: una scrittura rimasta da un cespite tolto va stornata.
  IF NOT p_anteprima AND (((v_amm->>'totale')::numeric > 0 AND NOT (v_amm->>'registrati')::boolean) OR (v_amm->>'da_aggiornare')::boolean) THEN
    v_amm := public.contabilita_ammortamenti(p_company, p_anno, false);
    v_fatte := v_fatte || '["ammortamenti"]'::jsonb;
  END IF;

  SELECT coalesce(sum(lordo), 0) INTO v_lordo FROM public.hr_cedolini
   WHERE company_id = p_company AND anno = p_anno AND stato IN ('emesso', 'pagato');
  v_tfr := private.contabilita_tfr_da_accantonare(p_company, p_anno);

  -- Il TFR registrato e quello di oggi: i cedolini di dicembre arrivano spesso dopo, e allora si rifà.
  SELECT s.* INTO v_tfr_viva FROM public.contabilita_scritture s
   WHERE s.company_id = p_company AND s.origine = 'tfr' AND s.origine_id = v_id_tfr
     AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id)
   ORDER BY s.created_at DESC LIMIT 1;
  v_tfr_registrato := (SELECT sum(dare) FROM public.contabilita_righe WHERE scrittura_id = v_tfr_viva.id);

  IF NOT p_anteprima AND (v_tfr_viva.id IS NULL AND v_tfr > 0 OR v_tfr_viva.id IS NOT NULL AND abs(v_tfr_registrato - v_tfr) >= 0.005) THEN
    IF v_tfr > 0 AND NOT (k ? '30.12' AND k ? '12.01') THEN
      RAISE EXCEPTION 'Mancano i conti per l''accantonamento TFR (30.12, 12.01): indicali in Fine anno' USING ERRCODE = '22023';
    END IF;
    IF v_tfr_viva.id IS NOT NULL THEN
      PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, v_tfr_viva.data_registrazione),
        'Storno n. ' || v_tfr_viva.numero || '/' || v_tfr_viva.esercizio, 'TFR ricalcolato sui cedolini', NULL, NULL,
        (SELECT jsonb_agg(jsonb_build_object('conto_id', conto_id, 'dare', avere, 'avere', dare, 'descrizione', descrizione) ORDER BY riga)
           FROM public.contabilita_righe WHERE scrittura_id = v_tfr_viva.id), 'storno', v_tfr_viva.id, v_tfr_viva.id);
    END IF;
    IF v_tfr > 0 THEN
      PERFORM public.contabilita_inserisci_scrittura(p_company, make_date(p_anno, 12, 31), 'Accantonamento TFR',
        'Quota TFR ' || p_anno || ' sulle retribuzioni dei cedolini', NULL, NULL,
        public.contabilita_riga(k->>'30.12', 'dare', v_tfr, NULL) || public.contabilita_riga(k->>'12.01', 'avere', v_tfr, NULL),
        'tfr', v_id_tfr, NULL);
    END IF;
    v_tfr_registrato := CASE WHEN v_tfr > 0 THEN v_tfr END;
    v_tfr_viva.id := CASE WHEN v_tfr > 0 THEN v_id_tfr END;
    v_fatte := v_fatte || '["tfr"]'::jsonb;
  END IF;
  v_prima := (v_amm->>'registrati')::boolean;
  RETURN jsonb_build_object('ammortamenti', v_amm->'quote', 'totale_ammortamenti', (v_amm->>'totale')::numeric,
    'retribuzioni', v_lordo, 'tfr', v_tfr, 'tfr_mensile', private.contabilita_tfr_mensile(p_company, p_anno),
    -- «Registrati» solo se il giornale è ancora quello giusto: un registro cambiato chiede di rifarli.
    'ammortamenti_registrati', v_prima AND NOT (v_amm->>'da_aggiornare')::boolean,
    'ammortamenti_da_aggiornare', (v_amm->>'da_aggiornare')::boolean,
    'conti_mancanti_ammortamenti', v_amm->'conti_mancanti',
    -- «Registrato» solo se il giornale ha ancora l'importo giusto.
    'tfr_registrato', v_tfr_viva.id IS NOT NULL AND abs(coalesce(v_tfr_registrato, 0) - v_tfr) < 0.005,
    'tfr_da_aggiornare', v_tfr_viva.id IS NOT NULL AND abs(coalesce(v_tfr_registrato, 0) - v_tfr) >= 0.005,
    'conti_mancanti_tfr', CASE WHEN v_tfr > 0 THEN to_jsonb(array_remove(ARRAY[CASE WHEN NOT k ? '30.12' THEN '30.12' END, CASE WHEN NOT k ? '12.01' THEN '12.01' END], NULL)) ELSE '[]'::jsonb END,
    'registrate', v_fatte);
END $function$;

CREATE OR REPLACE FUNCTION public.contabilita_controlla_quadratura()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE v_id uuid := coalesce(NEW.scrittura_id, OLD.scrittura_id); v_dare numeric; v_avere numeric; v_n int;
BEGIN
  SELECT coalesce(sum(dare), 0), coalesce(sum(avere), 0), count(*) INTO v_dare, v_avere, v_n
    FROM public.contabilita_righe WHERE scrittura_id = v_id;
  IF v_n > 0 AND (v_n < 2 OR v_dare <> v_avere) THEN
    RAISE EXCEPTION 'La scrittura non quadra: dare % e avere %', v_dare, v_avere USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END $function$;

CREATE OR REPLACE FUNCTION public.contabilita_verifica_provvisoria(p_scrittura uuid, p_revisione integer)
 RETURNS contabilita_scritture
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE s public.contabilita_scritture; v_company uuid;
BEGIN
  SELECT company_id INTO v_company FROM public.contabilita_scritture WHERE id = p_scrittura;
  IF v_company IS NULL OR (coalesce(auth.role(), '') <> 'service_role' AND public.utente_bloccato()) OR (NOT public.contabilita_puo_scrivere(v_company) AND coalesce(auth.role(), '') <> 'service_role') THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('contabilita-genera:' || v_company, 0));
  SELECT * INTO s FROM public.contabilita_scritture WHERE id = p_scrittura FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Scrittura non più presente: ricarica l’elenco' USING ERRCODE = 'PT409'; END IF;
  PERFORM 1 FROM public.contabilita_esercizi WHERE company_id = s.company_id AND anno = s.esercizio FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.contabilita_esercizi WHERE company_id = s.company_id AND anno = s.esercizio
             AND (chiuso_il IS NOT NULL OR stampato_fino_al >= s.data_registrazione)) THEN
    RAISE EXCEPTION 'Il periodo è definitivo o l’esercizio è chiuso: usa lo storno' USING ERRCODE = '22023';
  END IF;
  IF s.storno_di IS NOT NULL OR EXISTS (SELECT 1 FROM public.contabilita_scritture WHERE storno_di = s.id) THEN
    RAISE EXCEPTION 'La scrittura fa parte di uno storno: il suo storico deve restare completo' USING ERRCODE = '22023';
  END IF;
  -- apertura_chiusura_protette
  IF s.origine IN ('apertura', 'chiusura') AND EXISTS (
    SELECT 1 FROM public.contabilita_esercizi e WHERE e.company_id = s.company_id AND e.chiuso_il IS NOT NULL
       AND e.anno = s.esercizio - CASE WHEN s.origine = 'apertura' THEN 1 ELSE 0 END) THEN
    RAISE EXCEPTION 'Questa scrittura nasce dalla chiusura: per correggerla riapri l''esercizio' USING ERRCODE = '22023';
  END IF;
  IF p_revisione IS NOT NULL AND s.revisione <> p_revisione THEN
    RAISE EXCEPTION 'La scrittura è cambiata: ricaricala prima di correggerla' USING ERRCODE = 'PT409';
  END IF;
  RETURN s;
END $function$;

CREATE OR REPLACE FUNCTION public.contabilita_elimina_scrittura(p_scrittura uuid, p_revisione integer, p_motivo text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE s public.contabilita_scritture; v_context text;
BEGIN
  IF p_revisione IS NULL THEN RAISE EXCEPTION 'Ricarica la scrittura prima di eliminarla' USING ERRCODE='PT409'; END IF;
  s := public.contabilita_verifica_provvisoria(p_scrittura,p_revisione);
  IF nullif(btrim(p_motivo),'') IS NULL THEN RAISE EXCEPTION 'Indica il motivo dell’eliminazione' USING ERRCODE = '22023'; END IF;
  IF s.origine = 'storno' THEN RAISE EXCEPTION 'Uno storno non si elimina' USING ERRCODE = '22023'; END IF;
  INSERT INTO public.contabilita_revisioni(company_id,scrittura_id,operazione,motivo,prima,autore)
    VALUES(s.company_id,s.id,'eliminazione',btrim(p_motivo),to_jsonb(s) || jsonb_build_object('righe',
      (SELECT jsonb_agg(to_jsonb(x) ORDER BY riga) FROM public.contabilita_righe x WHERE scrittura_id=s.id)),auth.uid());
  IF s.origine <> 'manuale' AND s.origine_id IS NOT NULL THEN
    INSERT INTO public.contabilita_escluse(company_id,origine,origine_id,esercizio,documento_numero,descrizione,motivo,autore)
      VALUES(s.company_id,s.origine,s.origine_id,s.esercizio,s.documento_numero,s.descrizione,btrim(p_motivo),auth.uid())
      ON CONFLICT (company_id,origine,origine_id) DO UPDATE
        SET motivo = excluded.motivo, autore = excluded.autore, created_at = now();
  END IF;
  v_context := current_setting('app.contabilita_provvisoria',true);
  PERFORM set_config('app.contabilita_provvisoria',s.id::text,true);
  DELETE FROM public.contabilita_righe WHERE scrittura_id=s.id;
  DELETE FROM public.contabilita_scritture WHERE id=s.id;
  PERFORM set_config('app.contabilita_provvisoria',coalesce(v_context,''),true);
  RETURN s.id;
END $function$;

CREATE OR REPLACE FUNCTION public.contabilita_immutabile()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE v_id uuid; v_company uuid; v_data date;
BEGIN
  IF TG_TABLE_NAME = 'contabilita_scritture' THEN
    v_id := OLD.id; v_company := OLD.company_id; v_data := OLD.data_registrazione;
  ELSE
    v_id := OLD.scrittura_id; v_company := OLD.company_id;
    SELECT data_registrazione INTO v_data FROM public.contabilita_scritture WHERE id = v_id;
  END IF;
  IF current_user <> (SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid = TG_RELID)
     OR coalesce(current_setting('app.contabilita_provvisoria', true), '') <> v_id::text
     OR EXISTS (SELECT 1 FROM public.contabilita_esercizi e WHERE e.company_id = v_company
                 AND e.anno = extract(year FROM v_data)::int
                 AND (e.chiuso_il IS NOT NULL OR e.stampato_fino_al >= v_data)) THEN
    RAISE EXCEPTION 'Una scrittura definitiva si corregge con uno storno. Per una provvisoria usa Modifica o Elimina.' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  IF NEW.company_id <> OLD.company_id THEN RAISE EXCEPTION 'Azienda non modificabile' USING ERRCODE = '42501'; END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.contabilita_storna_viva(p_company uuid, p_origine text, p_id uuid, p_motivo text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v public.contabilita_scritture;
BEGIN
  SELECT s.* INTO v FROM public.contabilita_scritture s
   WHERE s.company_id = p_company AND s.origine = p_origine AND s.origine_id = p_id
     AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id)
   ORDER BY s.created_at DESC LIMIT 1;
  IF v.id IS NULL THEN RETURN false; END IF;
  PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, v.data_registrazione),
    'Storno n. ' || v.numero || '/' || v.esercizio, p_motivo, v.documento_numero, v.documento_data,
    (SELECT jsonb_agg(jsonb_build_object('conto_id', conto_id, 'dare', avere, 'avere', dare, 'descrizione', descrizione) ORDER BY riga)
       FROM public.contabilita_righe WHERE scrittura_id = v.id), 'storno', v.id, v.id);
  RETURN true;
END $function$;

CREATE OR REPLACE FUNCTION public.contabilita_imposte(p_company uuid, p_anno integer, p_anteprima boolean DEFAULT true, p_ires numeric DEFAULT NULL::numeric, p_irap numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  k jsonb := public.contabilita_conti_per_ruolo(p_company);
  v_id uuid := md5('imposte:' || p_company || ':' || p_anno)::uuid;
  v_ires numeric; v_irap numeric; v_acconti numeric; v_usati numeric; v_righe jsonb := '[]'::jsonb; v_mancano text[] := '{}';
  v_vecchia public.contabilita_scritture; v_registrata boolean; v_da_aggiornare boolean := false; x text;
BEGIN
  IF NOT (CASE WHEN p_anteprima THEN public.contabilita_puo_leggere(p_company) ELSE public.contabilita_puo_scrivere(p_company) END)
     AND coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  IF p_anno IS NULL OR p_anno NOT BETWEEN 2000 AND 2100 THEN RAISE EXCEPTION 'Esercizio non valido' USING ERRCODE = '22023'; END IF;
  IF coalesce(p_ires, 0) < 0 OR coalesce(p_irap, 0) < 0 THEN RAISE EXCEPTION 'Le imposte non sono negative' USING ERRCODE = '22023'; END IF;
  -- Una registrazione alla volta per azienda.
  IF NOT p_anteprima THEN PERFORM pg_advisory_xact_lock(hashtextextended('contabilita-genera:' || p_company, 0)); END IF;

  IF NOT p_anteprima AND (p_ires IS NOT NULL OR p_irap IS NOT NULL) THEN
    INSERT INTO public.contabilita_imposte_esercizio (company_id, esercizio, ires, irap)
    VALUES (p_company, p_anno, round(coalesce(p_ires, 0), 2), round(coalesce(p_irap, 0), 2))
    ON CONFLICT (company_id, esercizio) DO UPDATE SET ires = EXCLUDED.ires, irap = EXCLUDED.irap, aggiornato_il = now(), created_by = auth.uid();
  END IF;
  SELECT ires, irap INTO v_ires, v_irap FROM public.contabilita_imposte_esercizio WHERE company_id = p_company AND esercizio = p_anno;

  -- Gli acconti IRES e IRAP versati nell'anno (righe a debito degli F24 pagati).
  SELECT coalesce(sum(importo), 0) INTO v_acconti FROM public.f24_entries
   WHERE company_id = p_company AND stato = 'pagato' AND tributo_code IN ('2001', '2002', '3812', '3813')
     AND data_pagamento BETWEEN make_date(p_anno, 1, 1) AND make_date(p_anno, 12, 31) AND importo > 0;

  IF coalesce(v_ires, 0) + coalesce(v_irap, 0) > 0 THEN
    v_usati := least(v_acconti, v_ires + v_irap);
    FOREACH x IN ARRAY ARRAY['50.01', '13.13'] || CASE WHEN v_usati > 0 THEN ARRAY['05.12'] ELSE ARRAY[]::text[] END LOOP
      IF NOT k ? x THEN v_mancano := array_append(v_mancano, x); END IF;
    END LOOP;
    IF cardinality(v_mancano) = 0 THEN
      v_righe := public.contabilita_riga(k->>'50.01', 'dare', v_ires, 'IRES dell''esercizio')
              || public.contabilita_riga(k->>'50.01', 'dare', v_irap, 'IRAP dell''esercizio')
              || public.contabilita_riga(k->>'05.12', 'avere', v_usati, 'acconti versati')
              || public.contabilita_riga(k->>'13.13', 'avere', v_ires + v_irap - v_usati, 'saldo da versare');
    END IF;
  END IF;

  SELECT s.* INTO v_vecchia FROM public.contabilita_scritture s
   WHERE s.company_id = p_company AND s.origine = 'imposte' AND s.origine_id = v_id
     AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id)
   ORDER BY s.created_at DESC LIMIT 1;
  v_registrata := v_vecchia.id IS NOT NULL;
  v_da_aggiornare := v_registrata AND cardinality(v_mancano) = 0 AND NOT public.contabilita_righe_uguali(v_vecchia.id, v_righe);

  IF NOT p_anteprima THEN
    IF cardinality(v_mancano) > 0 THEN
      RAISE EXCEPTION 'Manca il conto per: % (indicalo in Fine anno, nel riquadro dei conti da usare)', array_to_string(v_mancano, ', ') USING ERRCODE = '22023';
    END IF;
    IF (NOT v_registrata AND jsonb_array_length(v_righe) > 0) OR v_da_aggiornare THEN
      IF v_registrata THEN
        PERFORM public.contabilita_storna_viva(p_company, 'imposte', v_id, 'Imposte dell''esercizio cambiate');
      END IF;
      IF jsonb_array_length(v_righe) > 0 THEN
        PERFORM public.contabilita_inserisci_scrittura(p_company, make_date(p_anno, 12, 31), 'Imposte dell''esercizio',
          'IRES e IRAP di competenza ' || p_anno, NULL, NULL, v_righe, 'imposte', v_id, NULL);
      END IF;
      v_registrata := jsonb_array_length(v_righe) > 0;
      v_da_aggiornare := false;
    END IF;
  END IF;
  RETURN jsonb_build_object('ires', v_ires, 'irap', v_irap, 'acconti', v_acconti, 'acconti_usati', coalesce(v_usati, 0),
    'da_versare', greatest(coalesce(v_ires, 0) + coalesce(v_irap, 0) - v_acconti, 0),
    'a_credito', greatest(v_acconti - coalesce(v_ires, 0) - coalesce(v_irap, 0), 0),
    'registrata', v_registrata, 'da_aggiornare', v_da_aggiornare, 'conti_mancanti', to_jsonb(v_mancano));
END $function$;

CREATE OR REPLACE FUNCTION public.contabilita_liquida_iva(p_company uuid, p_dal date, p_al date, p_anteprima boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  k jsonb; v_id uuid; v_vendite numeric; v_acquisti numeric; v_saldo numeric; v_credito_prec numeric := 0;
  v_compensato numeric := 0; v_conto_credito text; v_righe jsonb; v_scrittura uuid; v_interessi numeric := 0; v_trimestrale boolean;
  v_anno int := extract(year FROM p_al)::int;
  v_soglia numeric := CASE WHEN extract(year FROM p_al) < 2024 THEN 25.82 ELSE 100 END;
  v_ultimo boolean := p_al = make_date(extract(year FROM p_al)::int, 12, 31);
  v_lipe jsonb; v_lipe_stato text; v_sc_vendite numeric; v_sc_acquisti numeric;
  v_reg_id uuid; v_reg_vendite numeric; v_reg_acquisti numeric; v_sotto boolean;
BEGIN
  IF NOT (CASE WHEN p_anteprima THEN public.contabilita_puo_leggere(p_company) ELSE public.contabilita_puo_scrivere(p_company) END)
     AND coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  IF p_dal IS NULL OR p_al IS NULL OR p_al < p_dal OR extract(year FROM p_dal) <> extract(year FROM p_al) THEN
    RAISE EXCEPTION 'Periodo non valido' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('contabilita-genera:' || p_company, 0));
  SELECT coalesce(jsonb_object_agg(chiave, id), '{}'::jsonb) INTO k FROM (
    SELECT DISTINCT ON (chiave) chiave, id FROM (
      SELECT coalesce(codice_standard, codice) AS chiave, id, codice_standard IS NOT NULL AS esplicito, codice
        FROM public.contabilita_conti WHERE company_id = p_company AND movimentabile AND attivo
    ) x ORDER BY chiave, esplicito DESC, codice
  ) y;
  IF NOT (k ? '13.10' AND k ? '05.10' AND k ? '13.11') THEN
    RAISE EXCEPTION 'Mancano i conti IVA su vendite, IVA su acquisti ed Erario c/IVA (13.10, 05.10, 13.11)' USING ERRCODE = '22023';
  END IF;
  v_conto_credito := CASE WHEN k ? '05.11' THEN '05.11' ELSE '13.11' END;
  v_id := md5('liquidazione-iva:' || p_company || ':' || p_dal || ':' || p_al)::uuid;

  -- I saldi delle scritture a fine periodo, liquidazioni comprese: l'IVA registrata e non ancora girata.
  SELECT coalesce(sum(r.avere - r.dare) FILTER (WHERE r.conto_id = (k->>'13.10')::uuid), 0),
         coalesce(sum(r.dare - r.avere) FILTER (WHERE r.conto_id = (k->>'05.10')::uuid), 0)
    INTO v_sc_vendite, v_sc_acquisti
    FROM public.contabilita_righe r JOIN public.contabilita_scritture s ON s.id = r.scrittura_id
   WHERE s.company_id = p_company AND s.data_registrazione <= p_al
     AND s.esercizio = v_anno;

  -- La LIPE confermata dello stesso periodo (stessi estremi), se c'è.
  SELECT f.data_summary, f.status INTO v_lipe, v_lipe_stato
    FROM public.fiscal_reports f
   WHERE f.company_id = p_company AND f.report_type = 'lipe'
     AND f.period_start = p_dal AND f.period_end = p_al
     AND f.status IN ('reviewed_commercialista', 'submitted', 'accepted_ade')
     AND jsonb_typeof(f.data_summary -> 'righi') = 'object'
   ORDER BY f.updated_at DESC NULLS LAST
   LIMIT 1;

  IF v_lipe IS NOT NULL THEN
    v_vendite := round(coalesce((v_lipe #>> '{righi,vp4}')::numeric, 0), 2);
    v_acquisti := round(coalesce((v_lipe #>> '{righi,vp5}')::numeric, 0), 2);
  ELSE
    v_vendite := v_sc_vendite;
    v_acquisti := v_sc_acquisti;
  END IF;

  -- Credito delle liquidazioni prima di questa: saldo dare del conto del credito a fine periodo,
  -- senza la liquidazione di questo stesso periodo (anche un trimestre dopo i suoi mesi lo vede).
  SELECT coalesce(sum(r.dare - r.avere), 0) INTO v_credito_prec
    FROM public.contabilita_righe r JOIN public.contabilita_scritture s ON s.id = r.scrittura_id
   WHERE s.company_id = p_company AND r.conto_id = (k->>v_conto_credito)::uuid AND s.data_registrazione <= p_al
     AND s.origine_id IS DISTINCT FROM v_id
     -- Dopo una chiusura il credito è già nell'apertura dell'anno: gli anni prima non si sommano di nuovo.
     AND (s.esercizio = v_anno OR NOT EXISTS (
           SELECT 1 FROM public.contabilita_scritture a WHERE a.company_id = p_company AND a.esercizio = v_anno
              AND a.origine = 'apertura' AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = a.id)));
  v_credito_prec := greatest(v_credito_prec, 0);
  v_saldo := v_vendite - v_acquisti;
  IF v_saldo > 0 THEN v_compensato := least(v_credito_prec, v_saldo); END IF;

  IF v_lipe IS NOT NULL THEN
    -- Gli interessi li ha già calcolati la LIPE (VP12: solo trimestrali, solo i primi tre trimestri).
    v_interessi := round(coalesce((v_lipe #>> '{righi,vp12}')::numeric, 0), 2);
    v_sotto := coalesce((v_lipe #>> '{righi,vp14_debito}')::numeric, 0) BETWEEN 0.01 AND v_soglia AND NOT v_ultimo;
  ELSE
    -- Trimestrale per opzione: 1% di interessi sul dovuto, non nel quarto trimestre (si versa con la dichiarazione).
    v_trimestrale := p_al - p_dal > 40 AND extract(month FROM p_al) < 12 AND EXISTS (SELECT 1 FROM public.fiscalita_impostazioni_iva i
      WHERE i.company_id = p_company AND i.anno = v_anno AND i.periodicita = 'trimestrale');
    IF v_trimestrale AND v_saldo - v_compensato > v_soglia THEN v_interessi := round((v_saldo - v_compensato) * 0.01, 2); END IF;
    v_sotto := v_saldo - v_compensato > 0 AND v_saldo - v_compensato <= v_soglia AND NOT v_ultimo;
  END IF;

  -- Il periodo già registrato: gli importi della scrittura viva, per confrontarli con la LIPE.
  SELECT s.id INTO v_reg_id FROM public.contabilita_scritture s
   WHERE s.company_id = p_company AND s.origine = 'liquidazione_iva' AND s.origine_id = v_id AND s.storno_di IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id)
   ORDER BY s.created_at DESC LIMIT 1;
  IF v_reg_id IS NOT NULL THEN
    SELECT coalesce(sum(r.dare - r.avere) FILTER (WHERE r.conto_id = (k->>'13.10')::uuid), 0),
           coalesce(sum(r.avere - r.dare) FILTER (WHERE r.conto_id = (k->>'05.10')::uuid), 0)
      INTO v_reg_vendite, v_reg_acquisti
      FROM public.contabilita_righe r WHERE r.scrittura_id = v_reg_id;
  END IF;

  IF NOT p_anteprima THEN
    IF public.contabilita_documento_registrato(p_company, 'liquidazione_iva', v_id) THEN
      RAISE EXCEPTION 'Questo periodo è già liquidato: storna la liquidazione per rifarla' USING ERRCODE = '23505';
    END IF;
    IF v_lipe IS NULL THEN
      RAISE EXCEPTION 'Conferma prima la liquidazione periodica (LIPE) di questo periodo: la contabilità registra quella'
        USING ERRCODE = '22023';
    END IF;
    IF v_vendite = 0 AND v_acquisti = 0 AND v_interessi = 0 THEN
      RAISE EXCEPTION 'Nessuna IVA da liquidare nel periodo' USING ERRCODE = '22023';
    END IF;
    v_righe := public.contabilita_riga(k->>'13.10', 'dare', v_vendite, 'IVA su vendite del periodo (VP4)')
            || public.contabilita_riga(k->>'05.10', 'avere', v_acquisti, 'IVA detratta del periodo (VP5)')
            || public.contabilita_riga(k->>v_conto_credito, 'avere', v_compensato, 'credito dei periodi precedenti');
    IF v_saldo > 0 THEN
      v_righe := v_righe || public.contabilita_riga(k->>'13.11', 'avere', v_saldo - v_compensato,
        CASE WHEN v_sotto THEN 'IVA da versare (sotto la soglia: col periodo successivo)' ELSE 'IVA da versare' END);
    ELSE
      v_righe := v_righe || public.contabilita_riga(k->>v_conto_credito, 'dare', -v_saldo, 'IVA a credito');
    END IF;
    IF v_interessi > 0 THEN
      v_righe := v_righe || public.contabilita_riga(k->>(CASE WHEN k ? '40.02' THEN '40.02' WHEN k ? '30.40' THEN '30.40' ELSE '30.01' END), 'dare', v_interessi, 'interessi 1% liquidazione trimestrale (VP12)')
                         || public.contabilita_riga(k->>'13.11', 'avere', v_interessi, 'interessi 1% liquidazione trimestrale (VP12)');
    END IF;
    v_scrittura := public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, p_al), 'Liquidazione IVA',
      'Liquidazione IVA dal ' || to_char(p_dal, 'DD/MM/YYYY') || ' al ' || to_char(p_al, 'DD/MM/YYYY') || ' (LIPE confermata)',
      NULL, NULL, v_righe, 'liquidazione_iva', v_id, NULL);
  END IF;
  RETURN jsonb_build_object('iva_vendite', v_vendite, 'iva_acquisti', v_acquisti, 'saldo', v_saldo,
    'credito_precedente', v_credito_prec, 'compensato', v_compensato,
    'da_versare', greatest(v_saldo - v_compensato, 0),
    'sotto_minimo', v_sotto, 'soglia', v_soglia, 'a_credito', greatest(-v_saldo, 0),
    'gia_liquidato', public.contabilita_documento_registrato(p_company, 'liquidazione_iva', v_id),
    'interessi', v_interessi, 'scrittura_id', v_scrittura,
    'fonte', CASE WHEN v_lipe IS NOT NULL THEN 'lipe' ELSE 'scritture' END,
    'lipe_stato', v_lipe_stato,
    'lipe_da_versare', (v_lipe #>> '{righi,vp14_debito}')::numeric,
    'lipe_a_credito', (v_lipe #>> '{righi,vp14_credito}')::numeric,
    'scritture_iva_vendite', v_sc_vendite, 'scritture_iva_acquisti', v_sc_acquisti,
    'registrata_iva_vendite', v_reg_vendite, 'registrata_iva_acquisti', v_reg_acquisti);
END $function$;

CREATE OR REPLACE FUNCTION public.contabilita_sostituisci_provvisoria(p_scrittura uuid, p_revisione integer, p_dati jsonb, p_righe jsonb, p_motivo text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE s public.contabilita_scritture; r jsonb; v_prima jsonb; v_context text;
  v_data date; v_causale text; v_dare numeric; v_avere numeric; v_i integer := 0; v_a_mano boolean;
BEGIN
  s := public.contabilita_verifica_provvisoria(p_scrittura, p_revisione);
  IF nullif(btrim(p_motivo), '') IS NULL THEN RAISE EXCEPTION 'Indica il motivo della correzione' USING ERRCODE = '22023'; END IF;
  v_data := (p_dati->>'data_registrazione')::date;
  v_causale := nullif(btrim(p_dati->>'causale'), '');
  IF v_data IS NULL OR extract(year FROM v_data)::int <> s.esercizio OR v_causale IS NULL THEN
    RAISE EXCEPTION 'Indica data nello stesso esercizio e causale' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.contabilita_esercizi WHERE company_id = s.company_id AND anno = s.esercizio AND stampato_fino_al >= v_data) THEN
    RAISE EXCEPTION 'La nuova data è in un periodo definitivo' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(p_righe) IS DISTINCT FROM 'array' OR jsonb_array_length(p_righe) < 2 THEN
    RAISE EXCEPTION 'Servono almeno due righe in Dare/Avere' USING ERRCODE = '22023';
  END IF;
  FOR r IN SELECT value FROM jsonb_array_elements(p_righe) LOOP
    IF NOT EXISTS (SELECT 1 FROM public.contabilita_conti WHERE id = (r->>'conto_id')::uuid AND company_id = s.company_id AND movimentabile AND attivo) THEN
      RAISE EXCEPTION 'Conto non valido per questa azienda' USING ERRCODE = '22023';
    END IF;
    v_dare := coalesce((r->>'dare')::numeric, 0); v_avere := coalesce((r->>'avere')::numeric, 0);
    IF v_dare::text IN ('NaN','Infinity','-Infinity') OR v_avere::text IN ('NaN','Infinity','-Infinity')
       OR v_dare < 0 OR v_avere < 0 OR (v_dare > 0) = (v_avere > 0)
       OR round(v_dare, 2) <> v_dare OR round(v_avere, 2) <> v_avere THEN
      RAISE EXCEPTION 'Ogni riga richiede un importo valido in Dare oppure in Avere' USING ERRCODE = '22023';
    END IF;
  END LOOP;
  SELECT sum(coalesce((x->>'dare')::numeric,0)), sum(coalesce((x->>'avere')::numeric,0))
    INTO v_dare,v_avere FROM jsonb_array_elements(p_righe) x;
  IF v_dare <> v_avere THEN RAISE EXCEPTION 'La scrittura non quadra' USING ERRCODE = '23514'; END IF;
  -- La revisione automatica passa di qui: non è una correzione a mano.
  v_a_mano := s.a_mano OR (s.origine <> 'manuale'
    AND coalesce(current_setting('app.contabilita_revisione_automatica', true), '') <> s.id::text);
  v_prima := to_jsonb(s) || jsonb_build_object('righe', (SELECT jsonb_agg(to_jsonb(x) ORDER BY riga) FROM public.contabilita_righe x WHERE scrittura_id=s.id));
  INSERT INTO public.contabilita_revisioni(company_id,scrittura_id,operazione,motivo,prima,autore)
    VALUES(s.company_id,s.id,'modifica',btrim(p_motivo),v_prima,auth.uid());
  v_context := current_setting('app.contabilita_provvisoria',true);
  PERFORM set_config('app.contabilita_provvisoria',s.id::text,true);
  DELETE FROM public.contabilita_righe WHERE scrittura_id=s.id;
  FOR r IN SELECT value FROM jsonb_array_elements(p_righe) LOOP
    v_i := v_i+1;
    INSERT INTO public.contabilita_righe(scrittura_id,company_id,riga,conto_id,dare,avere,descrizione)
      VALUES(s.id,s.company_id,v_i,(r->>'conto_id')::uuid,coalesce((r->>'dare')::numeric,0),coalesce((r->>'avere')::numeric,0),nullif(btrim(r->>'descrizione'),''));
  END LOOP;
  UPDATE public.contabilita_scritture SET data_registrazione=v_data,causale=v_causale,
    descrizione=nullif(btrim(p_dati->>'descrizione'),''),documento_numero=nullif(btrim(p_dati->>'documento_numero'),''),
    documento_data=(p_dati->>'documento_data')::date,revisione=revisione+1,a_mano=v_a_mano WHERE id=s.id;
  PERFORM set_config('app.contabilita_provvisoria',coalesce(v_context,''),true);
  RETURN s.id;
END $function$;

CREATE OR REPLACE FUNCTION public.contabilita_modifica_scrittura(p_scrittura uuid, p_revisione integer, p_data date, p_causale text, p_descrizione text, p_documento_numero text, p_documento_data date, p_righe jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE s public.contabilita_scritture;
BEGIN
  IF p_revisione IS NULL THEN RAISE EXCEPTION 'Ricarica la scrittura prima di modificarla' USING ERRCODE='PT409'; END IF;
  s := public.contabilita_verifica_provvisoria(p_scrittura,p_revisione);
  IF s.origine = 'storno' THEN RAISE EXCEPTION 'Uno storno non si modifica' USING ERRCODE = '22023'; END IF;
  RETURN public.contabilita_sostituisci_provvisoria(s.id,p_revisione,
    jsonb_build_object('data_registrazione',p_data,'causale',p_causale,'descrizione',p_descrizione,'documento_numero',p_documento_numero,'documento_data',p_documento_data),p_righe,
    CASE WHEN s.origine = 'manuale' THEN 'Modifica della scrittura provvisoria' ELSE 'Correzione a mano di una scrittura da documento' END);
END $function$;

CREATE OR REPLACE FUNCTION public.contabilita_periodo_chiuso()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE e public.contabilita_esercizi;
BEGIN
  -- La chiusura stessa scrive nell'anno che sta chiudendo (e nel mese chiuso per l'IVA); il giornale
  -- già stampato in definitivo invece non lo tocca nemmeno lei.
  IF current_setting('contabilita.chiusura', true) IS DISTINCT FROM 'on' AND EXISTS (SELECT 1 FROM public.fiscalita_periodi
              WHERE company_id = NEW.company_id AND mese = date_trunc('month', NEW.data_registrazione)::date AND stato = 'chiuso') THEN
    RAISE EXCEPTION 'Il mese di % è chiuso: riaprilo prima di registrare', to_char(NEW.data_registrazione, 'MM/YYYY') USING ERRCODE = '42501';
  END IF;
  SELECT * INTO e FROM public.contabilita_esercizi
   WHERE company_id = NEW.company_id AND anno = extract(year FROM NEW.data_registrazione)::int;
  IF e.chiuso_il IS NOT NULL AND current_setting('contabilita.chiusura', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'L''esercizio % è chiuso: riaprilo prima di registrare', e.anno USING ERRCODE = '42501';
  END IF;
  IF e.stampato_fino_al IS NOT NULL AND NEW.data_registrazione <= e.stampato_fino_al THEN
    RAISE EXCEPTION 'Il libro giornale è stampato in definitivo fino al %: registra con una data successiva',
      to_char(e.stampato_fino_al, 'DD/MM/YYYY') USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.contabilita_quota_rateo_risconto(p_tipo text, p_importo numeric, p_dal date, p_al date, p_anno integer)
 RETURNS numeric
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  -- Fattura da ricevere o da emettere: il costo o il ricavo è tutto dell'anno (il periodo dice di cosa).
  SELECT CASE WHEN p_tipo LIKE 'fattura%' THEN round(p_importo, 2) WHEN p_al < p_dal THEN 0 ELSE round(p_importo * (
    CASE WHEN p_tipo LIKE 'rateo%'
      THEN greatest(0, least(p_al, make_date(p_anno, 12, 31)) - p_dal + 1)
      ELSE greatest(0, p_al - greatest(p_dal, make_date(p_anno + 1, 1, 1)) + 1) END
  )::numeric / (p_al - p_dal + 1), 2) END;
$function$;

CREATE OR REPLACE FUNCTION public.contabilita_ratei_risconti_registra(p_company uuid, p_anno integer, p_anteprima boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  k jsonb := public.contabilita_conti_per_ruolo(p_company);
  v_id uuid := md5('ratei_risconti:' || p_company || ':' || p_anno)::uuid;
  v_id_storno uuid := md5('riapertura_ratei_risconti:' || p_company || ':' || p_anno)::uuid;
  x record; v_q numeric; v_righe jsonb := '[]'::jsonb; v_elenco jsonb := '[]'::jsonb; v_mancano text[] := '{}';
  v_ruolo text; v_vecchia record; v_vecchia_ap record; v_registrata boolean; v_da_aggiornare boolean := false; v_tot numeric := 0;
BEGIN
  IF NOT (CASE WHEN p_anteprima THEN public.contabilita_puo_leggere(p_company) ELSE public.contabilita_puo_scrivere(p_company) END)
     AND coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  -- Una registrazione alla volta per azienda: con il giro automatico e un'altra scheda aperta non nascono doppioni.
  IF NOT p_anteprima THEN PERFORM pg_advisory_xact_lock(hashtextextended('contabilita-genera:' || p_company, 0)); END IF;
  FOR x IN SELECT r.*, c.codice, c.descrizione AS conto_descrizione FROM public.contabilita_ratei_risconti r
             JOIN public.contabilita_conti c ON c.id = r.conto_id
            WHERE r.company_id = p_company AND r.esercizio = p_anno ORDER BY r.tipo, r.created_at LOOP
    v_q := public.contabilita_quota_rateo_risconto(x.tipo, x.importo, x.dal, x.al, p_anno);
    v_ruolo := CASE x.tipo WHEN 'risconto_attivo' THEN '07.02' WHEN 'rateo_attivo' THEN '07.01' WHEN 'risconto_passivo' THEN '14.02'
      WHEN 'fattura_da_ricevere' THEN '13.05' WHEN 'fattura_da_emettere' THEN '05.02' ELSE '14.01' END;
    IF NOT k ? v_ruolo AND NOT v_ruolo = ANY (v_mancano) THEN v_mancano := array_append(v_mancano, v_ruolo); END IF;
    v_elenco := v_elenco || jsonb_build_array(jsonb_build_object('id', x.id, 'tipo', x.tipo, 'descrizione', x.descrizione,
      'conto', x.codice || ' ' || x.conto_descrizione, 'importo', x.importo, 'dal', x.dal, 'al', x.al, 'quota', v_q));
    -- Senza il conto del ruolo la riga non si scrive: l'anteprima lo segnala, la registrazione si ferma.
    IF v_q > 0 AND k ? v_ruolo THEN
      v_tot := v_tot + v_q;
      -- Attivi: in dare il conto di rateo/risconto; passivi: in avere. Il costo/ricavo dall'altra parte.
      IF x.tipo IN ('risconto_attivo', 'rateo_attivo', 'fattura_da_emettere') THEN
        v_righe := v_righe || public.contabilita_riga(k->>v_ruolo, 'dare', v_q, x.descrizione) || public.contabilita_riga(x.conto_id::text, 'avere', v_q, x.descrizione);
      ELSE
        v_righe := v_righe || public.contabilita_riga(x.conto_id::text, 'dare', v_q, x.descrizione) || public.contabilita_riga(k->>v_ruolo, 'avere', v_q, x.descrizione);
      END IF;
    END IF;
  END LOOP;

  SELECT * INTO v_vecchia FROM public.contabilita_scritture s
   WHERE s.company_id = p_company AND s.origine = 'ratei_risconti' AND s.origine_id = v_id
     AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id)
   ORDER BY s.created_at DESC LIMIT 1;
  v_registrata := v_vecchia.id IS NOT NULL;
  -- Registrati, ma l'elenco di oggi non è più quello: vanno rifatti.
  v_da_aggiornare := v_registrata AND cardinality(v_mancano) = 0 AND NOT public.contabilita_righe_uguali(v_vecchia.id, v_righe);

  IF NOT p_anteprima THEN
    IF cardinality(v_mancano) > 0 THEN
      RAISE EXCEPTION 'Manca il conto per: % (indicalo in Fine anno, nel riquadro dei conti da usare)', array_to_string(v_mancano, ', ') USING ERRCODE = '22023';
    END IF;
    IF NOT v_registrata OR v_da_aggiornare THEN
      -- Via le due di prima (31/12 e la sua riapertura all'01/01), poi le nuove.
      IF v_registrata THEN
        PERFORM public.contabilita_inserisci_scrittura(p_company, v_vecchia.data_registrazione, 'Storno n. ' || v_vecchia.numero || '/' || v_vecchia.esercizio,
          'Ratei e risconti cambiati', NULL, NULL,
          (SELECT jsonb_agg(jsonb_build_object('conto_id', conto_id, 'dare', avere, 'avere', dare, 'descrizione', descrizione) ORDER BY riga)
             FROM public.contabilita_righe WHERE scrittura_id = v_vecchia.id), 'storno', v_vecchia.id, v_vecchia.id);
        SELECT * INTO v_vecchia_ap FROM public.contabilita_scritture s
         WHERE s.company_id = p_company AND s.origine = 'riapertura_ratei_risconti' AND s.origine_id = v_id_storno
           AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id)
         ORDER BY s.created_at DESC LIMIT 1;
        IF v_vecchia_ap.id IS NOT NULL THEN
          PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, v_vecchia_ap.data_registrazione), 'Storno n. ' || v_vecchia_ap.numero || '/' || v_vecchia_ap.esercizio,
            'Ratei e risconti cambiati', NULL, NULL,
            (SELECT jsonb_agg(jsonb_build_object('conto_id', conto_id, 'dare', avere, 'avere', dare, 'descrizione', descrizione) ORDER BY riga)
               FROM public.contabilita_righe WHERE scrittura_id = v_vecchia_ap.id), 'storno', v_vecchia_ap.id, v_vecchia_ap.id);
        END IF;
      END IF;
      IF jsonb_array_length(v_righe) > 0 THEN
        PERFORM public.contabilita_inserisci_scrittura(p_company, make_date(p_anno, 12, 31), 'Ratei e risconti',
          'Ratei e risconti al 31/12/' || p_anno, NULL, NULL, v_righe, 'ratei_risconti', v_id, NULL);
        -- All'01/01 dell'anno dopo la stessa scrittura al contrario: la competenza torna sui costi e ricavi.
        PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, make_date(p_anno + 1, 1, 1)), 'Riapertura ratei e risconti',
          'Storno dei ratei e risconti del ' || p_anno, NULL, NULL,
          (SELECT jsonb_agg(jsonb_build_object('conto_id', y->>'conto_id', 'dare', coalesce((y->>'avere')::numeric, 0), 'avere', coalesce((y->>'dare')::numeric, 0), 'descrizione', y->>'descrizione'))
             FROM jsonb_array_elements(v_righe) y),
          'riapertura_ratei_risconti', v_id_storno, NULL);
      END IF;
      v_registrata := jsonb_array_length(v_righe) > 0;
      v_da_aggiornare := false;
    END IF;
  END IF;
  RETURN jsonb_build_object('voci', v_elenco, 'totale', v_tot, 'registrata', v_registrata, 'da_aggiornare', v_da_aggiornare, 'conti_mancanti', to_jsonb(v_mancano));
END $function$;

CREATE OR REPLACE FUNCTION public.contabilita_registra_scrittura(p_company uuid, p_data date, p_causale text, p_descrizione text, p_documento_numero text, p_documento_data date, p_righe jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.contabilita_puo_scrivere(p_company) THEN RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501'; END IF;
  RETURN public.contabilita_inserisci_scrittura(p_company, p_data, p_causale, p_descrizione,
    p_documento_numero, p_documento_data, p_righe, 'manuale', NULL, NULL);
END $function$;

CREATE OR REPLACE FUNCTION public.contabilita_riapri_esercizio(p_company uuid, p_anno integer, p_motivo text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE s record; v_n int := 0;
BEGIN
  IF NOT public.contabilita_puo_scrivere(p_company) AND coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  -- Una registrazione alla volta per azienda: con il giro automatico e un'altra scheda aperta non nascono doppioni.
  PERFORM pg_advisory_xact_lock(hashtextextended('contabilita-genera:' || p_company, 0));
  IF btrim(coalesce(p_motivo, '')) = '' THEN RAISE EXCEPTION 'Serve il motivo della riapertura' USING ERRCODE = '22023'; END IF;
  IF EXISTS (SELECT 1 FROM public.contabilita_esercizi WHERE company_id = p_company AND anno = p_anno + 1 AND chiuso_il IS NOT NULL) THEN
    RAISE EXCEPTION 'L''esercizio % è chiuso: riapri prima quello', p_anno + 1 USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.contabilita_esercizi WHERE company_id = p_company AND anno = p_anno + 1 AND stampato_fino_al IS NOT NULL) THEN
    RAISE EXCEPTION 'Il giornale del % è già stampato in definitivo: la sua apertura non si può più stornare', p_anno + 1 USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.contabilita_esercizi WHERE company_id = p_company AND anno = p_anno AND stampato_fino_al >= make_date(p_anno, 12, 31)) THEN
    RAISE EXCEPTION 'Il giornale del % è stampato in definitivo fino al 31/12: la chiusura non si può più stornare', p_anno USING ERRCODE = '22023';
  END IF;
  UPDATE public.contabilita_esercizi SET chiuso_il = NULL, chiuso_da = NULL, aggiornato_il = now()
   WHERE company_id = p_company AND anno = p_anno AND chiuso_il IS NOT NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'L''esercizio % non è chiuso', p_anno USING ERRCODE = '22023'; END IF;
  PERFORM set_config('contabilita.chiusura', 'on', true);
  FOR s IN
    SELECT * FROM public.contabilita_scritture c
     WHERE c.company_id = p_company
       AND ((c.origine = 'chiusura' AND c.origine_id = md5('chiusura:' || p_company || ':' || p_anno)::uuid)
         OR (c.origine = 'apertura' AND c.origine_id = md5('apertura:' || p_company || ':' || (p_anno + 1))::uuid))
       AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = c.id)
  LOOP
    PERFORM public.contabilita_inserisci_scrittura(s.company_id, s.data_registrazione, 'Storno n. ' || s.numero || '/' || s.esercizio,
      'Riapertura dell''esercizio ' || p_anno || ': ' || btrim(p_motivo), NULL, NULL,
      (SELECT jsonb_agg(jsonb_build_object('conto_id', conto_id, 'dare', avere, 'avere', dare, 'descrizione', descrizione) ORDER BY riga)
         FROM public.contabilita_righe WHERE scrittura_id = s.id),
      'storno', s.id, s.id);
    v_n := v_n + 1;
  END LOOP;
  PERFORM set_config('contabilita.chiusura', 'off', true);
  RETURN jsonb_build_object('stornate', v_n);
END $function$;

CREATE OR REPLACE FUNCTION public.contabilita_saldo_senza_rimanenze(p_company uuid, p_conto uuid, p_anno integer)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT coalesce(sum(r.dare - r.avere), 0)
    FROM public.contabilita_righe r JOIN public.contabilita_scritture s ON s.id = r.scrittura_id
   WHERE s.company_id = p_company AND r.conto_id = p_conto
     -- Con l'apertura dell'anno i saldi di prima sono già dentro: contarli di nuovo raddoppia le
     -- rimanenze. Senza apertura (anno prima mai chiuso qui) si sommano gli anni precedenti.
     AND CASE WHEN EXISTS (SELECT 1 FROM public.contabilita_scritture a
                            WHERE a.company_id = p_company AND a.esercizio = p_anno AND a.origine = 'apertura'
                              AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = a.id))
              THEN s.esercizio = p_anno
              ELSE s.data_registrazione <= make_date(p_anno, 12, 31) END
     AND NOT (s.origine = 'rimanenze' AND s.esercizio = p_anno)
     AND NOT (s.origine = 'storno' AND EXISTS (
       SELECT 1 FROM public.contabilita_scritture o WHERE o.id = s.storno_di AND o.origine = 'rimanenze' AND o.esercizio = p_anno));
$function$;

CREATE OR REPLACE FUNCTION public.contabilita_rimanenze(p_company uuid, p_anno integer, p_anteprima boolean DEFAULT true, p_lavori numeric DEFAULT NULL::numeric, p_materiali numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  k jsonb := public.contabilita_conti_per_ruolo(p_company);
  v_id uuid := md5('rimanenze:' || p_company || ':' || p_anno)::uuid;
  v_ini_lav numeric := 0; v_ini_mat numeric := 0; v_fin_lav numeric; v_fin_mat numeric;
  v_prop_lav numeric; v_prop_mat numeric; v_righe jsonb := '[]'::jsonb; v_mancano text[] := '{}';
  v_vecchia record; v_registrata boolean; v_da_aggiornare boolean := false;
BEGIN
  IF NOT (CASE WHEN p_anteprima THEN public.contabilita_puo_leggere(p_company) ELSE public.contabilita_puo_scrivere(p_company) END)
     AND coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  -- Una registrazione alla volta per azienda: con il giro automatico e un'altra scheda aperta non nascono doppioni.
  IF NOT p_anteprima THEN PERFORM pg_advisory_xact_lock(hashtextextended('contabilita-genera:' || p_company, 0)); END IF;
  IF p_anno IS NULL OR p_anno NOT BETWEEN 2000 AND 2100 THEN RAISE EXCEPTION 'Esercizio non valido' USING ERRCODE = '22023'; END IF;
  IF coalesce(p_lavori, 0) < 0 OR coalesce(p_materiali, 0) < 0 THEN RAISE EXCEPTION 'Le rimanenze non sono negative' USING ERRCODE = '22023'; END IF;

  PERFORM private.fattura_collisioni_prepara_contabilita(p_company,p_anno,p_anteprima,false);
  -- Proposte: lavori in corso dalle commesse (maturato − fatturato), materiali dalla giacenza × costo medio.
  SELECT round(coalesce(sum(lavori_in_corso), 0), 2) INTO v_prop_lav FROM public.v_cg_lavori_in_corso WHERE company_id = p_company;
  -- L8: giacenza al 31/12 dell'esercizio, non di oggi.
  v_prop_mat := round(coalesce((public.magazzino_valore_al(p_company, make_date(p_anno, 12, 31))->>'valore')::numeric, 0), 2);

  IF NOT p_anteprima THEN
    IF p_lavori IS NOT NULL THEN
      INSERT INTO public.cg_rimanenze_lavori (company_id, esercizio, importo, fonte, created_by)
      VALUES (p_company, p_anno, round(p_lavori, 2), CASE WHEN round(p_lavori, 2) = v_prop_lav THEN 'calcolata' ELSE 'manuale' END, auth.uid())
      ON CONFLICT (company_id, esercizio) DO UPDATE SET importo = EXCLUDED.importo, fonte = EXCLUDED.fonte, updated_at = now();
    END IF;
    IF p_materiali IS NOT NULL THEN
      INSERT INTO public.cg_rimanenze_magazzino (company_id, esercizio, importo, fonte, created_by)
      VALUES (p_company, p_anno, round(p_materiali, 2), CASE WHEN round(p_materiali, 2) = v_prop_mat THEN 'calcolata' ELSE 'manuale' END, auth.uid())
      ON CONFLICT (company_id, esercizio) DO UPDATE SET importo = EXCLUDED.importo, fonte = EXCLUDED.fonte, updated_at = now();
    END IF;
  END IF;
  SELECT importo INTO v_fin_lav FROM public.cg_rimanenze_lavori WHERE company_id = p_company AND esercizio = p_anno;
  SELECT importo INTO v_fin_mat FROM public.cg_rimanenze_magazzino WHERE company_id = p_company AND esercizio = p_anno;

  IF k ? '04.02' THEN v_ini_lav := public.contabilita_saldo_senza_rimanenze(p_company, (k->>'04.02')::uuid, p_anno); END IF;
  IF k ? '04.01' THEN v_ini_mat := public.contabilita_saldo_senza_rimanenze(p_company, (k->>'04.01')::uuid, p_anno); END IF;

  -- Conti che servono: solo per quello che c'è (un'azienda senza magazzino non sceglie i conti dei materiali).
  IF v_ini_lav <> 0 OR coalesce(v_fin_lav, 0) <> 0 OR v_prop_lav <> 0 THEN
    IF NOT k ? '04.02' THEN v_mancano := array_append(v_mancano, '04.02'); END IF;
    IF NOT k ? '20.03' THEN v_mancano := array_append(v_mancano, '20.03'); END IF;
  END IF;
  IF v_ini_mat <> 0 OR coalesce(v_fin_mat, 0) <> 0 OR v_prop_mat <> 0 THEN
    IF NOT k ? '04.01' THEN v_mancano := array_append(v_mancano, '04.01'); END IF;
    IF NOT k ? '30.30' THEN v_mancano := array_append(v_mancano, '30.30'); END IF;
  END IF;

  -- Chiude le iniziali, apre le finali, sulla variazione. Senza i conti non si scrive niente.
  IF cardinality(v_mancano) = 0 THEN
    IF v_ini_lav <> 0 THEN
      v_righe := v_righe || public.contabilita_riga(k->>'20.03', 'dare', v_ini_lav, 'Rimanenze iniziali lavori in corso')
                         || public.contabilita_riga(k->>'04.02', 'avere', v_ini_lav, 'Rimanenze iniziali lavori in corso');
    END IF;
    IF coalesce(v_fin_lav, 0) <> 0 THEN
      v_righe := v_righe || public.contabilita_riga(k->>'04.02', 'dare', v_fin_lav, 'Rimanenze finali lavori in corso')
                         || public.contabilita_riga(k->>'20.03', 'avere', v_fin_lav, 'Rimanenze finali lavori in corso');
    END IF;
    IF v_ini_mat <> 0 THEN
      v_righe := v_righe || public.contabilita_riga(k->>'30.30', 'dare', v_ini_mat, 'Rimanenze iniziali materiali')
                         || public.contabilita_riga(k->>'04.01', 'avere', v_ini_mat, 'Rimanenze iniziali materiali');
    END IF;
    IF coalesce(v_fin_mat, 0) <> 0 THEN
      v_righe := v_righe || public.contabilita_riga(k->>'04.01', 'dare', v_fin_mat, 'Rimanenze finali materiali')
                         || public.contabilita_riga(k->>'30.30', 'avere', v_fin_mat, 'Rimanenze finali materiali');
    END IF;
  END IF;

  SELECT * INTO v_vecchia FROM public.contabilita_scritture s
   WHERE s.company_id = p_company AND s.origine = 'rimanenze' AND s.origine_id = v_id
     AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id)
   ORDER BY s.created_at DESC LIMIT 1;
  v_registrata := v_vecchia.id IS NOT NULL;
  -- Registrata, ma i valori di oggi (CdG, anno prima) non sono più quelli: va rifatta.
  v_da_aggiornare := v_registrata AND NOT public.contabilita_righe_uguali(v_vecchia.id, v_righe);

  IF NOT p_anteprima THEN
    IF cardinality(v_mancano) > 0 THEN
      RAISE EXCEPTION 'Manca il conto per: % (indicalo in Fine anno, nel riquadro dei conti da usare)', array_to_string(v_mancano, ', ') USING ERRCODE = '22023';
    END IF;
    IF NOT v_registrata OR v_da_aggiornare THEN
      IF v_registrata THEN
        PERFORM public.contabilita_inserisci_scrittura(p_company, make_date(p_anno, 12, 31), 'Storno n. ' || v_vecchia.numero || '/' || v_vecchia.esercizio,
          'Rimanenze cambiate', NULL, NULL,
          (SELECT jsonb_agg(jsonb_build_object('conto_id', conto_id, 'dare', avere, 'avere', dare, 'descrizione', descrizione) ORDER BY riga)
             FROM public.contabilita_righe WHERE scrittura_id = v_vecchia.id),
          'storno', v_vecchia.id, v_vecchia.id);
      END IF;
      IF jsonb_array_length(v_righe) > 0 THEN
        PERFORM public.contabilita_inserisci_scrittura(p_company, make_date(p_anno, 12, 31), 'Rimanenze',
          'Rimanenze iniziali e finali ' || p_anno, NULL, NULL, v_righe, 'rimanenze', v_id, NULL);
      END IF;
      v_registrata := jsonb_array_length(v_righe) > 0;
      v_da_aggiornare := false;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'lavori', jsonb_build_object('iniziali', v_ini_lav, 'finali', v_fin_lav, 'proposta', v_prop_lav),
    'materiali', jsonb_build_object('iniziali', v_ini_mat, 'finali', v_fin_mat, 'proposta', v_prop_mat),
    'registrata', v_registrata,
    'da_aggiornare', v_da_aggiornare,
    'conti_mancanti', to_jsonb(v_mancano));
END $function$;

CREATE OR REPLACE FUNCTION public.contabilita_riprendi_documento(p_company uuid, p_origine text, p_origine_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF public.utente_bloccato() OR NOT public.contabilita_puo_scrivere(p_company) THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.contabilita_escluse
   WHERE company_id = p_company AND origine = p_origine AND origine_id = p_origine_id;
  RETURN FOUND;
END $function$;

CREATE OR REPLACE FUNCTION public.contabilita_stampa_definitiva(p_company uuid, p_anno integer, p_al date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE e public.contabilita_esercizi; v_dal date; v_n int;
BEGIN
  IF NOT public.contabilita_puo_scrivere(p_company) AND coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  IF p_al IS NULL OR extract(year FROM p_al) <> p_anno OR p_al > current_date THEN
    RAISE EXCEPTION 'Data non valida: dev''essere nell''esercizio e non nel futuro' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO e FROM public.contabilita_esercizi WHERE company_id = p_company AND anno = p_anno FOR UPDATE;
  -- Ammortamenti, rimanenze, ratei, TFR e chiusura stanno al 31/12: stampato quel giorno, l'anno non
  -- si chiuderebbe più.
  IF p_al = make_date(p_anno, 12, 31) AND e.chiuso_il IS NULL THEN
    RAISE EXCEPTION 'Il 31/12 si stampa dopo la chiusura dell''esercizio: le scritture di fine anno vanno a quella data. Stampa fino al 30/12, o chiudi prima' USING ERRCODE = '22023';
  END IF;
  IF e.stampato_fino_al IS NOT NULL AND p_al <= e.stampato_fino_al THEN
    RAISE EXCEPTION 'Il giornale è già stampato in definitivo fino al %', to_char(e.stampato_fino_al, 'DD/MM/YYYY') USING ERRCODE = '22023';
  END IF;
  v_dal := coalesce(e.stampato_fino_al + 1, make_date(p_anno, 1, 1));
  SELECT count(*) INTO v_n FROM public.contabilita_scritture
   WHERE company_id = p_company AND esercizio = p_anno AND data_registrazione BETWEEN v_dal AND p_al;
  INSERT INTO public.contabilita_esercizi (company_id, anno, stampato_fino_al, stampe, aggiornato_il)
  VALUES (p_company, p_anno, p_al, jsonb_build_array(jsonb_build_object('dal', v_dal, 'al', p_al, 'scritture', v_n, 'il', now(), 'da', auth.uid())), now())
  ON CONFLICT (company_id, anno) DO UPDATE SET stampato_fino_al = p_al, aggiornato_il = now(),
    stampe = public.contabilita_esercizi.stampe || jsonb_build_array(jsonb_build_object('dal', v_dal, 'al', p_al, 'scritture', v_n, 'il', now(), 'da', auth.uid()));
  RETURN jsonb_build_object('dal', v_dal, 'al', p_al, 'scritture', v_n);
END $function$;

CREATE OR REPLACE FUNCTION public.contabilita_storna_scrittura(p_scrittura uuid, p_data date, p_motivo text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE s public.contabilita_scritture; v_righe jsonb;
BEGIN
  SELECT * INTO s FROM public.contabilita_scritture WHERE id = p_scrittura;
  IF NOT FOUND OR NOT public.contabilita_puo_scrivere(s.company_id) THEN RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501'; END IF;
  -- Una registrazione alla volta per azienda: due storni insieme della stessa scrittura non passano.
  PERFORM pg_advisory_xact_lock(hashtextextended('contabilita-genera:' || s.company_id, 0));
  IF s.storno_di IS NOT NULL THEN RAISE EXCEPTION 'Uno storno non si storna: registra di nuovo la scrittura giusta' USING ERRCODE = '22023'; END IF;
  IF EXISTS (SELECT 1 FROM public.contabilita_scritture WHERE storno_di = p_scrittura) THEN
    RAISE EXCEPTION 'Scrittura già stornata' USING ERRCODE = '22023';
  END IF;
  -- apertura_chiusura_protette
  IF s.origine IN ('apertura', 'chiusura') AND EXISTS (
    SELECT 1 FROM public.contabilita_esercizi e WHERE e.company_id = s.company_id AND e.chiuso_il IS NOT NULL
       AND e.anno = s.esercizio - CASE WHEN s.origine = 'apertura' THEN 1 ELSE 0 END) THEN
    RAISE EXCEPTION 'Questa scrittura nasce dalla chiusura: per correggerla riapri l''esercizio' USING ERRCODE = '22023';
  END IF;
  IF btrim(coalesce(p_motivo, '')) = '' THEN RAISE EXCEPTION 'Serve il motivo dello storno' USING ERRCODE = '22023'; END IF;
  SELECT jsonb_agg(jsonb_build_object('conto_id', conto_id, 'dare', avere, 'avere', dare, 'descrizione', descrizione) ORDER BY riga)
    INTO v_righe FROM public.contabilita_righe WHERE scrittura_id = p_scrittura;
  RETURN public.contabilita_inserisci_scrittura(s.company_id, coalesce(p_data, current_date),
    'Storno n. ' || s.numero || '/' || s.esercizio, btrim(p_motivo), s.documento_numero, s.documento_data,
    v_righe, 'storno', s.id, s.id);
END $function$;

-- In produzione il corpo sta dietro un involucro: il numero cambia da un database all'altro.
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_9(p_company uuid, p_anno integer, p_anteprima boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  k jsonb; v_utile_conto uuid; v_mastro uuid; v_righe jsonb := '[]'::jsonb; v_aper jsonb := '[]'::jsonb;
  v_utile numeric := 0; x record; v_iva numeric := 0; v_fine jsonb; v_a_nuovo uuid; v_id_chiu uuid; v_id_aper uuid; v_aper_esiste boolean; v_n_ce int := 0; v_n_sp int := 0; v_prima_aperto int;
BEGIN
  IF NOT (CASE WHEN p_anteprima THEN public.contabilita_puo_leggere(p_company) ELSE public.contabilita_puo_scrivere(p_company) END)
     AND coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('contabilita-genera:' || p_company, 0));
  IF EXISTS (SELECT 1 FROM public.contabilita_esercizi WHERE company_id = p_company AND anno = p_anno AND chiuso_il IS NOT NULL) THEN
    RAISE EXCEPTION 'L''esercizio % è già chiuso', p_anno USING ERRCODE = '23505';
  END IF;
  -- Gli esercizi si chiudono in ordine: un anno prima ancora aperto porterebbe la sua apertura dentro
  -- questo, già chiuso, e l'apertura dell'anno dopo partirebbe da saldi incompleti.
  SELECT min(s.esercizio) INTO v_prima_aperto FROM public.contabilita_scritture s
   WHERE s.company_id = p_company AND s.esercizio < p_anno
     AND NOT EXISTS (SELECT 1 FROM public.contabilita_esercizi e WHERE e.company_id = p_company AND e.anno = s.esercizio AND e.chiuso_il IS NOT NULL);
  IF v_prima_aperto IS NOT NULL AND NOT p_anteprima THEN
    RAISE EXCEPTION 'Chiudi prima l''esercizio %: gli esercizi si chiudono in ordine', v_prima_aperto USING ERRCODE = '22023';
  END IF;
  IF NOT p_anteprima AND EXISTS (SELECT 1 FROM public.contabilita_esercizi WHERE company_id = p_company AND anno = p_anno + 1 AND chiuso_il IS NOT NULL) THEN
    RAISE EXCEPTION 'L''esercizio % è già chiuso: riaprilo prima di chiudere il %', p_anno + 1, p_anno USING ERRCODE = '22023';
  END IF;
  k := public.contabilita_conti_per_ruolo(p_company);
  v_id_chiu := md5('chiusura:' || p_company || ':' || p_anno)::uuid;
  v_id_aper := md5('apertura:' || p_company || ':' || (p_anno + 1))::uuid;
  v_aper_esiste := EXISTS (SELECT 1 FROM public.contabilita_scritture s
                            WHERE s.company_id = p_company AND s.esercizio = p_anno + 1 AND s.origine = 'apertura'
                              AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id));

  -- Epilogo: i conti economici col saldo dell'anno, girati al contrario.
  FOR x IN
    SELECT c.id, c.codice, c.descrizione, sum(r.dare - r.avere) AS saldo
      FROM public.contabilita_righe r
      JOIN public.contabilita_scritture s ON s.id = r.scrittura_id
      JOIN public.contabilita_conti c ON c.id = r.conto_id
     WHERE s.company_id = p_company AND s.esercizio = p_anno AND c.natura IN ('costo', 'ricavo')
     GROUP BY c.id, c.codice, c.descrizione HAVING sum(r.dare - r.avere) <> 0 ORDER BY c.codice
  LOOP
    v_righe := v_righe || public.contabilita_riga(x.id::text, 'avere', x.saldo, 'chiusura del conto');
    v_utile := v_utile - x.saldo;   -- ricavi (saldo avere) fanno utile
    v_n_ce := v_n_ce + 1;
  END LOOP;

  -- Lo stato patrimoniale a fine anno, dopo l'epilogo (l'utile va sul suo conto).
  SELECT count(*) INTO v_n_sp FROM (
    SELECT c.id FROM public.contabilita_righe r
      JOIN public.contabilita_scritture s ON s.id = r.scrittura_id
      JOIN public.contabilita_conti c ON c.id = r.conto_id
     WHERE s.company_id = p_company AND s.esercizio = p_anno AND c.natura IN ('attivo', 'passivo')
     GROUP BY c.id HAVING sum(r.dare - r.avere) <> 0) z;

  -- L'IVA dell'ultimo periodo va liquidata prima: ad anno chiuso la liquidazione al 31/12 non entra più.
  SELECT coalesce(sum(abs(t.saldo)), 0) INTO v_iva FROM (
    SELECT sum(r.dare - r.avere) AS saldo FROM public.contabilita_righe r
      JOIN public.contabilita_scritture s ON s.id = r.scrittura_id
     WHERE s.company_id = p_company AND s.esercizio = p_anno
       AND r.conto_id IN ((k->>'13.10')::uuid, (k->>'05.10')::uuid)
     GROUP BY r.conto_id) t;
  v_fine := public.contabilita_fine_anno(p_company, p_anno, true);
  IF p_anteprima THEN
    RETURN jsonb_build_object('utile', v_utile, 'conti_economici', v_n_ce, 'conti_patrimoniali', v_n_sp,
      'apertura_gia_presente', v_aper_esiste,
      -- Utile senza le imposte di competenza stanziate (contabilita_imposte): da fare prima di chiudere.
      'imposte_da_stanziare', v_utile > 0 AND NOT public.contabilita_documento_registrato(p_company, 'imposte', md5('imposte:' || p_company || ':' || p_anno)::uuid),
      'conto_utile', k ? '10.05',
      -- Senza il conto dell'utile e con un piano proprio la chiusura lo chiede: l'anteprima lo dice prima.
      'conto_utile_da_scegliere', NOT k ? '10.05' AND NOT EXISTS (SELECT 1 FROM public.contabilita_conti u JOIN public.contabilita_conti m ON m.id = u.mastro_id
        WHERE u.company_id = p_company AND u.codice = '10.01' AND m.codice = '10'), 'conto_utili_a_nuovo', k ? '10.04', 'iva_non_liquidata', v_iva,
      'esercizio_precedente_aperto', v_prima_aperto,
      'ammortamenti_da_registrare', ((v_fine->>'totale_ammortamenti')::numeric > 0 AND NOT (v_fine->>'ammortamenti_registrati')::boolean)
        OR coalesce((v_fine->>'ammortamenti_da_aggiornare')::boolean, false),
      'tfr_da_registrare', (v_fine->>'tfr')::numeric > 0 AND NOT (v_fine->>'tfr_registrato')::boolean);
  END IF;
  IF v_iva <> 0 THEN
    RAISE EXCEPTION 'IVA del % ancora da liquidare (%): registra prima la liquidazione dell''ultimo periodo', p_anno, v_iva USING ERRCODE = '22023';
  END IF;

  -- Il conto dell'utile: quello del piano, oppure si crea sotto il patrimonio netto.
  v_utile_conto := (k->>'10.05')::uuid;
  IF v_utile_conto IS NULL THEN
    SELECT id INTO v_mastro FROM public.contabilita_conti WHERE company_id = p_company AND codice = '10' AND NOT movimentabile;
    -- Un piano proprio (non quello standard, che ha «10.01 Capitale sociale» sotto il mastro «10»): il
    -- conto lo sceglie l'azienda, invece di nascere un «10.05» in un mastro che lì vuol dire altro.
    IF v_mastro IS NULL OR NOT EXISTS (SELECT 1 FROM public.contabilita_conti WHERE company_id = p_company AND codice = '10.01' AND mastro_id = v_mastro) THEN
      RAISE EXCEPTION 'Indica il conto dell''utile (perdita) d''esercizio in Fine anno, nel riquadro dei conti da usare' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.contabilita_conti (company_id, codice, descrizione, natura, sezione_cee, voce_cee, movimentabile, mastro_id, codice_standard)
    VALUES (p_company, '10.05', 'Utile (perdita) dell''esercizio', 'passivo', 'SPP', 'A.IX', true, v_mastro, '10.05')
    ON CONFLICT (company_id, codice) DO UPDATE SET codice_standard = '10.05'
    RETURNING id INTO v_utile_conto;
  END IF;

  PERFORM set_config('contabilita.chiusura', 'on', true);
  IF v_n_ce > 0 THEN
    v_righe := v_righe || public.contabilita_riga(v_utile_conto::text, 'avere', v_utile,
      CASE WHEN v_utile >= 0 THEN 'utile dell''esercizio' ELSE 'perdita dell''esercizio' END);
    PERFORM public.contabilita_inserisci_scrittura(p_company, make_date(p_anno, 12, 31), 'Chiusura conti economici',
      'Epilogo del conto economico ' || p_anno, NULL, NULL, v_righe, 'chiusura', v_id_chiu, NULL);
  END IF;

  IF NOT v_aper_esiste THEN
    -- L'utile (o la perdita) dell'anno chiuso si riapre fra gli utili portati a nuovo, se il piano ha il
    -- conto: altrimenti nel bilancio dell'anno dopo la voce A.IX sommerebbe il vecchio e il nuovo.
    v_a_nuovo := coalesce((k->>'10.04')::uuid, v_utile_conto);
    SELECT jsonb_agg(jsonb_build_object('conto_id', CASE WHEN id = v_utile_conto THEN v_a_nuovo ELSE id END,
                                        CASE WHEN saldo > 0 THEN 'dare' ELSE 'avere' END, abs(saldo),
                                        'descrizione', CASE WHEN id = v_utile_conto AND v_a_nuovo <> v_utile_conto THEN 'risultato ' || p_anno || ' portato a nuovo' END)
                     ORDER BY codice)
      INTO v_aper
      FROM (SELECT c.id, c.codice, sum(r.dare - r.avere) AS saldo
              FROM public.contabilita_righe r
              JOIN public.contabilita_scritture s ON s.id = r.scrittura_id
              JOIN public.contabilita_conti c ON c.id = r.conto_id
             WHERE s.company_id = p_company AND s.esercizio = p_anno AND c.natura IN ('attivo', 'passivo')
             GROUP BY c.id, c.codice HAVING sum(r.dare - r.avere) <> 0) z;
    IF jsonb_array_length(coalesce(v_aper, '[]'::jsonb)) >= 2 THEN
      PERFORM public.contabilita_inserisci_scrittura(p_company, make_date(p_anno + 1, 1, 1), 'Apertura conti',
        'Saldi al 31/12/' || p_anno, NULL, make_date(p_anno, 12, 31), v_aper, 'apertura', v_id_aper, NULL);
    END IF;
  END IF;
  PERFORM set_config('contabilita.chiusura', 'off', true);

  INSERT INTO public.contabilita_esercizi (company_id, anno, chiuso_il, chiuso_da, aggiornato_il)
  VALUES (p_company, p_anno, now(), auth.uid(), now())
  ON CONFLICT (company_id, anno) DO UPDATE SET chiuso_il = now(), chiuso_da = auth.uid(), aggiornato_il = now();

  RETURN jsonb_build_object('utile', v_utile, 'conti_economici', v_n_ce, 'conti_patrimoniali', v_n_sp,
    'apertura_registrata', NOT v_aper_esiste, 'apertura_gia_presente', v_aper_esiste);
END $function$
;

CREATE FUNCTION public.contabilita_chiudi_esercizio(p_company uuid, p_anno integer, p_anteprima boolean DEFAULT true) RETURNS jsonb LANGUAGE sql AS $$ SELECT private.commercial_raw_rpc_9(p_company, p_anno, p_anteprima) $$;

create constraint trigger quadratura after insert or update or delete on public.contabilita_righe deferrable initially deferred for each row execute function public.contabilita_controlla_quadratura();
create trigger periodo_chiuso before insert on public.contabilita_scritture for each row execute function public.contabilita_periodo_chiuso();
create trigger immutabile before delete or update on public.contabilita_scritture for each row when (public.azienda_ancora_esiste(old.company_id)) execute function public.contabilita_immutabile();
create trigger righe_immutabili before delete or update on public.contabilita_righe for each row when (public.azienda_ancora_esiste(old.company_id)) execute function public.contabilita_immutabile();

-- La vista dei soggetti prima della correzione.
create or replace view public.contabilita_identita_partite with (security_invoker=true) as
select s.company_id,s.esercizio,s.id,
  case when k.identita is not null then md5(s.company_id::text || ':' || k.identita) end as soggetto_id
from public.contabilita_scritture s
left join public.contabilita_scritture o on o.company_id=s.company_id and o.id=s.storno_di
cross join lateral (select coalesce(o.origine,s.origine) tipo,coalesce(o.origine_id,s.origine_id) rif) x
left join public.prima_nota_entries pn on pn.company_id=s.company_id and pn.id=x.rif and x.tipo in ('prima_nota','incasso_documento')
left join public.invoice_payments ip on ip.company_id=s.company_id and ip.id=x.rif and x.tipo='incasso'
left join public.invoices i on i.company_id=s.company_id and i.id=case
  when x.tipo in ('fattura_emessa','incasso_fattura') then x.rif else coalesce(ip.invoice_id,pn.invoice_id) end
left join public.documenti_fiscali d on d.company_id=s.company_id and d.id=case
  when x.tipo='fattura_emessa' then x.rif else pn.documento_fiscale_id end
left join public.fatture_ricevute f on f.company_id=s.company_id and f.id=x.rif and x.tipo in ('fattura_ricevuta','pagamento')
cross join lateral (
  select coalesce('fornitore:'||coalesce(f.fornitore_id,pn.supplier_id)::text,
    'passiva:'||upper(coalesce(nullif(trim(f.cedente_piva),''),nullif(trim(f.cedente_cf),''))),
    'attiva:'||upper(coalesce(nullif(trim(i.client_vat_number),''),nullif(trim(d.cliente_snapshot->>'partita_iva'),''),
      nullif(trim(i.client_fiscal_code),''),nullif(trim(d.cliente_snapshot->>'codice_fiscale'),''))),
    'cliente:'||i.client_id::text) as identita
) k;
