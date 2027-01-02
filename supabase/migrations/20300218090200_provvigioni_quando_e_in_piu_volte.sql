-- Quando si paga una provvigione lo decide ogni azienda, e per il singolo venditore si può cambiare. Si può pagare in più
-- volte. Chi non sceglie niente resta come oggi: pagabile subito, tutta insieme. Nessuna riga esistente viene riscritta.
-- Va applicata prima del codice dell'app che la usa, e dopo 20300218090000.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- 1. Le regole ------------------------------------------------------------------------------------------------------------
create table if not exists public.regole_provvigioni (
  company_id uuid primary key references public.companies(id) on delete cascade,
  quando_si_paga text not null default 'contratto' check (quando_si_paga in ('contratto', 'incassi', 'saldo', 'fine_lavori')),
  updated_at timestamptz not null default now()
);
alter table public.regole_provvigioni enable row level security;
revoke all on public.regole_provvigioni from public, anon, authenticated;
grant select, insert, update on public.regole_provvigioni to authenticated;
grant all on public.regole_provvigioni to service_role;
drop policy if exists regole_provvigioni_lettura on public.regole_provvigioni;
create policy regole_provvigioni_lettura on public.regole_provvigioni for select to authenticated
  using (company_id = (select public.get_user_company_id((select auth.uid()))) and not (select public.utente_e_cliente_esterno()));
drop policy if exists regole_provvigioni_gestione on public.regole_provvigioni;
create policy regole_provvigioni_gestione on public.regole_provvigioni for all to authenticated
  using ((select public.has_role((select auth.uid()), 'super_admin'::public.app_role))
    or ((select public.has_role((select auth.uid()), 'company_admin'::public.app_role)) and company_id = (select public.get_user_company_id((select auth.uid())))))
  with check ((select public.has_role((select auth.uid()), 'super_admin'::public.app_role))
    or ((select public.has_role((select auth.uid()), 'company_admin'::public.app_role)) and company_id = (select public.get_user_company_id((select auth.uid())))));
drop policy if exists blocco_utente_bloccato on public.regole_provvigioni;
create policy blocco_utente_bloccato on public.regole_provvigioni as restrictive for all to authenticated
  using (not (select public.utente_bloccato())) with check (not (select public.utente_bloccato()));
drop trigger if exists sola_lettura on public.regole_provvigioni;
create trigger sola_lettura before insert or update or delete on public.regole_provvigioni
  for each row execute function public.blocca_scrittura_sola_lettura();

-- Vuoto = come l'azienda. Sulla commessa vuoto = assegnata prima di questa regola, cioè pagabile subito.
alter table public.salespeople add column if not exists quando_si_paga text
  check (quando_si_paga in ('contratto', 'incassi', 'saldo', 'fine_lavori'));
alter table public.salespeople add column if not exists rapporto text check (rapporto in ('esterno', 'dipendente'));
alter table public.order_salespeople add column if not exists quando_si_paga text
  check (quando_si_paga in ('contratto', 'incassi', 'saldo', 'fine_lavori'));

-- La commessa tiene la regola con cui è nata: cambiare le impostazioni dopo non tocca le provvigioni già assegnate.
create or replace function private.provvigione_prende_la_regola() returns trigger
language plpgsql security definer set search_path to '' as $f$
begin
  new.quando_si_paga := coalesce(new.quando_si_paga,
    (select s.quando_si_paga from public.salespeople s where s.id = new.salesperson_id),
    (select r.quando_si_paga from public.orders o join public.regole_provvigioni r on r.company_id = o.company_id where o.id = new.order_id),
    'contratto');
  return new;
end $f$;
revoke all on function private.provvigione_prende_la_regola() from public, anon, authenticated;
drop trigger if exists provvigione_prende_la_regola on public.order_salespeople;
create trigger provvigione_prende_la_regola before insert on public.order_salespeople
  for each row execute function private.provvigione_prende_la_regola();

-- 2. I pagamenti ----------------------------------------------------------------------------------------------------------
create table if not exists public.provvigioni_pagamenti (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  order_salesperson_id uuid not null references public.order_salespeople(id) on delete cascade,
  importo numeric(12,2) not null check (importo > 0),
  data date not null default current_date,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists provvigioni_pagamenti_provvigione on public.provvigioni_pagamenti(order_salesperson_id);
create index if not exists provvigioni_pagamenti_azienda on public.provvigioni_pagamenti(company_id);
alter table public.provvigioni_pagamenti enable row level security;
revoke all on public.provvigioni_pagamenti from public, anon, authenticated;
grant select, insert, delete on public.provvigioni_pagamenti to authenticated;
grant all on public.provvigioni_pagamenti to service_role;
-- Li legge chi legge la provvigione e li scrive chi può modificarla: le regole sono quelle di order_salespeople.
drop policy if exists provvigioni_pagamenti_lettura on public.provvigioni_pagamenti;
create policy provvigioni_pagamenti_lettura on public.provvigioni_pagamenti for select to authenticated
  using (exists (select 1 from public.order_salespeople s where s.id = order_salesperson_id));
drop policy if exists provvigioni_pagamenti_inserimento on public.provvigioni_pagamenti;
create policy provvigioni_pagamenti_inserimento on public.provvigioni_pagamenti for insert to authenticated
  with check (exists (select 1 from public.order_salespeople s where s.id = order_salesperson_id
    and public.commercial_ancestor_access(null::uuid, to_jsonb(s), 'edit'))
    and ((select public.has_role((select auth.uid()), 'super_admin'::public.app_role))
      or ((select public.has_role((select auth.uid()), 'company_admin'::public.app_role)) and company_id = (select public.get_user_company_id((select auth.uid()))))));
drop policy if exists provvigioni_pagamenti_rimozione on public.provvigioni_pagamenti;
create policy provvigioni_pagamenti_rimozione on public.provvigioni_pagamenti for delete to authenticated
  using (exists (select 1 from public.order_salespeople s where s.id = order_salesperson_id
    and public.commercial_ancestor_access(null::uuid, to_jsonb(s), 'edit'))
    and ((select public.has_role((select auth.uid()), 'super_admin'::public.app_role))
      or ((select public.has_role((select auth.uid()), 'company_admin'::public.app_role)) and company_id = (select public.get_user_company_id((select auth.uid()))))));
drop policy if exists blocco_utente_bloccato on public.provvigioni_pagamenti;
create policy blocco_utente_bloccato on public.provvigioni_pagamenti as restrictive for all to authenticated
  using (not (select public.utente_bloccato())) with check (not (select public.utente_bloccato()));

-- «Pagata» resta su order_salespeople e vuol dire saldata. I due versi si tengono allineati da soli: chi registra una quota
-- e chi segna «pagata» tutta, anche da un'app non aggiornata. `eic.provvigioni` evita che un verso richiami l'altro.
create or replace function private.provvigione_pagamento_prepara() returns trigger
language plpgsql security definer set search_path to '' as $f$
declare
  r record;
  v_resta numeric;
begin
  select s.is_paid, o.company_id,
         greatest(greatest(coalesce(s.commission_amount, 0), 0) - greatest(coalesce(s.deduction_amount, 0), 0), 0) as netto
    into r from public.order_salespeople s join public.orders o on o.id = s.order_id
   where s.id = new.order_salesperson_id for update of s;
  if not found then raise exception 'Provvigione non trovata.' using errcode = '42501'; end if;
  new.company_id := r.company_id;
  if coalesce(current_setting('eic.provvigioni', true), '') = '1' then return new; end if;
  if new.data > (now() at time zone 'Europe/Rome')::date then raise exception 'La data del pagamento è nel futuro.'; end if;
  v_resta := r.netto - coalesce((select sum(p.importo) from public.provvigioni_pagamenti p where p.order_salesperson_id = new.order_salesperson_id), 0);
  if coalesce(r.is_paid, false) or v_resta <= 0 then raise exception 'Questa provvigione è già pagata tutta.'; end if;
  if new.importo > v_resta then raise exception 'Il pagamento supera quanto resta da pagare.'; end if;
  return new;
end $f$;

create or replace function private.provvigione_pagamento_allinea() returns trigger
language plpgsql security definer set search_path to '' as $f$
declare
  v_id uuid := case when tg_op = 'DELETE' then old.order_salesperson_id else new.order_salesperson_id end;
begin
  if coalesce(current_setting('eic.provvigioni', true), '') = '1' then return null; end if;
  perform set_config('eic.provvigioni', '1', true);
  if tg_op = 'DELETE' then
    update public.order_salespeople set is_paid = false, paid_date = null where id = v_id and is_paid;
  else
    -- «Pagata» ferma il ricalcolo. Una percentuale sull'incassato cresce ancora, quindi si chiude solo col cliente a saldo.
    update public.order_salespeople s set is_paid = true, paid_date = p.ultimo
      from (select sum(importo) as pagato, max(data) as ultimo from public.provvigioni_pagamenti where order_salesperson_id = v_id) p
     where s.id = v_id and not coalesce(s.is_paid, false)
       and (s.commission_type <> 'percentage_collected' or exists (
         select 1 from private.provvigioni_situazione_commesse(new.company_id, s.order_id) c where c.saldata))
       and p.pagato >= greatest(greatest(coalesce(s.commission_amount, 0), 0) - greatest(coalesce(s.deduction_amount, 0), 0), 0);
  end if;
  perform set_config('eic.provvigioni', '', true);
  return null;
end $f$;

create or replace function private.provvigione_pagata_allinea() returns trigger
language plpgsql security definer set search_path to '' as $f$
declare
  v_resta numeric;
begin
  if coalesce(current_setting('eic.provvigioni', true), '') = '1' then return null; end if;
  if new.is_paid is not distinct from old.is_paid then
    -- Corretta solo la data di una pagata in un colpo: il pagamento la segue.
    if new.is_paid and new.paid_date is not null then
      update public.provvigioni_pagamenti p set data = new.paid_date
       where p.order_salesperson_id = new.id
         and (select count(*) from public.provvigioni_pagamenti q where q.order_salesperson_id = new.id) = 1;
    end if;
    return null;
  end if;
  perform set_config('eic.provvigioni', '1', true);
  if new.is_paid then
    v_resta := greatest(coalesce(new.commission_amount, 0), 0) - greatest(coalesce(new.deduction_amount, 0), 0)
      - coalesce((select sum(importo) from public.provvigioni_pagamenti where order_salesperson_id = new.id), 0);
    if v_resta > 0 then
      insert into public.provvigioni_pagamenti(company_id, order_salesperson_id, importo, data)
      select o.company_id, new.id, v_resta, coalesce(new.paid_date, current_date) from public.orders o where o.id = new.order_id;
    end if;
  else
    delete from public.provvigioni_pagamenti where order_salesperson_id = new.id;
  end if;
  perform set_config('eic.provvigioni', '', true);
  return null;
end $f$;
revoke all on function private.provvigione_pagamento_prepara(), private.provvigione_pagamento_allinea(), private.provvigione_pagata_allinea()
  from public, anon, authenticated;

drop trigger if exists a_prepara on public.provvigioni_pagamenti;
create trigger a_prepara before insert on public.provvigioni_pagamenti for each row execute function private.provvigione_pagamento_prepara();
drop trigger if exists sola_lettura on public.provvigioni_pagamenti;
create trigger sola_lettura before insert or delete on public.provvigioni_pagamenti for each row execute function public.blocca_scrittura_sola_lettura();
drop trigger if exists allinea on public.provvigioni_pagamenti;
create trigger allinea after insert or delete on public.provvigioni_pagamenti for each row execute function private.provvigione_pagamento_allinea();
drop trigger if exists trg_registra_azione_utente on public.provvigioni_pagamenti;
create trigger trg_registra_azione_utente after insert or delete on public.provvigioni_pagamenti for each row execute function public.registra_azione_utente();
drop trigger if exists provvigione_pagata_allinea on public.order_salespeople;
create trigger provvigione_pagata_allinea after update of is_paid, paid_date on public.order_salespeople
  for each row when (old.is_paid is distinct from new.is_paid or old.paid_date is distinct from new.paid_date) execute function private.provvigione_pagata_allinea();

-- Anche una quota già versata blocca la cancellazione (20300218090000 guardava solo la provvigione saldata).
create or replace function private.provvigione_pagata_non_si_cancella() returns trigger
language plpgsql security definer set search_path to '' as $f$
begin
  if (old.is_paid or exists (select 1 from public.provvigioni_pagamenti p where p.order_salesperson_id = old.id))
     and exists (select 1 from public.orders o join public.companies c on c.id = o.company_id
                  where o.id = old.order_id and o.deleted_at is null) then
    raise exception 'La provvigione di questo venditore è già stata pagata: prima annulla il pagamento, poi potrai toglierla.';
  end if;
  return old;
end $f$;
revoke all on function private.provvigione_pagata_non_si_cancella() from public, anon, authenticated;
drop trigger if exists provvigione_pagata_non_si_cancella on public.order_salespeople;
create trigger provvigione_pagata_non_si_cancella before delete on public.order_salespeople
  for each row execute function private.provvigione_pagata_non_si_cancella();

-- 3. Cassa: uscito e ancora da pagare ---------------------------------------------------------------------------------------
-- Stesse colonne di order_salespeople, così chi la leggeva cambia solo il nome. Le pagate prima di oggi non hanno righe di
-- pagamento: valgono intere alla loro data.
create or replace view private.provvigioni_pagate with (security_invoker = true) as
select p.id, s.order_id, p.data as paid_date, p.importo as commission_amount, 0::numeric as deduction_amount, true as is_paid
  from public.order_salespeople s join public.provvigioni_pagamenti p on p.order_salesperson_id = s.id
union all
select s.id, s.order_id, s.paid_date, s.commission_amount, s.deduction_amount, true
  from public.order_salespeople s
 where s.is_paid and not exists (select 1 from public.provvigioni_pagamenti p where p.order_salesperson_id = s.id);

create or replace view private.provvigioni_da_pagare with (security_invoker = true) as
select s.id, s.order_id, s.payment_expected_date, s.deduction_amount, s.is_paid,
       case when p.pagato is null then s.commission_amount else greatest(s.commission_amount - p.pagato, 0) end as commission_amount
  from public.order_salespeople s
  left join lateral (select sum(importo) as pagato from public.provvigioni_pagamenti where order_salesperson_id = s.id) p on true
 where s.is_paid = false;
revoke all on private.provvigioni_pagate, private.provvigioni_da_pagare from public, anon, authenticated;
grant select on private.provvigioni_pagate, private.provvigioni_da_pagare to authenticated, service_role;

-- In produzione questa funzione contava già manodopera e provvigioni, ma nessun file lo diceva (20291223110000 ha solo costi e
-- SAL): qui c'è per intero, così chi ricostruisce il database dai file ottiene la stessa. Il corpo è quello in produzione.
create or replace function public.commessa_date_pagamenti(p_order_id uuid) returns jsonb
language plpgsql stable security definer set search_path to '' as $f$
declare
  v_company uuid;
  risultato jsonb;
begin
  if not private.office_visible_order(p_order_id)
     or not coalesce((private.office_order_rights(p_order_id)->>'costs')::boolean, false) then
    raise exception 'Costi non consentiti' using errcode = '42501';
  end if;
  select o.company_id into v_company from public.orders o where o.id = p_order_id;

  with costi as (
    select c.id
      from public.company_costs c
     where c.company_id = v_company
       and (c.order_id = p_order_id
            or c.allocations @> jsonb_build_array(jsonb_build_object('order_id', p_order_id::text)))
  ),
  mov_costi as (
    select 'costo'::text as origine_tipo, c.id as origine_id, p.entry_date as data,
           sum(case when p.direction = 'uscita' then p.amount else -p.amount end) as importo
      from costi c
      join public.prima_nota_entries p
        on p.company_id = v_company
       and (p.cost_id = c.id
            or exists (select 1 from public.scadenze d where d.id = p.scadenza_id and d.cost_id = c.id))
     group by c.id, p.entry_date
  ),
  sal as (
    select ss.id, coalesce(ss.contratto_id, ss.subappaltatore_id) as origine_id, ss.data_pagamento,
           case when ss.stato = 'pagato' then greatest(coalesce(ss.pagato_registrato, 0), coalesce(ss.importo_netto, 0))
                else coalesce(ss.pagato_registrato, 0) end as pagato
      from public.sal_subappaltatori ss
     where ss.order_id = p_order_id and ss.company_id = v_company
  ),
  mov_sal_pn as (
    select 'subappalto'::text as origine_tipo, s.origine_id, p.entry_date as data,
           sum(case when p.direction = 'uscita' then p.amount else -p.amount end) as importo
      from sal s
      join public.prima_nota_entries p on p.company_id = v_company and p.sal_sub_id = s.id
     group by s.origine_id, p.entry_date
  ),
  mov_sal_data as (
    select 'subappalto'::text as origine_tipo, s.origine_id, s.data_pagamento as data, sum(s.pagato) as importo
      from sal s
     where s.pagato > 0 and s.data_pagamento is not null
       and not exists (select 1 from public.prima_nota_entries p where p.company_id = v_company and p.sal_sub_id = s.id)
     group by s.origine_id, s.data_pagamento
  ),
  mov_manodopera as (
    select 'manodopera'::text as origine_tipo, null::uuid as origine_id,
           date_trunc('month', e.paid_date)::date as data, sum(e.total_cost) as importo
      from public.order_employees e
     where e.order_id = p_order_id and e.is_paid is true and e.paid_date is not null and coalesce(e.total_cost, 0) > 0
     group by date_trunc('month', e.paid_date)
  ),
  mov_provvigioni as (
    select 'provvigione'::text as origine_tipo, null::uuid as origine_id,
           date_trunc('month', sp.paid_date)::date as data,
           sum(greatest(0, greatest(coalesce(sp.commission_amount, 0), 0) - greatest(coalesce(sp.deduction_amount, 0), 0))) as importo
      from private.provvigioni_pagate sp      where sp.order_id = p_order_id and sp.is_paid is true and sp.paid_date is not null
     group by date_trunc('month', sp.paid_date)
  ),
  tutti as (
    select * from mov_costi
    union all select * from mov_sal_pn
    union all select * from mov_sal_data
    union all select * from mov_manodopera
    union all select * from mov_provvigioni
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'origine_tipo', origine_tipo, 'origine_id', origine_id, 'data', data, 'importo', round(importo, 2))
           order by data, origine_id), '[]'::jsonb)
    into risultato
    from tutti
   where data is not null and importo <> 0;

  return risultato;
end
$f$;
revoke all on function public.commessa_date_pagamenti(uuid) from public, anon;
grant execute on function public.commessa_date_pagamenti(uuid) to authenticated, service_role;

do $m$
declare
  f record;
  v_def text;
  v_quante int := 0;
  v_punto text;
begin
  v_def := pg_get_viewdef('public.v_ordine_esposizione'::regclass, true);
  if v_def !~ 'private\.provvigioni_pagate' then
    v_punto := 'FROM (public\.)?order_salespeople os\s+WHERE os\.order_id = o\.id AND os\.is_paid';
    if (select count(*) from regexp_matches(v_def, v_punto, 'g')) <> 1 then raise exception 'v_ordine_esposizione: punto non trovato'; end if;
    execute 'create or replace view public.v_ordine_esposizione with (security_invoker = true) as '
      || regexp_replace(v_def, v_punto, 'FROM private.provvigioni_pagate os WHERE os.order_id = o.id');
  end if;

  foreach v_punto in array array['private.generale_piano_pagamenti'] loop
    v_def := pg_get_functiondef(v_punto::regproc);
    continue when v_def ~ 'private\.provvigioni_pagate';
    if (select count(*) from regexp_matches(v_def, 'from\s+public\.order_salespeople\s+(osp|sp)\s', 'gi')) <> 1 then
      raise exception '%: punto non trovato', v_punto;
    end if;
    execute regexp_replace(v_def, 'from\s+public\.order_salespeople\s+(osp|sp)\s', 'from private.provvigioni_pagate \1 ', 'i');
  end loop;

  -- Queste portano nel nome un numero che cambia da database a database: si cercano dal contenuto.
  for f in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('public', 'private') and p.prokind = 'f'
              and p.prosrc ~ 'from public\.order_salespeople where order_id=o\.id and is_paid' loop
    execute replace(pg_get_functiondef(f.oid), 'from public.order_salespeople where order_id=o.id and is_paid',
      'from private.provvigioni_pagate where order_id=o.id and is_paid');
    v_quante := v_quante + 1;
  end loop;
  for f in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('public', 'private') and p.prokind = 'f'
              and p.prosrc ~ 'SUM\(os2\.commission_amount\) FROM (public\.)?order_salespeople os2' loop
    execute regexp_replace(pg_get_functiondef(f.oid), 'FROM (public\.)?order_salespeople (os2?)\s', 'FROM private.provvigioni_da_pagare \2 ', 'g');
    v_quante := v_quante + 1;
  end loop;
  raise notice 'provvigioni in più volte: % funzioni numerate aggiornate', v_quante;
end $m$;

-- 4. Quanto è maturato --------------------------------------------------------------------------------------------------------
-- Incassi e venduto sono quelli della scheda commessa. Qui conta anche la rata della finanziaria: sono soldi arrivati.
create or replace function private.provvigioni_situazione_commesse(p_company uuid, p_order uuid)
returns table(order_id uuid, venduto numeric, incassato numeric, saldata boolean, finita boolean)
language sql stable security definer set search_path to '' as $f$
  with c as materialized (
    select o.id, o.company_id, o.current_status_id, o.status::text as stato, o.fulfillment_status::text as evasione,
           coalesce(o.total_amount, 0) + coalesce(public.commessa_varianti_approvate(o.id), 0) as venduto,
           1 + coalesce(o.vat_rate, 22) / 100 as iva, coalesce(o.financing_cost, 0) as costo_finanziaria
      from public.orders o
     where o.company_id = p_company and (p_order is null or o.id = p_order)
       and exists (select 1 from public.order_salespeople s where s.order_id = o.id
                     and (s.quando_si_paga <> 'contratto' or s.commission_type = 'percentage_collected'))
       and (auth.uid() is null or p_company = public.get_user_company_id(auth.uid())
            or public.has_role(auth.uid(), 'super_admin'::public.app_role))
  ), i as materialized (
    select x.order_id, sum(x.importo) as lordo, coalesce(bool_or(r.type = 'financing'), false) as finanziata
      from public.rate_incassi(p_company) x
      left join public.rate_importi(p_company) r on r.installment_id = x.installment_id
     where exists (select 1 from c where c.id = x.order_id)
     group by x.order_id
  )
  select c.id, c.venduto, round(coalesce(i.lordo, 0) / c.iva, 2),
         c.venduto > 0 and coalesce(i.lordo, 0) + case when i.finanziata then c.costo_finanziaria else 0 end >= c.venduto * c.iva - 1,
         not public.commessa_aperta(c.company_id, c.current_status_id, c.stato, c.evasione)
           and coalesce(c.stato, '') not in ('annullato', 'cancelled', 'canceled')
    from c left join i on i.order_id = c.id
$f$;
revoke all on function private.provvigioni_situazione_commesse(uuid, uuid) from public, anon;
grant execute on function private.provvigioni_situazione_commesse(uuid, uuid) to authenticated, service_role;

-- Una riga per provvigione con una regola diversa da «subito»; quota da 0 a 1. Le righe le decide la regola di lettura.
-- La percentuale sull'incassato cresce già da sola con gli incassi: con «in proporzione agli incassi» non si riduce due volte.
create or replace function public.provvigioni_maturate(p_company uuid, p_order uuid default null)
returns table(id uuid, quota numeric) language sql stable set search_path to '' as $f$
  select s.id, case s.quando_si_paga
      when 'incassi' then case when s.commission_type = 'percentage_collected' then 1
                               when c.venduto > 0 then least(1, greatest(0, c.incassato / c.venduto)) else 0 end
      when 'saldo' then case when c.saldata then 1 else 0 end
      when 'fine_lavori' then case when c.finita then 1 else 0 end
      else 1 end::numeric
    from private.provvigioni_situazione_commesse(p_company, p_order) c
    join public.order_salespeople s on s.order_id = c.order_id
   where s.quando_si_paga <> 'contratto'
$f$;
revoke all on function public.provvigioni_maturate(uuid, uuid) from public, anon;
grant execute on function public.provvigioni_maturate(uuid, uuid) to authenticated, service_role;
