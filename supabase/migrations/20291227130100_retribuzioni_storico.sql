-- Storico di retribuzione e cessazione del personale (audit conto economico, A06).
--
-- Esistevano già lo storico del costo orario (costi_orari_storico) e la data di cessazione
-- (hr_profili.data_cessazione), ma non la retribuzione mensile: la struttura leggeva solo chi è attivo
-- adesso, con lo stipendio di adesso, e chi cessava spariva anche dai mesi passati.
--
-- Lo storico parte da oggi: nessuna riga viene ricostruita. Chi era già cessato resta fuori come prima
-- e nessun margine passato si muove con questa migrazione. La decorrenza è quella che la scheda della
-- persona usa già per il costo orario (personale_salva_costo).
-- Tornare indietro: vedi in fondo.
set lock_timeout = '3s';
set statement_timeout = '60s';

create table if not exists public.retribuzioni_storico (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  -- Eliminare la scheda la toglie anche da qui: si elimina un inserimento sbagliato, chi va via si cessa.
  employee_id uuid not null references public.employees(id) on delete cascade,
  -- '-infinity' = com'era prima della prima modifica registrata.
  valido_dal date not null,
  in_forza boolean not null,
  gross_salary numeric,
  inps_rate numeric,
  profilo_costo text,
  role_type text,
  qualifica text,
  area text,
  registrato_da uuid default auth.uid(),
  registrato_il timestamptz not null default now(),
  constraint retribuzioni_storico_una_al_giorno unique (employee_id, valido_dal)
);
create index if not exists retribuzioni_storico_azienda on public.retribuzioni_storico (company_id);

alter table public.retribuzioni_storico enable row level security;
revoke all on public.retribuzioni_storico from public, anon, authenticated;
grant select on public.retribuzioni_storico to authenticated;
grant all on public.retribuzioni_storico to service_role;

-- Le retribuzioni una per una: solo chi gestisce il personale e vede i costi.
drop policy if exists retribuzioni_storico_lettura on public.retribuzioni_storico;
create policy retribuzioni_storico_lettura on public.retribuzioni_storico for select to authenticated
  using (public.puo_vedere_persone(company_id)
     and coalesce((private.office_company_rights(company_id) ->> 'personal')::boolean, false));
drop policy if exists blocco_utente_bloccato on public.retribuzioni_storico;
create policy blocco_utente_bloccato on public.retribuzioni_storico as restrictive for all to authenticated
  using (not (select public.utente_bloccato())) with check (not (select public.utente_bloccato()));

create or replace function private.employees_retribuzione_storico_trg()
returns trigger language plpgsql security definer set search_path to '' as $$
declare
  v_oggi date := (now() at time zone 'Europe/Rome')::date;
  v_dal date;
  v_ha_storia boolean;
  v_prima public.retribuzioni_storico;
begin
  if (old.is_active, old.gross_salary, old.inps_rate, old.profilo_costo, old.role_type, old.qualifica, old.area)
     is not distinct from
     (new.is_active, new.gross_salary, new.inps_rate, new.profilo_costo, new.role_type, new.qualifica, new.area)
     -- Da cessato la retribuzione non conta: il passato resta com'era.
     or (not old.is_active and not new.is_active) then
    return null;
  end if;
  select exists (select 1 from public.retribuzioni_storico s where s.employee_id = new.id) into v_ha_storia;
  v_dal := least(coalesce(nullif(current_setting('eic.costo_decorrenza', true), '')::date, v_oggi), v_oggi);

  -- La prima retribuzione scritta completa un dato mancante, non è un aumento: vale per tutto il periodo.
  if new.is_active and old.is_active and coalesce(old.gross_salary, 0) <= 0 and coalesce(new.gross_salary, 0) > 0 then
    update public.retribuzioni_storico set gross_salary = new.gross_salary
     where employee_id = new.id and in_forza and coalesce(gross_salary, 0) <= 0;
    if not v_ha_storia then return null; end if;
  end if;

  if not new.is_active then
    -- L'ultimo giorno di lavoro è dentro. Una data vecchia, rimasta da un rapporto precedente, non vale.
    select h.data_cessazione + 1 into v_dal from public.hr_profili h
     where h.employee_id = new.id and h.data_cessazione >= v_oggi - 366
       and h.data_cessazione >= coalesce(new.data_inizio_lavoro, new.data_assunzione, h.data_cessazione)
     order by h.data_cessazione desc limit 1;
    v_dal := coalesce(v_dal, v_oggi + 1);
  elsif not old.is_active then
    v_dal := v_oggi;
    -- Cessazione annullata lo stesso giorno: era un errore, non un'interruzione.
    delete from public.retribuzioni_storico
     where employee_id = new.id and not in_forza and valido_dal > '-infinity'
       and (registrato_il at time zone 'Europe/Rome')::date = v_oggi;
  end if;

  if not v_ha_storia then
    insert into public.retribuzioni_storico (company_id, employee_id, valido_dal, in_forza, gross_salary, inps_rate, profilo_costo, role_type, qualifica, area)
    values (new.company_id, new.id, '-infinity', old.is_active, old.gross_salary, old.inps_rate, old.profilo_costo, old.role_type, old.qualifica, old.area)
    on conflict (employee_id, valido_dal) do nothing;
  end if;

  delete from public.retribuzioni_storico where employee_id = new.id and valido_dal > v_dal;
  select * into v_prima from public.retribuzioni_storico
   where employee_id = new.id and valido_dal < v_dal order by valido_dal desc limit 1;
  if (v_prima.in_forza, v_prima.gross_salary, v_prima.inps_rate, v_prima.profilo_costo, v_prima.role_type, v_prima.qualifica, v_prima.area)
     is not distinct from
     (new.is_active, new.gross_salary, new.inps_rate, new.profilo_costo, new.role_type, new.qualifica, new.area) then
    delete from public.retribuzioni_storico where employee_id = new.id and valido_dal = v_dal;
    return null;
  end if;
  insert into public.retribuzioni_storico (company_id, employee_id, valido_dal, in_forza, gross_salary, inps_rate, profilo_costo, role_type, qualifica, area)
  values (new.company_id, new.id, v_dal, new.is_active, new.gross_salary, new.inps_rate, new.profilo_costo, new.role_type, new.qualifica, new.area)
  on conflict (employee_id, valido_dal) do update set in_forza = excluded.in_forza, gross_salary = excluded.gross_salary,
    inps_rate = excluded.inps_rate, profilo_costo = excluded.profilo_costo, role_type = excluded.role_type,
    qualifica = excluded.qualifica, area = excluded.area, registrato_da = auth.uid(), registrato_il = now();
  return null;
end $$;
revoke all on function private.employees_retribuzione_storico_trg() from public, anon, authenticated;
-- «zz»: dopo trg_sync_attivo_employee, che scrive la data di cessazione sulla scheda.
drop trigger if exists zz_employees_retribuzione_storico on public.employees;
create trigger zz_employees_retribuzione_storico
  after update of is_active, gross_salary, inps_rate, profilo_costo, role_type, qualifica, area on public.employees
  for each row execute function private.employees_retribuzione_storico_trg();

-- Correggere la data di cessazione dopo sposta la fine, solo per le cessazioni che lo storico conosce.
create or replace function private.hr_cessazione_storico_trg()
returns trigger language plpgsql security definer set search_path to '' as $$
declare v_ultima public.retribuzioni_storico; v_dal date := new.data_cessazione + 1;
begin
  if new.employee_id is null or v_dal is null or new.data_cessazione < (now() at time zone 'Europe/Rome')::date - 366
     or exists (select 1 from public.employees e where e.id = new.employee_id
                 and (e.is_active or new.data_cessazione < coalesce(e.data_inizio_lavoro, e.data_assunzione, new.data_cessazione))) then
    return null;
  end if;
  select * into v_ultima from public.retribuzioni_storico
   where employee_id = new.employee_id order by valido_dal desc limit 1;
  if v_ultima.id is null or v_ultima.in_forza or v_ultima.valido_dal = '-infinity' or v_ultima.valido_dal = v_dal then return null; end if;
  delete from public.retribuzioni_storico where employee_id = new.employee_id and id <> v_ultima.id and valido_dal >= v_dal;
  update public.retribuzioni_storico set valido_dal = v_dal, registrato_da = auth.uid(), registrato_il = now() where id = v_ultima.id;
  return null;
end $$;
revoke all on function private.hr_cessazione_storico_trg() from public, anon, authenticated;
drop trigger if exists hr_cessazione_storico on public.hr_profili;
create trigger hr_cessazione_storico after update of data_cessazione on public.hr_profili
  for each row when (new.data_cessazione is distinct from old.data_cessazione) execute function private.hr_cessazione_storico_trg();

-- Costo mensile del personale d'ufficio, in totale e per periodi: niente nomi, niente schede.
-- Gemello SQL di isOperationalEmployee (strutturaCommessa.ts) e costoMensileVero (costoPersonale.ts).
create or replace function public.struttura_personale_ufficio(p_company uuid)
returns table (dal date, al date, importo numeric)
language sql stable security definer set search_path to '' as $$
  with permesso as (
    select 1 where coalesce((private.office_company_rights(p_company) ->> 'costs')::boolean, false)
  ), tratti as (
    select e.id, coalesce(e.data_inizio_lavoro, e.data_assunzione) as inizio, '-infinity'::date as da, null::date as a,
           e.gross_salary, e.inps_rate, e.profilo_costo, e.role_type, e.qualifica, e.area
      from public.employees e, permesso
     where e.company_id = p_company and e.is_active
       and not exists (select 1 from public.retribuzioni_storico s where s.employee_id = e.id)
    union all
    select x.id, x.inizio, x.da, x.a, x.gross_salary, x.inps_rate, x.profilo_costo, x.role_type, x.qualifica, x.area from (
      select e.id, coalesce(e.data_inizio_lavoro, e.data_assunzione) as inizio, s.valido_dal as da,
             lead(s.valido_dal) over (partition by s.employee_id order by s.valido_dal) - 1 as a,
             s.in_forza, s.gross_salary, s.inps_rate, s.profilo_costo, s.role_type, s.qualifica, s.area
        from public.retribuzioni_storico s join public.employees e on e.id = s.employee_id, permesso
       where e.company_id = p_company
    ) x where x.in_forza
  ), ruoli as (
    select t.*, greatest(t.da, coalesce(t.inizio, '-infinity')) as parte,
           replace(replace(lower(btrim(coalesce(t.role_type, ''))), '-', '_'), ' ', '_') as ruolo,
           replace(replace(lower(btrim(coalesce(t.area, ''))), '-', '_'), ' ', '_') as zona,
           replace(replace(lower(btrim(coalesce(t.qualifica, ''))), '-', '_'), ' ', '_') as mestiere,
           public.profilo_costo_dipendente(t.profilo_costo, t.role_type, t.qualifica, t.area) as profilo
      from tratti t where coalesce(t.gross_salary, 0) > 0
  ), ufficio as (
    select r.* from ruoli r
     where r.ruolo <> 'subappaltatore' and (r.a is null or r.a >= r.parte)
       and case
         when r.ruolo in ('staff_interno', 'impiegato', 'venditore', 'commerciale', 'amministrazione', 'amministrativo')
           or r.zona in ('ufficio', 'amministrazione', 'commerciale') then true
         when r.ruolo in ('operaio', 'employee', 'capocantiere', 'tecnico_cantiere') or r.zona = 'cantiere' then false
         when r.mestiere ~ '(operaio|muratore|installatore|posatore|elettricista|idraulico)' then false
         else not exists (select 1 from public.order_employees oe join public.orders o on o.id = oe.order_id
                           where oe.employee_id = r.id and o.company_id = p_company and o.deleted_at is null) end
  ), costi as (
    select u.parte, u.a, round(round(u.gross_salary * p.mensilita
             * (100 + round(coalesce(u.inps_rate, p.inps) + p.inail + p.cassa_edile + p.tfr + p.altri, 2)) / 12, 6)) / 100 as mese
      from ufficio u
      cross join lateral (
        select coalesce(c.mensilita, d.mensilita) mensilita, coalesce(c.inps, d.inps) inps, coalesce(c.inail, d.inail) inail,
               coalesce(c.cassa_edile, d.cassa_edile) cassa_edile, coalesce(c.tfr, d.tfr) tfr, coalesce(c.altri, d.altri) altri
          from public.costo_personale_preset(u.profilo) d
          left join public.costo_personale_parametri c on c.company_id = p_company and c.profilo = u.profilo) p
  ), passi as (
    select g.giorno, sum(g.delta) as delta from (
      select parte as giorno, mese as delta from costi
      union all select a + 1, -mese from costi where a is not null) g
     group by g.giorno
  ), linea as (
    select giorno, lead(giorno) over (order by giorno) as prossimo, sum(delta) over (order by giorno) as totale from passi
  )
  select nullif(giorno, '-infinity'), prossimo - 1, totale from linea where totale > 0 order by giorno
$$;
revoke all on function public.struttura_personale_ufficio(uuid) from public, anon;
grant execute on function public.struttura_personale_ufficio(uuid) to authenticated;

reset lock_timeout;
reset statement_timeout;

-- Ritorno indietro:
--   drop trigger if exists zz_employees_retribuzione_storico on public.employees;
--   drop trigger if exists hr_cessazione_storico on public.hr_profili;
--   drop function if exists private.employees_retribuzione_storico_trg();
--   drop function if exists private.hr_cessazione_storico_trg();
--   drop function if exists public.struttura_personale_ufficio(uuid);
--   drop table if exists public.retribuzioni_storico;
