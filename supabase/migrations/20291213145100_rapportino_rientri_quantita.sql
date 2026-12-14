-- Mantiene l'identità nome|unità della RPC 20290830110000.
-- Le righe già regolarizzate restano collegate al movimento originario.
set local lock_timeout='3s';
alter table public.rapportino_materiali_regolarizzati add column if not exists quantita_netta numeric;

create or replace function private.materiali_rapportino_gruppo(p_righe jsonb,p_chiave text)
returns table(q numeric, identita jsonb) language sql immutable security invoker set search_path='' as $$
  select case when bool_and(coalesce(e->>'quantita','') ~ '^[0-9]+([.,][0-9]+)?$')
              then sum(replace(e->>'quantita',',','.')::numeric) end,
         jsonb_agg(distinct jsonb_build_array(e->>'article_family_id',e->>'fase_id',e->>'provenienza',e->>'fornitore')
                   order by jsonb_build_array(e->>'article_family_id',e->>'fase_id',e->>'provenienza',e->>'fornitore'))
  from jsonb_array_elements(case when jsonb_typeof(p_righe)='array' then p_righe else '[]'::jsonb end) e
  where nullif(e->>'order_item_id','') is null and nullif(e->>'stock_item_id','') is null
    and coalesce(e->>'provenienza','')<>'consumo' and coalesce(e->>'da_furgone','false')<>'true'
    and lower(coalesce(nullif(btrim(e->>'nome'),''),nullif(btrim(e->>'descrizione'),'')))
      ||'|'||lower(coalesce(nullif(e->>'unita',''),e->>'unita_misura',''))=p_chiave
$$;

-- Eseguito nella stessa transazione del movimento o della bolla. Se il rapportino è cambiato
-- o l'uscita invade una riserva, fallisce anche l'operazione a monte.
create or replace function private.verifica_regolarizzazione_materiale() returns trigger
language plpgsql security invoker set search_path='' as $$
declare r public.campo_rapportini; gruppo record;
begin
  if new.ignorato then return new; end if;
  select * into strict r from public.campo_rapportini where id=new.rapportino_id for update;
  select * into gruppo from private.materiali_rapportino_gruppo(r.materiali_usati,new.chiave);
  if r.annullato_at is not null or r.stato is distinct from 'approvato' or gruppo.identita is null then
    raise exception 'Rapportino cambiato. Aggiorna i materiali.' using errcode='PT409';
  end if;
  if jsonb_array_length(gruppo.identita)<>1 or gruppo.identita->0->>2='cliente' then
    raise exception 'Verifica le origini dei materiali. Le forniture del cliente non sono acquisti aziendali.';
  end if;
  if new.movimento_id is not null then
    select m.quantity into new.quantita_netta from public.warehouse_movements m
      join public.warehouse_stock s on s.id=m.stock_item_id and s.company_id=m.company_id
      where m.id=new.movimento_id and m.company_id=r.company_id and m.order_id=r.order_id
        and m.movement_type='scarico' and s.quantity>=coalesce(s.quantity_reserved,0)
        and m.warehouse_id is not distinct from s.warehouse_id;
    if not found then raise exception 'Verifica il deposito e le quantità riservate.' using errcode='23514'; end if;
  end if;
  return new;
end $$;
drop trigger if exists verifica_regolarizzazione_materiale on public.rapportino_materiali_regolarizzati;
create trigger verifica_regolarizzazione_materiale before insert on public.rapportino_materiali_regolarizzati
for each row execute function private.verifica_regolarizzazione_materiale();

create or replace function public.rapportino_scarichi_ripristina() returns trigger
language plpgsql security definer set search_path='' as $$
declare x record; prima record; dopo record; rientro numeric; mantiene boolean;
begin
  if new.annullato_at is null and new.stato is distinct from 'rifiutato' and new.materiali_usati is not distinct from old.materiali_usati
      and new.order_id is not distinct from old.order_id then return null; end if;
  for x in select g.chiave,coalesce(g.quantita_netta,m.quantity) as netta,m.stock_item_id,m.unit_cost,
                  m.warehouse_id,m.order_id,m.order_item_id,m.phase_id,m.company_id,m.id
      from public.rapportino_materiali_regolarizzati g join public.warehouse_movements m on m.id=g.movimento_id
      where g.rapportino_id=new.id and m.movement_type='scarico'
      order by m.stock_item_id,g.chiave for update of g loop
    if x.company_id is distinct from new.company_id or x.order_id is distinct from old.order_id then
      raise exception 'Origine dello scarico non coerente' using errcode='23514';
    end if;
    select * into prima from private.materiali_rapportino_gruppo(old.materiali_usati,x.chiave);
    if prima.identita is null and new.annullato_at is null then
      raise exception 'Scarico storico senza materiale identificabile. Verifica prima di modificare il rapportino.';
    end if;
    select * into dopo from private.materiali_rapportino_gruppo(new.materiali_usati,x.chiave);
    mantiene:=new.annullato_at is null and new.stato is distinct from 'rifiutato' and new.order_id=old.order_id and dopo.identita is not null
      and dopo.identita=prima.identita;
    if mantiene and dopo.q is not distinct from prima.q then continue; end if;
    -- Riduzione univoca solo a parità di unità e di quantità iniziale. Per aumenti,
    -- sostituzioni o confezioni diverse l'ufficio riconferma il prelievo.
    mantiene:=coalesce(mantiene and prima.q=x.netta and dopo.q>0 and dopo.q<x.netta
      and trunc(dopo.q)=dopo.q and exists(select 1 from public.warehouse_stock s where s.id=x.stock_item_id
        and s.company_id=x.company_id and lower(s.unita_misura)=substring(x.chiave from '[^|]+$')),false);
    rientro:=case when mantiene then x.netta-dopo.q else x.netta end;
    update public.warehouse_stock set quantity=quantity+rientro,updated_at=now()
      where id=x.stock_item_id and company_id=x.company_id and warehouse_id is not distinct from x.warehouse_id;
    if not found then raise exception 'Deposito di origine cambiato: verifica lo scarico.'; end if;
    insert into public.warehouse_movements(stock_item_id,movement_type,quantity,notes,performed_by,order_id,
      company_id,warehouse_id,unit_cost,rientro_commessa,order_item_id,phase_id)
    values(x.stock_item_id,'carico',rientro,'Rientro da rapportino '||new.id||' · movimento '||x.id,
      auth.uid(),x.order_id,x.company_id,x.warehouse_id,x.unit_cost,true,x.order_item_id,x.phase_id);
    if mantiene then
      update public.rapportino_materiali_regolarizzati set quantita_netta=dopo.q where rapportino_id=new.id and chiave=x.chiave;
    else
      delete from public.rapportino_materiali_regolarizzati where rapportino_id=new.id and chiave=x.chiave;
    end if;
  end loop;
  return null;
end $$;
revoke all on function public.rapportino_scarichi_ripristina() from public,anon,authenticated;
drop trigger if exists trg_rapportino_scarichi_ripristina on public.campo_rapportini;
create trigger trg_rapportino_scarichi_ripristina after update of annullato_at,materiali_usati,order_id,stato
on public.campo_rapportini for each row execute function public.rapportino_scarichi_ripristina();
