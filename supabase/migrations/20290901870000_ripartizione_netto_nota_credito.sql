-- Ripartizione di una fattura al netto delle note di credito collegate.
-- Non ricreare la RPC pubblica quando instrada alle due implementazioni commerciali.
-- Usa i nomi del catalogo locale, senza incorporare gli OID del server di origine.
do $upgrade$
declare
  sig regprocedure := 'public.fattura_collega_commesse(uuid,jsonb,numeric,jsonb)'::regprocedure;
  base record; f record; after_fn record;
  names oid[]; native_oid oid; rls_oid oid; suffix text; definition text; canonical text; n_registry integer;
  body constant text := $body$
declare
  f record; v_costo record; v_cost_id uuid; v_base numeric; v_tot numeric; v_n int; v_ordini int; v_quote jsonb; v_altri_documenti int; v_note_collegate int;
  v_mag numeric := greatest(coalesce(p_magazzino, 0), 0);
begin
  select id, company_id, stato, purchase_order_id, company_cost_id, numero_fattura, imponibile_totale, totale_documento
    into f from public.fatture_ricevute where id = p_fattura_id for update;
  if not found then raise exception 'Fattura non trovata.' using errcode = 'P0002'; end if;
  if not public.puo_registrare_costi(f.company_id) then
    raise exception 'Il tuo ruolo non permette di registrare i costi delle commesse.' using errcode = '42501';
  end if;
  if f.stato = 'rifiutata' then raise exception 'La fattura è rifiutata: non è un costo.' using errcode = 'P0001'; end if;
  if f.purchase_order_id is not null or exists (select 1 from public.fattura_ricevuta_ordini q where q.fattura_id = f.id) then
    raise exception 'La fattura è collegata a un ordine d''acquisto: scollegala prima, la commessa viene da lì.' using errcode = 'P0001';
  end if;
  if p_quote is null or jsonb_typeof(p_quote) <> 'array' then raise exception 'Quote non valide.' using errcode = '22023'; end if;

  v_base := abs(coalesce(f.imponibile_totale, f.totale_documento, 0));
  -- Una nota collegata riduce il costo condiviso: in questo caso la ripartizione
  -- usa il residuo netto contabilizzato, purché tutti gli altri documenti siano
  -- note di credito collegate proprio a questa fattura.
  if f.company_cost_id is not null then
    select count(*) into v_altri_documenti
      from public.fatture_ricevute x
     where x.company_id = f.company_id and x.company_cost_id = f.company_cost_id and x.id <> f.id;
    select count(*) into v_note_collegate
      from public.note_credito_storni s
      join public.fatture_ricevute n on n.id = s.nota_id and n.company_id = s.company_id
     where s.company_id = f.company_id and s.fattura_id = f.id and s.company_cost_id = f.company_cost_id
       and public.e_nota_credito_ricevuta(n.tipo_documento);
    if v_altri_documenti > 0 and v_altri_documenti = v_note_collegate then
      select abs(coalesce(c.amount, 0)) into v_base
        from public.company_costs c where c.id = f.company_cost_id and c.company_id = f.company_id;
      v_base := coalesce(v_base, 0);
    end if;
  end if;
  v_n := jsonb_array_length(p_quote);
  if (v_n > 0 or v_mag > 0) and v_base = 0 then raise exception 'La fattura non ha un importo da ripartire.' using errcode = '22023'; end if;
  if exists (select 1 from jsonb_array_elements(p_quote) q
              where coalesce(nullif(q->>'importo', '')::numeric, 0) <= 0 or nullif(q->>'order_id', '') is null) then
    raise exception 'Ogni commessa ha bisogno di un importo.' using errcode = '22023';
  end if;
  select count(distinct q->>'order_id'), coalesce(sum((q->>'importo')::numeric), 0) into v_ordini, v_tot from jsonb_array_elements(p_quote) q;
  if v_ordini <> v_n then raise exception 'Una commessa compare due volte.' using errcode = '22023'; end if;
  if v_tot + v_mag > v_base + 0.01 then
    raise exception 'Commesse e magazzino insieme superano l''imponibile della fattura.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_quote) q
              left join public.orders o on o.id = (q->>'order_id')::uuid and o.company_id = f.company_id and o.deleted_at is null
             where o.id is null) then
    raise exception 'Una commessa non è di questa azienda.' using errcode = '42501';
  end if;

  v_cost_id := f.company_cost_id;
  if v_cost_id is null then
    if v_n = 0 and v_mag = 0 then
      update public.fatture_ricevute set order_id_suggerito = null, updated_at = now() where id = f.id;
      return jsonb_build_object('fattura_id', f.id, 'esito', 'scollegata');
    end if;
    v_cost_id := (public.contabilizza_fattura_ricevuta(f.id) ->> 'company_cost_id')::uuid;
  end if;
  select id, purchase_order_id, order_external_team_id into v_costo
    from public.company_costs where id = v_cost_id and company_id = f.company_id for update;
  if not found then raise exception 'Il costo di questa fattura non si trova.' using errcode = 'P0002'; end if;
  if v_costo.purchase_order_id is not null or v_costo.order_external_team_id is not null then
    raise exception 'Il costo viene da un ordine o da una ditta: si cambia da lì.' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.fatture_ricevute x
     where x.company_id = f.company_id and x.company_cost_id = v_cost_id and x.id <> f.id
       and not exists (
         select 1 from public.note_credito_storni s
         where s.company_id = f.company_id and s.nota_id = x.id and s.fattura_id = f.id
           and s.company_cost_id = v_cost_id and public.e_nota_credito_ricevuta(x.tipo_documento)
       )
  ) then
    raise exception 'Il costo è condiviso con altri documenti non collegati come note di credito: ripartizione non consentita.' using errcode = 'P0001';
  end if;

  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'order_id', q->>'order_id',
           'pct', round((q->>'importo')::numeric / v_base * 100, 4),
           'importo', round((q->>'importo')::numeric, 2),
           'righe', case when jsonb_typeof(q->'righe') = 'array' and jsonb_array_length(q->'righe') > 0 then q->'righe' end)))
    into v_quote from jsonb_array_elements(p_quote) q;

  -- La scorciatoia «una sola commessa, tutta sua» non vale più se una parte
  -- resta in magazzino: lì `order_id` da solo manderebbe l'intero costo sulla
  -- commessa e la quota a magazzino sarebbe contata due volte.
  update public.company_costs
     set order_id = case when v_n = 1 and v_mag <= 0.01 and v_tot >= v_base - 0.01 then (p_quote->0->>'order_id')::uuid end,
         allocations = case when (v_n = 0) or (v_n = 1 and v_mag <= 0.01 and v_tot >= v_base - 0.01) then '[]'::jsonb else v_quote end,
         quota_magazzino = case when v_mag > 0 then round(v_mag, 2) end,
         quota_magazzino_righe = case
           when v_mag > 0 and jsonb_typeof(p_magazzino_righe) = 'array'
                and jsonb_array_length(p_magazzino_righe) > 0 then p_magazzino_righe end,
         updated_at = now()
   where id = v_cost_id;

  update public.fatture_ricevute
     set order_id_suggerito = case when v_n = 1 then (p_quote->0->>'order_id')::uuid end,
         aggancio_oda_manuale = true, updated_at = now()
   where id = f.id;

  return jsonb_build_object('fattura_id', f.id,
                            'esito', case when v_n = 0 and v_mag = 0 then 'scollegata' else 'collegata' end,
                            'company_cost_id', v_cost_id, 'quote', v_n,
                            'magazzino', round(v_mag, 2));
end
$body$;
begin
  SELECT * INTO STRICT base FROM pg_proc WHERE oid=sig;
  names:=ARRAY[base.oid];native_oid:=NULL;rls_oid:=NULL;
  IF NOT base.prosecdef THEN
    SELECT m[1] INTO suffix FROM regexp_matches(base.prosrc,'private[.]commercial_rls_rpc_([0-9]+)[(]') m;
    IF suffix IS NULL OR position('private.commercial_rpc_restricted(' IN base.prosrc)=0 THEN
      RAISE EXCEPTION 'EIC_PRICE_RPC_DISPATCH %',sig;
    END IF;
    SELECT oid INTO native_oid FROM pg_proc WHERE pronamespace='private'::regnamespace
     AND proname='commercial_raw_rpc_'||suffix AND proargtypes=base.proargtypes AND prosecdef;
    SELECT oid INTO rls_oid FROM pg_proc WHERE pronamespace='private'::regnamespace
     AND proname='commercial_rls_rpc_'||suffix AND proargtypes=base.proargtypes AND NOT prosecdef;
    IF native_oid IS NULL OR rls_oid IS NULL THEN RAISE EXCEPTION 'EIC_PRICE_RPC_IMPLEMENTATION %',sig;END IF;
    names:=ARRAY[native_oid,rls_oid];
  END IF;
  FOR f IN SELECT * FROM pg_proc WHERE oid=ANY(names) ORDER BY oid LOOP
    IF md5(f.prosrc)='fdbcb3be635eb8a5bb7046e4da50a27b' THEN CONTINUE;END IF;
    IF md5(f.prosrc)<>'85b317db29dd7acaf8ac78b0178f3e61' THEN RAISE EXCEPTION 'EIC_PRICE_RPC_UNREVIEWED %',f.oid::regprocedure;END IF;
    definition:=pg_get_functiondef(f.oid);
    IF cardinality(string_to_array(definition,f.prosrc))<>2 THEN RAISE EXCEPTION 'EIC_PRICE_RPC_DEFINITION %',sig;END IF;
    EXECUTE replace(definition,f.prosrc,body);
    SELECT * INTO STRICT after_fn FROM pg_proc WHERE oid=f.oid;
    IF md5(after_fn.prosrc)<>'fdbcb3be635eb8a5bb7046e4da50a27b' OR (to_jsonb(f)-'prosrc') IS DISTINCT FROM (to_jsonb(after_fn)-'prosrc') THEN
      RAISE EXCEPTION 'EIC_PRICE_RPC_METADATA %',sig;
    END IF;
  END LOOP;
  -- Aggiorna anche la definizione usata dalla rigenerazione dei controlli commerciali.
  IF native_oid IS NOT NULL AND to_regclass('private.commercial_rpc_versions') IS NOT NULL THEN
    SELECT count(*) INTO n_registry FROM private.commercial_rpc_versions v WHERE to_regprocedure(v.signature)=sig AND v.implementation='conditional_invoker';
    IF n_registry<>1 THEN RAISE EXCEPTION 'EIC_PRICE_RPC_REGISTRY %',sig;END IF;
    SELECT replace(pg_get_functiondef(p.oid),'FUNCTION private.'||p.proname||'(', 'FUNCTION public.'||base.proname||'(')
     INTO canonical FROM pg_proc p WHERE p.oid=native_oid;
    IF position('FUNCTION public.'||base.proname||'(' IN canonical)=0 THEN RAISE EXCEPTION 'EIC_PRICE_RPC_CANONICAL %',sig;END IF;
    UPDATE private.commercial_rpc_versions v SET original_definition=canonical WHERE to_regprocedure(v.signature)=sig AND v.original_definition IS DISTINCT FROM canonical;
  END IF;
end $upgrade$;
