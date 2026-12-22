-- Da applicare prima del frontend. Nessuna riscrittura dei SAL esistenti.
-- L'invoker mantiene i GRANT di colonna e la visibilità dell'operatore.
create or replace function public.appalto_sal_anteprima(
  p_committente_id uuid, p_order_id uuid, p_dal date, p_al date, p_sal_id uuid default null
) returns jsonb language sql stable security invoker set search_path = '' as $$
  with ordini as materialized (
    select o.id, o.order_code, o.company_id, o.appalto_contratto_id
    from public.orders o
    where o.customer_id = p_committente_id and o.deleted_at is null
      and (p_order_id is null or o.id = p_order_id)
      and public.has_permission_for_company(auth.uid(), 'can_view_order_amounts', o.company_id)
      and public.puo_modificare_commessa(o.id)
  ), righe as materialized (
    select r.id, r.order_id, r.data, r.stato, r.importo, r.categoria,
      r.prezzo_unitario, r.prezzo_a_mano, r.quantita, r.maggiorazione_pct,
      r.descrizione, r.unita_misura, r.rendiconto_giornaliero_id, o.appalto_contratto_id
    from public.appalto_rendiconto_righe r join ordini o on o.id=r.order_id and o.company_id=r.company_id
    where ((p_sal_id is null and r.sal_id is null and r.stato in ('confermata','bozza'))
       or (p_sal_id is not null and r.sal_id=p_sal_id and r.stato='in_sal'))
      and (p_dal is null or r.data >= p_dal) and (p_al is null or r.data <= p_al)
  ), valide as materialized (select * from righe where stato <> 'bozza')
  select jsonb_build_object(
    'separabile', case when p_order_id is null and p_dal is not null then
      not private.commercial_rpc_restricted(null,array[p_committente_id]) else false end,
    'gruppi', coalesce((select jsonb_agg(to_jsonb(g) order by g.contratto nulls last)
      from (
        select x.appalto_contratto_id contratto, count(*) righe, sum(importo) importo,
          count(distinct order_id) commesse,
          array_agg(distinct coalesce(o.order_code,left(x.order_id::text,8)) order by coalesce(o.order_code,left(x.order_id::text,8))) codici,
          encode(sha256(convert_to(jsonb_agg(to_jsonb(x) - 'stato' order by x.id)::text,'UTF8')),'hex') impronta
        from valide x join ordini o on o.id=x.order_id group by x.appalto_contratto_id
      ) g), '[]'::jsonb),
    'prima', min(data), 'ultima', max(data), 'confermate', count(*),
    'commesse', count(distinct order_id), 'importo', coalesce(sum(importo),0),
    'bozze', (select count(*) from righe where stato='bozza'),
    'senzaPrezzo', count(*) filter (where prezzo_unitario is null or (prezzo_unitario=0 and prezzo_a_mano is not true)),
    'categorie', coalesce((select jsonb_agg(to_jsonb(c) order by c.categoria)
      from (select coalesce(categoria,'voce') categoria, sum(importo) importo from valide group by 1) c),'[]'::jsonb),
    -- La transizione confermata -> in_sal cambia stato e updated_at, non i valori della lavorazione.
    'versione', case when p_dal is not null and p_al is not null then
      encode(sha256(convert_to(jsonb_build_array(p_committente_id,p_order_id,p_dal,p_al,
        jsonb_agg(to_jsonb(v) - 'stato' order by id))::text,'UTF8')),'hex') end
  ) from valide v
$$;

-- Solo il percorso misto. I SAL singoli continuano a usare appalto_sal_crea_verificato.
-- Scrittura riservata come nella RPC originale. Non si accettano id di righe,
-- importi o numeri dal client. Il perimetro deve coincidere con l'anteprima invoker.
create or replace function private.appalto_sal_crea_per_contratto(
  p_committente_id uuid, p_dal date, p_al date, p_note text, p_versione text
) returns uuid[] language plpgsql security definer set search_path = '' as $$
declare
  azienda uuid;
  prima jsonb;
  dopo jsonb;
  gruppo jsonb;
  contratto uuid;
  progressivo integer;
  totale_gruppo numeric(14,2);
  percentuale numeric(6,3);
  documento uuid;
  documenti uuid[] := '{}';
  n integer;
begin
  select company_id into azienda from public.profiles where id=p_committente_id;
  if azienda is null or azienda is distinct from public.get_effective_company_id() or auth.uid() is null or public.utente_bloccato()
     or public.utente_e_cliente_esterno() or public.utente_sola_lettura(azienda)
     or not public.has_permission_for_company(auth.uid(),'can_view_orders',azienda)
     or not public.has_permission_for_company(auth.uid(),'can_edit_orders',azienda)
     or not public.has_permission_for_company(auth.uid(),'can_view_customers',azienda)
     or not public.has_permission_for_company(auth.uid(),'can_view_order_amounts',azienda) then
    raise exception 'Permessi insufficienti per creare le bozze' using errcode='42501';
  end if;
  -- Non eludere le restrizioni commerciali del ramo con RLS.
  perform private.commercial_rpc_assert_legacy(azienda,array[p_committente_id]);
  if p_dal is null or p_al is null or p_al<p_dal or p_versione is null then
    raise exception 'Anteprima non valida';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_committente_id::text,0));
  prima := public.appalto_sal_anteprima(p_committente_id,null,p_dal,p_al);
  if prima->>'versione' is distinct from p_versione or jsonb_array_length(prima->'gruppi')<2 then
    raise exception 'Le lavorazioni sono cambiate. Rivedi l’anteprima.' using errcode='P2001';
  end if;
  if (prima->>'senzaPrezzo')::int>0 then
    raise exception 'Completa i prezzi prima di comporre.' using errcode='P2002';
  end if;
  select coalesce(max(numero),0) into progressivo from public.appalto_sal where committente_id=p_committente_id;
  for gruppo in select value from jsonb_array_elements(prima->'gruppi') loop
    contratto := (gruppo->>'contratto')::uuid;
    percentuale := 0;
    if contratto is not null then
      select coalesce(ritenuta_pct,0) into strict percentuale from public.appalto_contratti
        where id=contratto and company_id=azienda and committente_id=p_committente_id for share;
    end if;
    progressivo := progressivo+1;
    totale_gruppo := (gruppo->>'importo')::numeric;
    insert into public.appalto_sal(company_id,committente_id,contratto_id,order_id,periodo_dal,periodo_al,
      numero,stato,totale,ritenuta_pct,ritenuta,netto,righe_contate,note)
    values (azienda,p_committente_id,contratto,null,p_dal,p_al,progressivo,'bozza',totale_gruppo,percentuale,
      round(totale_gruppo*percentuale/100,2),totale_gruppo-round(totale_gruppo*percentuale/100,2),
      (gruppo->>'righe')::integer,p_note) returning id into documento;
    update public.appalto_rendiconto_righe r set sal_id=documento, stato='in_sal'
    from public.orders o where r.order_id=o.id and r.company_id=azienda and o.company_id=azienda
      and o.customer_id=p_committente_id and o.deleted_at is null and public.puo_modificare_commessa(o.id)
      and o.appalto_contratto_id is not distinct from contratto
      and r.data between p_dal and p_al and r.stato='confermata' and r.sal_id is null;
    get diagnostics n = row_count;
    dopo := public.appalto_sal_anteprima(p_committente_id,null,p_dal,p_al,documento);
    if n<>(gruppo->>'righe')::int or dopo->'gruppi' is distinct from jsonb_build_array(gruppo)
       or not exists(select 1 from public.appalto_sal where id=documento and totale=totale_gruppo and righe_contate=n) then
      raise exception 'Le lavorazioni sono cambiate. Rivedi l’anteprima.' using errcode='P2001';
    end if;
    documenti := array_append(documenti,documento);
  end loop;
  return documenti;
end $$;
revoke all on function private.appalto_sal_crea_per_contratto(uuid,date,date,text,text) from public,anon;
grant execute on function private.appalto_sal_crea_per_contratto(uuid,date,date,text,text) to authenticated;
-- La API pubblica controlla il perimetro con i diritti reali del chiamante.
-- Anche la funzione interna rivalida azienda, autorizzazioni e versione.
create or replace function public.appalto_sal_crea_per_contratto(
  p_committente_id uuid, p_dal date, p_al date, p_note text, p_versione text
) returns uuid[] language plpgsql security invoker set search_path = '' as $$
declare
  anteprima jsonb;
  ids uuid[];
begin
  anteprima := public.appalto_sal_anteprima(p_committente_id,null,p_dal,p_al);
  if p_versione is null or anteprima->>'versione' is distinct from p_versione
     or jsonb_array_length(anteprima->'gruppi')<2 then
    raise exception 'Le lavorazioni sono cambiate. Rivedi l’anteprima.' using errcode='P2001';
  end if;
  ids := private.appalto_sal_crea_per_contratto(p_committente_id,p_dal,p_al,p_note,p_versione);
  if (select count(*) from public.appalto_sal s where s.id=any(ids)) <> cardinality(ids) then
    raise exception 'Permessi insufficienti per riaprire le bozze' using errcode='42501';
  end if;
  return ids;
end $$;
revoke all on function public.appalto_sal_crea_per_contratto(uuid,date,date,text,text) from public,anon;
grant execute on function public.appalto_sal_crea_per_contratto(uuid,date,date,text,text) to authenticated;
notify pgrst,'reload schema';
