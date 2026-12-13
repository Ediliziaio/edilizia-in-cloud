-- Ripartizione al netto delle note di credito collegate.
-- I suffissi delle funzioni private dipendono dagli OID assegnati alla creazione.
-- Cambia solo il corpo delle implementazioni, conservando accessi e instradamento.
do $ripristino$
declare
  api regprocedure := 'public.fattura_collega_commesse(uuid,jsonb,numeric,jsonb)'::regprocedure;
  instradamento text;
  suffisso text;
  firma regprocedure;
  firme regprocedure[];
  vecchio text;
  nuovo text := $corpo$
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
$corpo$;
begin
  select prosrc into strict instradamento from pg_proc where oid = api;
  suffisso := substring(instradamento from 'private[.]commercial_rls_rpc_([0-9]+)');
  if suffisso is not null then
    if position('commercial_guard_rpc_' || suffisso in instradamento) = 0 then
      raise exception 'Instradamento RPC non riconosciuto per %', api;
    end if;
    firme := array[
      ('private.commercial_raw_rpc_' || suffisso || '(uuid,jsonb,numeric,jsonb)')::regprocedure,
      ('private.commercial_rls_rpc_' || suffisso || '(uuid,jsonb,numeric,jsonb)')::regprocedure
    ];
  elsif instradamento like '%commercial_%' or instradamento not like '%public.fatture_ricevute%' then
    raise exception 'Implementazione non riconosciuta per %', api;
  else
    firme := array[api];
  end if;
  foreach firma in array firme loop
    select prosrc into strict vecchio from pg_proc where oid = firma;
    if vecchio is distinct from nuovo then
      execute replace(pg_get_functiondef(firma), vecchio, nuovo);
      if (select prosrc from pg_proc where oid = firma) is distinct from nuovo then
        raise exception 'Corpo non aggiornato per %', firma;
      end if;
    end if;
  end loop;
end
$ripristino$;
