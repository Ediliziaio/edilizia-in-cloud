-- Il riepilogo di UNA unità non deve ricostruire i crediti di tutta l'azienda.
-- Le formule originali restano identiche; il perimetro entra prima delle
-- proiezioni fiscali e delle finestre, che sono tutte partizionate per commessa.
-- I movimenti di una fattura condivisa restano interi per conservare le quote.
begin;

do $scope$
declare d text; name text; spec record; source text; target text;
begin
  for spec in select * from (values
    ('commessa_documenti_credito','commessa_documenti_credito_puntuale'),
    ('rate_importi','rate_importi_puntuali'),
    ('rate_incassi','rate_incassi_puntuali'),
    ('rate_da_incassare','rate_da_incassare_puntuali')
  ) as v(originale,puntuale) loop
    d:=pg_get_functiondef(to_regprocedure(format('public.%I(uuid)',spec.originale)));
    source:=format('FUNCTION public.%I(p_company uuid)',spec.originale);
    target:=format('FUNCTION private.%I(p_company uuid, p_ordine uuid)',spec.puntuale);
    if d is null or position(source in d)=0 then
      raise exception 'Firma della proiezione non riconosciuta: %',spec.originale;
    end if;
    d:=replace(d,source,target);

    if spec.originale='commessa_documenti_credito' then
      source:='private.fattura_crediti_per_commessa(p_company,null)';
      if position(source in d)=0 then raise exception 'Sorgente crediti diversa dal previsto';end if;
      d:=replace(d,source,'private.fattura_crediti_per_commessa(p_company,p_ordine)');
    else
      if position('public.commessa_documenti_credito(p_company)' in d)=0 then
        raise exception 'Crediti non riconosciuti in %',spec.originale;
      end if;
      d:=replace(d,'public.commessa_documenti_credito(p_company)',
        'private.commessa_documenti_credito_puntuale(p_company,p_ordine)');
      d:=replace(d,'public.rate_importi(p_company)','private.rate_importi_puntuali(p_company,p_ordine)');
      d:=replace(d,'public.rate_incassi(p_company)','private.rate_incassi_puntuali(p_company,p_ordine)');
    end if;

    if spec.originale in ('rate_importi','rate_da_incassare') then
      source:='where o.company_id = p_company and o.deleted_at is null';
      if position(source in d)=0 then raise exception 'Perimetro ordini non riconosciuto in %',spec.originale;end if;
      d:=replace(d,source,source||' and o.id=p_ordine');
    end if;
    if spec.originale='rate_da_incassare' then
      source:='where ui.company_id = p_company and ui.stato_vendita';
      if position(source in d)=0 then raise exception 'Perimetro unità non riconosciuto';end if;
      d:=replace(d,source,'where ui.company_id = p_company and ui.order_id=p_ordine and ui.stato_vendita');
    end if;
    if spec.originale='rate_incassi' then
      -- Le somme cumulative devono includere TUTTI i movimenti delle fatture
      -- pertinenti, anche quando la fattura copre più commesse.
      source:='where mm.company_id=p_company and mm.tipo=''incasso''';
      if position(source in d)=0 then raise exception 'Movimenti non riconosciuti';end if;
      d:=replace(d,source,source||$predicate$ and (
        exists(select 1 from public.order_installments si where si.order_id=p_ordine and si.documento_fiscale_id=mm.documento_id)
        or exists(select 1 from public.documenti_fiscali sd where sd.id=mm.documento_id and sd.company_id=p_company and sd.ordine_id=p_ordine)
        or exists(select 1 from public.fattura_ordine sl where sl.company_id=p_company and sl.ordine_id=p_ordine and sl.fattura_id=mm.documento_id)
        or exists(select 1 from private.fattura_commessa_quote sq where sq.company_id=p_company and sq.ordine_id=p_ordine and sq.fattura_id=mm.documento_id))$predicate$);
      source:='where pn.company_id=p_company and pn.direction';
      if position(source in d)=0 then raise exception 'Incassi unità non riconosciuti';end if;
      d:=replace(d,source,'where pn.company_id=p_company and pn.order_id=p_ordine and pn.direction');
      -- Ogni ramo UNION mantiene la propria formula; il filtro finale impedisce
      -- di restituire quote di altre commesse della medesima fattura.
      source:='AS $function$';
      if position(source in d)=0 then raise exception 'Delimitatore non riconosciuto';end if;
      d:=replace(d,source,source||' select scoped.* from (');
      d:=replace(d,chr(10)||'$function$',chr(10)||') scoped where scoped.order_id=p_ordine'||chr(10)||'$function$');
    end if;
    execute d;
    execute format('revoke all on function private.%I(uuid,uuid) from public,anon,authenticated,service_role',spec.puntuale);
  end loop;
end $scope$;

-- Unico ingresso concesso al ramo invoker delle RPC esistenti. Le quattro
-- proiezioni interne non sono eseguibili direttamente dai ruoli client.
create function private.commessa_rate_riepilogo_puntuale(p_company uuid,p_ordine uuid)
returns table(incassato numeric,residuo numeric,scaduto numeric)
language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or public.utente_bloccato()
    or public.get_order_company_id(p_ordine) is distinct from p_company
    or public.user_can_access_company(p_company) is not true
    or public.has_permission_for_company(auth.uid(),'can_view_orders',p_company) is not true
    or public.has_permission_for_company(auth.uid(),'can_view_order_amounts',p_company) is not true
    or private.office_visible_order(p_ordine) is not true
    or private.fattura_commessa_commerciale_visibile(p_company,p_ordine) is not true then
    raise exception 'Commessa non disponibile' using errcode='42501';
  end if;
  return query
  select (select coalesce(sum(r.importo),0) from private.rate_incassi_puntuali(p_company,p_ordine) r where r.order_id=p_ordine),
    coalesce(sum(r.residuo),0),
    coalesce(sum(r.residuo) filter(where r.expected_date<(now() at time zone 'Europe/Rome')::date),0)
  from private.rate_da_incassare_puntuali(p_company,p_ordine) r where r.order_id=p_ordine;
end $$;
revoke all on function private.commessa_rate_riepilogo_puntuale(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function private.commessa_rate_riepilogo_puntuale(uuid,uuid) to authenticated;

do $caller$
declare r record;d text;
  source text:=$old$  select coalesce(sum(r.importo),0) into inc from public.rate_incassi(c) r where r.order_id=p_order_id;
  select coalesce(sum(r.residuo),0),coalesce(sum(r.residuo) filter(where r.expected_date<(now() at time zone 'Europe/Rome')::date),0)
    into resid,scad from public.rate_da_incassare(c) r where r.order_id=p_order_id;$old$;
begin
  for r in select * from private.fattura_rpc_implementazioni('public.commessa_incassi_unita(uuid)'::regprocedure) loop
    d:=pg_get_functiondef(r.funzione);
    if position(source in d)=0 then raise exception 'Riepilogo incassi unità diverso dal previsto: %',r.funzione;end if;
    execute replace(d,source,$new$  select x.incassato,x.residuo,x.scaduto into inc,resid,scad
    from private.commessa_rate_riepilogo_puntuale(c,p_order_id) x;$new$);
  end loop;
end $caller$;

commit;
