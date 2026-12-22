-- Manutenzioni nelle commesse: tappa 3b (docs/piano-nuovi-tipi-di-commessa.md).
-- IN ATTESA: non applicata. Va dopo 20291231200000. Si applica con apply_migration e si riallinea la versione.
--
-- 1. Un contratto può valere per tutta la commessa del cliente, non solo per una cosa.
-- 2. Compreso o extra: quante visite all'anno copre, quante se ne sono usate.
-- 3. Canoni da fatturare, periodo per periodo. La fattura la crea sempre una persona, in bozza.
-- 4. Rinnovo con lo storico: i canoni di prima restano quelli di prima.
-- 5. Il conto della commessa: canoni ed extra fatturati contro i costi degli interventi.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- 1. ----------------------------------------------------------------------------------------------
alter table public.contratti_manutenzione alter column impianto_id drop not null;
alter table public.contratti_manutenzione
  add column if not exists commessa_generale_id uuid,
  add column if not exists visite_comprese smallint,
  add column if not exists canoni_fatturati_fino date;
comment on column public.contratti_manutenzione.commessa_generale_id is
  'Valorizzata = il contratto vale per tutte le manutenzioni della commessa. Vuota = solo per impianto_id.';
comment on column public.contratti_manutenzione.visite_comprese is
  'Visite comprese nel canone in un anno di contratto. Vuota = tutte.';
comment on column public.contratti_manutenzione.canoni_fatturati_fino is
  'I canoni sono già stati fatturati altrove fino a questo giorno compreso: non si propongono.';
alter table public.contratti_manutenzione drop constraint if exists contratti_manutenzione_commessa_generale_fkey;
alter table public.contratti_manutenzione add constraint contratti_manutenzione_commessa_generale_fkey
  foreign key (commessa_generale_id) references public.orders(id) on delete set null;
alter table public.contratti_manutenzione drop constraint if exists contratti_manutenzione_visite_comprese;
alter table public.contratti_manutenzione add constraint contratti_manutenzione_visite_comprese
  check (visite_comprese between 0 and 1000);
create unique index if not exists contratti_manutenzione_uno_attivo_per_commessa
  on public.contratti_manutenzione (commessa_generale_id) where commessa_generale_id is not null and stato = 'attivo';

create or replace function private.manutenzione_contratto_coerente() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' and new.impianto_id is null and new.commessa_generale_id is null then
    raise exception 'Scegli la manutenzione o la commessa a cui vale il contratto.' using errcode = '23514';
  end if;
  if new.commessa_generale_id is not null and not exists (
    select 1 from public.orders m join public.commesse_generali g on g.order_id = m.id
     where m.id = new.commessa_generale_id and m.company_id = new.company_id and m.deleted_at is null
       and g.modello = 'manutenzione' and m.customer_id = new.customer_id
  ) then
    raise exception 'Questo contratto e questa commessa non sono dello stesso cliente.' using errcode = '23514';
  end if;
  -- Vale per tutte: non resta legato a una cosa sola, che cancellata se lo porterebbe via.
  if new.commessa_generale_id is not null then new.impianto_id := null; end if;
  return new;
end $$;
revoke all on function private.manutenzione_contratto_coerente() from public, anon, authenticated;
drop trigger if exists manutenzione_contratto_coerente on public.contratti_manutenzione;
create trigger manutenzione_contratto_coerente
  before insert or update of commessa_generale_id, impianto_id, customer_id, company_id on public.contratti_manutenzione
  for each row execute function private.manutenzione_contratto_coerente();

-- Nel cestino non deve finire una commessa col contratto ancora vivo: non lo si vedrebbe più.
create or replace function private.manutenzione_commessa_con_contratto() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_nome text;
begin
  select c.nome_contratto into v_nome from public.contratti_manutenzione c
   where c.commessa_generale_id = new.id and coalesce(c.stato, 'attivo') <> 'terminato' limit 1;
  if v_nome is not null then
    raise exception 'Il contratto «%» vale per tutta la commessa: prima chiudilo, oppure legalo a una manutenzione sola.', v_nome
      using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function private.manutenzione_commessa_con_contratto() from public, anon, authenticated;
drop trigger if exists manutenzione_commessa_con_contratto on public.orders;
create trigger manutenzione_commessa_con_contratto before update of deleted_at on public.orders
  for each row when (new.di_manutenzione and new.workflow_kind = 'generale' and old.deleted_at is null and new.deleted_at is not null)
  execute function private.manutenzione_commessa_con_contratto();

-- Le manutenzioni coperte da un contratto.
create or replace function private.manutenzione_coperte(p_contratto uuid) returns setof uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select i.id
    from public.contratti_manutenzione c
    join public.impianti_cliente i on i.company_id = c.company_id
    left join public.orders s on s.id = i.commessa_manutenzione_id and s.deleted_at is null
   where c.id = p_contratto
     and case when c.commessa_generale_id is null then i.id = c.impianto_id
              else s.commessa_generale_id = c.commessa_generale_id end
$$;
revoke all on function private.manutenzione_coperte(uuid) from public, anon, authenticated;

-- 2. ----------------------------------------------------------------------------------------------
create or replace function private.manutenzione_copertura(p_impianto uuid, p_giorno date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  c record;
  v_da date;
  v_usate integer;
begin
  select k.* into c
    from public.impianti_cliente i
    left join public.orders s on s.id = i.commessa_manutenzione_id and s.deleted_at is null
    join public.contratti_manutenzione k on k.company_id = i.company_id
     and (k.commessa_generale_id = s.commessa_generale_id or (k.commessa_generale_id is null and k.impianto_id = i.id))
   where i.id = p_impianto and k.stato = 'attivo' and k.data_inizio <= p_giorno
     and (k.data_scadenza is null or k.data_scadenza >= p_giorno or k.rinnovo_automatico)
   order by (k.commessa_generale_id is not null) desc, k.data_inizio desc, k.id limit 1;
  if not found then return null; end if;
  -- L'anno del contratto, non quello del calendario.
  v_da := (c.data_inizio + make_interval(years => extract(year from age(p_giorno, c.data_inizio))::int))::date;
  select count(*) into v_usate from public.tickets t
   where t.company_id = c.company_id and t.impianto_id in (select private.manutenzione_coperte(c.id))
     and t.a_pagamento is not true and t.motivo_gratuito = 'contratto_manutenzione'
     and t.status::text not in ('annullato', 'preventivo_rifiutato')
     and coalesce(t.data_intervento_effettiva::date, t.data_intervento_prevista::date, t.serve_entro::date, t.created_at::date) >= v_da
     and coalesce(t.data_intervento_effettiva::date, t.data_intervento_prevista::date, t.serve_entro::date, t.created_at::date) < (v_da + interval '1 year')::date;
  return jsonb_build_object('contratto_id', c.id, 'nome', c.nome_contratto, 'tutta', c.commessa_generale_id is not null,
    'comprese', c.visite_comprese, 'usate', v_usate, 'compreso', c.visite_comprese is null or v_usate < c.visite_comprese);
end $$;
revoke all on function private.manutenzione_copertura(uuid, date) from public, anon, authenticated;

-- Senza importi: serve a chi apre un intervento, anche se non vede i soldi.
create or replace function public.manutenzione_copertura(p_impianto uuid, p_giorno date default null) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno() or not exists (
    select 1 from public.impianti_cliente i where i.id = p_impianto and i.company_id = public.get_my_company_id()
  ) then
    return null;
  end if;
  return private.manutenzione_copertura(p_impianto, coalesce(p_giorno, (now() at time zone 'Europe/Rome')::date));
end $$;
revoke all on function public.manutenzione_copertura(uuid, date) from public, anon;
grant execute on function public.manutenzione_copertura(uuid, date) to authenticated, service_role;

-- Le visite programmate nascono «comprese nel contratto», finché ce ne sono. Chi le apre può cambiare.
create or replace function private.manutenzione_visita_compresa() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if (private.manutenzione_copertura(new.impianto_id,
        coalesce(new.data_intervento_prevista::date, new.serve_entro::date, (now() at time zone 'Europe/Rome')::date)) ->> 'compreso')::boolean then
    new.motivo_gratuito := 'contratto_manutenzione';
  end if;
  return new;
end $$;
revoke all on function private.manutenzione_visita_compresa() from public, anon, authenticated;
drop trigger if exists manutenzione_visita_compresa on public.tickets;
create trigger manutenzione_visita_compresa before insert on public.tickets
  for each row when (new.piano_visita_id is not null and new.impianto_id is not null
                     and new.a_pagamento is not true and new.motivo_gratuito is null)
  execute function private.manutenzione_visita_compresa();

-- Le visite si preparano se almeno un contratto attivo copre la cosa, il suo o quello della commessa.
-- Contratti sospesi, cessati o scaduti e nessuno attivo: non si preparano. Senza contratto, come prima.
do $$
declare
  v_prima text;
  v_dopo text;
begin
  select pg_get_functiondef(p.oid) into v_prima from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.proname = 'manutenzione_prepara_visite';
  if v_prima like '%commessa_generale_id%' then return; end if;
  v_dopo := replace(v_prima, 'and (c.id is null or (c.stato = ''attivo''
            and (c.data_scadenza is null or c.rinnovo_automatico or c.data_scadenza >= p.prossima_scadenza)))',
      'and (exists (
             select 1 from public.contratti_manutenzione k
              where k.company_id = p.company_id and k.stato = ''attivo''
                and (k.data_scadenza is null or k.rinnovo_automatico or k.data_scadenza >= p.prossima_scadenza)
                and (k.id = c.id or k.impianto_id = i.id or k.commessa_generale_id = (
                  select s.commessa_generale_id from public.orders s where s.id = i.commessa_manutenzione_id and s.deleted_at is null)))
            or (c.id is null and not exists (
             select 1 from public.orders s join public.contratti_manutenzione k on k.commessa_generale_id = s.commessa_generale_id
              where s.id = i.commessa_manutenzione_id and s.deleted_at is null)))');
  if v_dopo is null or v_dopo = v_prima then
    raise exception 'manutenzione_prepara_visite è cambiata: guardare il contratto della commessa a mano.';
  end if;
  execute v_dopo;
end $$;

-- 4. (prima dei canoni, che ne leggono lo storico) -------------------------------------------------
create table if not exists public.manutenzione_rinnovi (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  contratto_id uuid not null references public.contratti_manutenzione(id) on delete cascade,
  scadenza_prima date not null,
  scadenza_dopo date not null,
  canone_prima numeric not null,
  canone_dopo numeric not null,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  check (scadenza_dopo > scadenza_prima),
  unique (contratto_id, scadenza_prima)
);
create index if not exists manutenzione_rinnovi_azienda_idx on public.manutenzione_rinnovi (company_id);
alter table public.manutenzione_rinnovi enable row level security;
revoke all on public.manutenzione_rinnovi from public, anon, authenticated;
grant select on public.manutenzione_rinnovi to authenticated;
grant all on public.manutenzione_rinnovi to service_role;
drop policy if exists manutenzione_rinnovi_leggi on public.manutenzione_rinnovi;
create policy manutenzione_rinnovi_leggi on public.manutenzione_rinnovi for select to authenticated using (
  company_id = (select public.get_my_company_id()) and not (select public.utente_e_cliente_esterno())
  and not (select public.utente_bloccato()) and not (select public.e_solo_campo()));

create or replace function public.manutenzione_rinnova_contratto(
  p_contratto uuid, p_scadenza_attuale date, p_scadenza date, p_canone numeric
) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  c public.contratti_manutenzione%rowtype;
begin
  select * into c from public.contratti_manutenzione where id = p_contratto for update;
  if not found or auth.uid() is null or c.company_id is distinct from public.get_my_company_id()
     or public.utente_sola_lettura(c.company_id) or public.utente_bloccato() or public.e_solo_campo()
     or not (public.has_permission_for_company(auth.uid(), 'can_edit_orders', c.company_id)
             or public.has_permission_for_company(auth.uid(), 'can_edit_tickets', c.company_id)) then
    raise exception 'Non hai il permesso di rinnovare questo contratto.' using errcode = '42501';
  end if;
  if c.stato is distinct from 'attivo' then
    raise exception 'Si rinnova solo un contratto attivo.' using errcode = '23514';
  end if;
  -- Due clic, o due persone insieme: il secondo non deve aggiungere un altro anno.
  if c.data_scadenza is null or c.data_scadenza is distinct from p_scadenza_attuale then
    raise exception 'Il contratto è già stato cambiato: riapri la pagina e controlla la scadenza.' using errcode = '40001';
  end if;
  if p_scadenza is null or p_scadenza <= c.data_scadenza then
    raise exception 'La nuova scadenza deve venire dopo quella di adesso.' using errcode = '22023';
  end if;
  if p_canone is null or p_canone < 0 then
    raise exception 'Il canone non è un importo valido.' using errcode = '22023';
  end if;
  insert into public.manutenzione_rinnovi (company_id, contratto_id, scadenza_prima, scadenza_dopo, canone_prima, canone_dopo)
  values (c.company_id, c.id, c.data_scadenza, p_scadenza, c.importo_canone, p_canone);
  update public.contratti_manutenzione set data_scadenza = p_scadenza, importo_canone = p_canone where id = c.id;
end $$;
revoke all on function public.manutenzione_rinnova_contratto(uuid, date, date, numeric) from public, anon;
grant execute on function public.manutenzione_rinnova_contratto(uuid, date, date, numeric) to authenticated, service_role;

-- 3. ----------------------------------------------------------------------------------------------
-- I periodi già iniziati dei contratti attivi, senza una fattura. Una bozza buttata nel cestino non
-- conta: il periodo torna da fatturare. I periodi partono dall'inizio del contratto; se l'ultima
-- fattura non finisce dove finisce un periodo (si è passati da un mese a un anno, o la data è stata
-- scelta a mano), quelli dopo ripartono dal giorno dopo: niente si perde e niente si fattura due volte.
create or replace function public.manutenzione_canoni_da_fatturare(
  p_azienda uuid, p_macro uuid default null, p_oggi date default null
) returns table (contratto_id uuid, nome_contratto text, cliente_id uuid, cliente text, impianto_id uuid,
                 macro_id uuid, dal date, al date, importo numeric)
language sql stable security invoker set search_path = public, pg_temp as $$
  with oggi as (select coalesce(p_oggi, (now() at time zone 'Europe/Rome')::date) as d),
  contratti as (
    select c.*, coalesce(c.commessa_generale_id, s.commessa_generale_id) as macro,
           case c.tipo_fatturazione when 'mensile' then 1 when 'trimestrale' then 3 when 'semestrale' then 6 else 12 end as mesi
      from public.contratti_manutenzione c
      left join public.impianti_cliente i on i.id = c.impianto_id
      left join public.orders s on s.id = i.commessa_manutenzione_id and s.deleted_at is null
     where c.company_id = p_azienda and p_azienda = public.get_my_company_id()
       and public.has_permission(auth.uid(), 'can_view_billing')
       and c.stato = 'attivo' and c.importo_canone > 0
  )
  select c.id, c.nome_contratto, c.customer_id,
         coalesce(nullif(btrim(p.business_name), ''), nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), '')),
         c.impianto_id, c.macro, x.dal,
         least(x.fine, coalesce(c.data_scadenza, x.fine)),
         coalesce((select r.canone_prima from public.manutenzione_rinnovi r
                    where r.contratto_id = c.id and r.scadenza_prima > x.dal
                    order by r.scadenza_prima limit 1), c.importo_canone)
    from contratti c
    cross join oggi
    cross join lateral (
      select greatest(max(f.periodo_al), case when c.canoni_fatturati_fino >= c.data_inizio then c.canoni_fatturati_fino end) + 1 as giorno
        from public.manutenzione_fatture_canone f join public.documenti_fiscali d on d.id = f.documento_id
       where f.contratto_id = c.id and f.periodo_al >= c.data_inizio
         and (d.deleted_at is null or d.stato not in ('bozza', 'annullata'))) dopo
    cross join lateral (
      select case when dopo.giorno is null or exists (
               select 1 from generate_series(0, 1200 / c.mesi) g
                where (c.data_inizio + make_interval(months => g * c.mesi))::date = dopo.giorno) then c.data_inizio
             else dopo.giorno end as giorno) parte
    cross join lateral generate_series(0, 1200 / c.mesi) n
    cross join lateral (select (parte.giorno + make_interval(months => n * c.mesi))::date as dal,
                               (parte.giorno + make_interval(months => (n + 1) * c.mesi))::date - 1 as fine) x
    left join public.profiles p on p.id = c.customer_id
   where x.dal <= oggi.d
     and (c.data_scadenza is null or x.dal < c.data_scadenza)
     and (c.canoni_fatturati_fino is null or x.dal > c.canoni_fatturati_fino)
     and (p_macro is null or c.macro = p_macro)
     and not exists (
       select 1 from public.manutenzione_fatture_canone f join public.documenti_fiscali d on d.id = f.documento_id
        where f.contratto_id = c.id and f.periodo_dal <= x.fine and f.periodo_al >= x.dal
          and (d.deleted_at is null or d.stato not in ('bozza', 'annullata')))
   order by x.dal, c.nome_contratto, c.id
$$;
revoke all on function public.manutenzione_canoni_da_fatturare(uuid, uuid, date) from public, anon;
grant execute on function public.manutenzione_canoni_da_fatturare(uuid, uuid, date) to authenticated, service_role;

-- Il periodo di una bozza cancellata si libera (cestinandola l'app la segna «annullata»). Una fattura
-- emessa non si libera mai da qui.
create or replace function private.manutenzione_libera_canone(p_contratto uuid, p_dal date, p_al date) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from public.contratti_manutenzione c where c.id = p_contratto and c.company_id = public.get_my_company_id())
     or public.has_permission(auth.uid(), 'can_view_billing') is not true then
    return;
  end if;
  delete from public.manutenzione_fatture_canone f using public.documenti_fiscali d
   where f.contratto_id = p_contratto and f.periodo_dal <= p_al and f.periodo_al >= p_dal
     and d.id = f.documento_id and d.deleted_at is not null and d.stato in ('bozza', 'annullata');
end $$;
revoke all on function private.manutenzione_libera_canone(uuid, date, date) from public, anon;
grant execute on function private.manutenzione_libera_canone(uuid, date, date) to authenticated;

do $$
declare
  v_prima text := pg_get_functiondef('public.manutenzione_crea_fattura_canone(uuid,date,date,jsonb)'::regprocedure);
  v_dopo text;
  v_cerca constant text := 'raise exception ''Il periodo precede l’inizio del contratto''; end if;';
begin
  if v_prima like '%manutenzione_libera_canone%' then return; end if;
  v_dopo := replace(v_prima, v_cerca, v_cerca || '
 if p_dal > v_contratto.data_scadenza then raise exception ''Il contratto è scaduto il %: rinnovalo prima di fatturare questo periodo'', to_char(v_contratto.data_scadenza, ''DD/MM/YYYY''); end if;
 perform private.manutenzione_libera_canone(p_contratto, p_dal, p_al);');
  if v_dopo = v_prima then
    raise exception 'manutenzione_crea_fattura_canone è cambiata: aggiornarla a mano.';
  end if;
  execute v_dopo;
end $$;

-- 5. ----------------------------------------------------------------------------------------------
-- Ogni euro una volta: i canoni dalle fatture collegate, gli extra dalla fattura dell'intervento (o
-- dall'incasso, se non c'è fattura), i costi dalle sottocommesse. I lavori fuori contratto hanno il
-- loro margine, nella loro commessa, e qui non entrano.
create or replace function public.manutenzione_conto(p_macro uuid, p_dal date, p_al date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_azienda uuid;
  v_canoni numeric;
  v_bozze numeric;
  v_extra numeric;
  v_costi numeric;
begin
  select o.company_id into v_azienda from public.orders o join public.commesse_generali g on g.order_id = o.id
   where o.id = p_macro and g.modello = 'manutenzione' and o.deleted_at is null;
  if v_azienda is null or auth.uid() is null or v_azienda is distinct from public.get_my_company_id()
     or public.utente_bloccato() or public.utente_e_cliente_esterno()
     or public.has_permission(auth.uid(), 'can_view_billing') is not true
     or public.has_permission(auth.uid(), 'can_view_costs') is not true
     or private.commercial_rpc_restricted(v_azienda, array[p_macro]) then
    return null;
  end if;

  select coalesce(sum(d.imponibile_totale) filter (where d.stato <> 'bozza'), 0),
         coalesce(sum(d.imponibile_totale) filter (where d.stato = 'bozza'), 0)
    into v_canoni, v_bozze
    from public.manutenzione_fatture_canone f
    join public.contratti_manutenzione c on c.id = f.contratto_id
    join public.documenti_fiscali d on d.id = f.documento_id
    left join public.impianti_cliente i on i.id = c.impianto_id
    left join public.orders s on s.id = i.commessa_manutenzione_id and s.deleted_at is null
   where c.company_id = v_azienda and coalesce(c.commessa_generale_id, s.commessa_generale_id) = p_macro
     and d.deleted_at is null and d.stato not in ('annullata', 'stornata') and d.data_emissione between p_dal and p_al;

  -- Una fattura può coprire più interventi: si conta una volta.
  with extra as (
    select distinct on (coalesce(d.id, t.id))
           case when d.id is not null then d.imponibile_totale else coalesce(t.importo_finale, t.importo_preventivato) end as importo
      from public.tickets t
      join public.impianti_cliente i on i.id = t.impianto_id
      join public.orders s on s.id = i.commessa_manutenzione_id and s.deleted_at is null and s.commessa_generale_id = p_macro
      left join public.documenti_fiscali d on d.id = t.documento_fiscale_id and d.deleted_at is null
     where t.company_id = v_azienda and t.a_pagamento
       and case when d.id is not null then d.stato not in ('bozza', 'annullata', 'stornata') and d.data_emissione between p_dal and p_al
                else t.pagato and t.data_pagamento::date between p_dal and p_al end
     order by coalesce(d.id, t.id))
  select coalesce(sum(importo), 0) into v_extra from extra;

  select coalesce(sum(k.amount), 0) into v_costi
    from public.company_costs k join public.orders s on s.id = k.order_id
   where s.commessa_generale_id = p_macro and s.di_manutenzione and s.deleted_at is null and k.annullato_il is null
     and coalesce(k.documento_data, k.due_date, k.created_at::date) between p_dal and p_al;

  return jsonb_build_object('canoni', v_canoni, 'bozze', v_bozze, 'extra', v_extra, 'costi', v_costi);
end $$;
revoke all on function public.manutenzione_conto(uuid, date, date) from public, anon;
grant execute on function public.manutenzione_conto(uuid, date, date) to authenticated, service_role;
notify pgrst, 'reload schema';
