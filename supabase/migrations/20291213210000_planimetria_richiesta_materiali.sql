-- Distinta preventivata come bozza. Nessun invito o ordine parte da questa operazione.
alter table public.supplier_rfqs add column if not exists origine_planimetria jsonb;

create or replace function public.planimetria_crea_rdo(
  p_pianta uuid, p_versione integer, p_variante text, p_commessa uuid,
  p_locali text[], p_righe jsonb
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  azienda uuid := public.get_my_company_id();
  fonte jsonb;
  righe jsonb;
  richiesta uuid;
  precedente public.supplier_rfqs%rowtype;
  documento_pianta jsonb;
begin
  if auth.uid() is null or azienda is null
    or public.has_permission(auth.uid(),'can_manage_purchasing') is not true
    or public.utente_sola_lettura(azienda) is not false or public.utente_bloccato() is not false then
    raise exception 'Acquisti non consentiti' using errcode='42501';
  end if;
  select v.documento into documento_pianta
    from public.planimetrie p
    join public.planimetrie_versioni v on v.planimetria_id=p.id and v.company_id=p.company_id and v.numero=p.versione_corrente
    join public.orders o on o.id=p.order_id and o.company_id=p.company_id
    where p.company_id=azienda and p.id=p_pianta and p.versione_corrente=p_versione
      and p.order_id=p_commessa and p.deleted_at is null and p.stato<>'archiviata'
    for share of p;
  if not found or not exists (
    select 1 from jsonb_array_elements(documento_pianta->'livelli') l,
      jsonb_array_elements(l->'proposte') v where v->>'id'=p_variante
  ) then
    raise exception 'Commessa, versione o variante non disponibile. Ricarica il progetto.' using errcode='42501';
  end if;
  if coalesce(cardinality(p_locali),0) not between 1 and 1000 or
     (select count(distinct loc->>'id') from jsonb_array_elements(documento_pianta->'livelli') l,
       jsonb_array_elements(l->'proposte') v, jsonb_array_elements(v->'locali') loc
       where v->>'id'=p_variante and loc->>'id'=any(p_locali)) <> cardinality(p_locali)
  then raise exception 'Selezione ambienti non valida' using errcode='22023'; end if;

  if jsonb_typeof(p_righe) is distinct from 'array' or jsonb_array_length(p_righe) not between 1 and 200
     or octet_length(p_righe::text)>400000 then
    raise exception 'Elenco materiali non valido' using errcode='22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_righe) r where
       jsonb_typeof(r->'descrizione') is distinct from 'string' or length(btrim(r->>'descrizione')) not between 1 and 500
       or coalesce(r->>'unita','') not in ('m²','m³','m','l','kg','cad')
       or jsonb_typeof(r->'quantita') is distinct from 'number'
       or (r->>'quantita')::numeric not between 0.001 and 99999999999.999
       or round((r->>'quantita')::numeric,3)<>(r->>'quantita')::numeric
       or length(coalesce(r->>'sku',''))>80 or (r ? 'sku' and jsonb_typeof(r->'sku')<>'string'))
  then raise exception 'Controlla materiali, unità e quantità' using errcode='22023'; end if;

  select jsonb_agg(x order by x::text) into righe from (
    select jsonb_build_object('descrizione',btrim(r->>'descrizione'),'unita',r->>'unita',
      'quantita', (r->>'quantita')::numeric(14,3),'sku',nullif(btrim(r->>'sku'),'')) x
    from jsonb_array_elements(p_righe) r
  ) normalizzate;
  fonte := jsonb_build_object('pianta',p_pianta,'versione',p_versione,'variante',p_variante,
    'locali',array(select unnest(p_locali) order by 1));
  -- Identità della selezione indipendente dall'ordine e dall'utente, anche dopo un timeout.
  richiesta := substr(encode(sha256(convert_to(jsonb_build_array(azienda,p_commessa,fonte,righe)::text,'UTF8')),'hex'),1,32)::uuid;
  perform pg_advisory_xact_lock(hashtextextended(richiesta::text,0));
  select * into precedente from public.supplier_rfqs where id=richiesta;
  if found then
    if precedente.company_id is distinct from azienda or precedente.order_id is distinct from p_commessa
      or precedente.origine_planimetria is distinct from fonte then
      raise exception 'Richiesta non disponibile' using errcode='42501';
    end if;
    return richiesta;
  end if;
  insert into public.supplier_rfqs(id,company_id,titolo,order_id,created_by,origine_planimetria)
    values (richiesta,azienda,'Materiali da planimetria · versione '||p_versione,p_commessa,auth.uid(),fonte);
  insert into public.supplier_rfq_items(company_id,rfq_id,descrizione,quantita,unita_misura,sku,posizione)
    select azienda,richiesta,btrim(r->>'descrizione'),(r->>'quantita')::numeric,r->>'unita',nullif(btrim(r->>'sku'),''),n::integer
    from jsonb_array_elements(p_righe) with ordinality as elenco(r,n);
  return richiesta;
end $$;
revoke all on function public.planimetria_crea_rdo(uuid,integer,text,uuid,text[],jsonb) from public, anon;
grant execute on function public.planimetria_crea_rdo(uuid,integer,text,uuid,text[],jsonb) to authenticated;
