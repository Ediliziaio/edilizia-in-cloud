-- Le feste nazionali ci sono per ogni azienda che ha personale, quest'anno e il prossimo, senza premere niente.
-- NON ancora applicata (22/12/2026). Va dopo 20300101090000, che crea hr_personale_regole e hr_assicura_festivita.
-- Il 22/12/2026 19 aziende su 27 avevano il calendario vuoto: per ferie e presenze il 25 dicembre era un giorno di lavoro.
-- L'azienda può togliere una festa: resta tolta. Patrono e chiusure li mette lei.
set local lock_timeout = '3s';

alter table public.hr_personale_regole add column if not exists festivita_tolte text[] not null default '{}';

create or replace function private.hr_feste_nazionali(p_anno integer)
returns table (chiave text, data date, descrizione text, ricorrente boolean)
language plpgsql immutable set search_path = '' as $$
declare a int := p_anno % 19; b int := p_anno / 100; c int := p_anno % 100; h int; l int; m int; n int; v_pasqua date;
begin
  h := (19 * a + b - b / 4 - (b - (b + 8) / 25 + 1) / 3 + 15) % 30;
  l := (32 + 2 * (b % 4) + 2 * (c / 4) - h - c % 4) % 7;
  m := (a + 11 * h + 22 * l) / 451;
  n := h + l - 7 * m + 114;
  v_pasqua := make_date(p_anno, n / 31, n % 31 + 1);
  return query
    select to_char(make_date(p_anno, f.mese, f.giorno), 'MM-DD'), make_date(p_anno, f.mese, f.giorno), f.nome, true
      from (values (1, 1, 'Capodanno'), (1, 6, 'Epifania'), (4, 25, 'Festa della Liberazione'), (5, 1, 'Festa dei Lavoratori'),
        (6, 2, 'Festa della Repubblica'), (8, 15, 'Ferragosto'), (10, 4, 'San Francesco d’Assisi'), (11, 1, 'Tutti i Santi'),
        (12, 8, 'Immacolata Concezione'), (12, 25, 'Natale'), (12, 26, 'Santo Stefano')) f(mese, giorno, nome)
     where f.mese <> 10 or p_anno >= 2026
    union all select 'pasqua', v_pasqua, 'Pasqua', false
    union all select 'lunedi_angelo', v_pasqua + 1, 'Lunedì dell’Angelo', false;
end $$;

-- Come prima, ma non rimette quelle che l'azienda ha tolto.
create or replace function private.hr_assicura_festivita(p_company uuid, p_anno integer) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_fatte integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('hr-holiday:' || p_company::text, 0));
  insert into public.hr_festivita (company_id, data, descrizione, ricorrente)
  select p_company, x.data, x.descrizione, x.ricorrente from private.hr_feste_nazionali(p_anno) x
  where not exists (select 1 from public.hr_festivita e where e.company_id = p_company
      -- Una chiusura che copre Natale di quest'anno non basta: Natale serve tutti gli anni.
      and ((e.data = x.data and (not x.ricorrente or e.descrizione = x.descrizione)) or (e.ricorrente and to_char(e.data, 'MM-DD') = to_char(x.data, 'MM-DD'))))
    and not exists (select 1 from public.hr_personale_regole r where r.company_id = p_company and x.chiave = any (r.festivita_tolte));
  get diagnostics v_fatte = row_count;
  return v_fatte;
end $$;

create or replace function private.hr_festivita_azienda(p_company uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_anno integer := extract(year from now() at time zone 'Europe/Rome')::integer; n integer;
begin
  n := private.hr_assicura_festivita(p_company, v_anno) + private.hr_assicura_festivita(p_company, v_anno + 1);
  insert into public.hr_personale_regole as r (company_id, festivita_fino) values (p_company, v_anno + 1)
  on conflict (company_id) do update set festivita_fino = greatest(coalesce(r.festivita_fino, 0), excluded.festivita_fino);
  return n;
end $$;

-- ── La scelta dell'azienda resta ───────────────────────────────────────────
create or replace function private.hr_ricorda_festa_tolta() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_chiave text;
begin
  if tg_op in ('DELETE', 'UPDATE') then
    select x.chiave into v_chiave from private.hr_feste_nazionali(extract(year from old.data)::integer) x
     where x.data = old.data and x.ricorrente = coalesce(old.ricorrente, false);
    -- Togliere la Pasqua di un anno passato è pulizia, non una scelta. Se l'azienda intera viene cancellata non c'è niente da ricordare.
    if v_chiave is not null and (old.ricorrente or old.data >= date_trunc('year', now() at time zone 'Europe/Rome')::date)
      and exists (select 1 from public.companies c where c.id = old.company_id)
      and not exists (select 1 from public.hr_festivita e where e.company_id = old.company_id
        and (e.data = old.data or (e.ricorrente and to_char(e.data, 'MM-DD') = to_char(old.data, 'MM-DD')))) then
      insert into public.hr_personale_regole as r (company_id, festivita_tolte) values (old.company_id, array[v_chiave])
      on conflict (company_id) do update set festivita_tolte = array_append(r.festivita_tolte, v_chiave) where not v_chiave = any (r.festivita_tolte);
    end if;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    update public.hr_personale_regole r set festivita_tolte = array_remove(r.festivita_tolte, x.chiave)
      from private.hr_feste_nazionali(extract(year from new.data)::integer) x
     where x.data = new.data and x.ricorrente = coalesce(new.ricorrente, false) and r.company_id = new.company_id and x.chiave = any (r.festivita_tolte);
  end if;
  return null;
end $$;
drop trigger if exists hr_ricorda_festa_tolta on public.hr_festivita;
create trigger hr_ricorda_festa_tolta after insert or delete or update of data, ricorrente on public.hr_festivita
  for each row execute function private.hr_ricorda_festa_tolta();

-- ── Aziende nuove: il calendario nasce con la prima persona ────────────────
create or replace function private.hr_festivita_prima_persona() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.hr_personale_regole r where r.company_id = new.company_id and r.festivita_fino is not null) then
    -- Una persona si deve poter aggiungere anche se il calendario non riesce: ci ripassa il giro del mese.
    begin
      perform private.hr_festivita_azienda(new.company_id);
    exception when others then raise warning 'Festività, azienda %: %', new.company_id, sqlerrm;
    end;
  end if;
  return null;
end $$;
drop trigger if exists hr_festivita_prima_persona on public.hr_profili;
create trigger hr_festivita_prima_persona after insert on public.hr_profili
  for each row when (new.company_id is not null) execute function private.hr_festivita_prima_persona();

-- ── Una volta al mese: chi non ha ancora l'anno prossimo ───────────────────
create or replace function public.hr_festivita_anno() returns integer
language plpgsql security definer set search_path = '' as $$
declare v_prossimo integer := extract(year from now() at time zone 'Europe/Rome')::integer + 1; a record; n integer := 0;
begin
  for a in select c.id from public.companies c left join public.hr_personale_regole r on r.company_id = c.id
    where coalesce(r.festivita_fino, 0) < v_prossimo and exists (select 1 from public.hr_profili h where h.company_id = c.id) loop
    begin
      n := n + private.hr_festivita_azienda(a.id);
    exception when others then raise warning 'Festività, azienda %: %', a.id, sqlerrm;
    end;
  end loop;
  return n;
end $$;

revoke all on function private.hr_feste_nazionali(integer), private.hr_assicura_festivita(uuid, integer), private.hr_festivita_azienda(uuid),
  private.hr_ricorda_festa_tolta(), private.hr_festivita_prima_persona() from public, anon, authenticated;
revoke all on function public.hr_festivita_anno() from public, anon, authenticated;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('hr-festivita-anno', '27 3 2 * *', 'select public.hr_festivita_anno()');
  end if;
end $$;

select public.hr_festivita_anno();
