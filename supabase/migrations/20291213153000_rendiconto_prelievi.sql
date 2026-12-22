-- Il suffisso delle copie private dipende dal database di origine e si conserva al ripristino.
-- Prelievo facoltativo per materiali manuali. Identità stabile anche quando salva ricrea le righe.
set local lock_timeout='3s';
alter table public.appalto_rendiconto_righe
  add column if not exists prelievo_stock_id uuid references public.warehouse_stock(id),
  add column if not exists consumo_id uuid;
alter table public.appalto_rendiconto_righe drop constraint if exists prelievo_manuale,
  add constraint prelievo_manuale check ((prelievo_stock_id is null and consumo_id is null) or
    (prelievo_stock_id is not null and consumo_id is not null and rendiconto_giornaliero_id is not null
      and categoria is not distinct from 'materiale' and origine is not distinct from 'manuale' and da_rapportino_id is null));
create unique index if not exists rendiconto_consumo_unico on public.appalto_rendiconto_righe(consumo_id) where consumo_id is not null;
alter table public.warehouse_movements
  add column if not exists rendiconto_id uuid references public.rendiconti_giornalieri(id),
  add column if not exists consumo_id uuid;
alter table public.warehouse_movements drop constraint if exists fonte_rendiconto,
  add constraint fonte_rendiconto check ((rendiconto_id is null)=(consumo_id is null));
create index if not exists movimenti_rendiconto on public.warehouse_movements(rendiconto_id,consumo_id)
  where rendiconto_id is not null;

grant select(prelievo_stock_id,consumo_id) on public.appalto_rendiconto_righe to authenticated;

-- Le scritture passano dalle procedure con privilegi del proprietario, anche in presenza di grant storici.
create or replace function private.proteggi_prelievo_rendiconto() returns trigger
language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
begin
  if current_user in ('authenticated','anon') and
    ((tg_op<>'INSERT' and old.consumo_id is not null) or (tg_op<>'DELETE' and new.consumo_id is not null))
    then raise exception 'Modifica il prelievo dal rendiconto' using errcode='42501'; end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
revoke all on function private.proteggi_prelievo_rendiconto() from public,anon,authenticated;
drop trigger if exists proteggi_prelievo on public.appalto_rendiconto_righe;
create trigger proteggi_prelievo before insert or update or delete on public.appalto_rendiconto_righe
  for each row execute function private.proteggi_prelievo_rendiconto();
drop trigger if exists proteggi_prelievo on public.warehouse_movements;
create trigger proteggi_prelievo before insert or update or delete on public.warehouse_movements
  for each row execute function private.proteggi_prelievo_rendiconto();

create or replace function private.sincronizza_prelievi_rendiconto(doc uuid)
returns void language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare
  g public.rendiconti_giornalieri%rowtype;
  s public.warehouse_stock%rowtype;
  azienda uuid;
  x record;
begin
  if not exists(select from public.appalto_rendiconto_righe where rendiconto_giornaliero_id=doc and consumo_id is not null)
    and not exists(select from public.warehouse_movements where rendiconto_id=doc) then return; end if;
  select * into strict g from public.rendiconti_giornalieri where id=doc for update;
  azienda:=private.rendiconto_giornaliero_puo_scrivere(g.order_id);
  perform public.warehouse_access_v2(azienda,'can_edit_warehouse');
  perform public.warehouse_access_v2(azienda,'can_edit_orders');
  for s in select * from public.warehouse_stock where company_id=azienda and id in (
    select prelievo_stock_id from public.appalto_rendiconto_righe where rendiconto_giornaliero_id=doc
    union select stock_item_id from public.warehouse_movements where rendiconto_id=doc
  ) order by id for update loop
    perform public.warehouse_location_access_v2(azienda,s.warehouse_id);
    if s.tracking_mode is distinct from 'fungible' then raise exception 'Seleziona un materiale senza matricola'; end if;
  end loop;
  if exists(select from public.appalto_rendiconto_righe r left join public.warehouse_stock a
    on a.id=r.prelievo_stock_id and a.company_id=azienda
    where r.rendiconto_giornaliero_id=doc and r.consumo_id is not null and (
      a.id is null or r.order_id is distinct from g.order_id or r.quantita is null or r.quantita<=0 or r.quantita>='Infinity'::numeric
      or nullif(btrim(a.unita_misura),'') is null or nullif(btrim(r.unita_misura),'') is null
      or public.ddt_unita(public.unita_confrontabile(a.unita_misura)) is distinct from public.ddt_unita(public.unita_confrontabile(r.unita_misura))
      or (public.unita_confrontabile(a.unita_misura) in ('pz','cad') and trunc(r.quantita)<>r.quantita)
      or (r.fase_id is not null and not exists(select from public.order_work_phases f where f.id=r.fase_id and f.order_id=g.order_id))
    )) then raise exception 'Controlla articolo, fase, quantità e unità di misura del prelievo' using errcode='23514'; end if;

  -- Prima i rientri, poi i prelievi. Una conferma ripetuta ha differenza zero.
  for x in
    with effetti as (
      select r.consumo_id,r.prelievo_stock_id articolo,r.fase_id fase,a.warehouse_id deposito,r.quantita q,0::numeric valore
      from public.appalto_rendiconto_righe r join public.warehouse_stock a on a.id=r.prelievo_stock_id
      where r.rendiconto_giornaliero_id=doc and g.stato='confermato'
      union all
      select m.consumo_id,m.stock_item_id,m.phase_id,m.warehouse_id,
        case when movement_type='scarico' then -quantity else quantity end,
        case when movement_type='scarico' then quantity else -quantity end * m.unit_cost
      from public.warehouse_movements m where m.rendiconto_id=doc
    ) select consumo_id,articolo,fase,deposito,sum(q) delta,sum(valore) costo
      from effetti group by 1,2,3,4 having sum(q)<>0 order by 5,1
  loop
    select * into strict s from public.warehouse_stock where company_id=azienda and id=x.articolo and warehouse_id=x.deposito;
    if x.delta>0 and s.quantity-coalesce(s.quantity_reserved,0)<x.delta then
      raise exception 'Disponibilità insufficiente per %',s.name using errcode='23514';
    end if;
    insert into public.warehouse_movements(stock_item_id,movement_type,quantity,notes,performed_by,order_id,
      company_id,warehouse_id,unit_cost,rientro_commessa,phase_id,rendiconto_id,consumo_id)
    values(s.id,case when x.delta>0 then 'scarico' else 'carico' end,abs(x.delta),
      'Rendiconto n. '||g.numero||' del '||g.data,auth.uid(),g.order_id,azienda,s.warehouse_id,
      case when x.delta>0 then s.unit_cost else x.costo/(
        select sum(case when movement_type='scarico' then quantity else -quantity end) from public.warehouse_movements
        where rendiconto_id=doc and consumo_id=x.consumo_id and stock_item_id=s.id and warehouse_id=x.deposito
          and phase_id is not distinct from x.fase) end,x.delta<0,x.fase,doc,x.consumo_id);
    update public.warehouse_stock set quantity=quantity-x.delta,updated_at=clock_timestamp() where id=s.id;
  end loop;
  -- Proiezione del costo netto sul rendiconto. Nessun nuovo costo di acquisto.
  if g.stato='confermato' then
    update public.appalto_rendiconto_righe r set costo_interno=c.netto
    from (select consumo_id,round(sum((case when movement_type='scarico' then quantity else -quantity end)*unit_cost),2) netto
      from public.warehouse_movements where rendiconto_id=doc group by consumo_id) c
    where r.rendiconto_giornaliero_id=doc and r.consumo_id=c.consumo_id and r.costo_interno is distinct from c.netto;
  end if;
end $$;

create or replace function private.stato_prelievi_rendiconto() returns trigger
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
  perform private.sincronizza_prelievi_rendiconto(new.id);
  return new;
end $$;
revoke all on function private.sincronizza_prelievi_rendiconto(uuid),private.stato_prelievi_rendiconto() from public,anon,authenticated;
drop trigger if exists stato_prelievi on public.rendiconti_giornalieri;
create trigger stato_prelievi after update of stato on public.rendiconti_giornalieri
  for each row when (new.stato is distinct from old.stato) execute function private.stato_prelievi_rendiconto();

do $patch$
declare
  f record;
  n integer:=0;
  ddl text;
  cancella text:='delete from public.appalto_rendiconto_righe where rendiconto_giornaliero_id = v_id;';
  ancora text:='IF p_line IS NOT NULL AND EXISTS';
  verifica text:=$guard$
    if exists(select from public.appalto_rendiconto_righe where rendiconto_giornaliero_id=v_id and consumo_id is not null)
      or exists(select from jsonb_array_elements(p->'righe') r where r->>'prelievo_stock_id' is not null) then
      perform public.warehouse_access_v2(v_company,'can_edit_warehouse');
      if exists(select from jsonb_array_elements(p->'righe') r where r->>'prelievo_stock_id' is not null
        and nullif(r->>'da_rapportino_id','') is not null) then
        raise exception 'Il materiale del rapportino non può essere scaricato due volte' using errcode='23514';
      end if;
      if array(select id from public.appalto_rendiconto_righe where rendiconto_giornaliero_id=v_id order by id)
          <> array(select value::uuid from jsonb_array_elements_text(p->'righe_viste') order by 1) then
        raise exception 'Rendiconto modificato. Ricarica prima di salvare il prelievo.' using errcode='PT409';
      end if;
    end if;
  $guard$;
begin
  for f in select oid,prosrc from pg_proc where oid in (to_regprocedure(format('private.commercial_raw_rpc_%s(jsonb)',
      (select coalesce(substring(w.prosrc from 'commercial_(?:rls|raw)_rpc_([0-9]+)'), w.oid::text)
       from pg_catalog.pg_proc w where w.oid=to_regprocedure('public.rendiconto_giornaliero_salva(jsonb)')))),
    to_regprocedure(format('private.commercial_rls_rpc_%s(jsonb)',
      (select coalesce(substring(w.prosrc from 'commercial_(?:rls|raw)_rpc_([0-9]+)'), w.oid::text)
       from pg_catalog.pg_proc w where w.oid=to_regprocedure('public.rendiconto_giornaliero_salva(jsonb)')))),to_regprocedure('public.rendiconto_giornaliero_salva(jsonb)'))
    and position('v_era_confermato' in prosrc)>0 loop
    n:=n+1;
    if position('sincronizza_prelievi_rendiconto' in f.prosrc)>0 then continue; end if;
    -- 20290810110200 aggiunge richiesta_id e la risoluzione del trasporto sul core 20290703200000.
    -- La quarta è quella di 20290810110200 corretta da 20290901340000 su un database ricostruito.
    if md5(f.prosrc) not in ('a27b822961d9967cecd8134e50804ba1','984ddf814f9b573d2ee4aaa402982620','d4e28953dc63fa0e89b37f034e6e3bd4','ff43f464f5ea2d5e6118d6826ed17db7')
      or position(cancella in f.prosrc)=0 or position('voce_computo_id)' in f.prosrc)=0
      or position('v_voce);' in f.prosrc)=0 or position('if v_era_confermato then' in f.prosrc)=0
      then raise exception 'Versione salvataggio rendiconto inattesa %',md5(f.prosrc); end if;
    ddl:=replace(pg_get_functiondef(f.oid),cancella,verifica||cancella);
    ddl:=replace(ddl,'voce_computo_id)','voce_computo_id,prelievo_stock_id,consumo_id)');
    ddl:=replace(ddl,'v_voce);',$val$v_voce,nullif(v_r->>'prelievo_stock_id','')::uuid,nullif(v_r->>'consumo_id','')::uuid);$val$);
    execute replace(ddl,'if v_era_confermato then',$sync$
      if exists(select from public.appalto_rendiconto_righe where rendiconto_giornaliero_id=v_id and consumo_id is not null)
        or exists(select from public.warehouse_movements where rendiconto_id=v_id) then
        perform private.sincronizza_prelievi_rendiconto(v_id);
      end if;
      if v_era_confermato then$sync$);
  end loop;
  if n=0 then raise exception 'Salvataggio rendiconto assente'; end if;
  ddl:=pg_get_functiondef('public.warehouse_return_state_v2(uuid,uuid,uuid)'::regprocedure);
  if position('w.rendiconto_id' in ddl)=0 then
    if position(ancora in ddl)=0 then raise exception 'Verifica resi assente'; end if;
    execute replace(ddl,ancora,$reso$
      IF p_line IS NULL THEN
        SELECT used+coalesce(sum(case when w.movement_type='scarico' then w.quantity else -w.quantity end),0)
          INTO used FROM public.warehouse_movements w WHERE w.order_id=p_order AND w.stock_item_id=p_stock AND w.rendiconto_id IS NOT NULL;
      END IF;
      $reso$||ancora);
  end if;
end $patch$;
