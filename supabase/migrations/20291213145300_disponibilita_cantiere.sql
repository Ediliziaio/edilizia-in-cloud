-- Il suffisso delle copie private dipende dal database di origine e si conserva al ripristino.
-- Un ordine non consegnato non autorizza il rientro di un avanzo.
set local lock_timeout='3s';

create or replace function private.saldi_materiali_cantiere(p_azienda uuid,p_ordine uuid,p_riga uuid default null)
returns table(riga uuid,consegnati numeric,usati numeric,rientrati numeric,disponibili numeric)
language sql stable security invoker set search_path='' as $$
  with articoli as (
    select i.id,i.stock_item_id,public.ddt_unita(public.unita_confrontabile(i.unita_misura)) um
    from public.order_items i join public.orders o on o.id=i.order_id
    where o.id=p_ordine and o.company_id=p_azienda and o.deleted_at is null
      and (p_riga is null or i.id=p_riga)
  ), fonti as (
    select i.id,case c.tipo when 'reso' then -c.quantita else c.quantita end entrata,
      0::numeric consumo,0::numeric reso,public.ddt_unita(public.unita_confrontabile(c.unita_misura))=i.um valida
    from public.ddt_consegne c join articoli i on i.id=c.order_item_id
    where c.company_id=p_azienda and c.order_id=p_ordine and c.destinazione='cantiere' and c.tipo in ('ingresso','reso')
    union all
    select i.id,case when m.movement_type='scarico' then m.quantity else 0 end,
      case when m.movement_type='scarico' and x.movimento_id is not null then coalesce(x.quantita_netta,m.quantity) else 0 end,
      case when m.movement_type='carico' then m.quantity else 0 end,
      public.ddt_unita(public.unita_confrontabile(s.unita_misura))=i.um
        and (i.stock_item_id is null or m.stock_item_id=i.stock_item_id)
    from public.warehouse_movements m join articoli i on i.id=m.order_item_id
    join public.warehouse_stock s on s.id=m.stock_item_id and s.company_id=m.company_id
    left join public.rapportino_materiali_regolarizzati x on x.movimento_id=m.id
    where m.company_id=p_azienda and m.order_id=p_ordine
      and (m.movement_type='scarico' or (m.movement_type='carico' and m.rientro_commessa))
      and coalesce(m.notes,'') not like 'Divisione tra le fasi:%'
    union all
    select i.id,0,
      case when e->>'quantita' ~ '^[0-9]{1,14}([.,][0-9]{1,6})?$' then replace(e->>'quantita',',','.')::numeric end,0,
      coalesce(public.ddt_unita(public.unita_confrontabile(nullif(btrim(coalesce(nullif(e->>'unita',''),e->>'unita_misura')),'')))=i.um
        or coalesce(btrim(coalesce(nullif(e->>'unita',''),e->>'unita_misura')),'')='',false)
    from public.campo_rapportini cr
    cross join lateral jsonb_array_elements(case when jsonb_typeof(cr.materiali_usati)='array' then cr.materiali_usati else '[]'::jsonb end) e
    join articoli i on i.id::text=e->>'order_item_id'
    where cr.company_id=p_azienda and cr.order_id=p_ordine and cr.stato='approvato' and cr.annullato_at is null
      and (coalesce(e->>'stock_item_id','')='' or i.stock_item_id::text=e->>'stock_item_id')
  )
  select f.id,sum(entrata),sum(consumo),sum(reso),
    case when bool_and(valida is true and consumo is not null) and i.um<>'a corpo'
      then sum(entrata-consumo-reso) end
  from fonti f join articoli i on i.id=f.id group by f.id,i.um
$$;
revoke all on function private.saldi_materiali_cantiere(uuid,uuid,uuid) from public,anon,authenticated;

create or replace function public.saldi_materiali_cantiere(p_order_id uuid)
returns table(riga uuid,consegnati numeric,usati numeric,rientrati numeric,disponibili numeric)
language plpgsql stable security definer set search_path='' as $$
declare azienda uuid;
begin
  select company_id into azienda from public.orders where id=p_order_id and deleted_at is null;
  if (azienda is not null and auth.uid() is not null and not public.utente_bloccato()
     and not public.utente_e_cliente_esterno() and public.puo_vedere_commessa(p_order_id)
     and public.has_permission_for_company(auth.uid(),'can_edit_orders',azienda)
     and public.has_permission_for_company(auth.uid(),'can_edit_warehouse',azienda)) is not true
  then raise exception 'Accesso ai saldi non consentito' using errcode='42501'; end if;
  return query select * from private.saldi_materiali_cantiere(azienda,p_order_id) order by 1;
end $$;
revoke all on function public.saldi_materiali_cantiere(uuid) from public,anon;
grant execute on function public.saldi_materiali_cantiere(uuid) to authenticated;

-- Sostituisce solo il calcolo del residuo nella RPC già protetta, dopo il lock della riga.
-- Le copie commerciali mantengono diritti, wrapper, controllo di concorrenza e costo.
do $patch$
declare
  f record;
  a integer;
  b integer;
  codice text;
  precedente text;
  n integer:=0;
  nuovo text:=$nuovo$select s.consegnati,s.usati,s.disponibili into v_comprato,v_posati,v_avanzano
    from public.saldi_materiali_cantiere(o.id) s where s.riga=r.id;
  if v_avanzano is null then
    raise exception 'Verifica consegne, unità e consumi prima del rientro.' using errcode='PT409';
  end if;
  $nuovo$;
begin
  for f in select p.oid,p.prosrc from pg_catalog.pg_proc p
    where p.oid in (to_regprocedure(format('private.commercial_raw_rpc_%s(uuid,numeric,uuid,numeric)',
      (select coalesce(substring(w.prosrc from 'commercial_(?:rls|raw)_rpc_([0-9]+)'), w.oid::text)
       from pg_catalog.pg_proc w where w.oid=to_regprocedure('public.materiale_rientro_magazzino(uuid,numeric,uuid,numeric)')))),
                    to_regprocedure(format('private.commercial_rls_rpc_%s(uuid,numeric,uuid,numeric)',
      (select coalesce(substring(w.prosrc from 'commercial_(?:rls|raw)_rpc_([0-9]+)'), w.oid::text)
       from pg_catalog.pg_proc w where w.oid=to_regprocedure('public.materiale_rientro_magazzino(uuid,numeric,uuid,numeric)')))),
                    to_regprocedure('public.materiale_rientro_magazzino(uuid,numeric,uuid,numeric)'))
      and (p.pronamespace='private'::regnamespace or position('v_avanzano' in p.prosrc)>0)
  loop
    n:=n+1;
    if position(nuovo in f.prosrc)>0 then continue; end if;
    a:=position($start$select coalesce(sum((e->>'quantita')::numeric), 0) into v_posati$start$ in f.prosrc);
    b:=position('if p_quantita > v_avanzano then' in f.prosrc);
    if a=0 or b<=a or position('where id = p_riga for update' in f.prosrc)=0 then
      raise exception 'RPC rientro non riconosciuta';
    end if;
    precedente:=substring(f.prosrc from a for b-a);
    if md5(precedente)<>'15a62fe52a8e536923b137be734372e9' then
      raise exception 'Calcolo del rientro già modificato. Verificare la versione.';
    end if;
    codice:=pg_catalog.pg_get_functiondef(f.oid);
    execute replace(codice,precedente,nuovo);
  end loop;
  if n=0 then raise exception 'RPC rientro assente'; end if;
end $patch$;
