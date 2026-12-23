-- Le funzioni che la generazione chiama, col corpo della produzione del 22/12/2026. Permessi e collisioni

-- fra fatture sono finti: qui si provano i conti.

create function public.contabilita_puo_scrivere(p_company uuid) returns boolean language sql stable as $$ select coalesce(current_setting('test.scrive',true),'si')='si' $$;

create function public.utente_bloccato() returns boolean language sql stable as $$ select false $$;

create function private.fattura_collisioni_prepara_contabilita(p_company uuid, p_anno integer, p_anteprima boolean, p_genera boolean) returns void language sql as $$ select $$;

CREATE OR REPLACE FUNCTION public.contabilita_conto_da_categoria(p_categoria text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT CASE
    WHEN c ~ 'subappalt' THEN '30.02'
    WHEN c ~ '(cassa edile|edilcass|cnce)' THEN '30.11'
    WHEN c ~ '(pompagg|autopompa|betonpompa|nolegg|noli|leasing|locazione attrezz)' THEN '30.06'
    WHEN c ~ '(consumo)' THEN '30.08'
    WHEN c ~ '(attrezz|utensil)' THEN '30.09'
    WHEN c ~ '(trasport|spedizion)' THEN '30.13'
    WHEN c ~ '(carbur|gasol|benzin|veicol|automezz)' THEN '30.05'
    WHEN c ~ '(utenz|energia|\mgas\M|\macqua\M)' THEN '30.04'
    WHEN c ~ '(affitt|locazion)' THEN '30.07'
    WHEN c ~ '(stipend|personale|dipendent|salari|retribuz|\mtfr\M)' THEN '30.10'
    WHEN c ~ '(inps|inail|contribut|previdenz)' THEN '30.11'
    WHEN c ~ '(tass|impost|tribut)' THEN '30.40'
    WHEN c ~ '(banc|interess|commission)' THEN '40.02'
    WHEN c ~ '(consulen|commercialist|professional|software|marketing|telefon|cancelleria|servizi|assicuraz|manutenz|viagg|trasfert|pubblicit)' THEN '30.03'
    ELSE '30.01'
  END
  FROM (SELECT lower(coalesce(p_categoria, '')) AS c) x;
$function$;

CREATE OR REPLACE FUNCTION private.contabilita_categoria_verificata(p_categoria text, p_storico boolean)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 SELECT CASE
  WHEN p_storico IS NOT FALSE THEN public.contabilita_conto_da_categoria(p_categoria)
  WHEN lower(btrim(coalesce(p_categoria,''))) IN ('manutenzione','manutenzioni','professionista','professionisti') THEN '30.03'
  WHEN lower(btrim(coalesce(p_categoria,''))) IN ('pedaggi','telepass') THEN '30.13'
  ELSE public.contabilita_conto_da_categoria(p_categoria)
 END;
$function$;

CREATE OR REPLACE FUNCTION private.contabilita_pagamento_in_prima_nota(p_scrittura uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  -- Solo a importo identico: un acconto o una cifra diversa si guardano a mano.
  SELECT abs(sum(CASE WHEN pn.direction = 'uscita' THEN abs(pn.amount) ELSE -abs(pn.amount) END)
             - (SELECT sum(r.avere) FROM public.contabilita_righe r JOIN public.contabilita_conti c ON c.id = r.conto_id
                 WHERE r.scrittura_id = $1 AND c.natura = 'attivo')) < 0.01
    FROM public.contabilita_scritture s
    JOIN public.fatture_ricevute f ON f.id = s.origine_id AND f.company_id = s.company_id
    JOIN public.prima_nota_entries pn ON pn.company_id = f.company_id AND pn.cost_id = f.company_cost_id
     AND pn.invoice_id IS NULL AND pn.documento_fiscale_id IS NULL
    JOIN public.contabilita_scritture z ON z.company_id = f.company_id AND z.origine = 'prima_nota' AND z.origine_id = pn.id
     AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = z.id)
   WHERE s.id = $1 AND s.origine = 'pagamento'
$function$;

CREATE OR REPLACE FUNCTION private.paghe_credito_su_0512(p_company uuid, p_anno integer, p_mese integer, p_movimento uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select exists(
   select from public.contabilita_scritture s
   join public.contabilita_righe r on r.scrittura_id=s.id and r.company_id=s.company_id and r.dare>0
   join public.contabilita_conti c on c.id=r.conto_id and c.company_id=s.company_id
   where s.company_id=p_company and s.origine='cedolini'
    and s.origine_id=md5('cedolini:'||p_company||':'||p_anno||':'||p_mese)::uuid
    and coalesce(c.codice_standard,c.codice)='05.12'
    and not exists(select from public.contabilita_scritture t where t.storno_di=s.id))
  and not exists(
   select from public.contabilita_scritture b
   join public.contabilita_scritture x on x.company_id=b.company_id and x.origine='rettifica_f24' and x.origine_id=md5('rettifica-f24:'||b.id)::uuid
   where b.company_id=p_company and b.origine='prima_nota' and b.origine_id=p_movimento
    and not exists(select from public.contabilita_scritture t where t.storno_di=b.id)
    and not exists(select from public.contabilita_scritture t where t.storno_di=x.id))
$function$;

CREATE OR REPLACE FUNCTION private.paghe_fonte_automatica(c uuid, d date)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select coalesce((select fonte='cedolini' from private.paghe_fonti where azienda=c and dal<=d order by dal desc,versione desc limit 1),false)
 and not exists(select from private.paghe_revisioni where azienda=c and periodo=date_trunc('month',d)::date and scrittura is not null)
$function$;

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

CREATE OR REPLACE FUNCTION private.paghe_righe_cassa_edile(p_company uuid, k jsonb, p_scadenza uuid, p_importo numeric, p_descrizione text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v public.cassa_edile_versamenti; debito uuid; quota numeric := 0; costo text;
begin
 if p_scadenza is null or p_importo is null then return null; end if;
 select * into v from public.cassa_edile_versamenti where company_id=p_company and scadenza_id=p_scadenza;
 if v.id is null then return null; end if;
 -- Il conto del debito è quello scelto nella prima nota del mese, se quella scrittura l'ha usato.
 select r.conto_id into debito
  from public.contabilita_scritture s
  join private.paghe_revisioni p on p.azienda=s.company_id and p.scrittura=s.id
  join public.contabilita_righe r on r.scrittura_id=s.id and r.company_id=s.company_id and r.avere>0
   and r.conto_id::text=p.dati#>>'{mappa,debitoEdile}'
  where s.company_id=p_company and s.origine='cedolini'
   and s.origine_id=md5('cedolini:'||p_company||':'||v.anno||':'||v.mese)::uuid
   and not exists(select from public.contabilita_scritture t where t.storno_di=s.id)
  order by p.versione desc limit 1;
 if debito is not null then return public.contabilita_riga(debito::text,'dare',p_importo,p_descrizione); end if;
 costo := case when k ? '30.14' then k->>'30.14' when k ? '30.11' then k->>'30.11' end;
 if costo is null then return null; end if;
 -- Dai cedolini la trattenuta agli operai sta su 13.31: il versamento la chiude, il resto è dell'azienda.
 if k ? '13.31' and p_importo=v.importo and private.paghe_fonte_automatica(p_company,make_date(v.anno,v.mese,1))
  and exists(select from public.contabilita_scritture s where s.company_id=p_company and s.origine='cedolini'
   and s.origine_id=md5('cedolini:'||p_company||':'||v.anno||':'||v.mese)::uuid
   and not exists(select from public.contabilita_scritture t where t.storno_di=s.id))
 then quota := least(greatest(coalesce(v.quota_lavoratori,0),0),p_importo); end if;
 return public.contabilita_riga(k->>'13.31','dare',quota,'trattenuta agli operai')
     || public.contabilita_riga(costo,'dare',p_importo-quota,p_descrizione);
end $function$;

CREATE OR REPLACE FUNCTION public.contabilita_ruolo_disponibile(k jsonb, p_ruolo text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT CASE
    WHEN k ? p_ruolo THEN p_ruolo
    WHEN p_ruolo = '30.13' AND k ? '30.05' THEN '30.05'
    ELSE '30.01'
  END;
$function$;

CREATE OR REPLACE FUNCTION public.contabilita_conto_della_riga(k jsonb, p_valore text, p_ruolo_fattura text)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE v_azienda uuid; v_id uuid;
BEGIN
  IF p_valore ~* '^conto:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    SELECT company_id INTO v_azienda FROM public.contabilita_conti WHERE id = (k->>p_ruolo_fattura)::uuid;
    SELECT id INTO v_id FROM public.contabilita_conti
     WHERE id = substring(p_valore FROM 7)::uuid AND company_id = v_azienda AND movimentabile AND attivo;
    RETURN coalesce(v_id::text, k->>p_ruolo_fattura);
  END IF;
  RETURN k->>public.contabilita_ruolo_disponibile(k, public.contabilita_conto_da_categoria(p_valore));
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

CREATE OR REPLACE FUNCTION public.contabilita_liquidita_incasso(p_company uuid, p_pagamento uuid, p_banca text, p_cassa text)
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_conti uuid[];
BEGIN
  SELECT array_agg(DISTINCT coalesce(n.conto_liquidita_id,
      CASE WHEN lower(coalesce(n.account_label,'')) LIKE 'cassa%' AND nullif(p_cassa,'') IS NOT NULL THEN p_cassa::uuid ELSE nullif(p_banca,'')::uuid END))
    INTO v_conti FROM public.invoice_payments p JOIN public.prima_nota_entries n ON n.company_id=p.company_id
      AND (n.invoice_payment_id=p.id OR p.reference='prima_nota:'||n.id::text)
    WHERE p.company_id=p_company AND p.id=p_pagamento;
  IF cardinality(v_conti)=1 THEN RETURN v_conti[1]; END IF;
  RETURN nullif(p_banca,'')::uuid;
END $function$;

CREATE OR REPLACE FUNCTION public.contabilita_prima_nota_gemelle(p_company uuid)
 RETURNS TABLE(id uuid)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  WITH pagamenti AS (
    SELECT f.id AS doc, coalesce(f.pagata_il, cc.paid_date) AS d,
           coalesce(f.netto_a_pagare, f.totale_documento) AS imp1,
           f.totale_documento - coalesce(f.ritenuta_importo, 0) - coalesce(f.trattenuta_garanzia, 0) AS imp2
      FROM public.fatture_ricevute f
      LEFT JOIN public.company_costs cc ON cc.id = f.company_cost_id AND cc.company_id = f.company_id AND cc.is_paid
     WHERE f.company_id = p_company AND coalesce(f.pagata_il, cc.paid_date) IS NOT NULL AND f.stato <> 'rifiutata'
       AND f.tipo_documento NOT IN ('TD04', 'TD08', 'TD16', 'passive_credit_note')
       AND f.imponibile_totale IS NOT NULL AND f.iva_totale IS NOT NULL AND coalesce(f.totale_documento, 0) > 0
       AND NOT EXISTS (SELECT 1 FROM public.prima_nota_entries p2 WHERE p2.company_id = p_company AND p2.cost_id = f.company_cost_id
                        AND f.company_cost_id IS NOT NULL AND p2.invoice_id IS NULL AND p2.documento_fiscale_id IS NULL)
  ), incassi AS (
    SELECT i.id AS doc, greatest(least(coalesce(i.payment_date, i.due_date, i.issue_date), current_date), i.issue_date) AS d, i.paid_amount AS imp
      FROM public.invoices i
     WHERE i.company_id = p_company AND i.deleted_at IS NULL AND coalesce(i.paid_amount, 0) > 0
       AND NOT EXISTS (SELECT 1 FROM public.invoice_payments p WHERE p.invoice_id = i.id)
       AND NOT EXISTS (SELECT 1 FROM public.documenti_fiscali df WHERE df.id = i.id)
    UNION ALL
    SELECT p.id, p.payment_date, p.amount FROM public.invoice_payments p
     WHERE p.company_id = p_company AND p.amount <> 0 AND NOT EXISTS (SELECT 1 FROM public.documenti_fiscali df WHERE df.id = p.invoice_id)
  ), candidati AS (
    SELECT pn.id AS mov, x.doc, abs(x.d - pn.entry_date) AS dist
      FROM public.prima_nota_entries pn
      JOIN pagamenti x ON abs(x.d - pn.entry_date) <= 7 AND (abs(x.imp1 - pn.amount) < 0.01 OR abs(x.imp2 - pn.amount) < 0.01)
     WHERE pn.company_id = p_company AND pn.direction = 'uscita' AND pn.cost_id IS NULL
       AND pn.documento_fiscale_id IS NULL AND pn.invoice_id IS NULL
    UNION ALL
    SELECT pn.id, x.doc, abs(x.d - pn.entry_date)
      FROM public.prima_nota_entries pn
      JOIN incassi x ON abs(x.d - pn.entry_date) <= 7 AND abs(x.imp - pn.amount) < 0.01
     WHERE pn.company_id = p_company AND pn.direction = 'entrata'
       AND pn.documento_fiscale_id IS NULL AND pn.invoice_id IS NULL
  ), graduati AS (
    SELECT mov, doc, row_number() OVER (PARTITION BY doc ORDER BY dist, mov) AS per_doc,
                     row_number() OVER (PARTITION BY mov ORDER BY dist, doc) AS per_mov
      FROM candidati
  )
  SELECT mov FROM graduati WHERE per_doc = 1 AND per_mov = 1;
$function$;

CREATE OR REPLACE FUNCTION public.iva_imposta_versata_dal_cessionario(p_esigibilita text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  -- «S» nel tracciato della fattura elettronica è la scissione dei pagamenti:
  -- l'imposta la versa il cessionario (art. 17-ter DPR 633/72; DM 23/1/2015 art. 1
  -- c. 2 e art. 4 c. 1), quindi non concorre all'imposta dovuta da noi nel periodo.
  -- «I» (immediata) e «D» (differita) restano nostre: la «D» entra nel VP4 quando
  -- l'imposta diventa esigibile, non è esclusa.
  SELECT upper(btrim(coalesce(p_esigibilita, ''))) = 'S';
$function$;

CREATE OR REPLACE FUNCTION public.num_da_json(p_valore text)
 RETURNS numeric
 LANGUAGE sql
 IMMUTABLE
AS $function$
  SELECT CASE
    WHEN p_valore IS NULL THEN 0
    WHEN btrim(p_valore) ~ '^-?[0-9]+(\.[0-9]+)?$' THEN btrim(p_valore)::numeric
    ELSE 0
  END;
$function$;

CREATE OR REPLACE FUNCTION public.iva_split_payment_imposta(p_riepilogo jsonb)
 RETURNS numeric
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT coalesce(sum(coalesce(public.num_da_json(r.value ->> 'imposta'), 0)), 0)
    FROM jsonb_array_elements(
           CASE WHEN jsonb_typeof(p_riepilogo) = 'array' THEN p_riepilogo ELSE '[]'::jsonb END) r
   WHERE public.iva_imposta_versata_dal_cessionario(r.value ->> 'esigibilita');
$function$;

CREATE OR REPLACE FUNCTION public.contabilita_quota_split_importata(righe jsonb, imposta numeric, destinatario text)
 RETURNS numeric
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE quota numeric;
BEGIN
  IF coalesce(imposta,0) = 0 THEN RETURN 0; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(righe)='array' THEN righe ELSE '[]'::jsonb END) r
    WHERE nullif(btrim(r->>'esigibilita'),'') IS NOT NULL
  ) THEN
    RETURN CASE WHEN btrim(coalesce(destinatario,'')) ~ '^[A-Z0-9]{6}$' THEN abs(imposta) ELSE 0 END;
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(righe) r
      WHERE public.iva_imposta_versata_dal_cessionario(r->>'esigibilita') AND coalesce(btrim(r->>'imposta'),'') !~ '^-?[0-9]+([.][0-9]+)?$')
  THEN RAISE EXCEPTION 'Imposta in scissione mancante nel riepilogo IVA'; END IF;
  quota := abs(public.iva_split_payment_imposta(righe));
  IF quota > abs(imposta) THEN RAISE EXCEPTION 'Imposta in scissione superiore all’IVA del documento'; END IF;
  RETURN quota;
END $function$;

CREATE OR REPLACE FUNCTION public.contabilita_righe_costo(k jsonb, p_righe jsonb, p_conti jsonb, p_imp numeric, p_extra numeric, p_ruolo text, p_descrizione text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_somma numeric; v_iva_righe numeric; v_segno numeric := 1; v_per jsonb := '{}'::jsonb; x record; v_conto text; v_fuori numeric;
  v_out jsonb := '[]'::jsonb; v_della_fattura text := k->>p_ruolo; v_extra_righe numeric := 0; v_quota numeric;
BEGIN
  IF p_conti IS NULL OR jsonb_typeof(p_conti) <> 'object' OR p_conti = '{}'::jsonb
     OR p_righe IS NULL OR jsonb_typeof(p_righe) <> 'array' THEN
    RETURN public.contabilita_riga(v_della_fattura, 'dare', p_imp + coalesce(p_extra, 0), p_descrizione);
  END IF;
  SELECT coalesce(sum(coalesce(nullif(r->>'imponibile', '')::numeric, nullif(r->>'prezzo_totale', '')::numeric, 0)), 0),
         coalesce(sum(coalesce(nullif(r->>'imponibile', '')::numeric, nullif(r->>'prezzo_totale', '')::numeric, 0)
                      * coalesce(nullif(r->>'aliquota_iva', '')::numeric, 0)), 0)
    INTO v_somma, v_iva_righe FROM jsonb_array_elements(p_righe) r;
  -- Le righe di una nota di credito sono scritte in positivo come la fattura: il segno lo dà l'imponibile.
  IF v_somma <> 0 AND sign(v_somma) <> sign(p_imp) THEN v_segno := -1; END IF;
  FOR x IN
    SELECT coalesce(nullif(r->>'numero_linea', ''), n::text) AS chiave,
           coalesce(nullif(r->>'imponibile', '')::numeric, nullif(r->>'prezzo_totale', '')::numeric, 0) * v_segno AS importo,
           coalesce(nullif(r->>'imponibile', '')::numeric, nullif(r->>'prezzo_totale', '')::numeric, 0)
             * coalesce(nullif(r->>'aliquota_iva', '')::numeric, 0) AS iva
      FROM jsonb_array_elements(p_righe) WITH ORDINALITY t(r, n)
  LOOP
    v_conto := CASE WHEN p_conti ? x.chiave AND btrim(p_conti->>x.chiave) <> ''
                    THEN public.contabilita_conto_della_riga(k, p_conti->>x.chiave, p_ruolo)
                    ELSE v_della_fattura END;
    -- L'IVA che non si detrae è un costo accessorio di quello che si è comprato: va con la sua riga,
    -- in proporzione all'IVA della riga (un cespite la porta sul conto del bene).
    v_quota := CASE WHEN coalesce(p_extra, 0) <> 0 AND v_iva_righe <> 0 THEN round(p_extra * x.iva / v_iva_righe, 2) ELSE 0 END;
    v_extra_righe := v_extra_righe + v_quota;
    v_per := jsonb_set(v_per, ARRAY[v_conto], to_jsonb(coalesce((v_per->>v_conto)::numeric, 0) + x.importo + v_quota));
  END LOOP;
  -- Quello che le righe non spiegano (sconti in testata, arrotondamenti, centesimi dell'IVA): sul conto della fattura.
  v_fuori := round(p_imp - v_somma * v_segno, 2) + coalesce(p_extra, 0) - v_extra_righe;
  v_per := jsonb_set(v_per, ARRAY[v_della_fattura], to_jsonb(coalesce((v_per->>v_della_fattura)::numeric, 0) + v_fuori));
  FOR x IN SELECT key, value::numeric AS importo FROM jsonb_each_text(v_per) ORDER BY key LOOP
    v_out := v_out || public.contabilita_riga(x.key, 'dare', round(x.importo, 2), p_descrizione);
  END LOOP;
  RETURN v_out;
END $function$;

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

CREATE OR REPLACE FUNCTION public.contabilita_rivedi_provvisoria(p_scrittura uuid, p_righe jsonb, p_motivo text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE s public.contabilita_scritture; v_context text;
BEGIN
  SELECT * INTO s FROM public.contabilita_scritture WHERE id=p_scrittura;
  IF NOT FOUND OR s.storno_di IS NOT NULL OR EXISTS(SELECT 1 FROM public.contabilita_scritture WHERE storno_di=s.id)
     OR EXISTS(SELECT 1 FROM public.contabilita_esercizi WHERE company_id=s.company_id AND anno=s.esercizio
       AND (chiuso_il IS NOT NULL OR stampato_fino_al>=s.data_registrazione)) THEN RETURN false; END IF;
  IF s.a_mano THEN RETURN true; END IF;
  -- Questa revisione la chiede la generazione, non una persona: la scrittura resta automatica.
  v_context := current_setting('app.contabilita_revisione_automatica', true);
  PERFORM set_config('app.contabilita_revisione_automatica', s.id::text, true);
  PERFORM public.contabilita_sostituisci_provvisoria(s.id,s.revisione,to_jsonb(s),p_righe,p_motivo);
  PERFORM set_config('app.contabilita_revisione_automatica', coalesce(v_context,''), true);
  RETURN true;
END $function$;

CREATE OR REPLACE FUNCTION public.contabilita_ruolo_tributo(k jsonb, p_tributo text, p_cedolini boolean)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  -- Il tributo dice quale debito si chiude: IVA, ritenute, contributi, imposte. IVA (accantonata
  -- dalla liquidazione) e ritenute dei professionisti (accantonate al pagamento) chiudono il loro
  -- debito. Il resto non ha un debito registrato prima: ritenute e addizionali dei dipendenti sono
  -- parte della retribuzione, i contributi sono oneri sociali, IRES e IRAP imposte dell'esercizio.
  -- Acconti e crediti d'imposta sono crediti, saldi delle imposte debiti, l'imposta sostitutiva sul
  -- TFR riduce il fondo; sanzioni e interessi del ravvedimento sono costi. Senza il conto del ruolo,
  -- quello che non è un costo va su «Partite da verificare», non fra gli oneri.
  SELECT CASE WHEN k ? r THEN r
              WHEN r = '13.12' AND k ? '13.13' THEN '13.13'
              WHEN r = '05.13' AND k ? '05.12' THEN '05.12'
              WHEN r IN ('05.12', '05.13', '13.13', '12.01') AND k ? '13.90' THEN '13.90'
              WHEN k ? '30.40' THEN '30.40' ELSE '30.01' END
    FROM (SELECT CASE
      WHEN p_tributo ~ '^60(0[1-9]|1[0-3]|3[1-8]|99)$' OR p_tributo IN ('6035', '6040', '6041') THEN '13.11'
      -- Acconti IRES e IRAP: crediti verso l'Erario fino allo stanziamento delle imposte.
      WHEN p_tributo IN ('2001', '2002', '3812', '3813') THEN '05.12'
      -- Saldi IRES e IRAP: chiudono il debito per imposte stanziato l'anno prima.
      WHEN p_tributo IN ('2003', '3800') THEN '13.13'
      -- Imposta sostitutiva sulla rivalutazione del TFR: la paga l'azienda per i dipendenti, dal fondo.
      WHEN p_tributo IN ('1712', '1713') THEN '12.01'
      -- Interessi del ravvedimento e della rateazione.
      WHEN p_tributo IN ('1668', '1989', '1990', '1991', '1992', '1993', '1994', '3805') THEN '40.02'
      -- Crediti d'imposta usati in compensazione (righe a credito dell'F24): quelli dei bonus edilizi
      -- (ceduti o scontati in fattura: 77xx, 639x, 6921-6931) sul loro conto, gli altri (beni
      -- strumentali 4.0 e simili) fra i crediti d'imposta.
      WHEN p_tributo ~ '^(77[0-9]{2}|639[0-9]|692[1-9]|693[01])$' THEN '05.13'
      WHEN p_tributo ~ '^69[0-9]{2}$' THEN '05.12'
      -- Crediti dei sostituti d'imposta (trattamento integrativo, somma L. 207/2024, ex bonus):
      -- la prima nota paghe li apre su 05.12, la compensazione nell'F24 li chiude lì.
      WHEN p_cedolini AND p_tributo IN ('1655', '1701', '1704') THEN '05.12'
      WHEN p_cedolini AND p_tributo IN ('4730', '4731', '4201', '1845', '1846') THEN '13.12'
      WHEN p_tributo IN ('1038', '1040') THEN '13.12'
      WHEN p_cedolini AND (p_tributo ~ '^10[0-9]{2}$' OR p_tributo ~ '^38(0[1-9]|4[0-9])$') THEN '13.12'
      WHEN p_cedolini AND p_tributo ~ '^[A-Z]' THEN '13.20'
      WHEN p_tributo ~ '^10[0-9]{2}$' OR p_tributo ~ '^38(0[1-9]|4[0-9])$' THEN '30.10'
      WHEN p_tributo ~ '^[A-Z]' THEN '30.11'
      WHEN p_tributo ~ '^(20|38|17|40)[0-9]{2}$' THEN '50.01'
      ELSE '30.40' END AS r) x;
$function$;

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

CREATE OR REPLACE FUNCTION public.iva_rc_aliquota(p_company_id uuid, p_aliquota_documento numeric, p_riga jsonb)
 RETURNS numeric
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  WITH r AS (
    SELECT CASE WHEN p_aliquota_documento > 0 THEN p_aliquota_documento END AS al_doc,
           nullif(btrim(coalesce(p_riga ->> 'aliquota', p_riga ->> 'aliquota_iva', '')), '') AS al_riga,
           upper(nullif(btrim(coalesce(p_riga ->> 'codice_iva', p_riga ->> 'codice', '')), '')) AS cod
  )
  SELECT coalesce(
    r.al_doc,
    CASE WHEN r.al_riga ~ '^[0-9]+(\.[0-9]+)?$' AND r.al_riga::numeric > 0
         THEN r.al_riga::numeric END,
    (SELECT k.aliquota FROM public.iva_codici k
      WHERE k.company_id = p_company_id
        AND k.codice = r.cod
        AND k.attivo
        AND k.aliquota > 0
      LIMIT 1)
  ) FROM r;
$function$;

CREATE OR REPLACE FUNCTION public.paghe_righe_confermate(c uuid, o uuid, base jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE p public.paghe_prospetti;
BEGIN
 IF public.contabilita_puo_scrivere(c) IS NOT TRUE AND coalesce(auth.role(),'')<>'service_role' THEN
   RAISE EXCEPTION 'Accesso negato' USING ERRCODE='42501';
 END IF;
 SELECT * INTO p FROM public.paghe_prospetti WHERE company_id=c AND origine_id=o;
 IF NOT FOUND THEN RETURN base; END IF;
 IF base IS DISTINCT FROM p.base_paghe THEN
   RAISE EXCEPTION 'Cedolini o conti cambiati dopo la conferma STPRIM. Verificare il prospetto prima di rigenerare.';
 END IF;
 RETURN p.righe;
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

CREATE OR REPLACE FUNCTION public.azienda_ancora_esiste(p_company_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT p_company_id IS NULL
      OR EXISTS (SELECT 1 FROM public.companies WHERE id = p_company_id);
$function$;

create constraint trigger quadratura after insert or update or delete on public.contabilita_righe deferrable initially deferred for each row execute function public.contabilita_controlla_quadratura();
create trigger periodo_chiuso before insert on public.contabilita_scritture for each row execute function public.contabilita_periodo_chiuso();
