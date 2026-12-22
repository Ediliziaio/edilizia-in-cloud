-- Costruire per affittare (docs/piano-nuovi-tipi-di-commessa.md, tappa 7).
-- NON applicata: si applica con apply_migration e si riallinea la versione prima del push.
--
-- Un'unità libera può essere in affitto invece che in vendita: chi c'è dentro, canone al mese e scadenza.
-- Non è uno stato di vendita nuovo: chi compra può comprare anche un'unità affittata, e i conti delle vendite non cambiano.
-- La tabella è chiusa al browser. La leggono e la scrivono solo le funzioni qui sotto; il canone solo per chi vede gli importi.
set local lock_timeout = '3s';

create table if not exists public.unita_affitti (
  order_id uuid primary key references public.orders(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  inquilino text,
  canone_mensile numeric(12,2) not null check (canone_mensile > 0),
  dal date,
  scadenza date,
  updated_at timestamptz not null default now(),
  constraint unita_affitti_date check (dal is null or scadenza is null or scadenza >= dal)
);
create index if not exists unita_affitti_company_idx on public.unita_affitti (company_id);
alter table public.unita_affitti enable row level security;
revoke all on public.unita_affitti from public, anon, authenticated;

-- Le unità di una commessa generale, oppure di tutta l'azienda (per il cruscotto).
create or replace function public.unita_affitti_leggi(p_generale uuid default null, p_azienda uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_azienda uuid;
begin
  if p_generale is null then
    v_azienda := p_azienda;
  else
    select o.company_id into v_azienda from public.orders o
     where o.id = p_generale and o.deleted_at is null and private.office_visible_order(o.id);
  end if;
  if auth.uid() is null or v_azienda is null or public.utente_bloccato() or public.utente_e_cliente_esterno()
     or not public.has_permission_for_company(auth.uid(), 'can_view_orders', v_azienda) then
    return '[]'::jsonb;
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('order_id', a.order_id, 'inquilino', a.inquilino, 'dal', a.dal, 'scadenza', a.scadenza,
                            'canone', case when (private.office_order_rights(a.order_id) ->> 'amounts')::boolean then a.canone_mensile end))
                     from public.unita_affitti a join public.orders f on f.id = a.order_id
                    where (p_generale is null or f.commessa_generale_id = p_generale) and f.company_id = v_azienda and a.company_id = v_azienda and f.deleted_at is null
                      and private.office_visible_order(f.id)), '[]'::jsonb);
end $$;
revoke all on function public.unita_affitti_leggi(uuid, uuid) from public, anon;
grant execute on function public.unita_affitti_leggi(uuid, uuid) to authenticated;

-- p_canone null: l'unità non è più in affitto.
create or replace function public.unita_affitto_salva(p_order_id uuid, p_canone numeric, p_inquilino text default null, p_dal date default null, p_scadenza date default null)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_azienda uuid;
begin
  select u.company_id into v_azienda
    from public.unita_immobiliari u join public.orders o on o.id = u.order_id and o.deleted_at is null
   where u.order_id = p_order_id and (u.divisa_il is null or p_canone is null) and private.office_visible_order(o.id);
  if auth.uid() is null or v_azienda is null or public.utente_bloccato()
     or not public.has_permission_for_company(auth.uid(), 'can_edit_orders', v_azienda)
     or private.commercial_rpc_restricted(v_azienda, array[p_order_id])
     or not coalesce((private.office_order_rights(p_order_id) ->> 'amounts')::boolean, false) then
    raise exception 'Non hai il permesso di cambiare l''affitto di questa unità.' using errcode = '42501';
  end if;
  if p_canone is null then
    delete from public.unita_affitti where order_id = p_order_id;
    return;
  end if;
  if p_canone <= 0 or p_canone > 9999999 then
    raise exception 'Scrivi il canone al mese.' using errcode = '22023';
  end if;
  if p_dal is not null and p_scadenza is not null and p_scadenza < p_dal then
    raise exception 'La scadenza viene prima dell''inizio dell''affitto.' using errcode = '22023';
  end if;
  insert into public.unita_affitti (order_id, company_id, inquilino, canone_mensile, dal, scadenza)
  values (p_order_id, v_azienda, left(nullif(btrim(p_inquilino), ''), 200), round(p_canone, 2), p_dal, p_scadenza)
  on conflict (order_id) do update set inquilino = excluded.inquilino, canone_mensile = excluded.canone_mensile, dal = excluded.dal, scadenza = excluded.scadenza, updated_at = now();
end $$;
revoke all on function public.unita_affitto_salva(uuid, numeric, text, date, date) from public, anon;
grant execute on function public.unita_affitto_salva(uuid, numeric, text, date, date) to authenticated;
