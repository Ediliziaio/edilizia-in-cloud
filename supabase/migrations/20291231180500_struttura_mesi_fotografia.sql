-- Quota di struttura congelata alla chiusura del mese (audit conto economico, A17).
--
-- La chiusura è quella che c'è già: fiscalita_periodi, con chi, quando, motivo e revisione. Qui si
-- aggiunge solo la fotografia di come la struttura era ripartita fra le commesse in quel momento.
-- Nessun mese passato viene chiuso o fotografato da questa migrazione: senza una chiusura fatta da
-- una persona i numeri restano quelli di oggi.
-- La quota la calcola il browser (strutturaStorica.ts, una formula sola); il database controlla che
-- quadri al centesimo, che commesse e spese siano dell'azienda e che il mese sia davvero chiuso.
--
-- Tornare indietro: vedi in fondo.
set lock_timeout = '3s';
set statement_timeout = '60s';

create table if not exists public.struttura_mesi_foto (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  mese date not null check (extract(day from mese) = 1),
  -- La revisione di fiscalita_periodi: una richiusura dopo la riapertura ha la sua fotografia.
  revisione integer not null check (revisione > 0),
  origine_cent bigint not null check (origine_cent >= 0),
  attribuito_cent bigint not null check (attribuito_cent >= 0),
  azienda_cent bigint not null check (azienda_cent >= 0),
  giorni_scoperti integer not null check (giorni_scoperti between 0 and 31),
  calcolata_il timestamptz not null default now(),
  calcolata_da uuid not null,
  -- Valorizzata alla riapertura: la fotografia resta come storico ma non vale più.
  superata_il timestamptz,
  constraint struttura_mesi_foto_quadra check (origine_cent = attribuito_cent + azienda_cent),
  constraint struttura_mesi_foto_revisione unique (company_id, mese, revisione)
);
create unique index if not exists struttura_mesi_foto_una_attiva
  on public.struttura_mesi_foto (company_id, mese) where superata_il is null;

create table if not exists public.struttura_mesi_commesse (
  id uuid primary key default gen_random_uuid(),
  foto_id uuid not null references public.struttura_mesi_foto(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  -- Senza chiave esterna: se la commessa sparisce, il mese chiuso deve continuare a quadrare.
  order_id uuid not null,
  giorni integer not null check (giorni between 1 and 31),
  minimo integer not null check (minimo >= 1),
  massimo integer not null check (massimo >= minimo),
  quota_cent bigint not null check (quota_cent >= 0),
  -- [{categoria, id, nome, quota}] in centesimi; il personale solo come «aggregato».
  spese jsonb not null default '[]'::jsonb check (jsonb_typeof(spese) = 'array'),
  constraint struttura_mesi_commesse_una unique (foto_id, order_id)
);
create index if not exists struttura_mesi_commesse_azienda on public.struttura_mesi_commesse (company_id);

alter table public.struttura_mesi_foto enable row level security;
alter table public.struttura_mesi_commesse enable row level security;
revoke all on public.struttura_mesi_foto, public.struttura_mesi_commesse from public, anon, authenticated;
grant select on public.struttura_mesi_foto, public.struttura_mesi_commesse to authenticated;
grant all on public.struttura_mesi_foto, public.struttura_mesi_commesse to service_role;

-- permesso struttura_mesi_foto: chi vede i costi dell'azienda (office_company_rights → costs).
-- permesso struttura_mesi_commesse: lo stesso. Le scritture passano solo dalle funzioni qui sotto.
drop policy if exists struttura_mesi_foto_lettura on public.struttura_mesi_foto;
create policy struttura_mesi_foto_lettura on public.struttura_mesi_foto for select to authenticated
  using (coalesce((private.office_company_rights(company_id) ->> 'costs')::boolean, false));
drop policy if exists struttura_mesi_commesse_lettura on public.struttura_mesi_commesse;
create policy struttura_mesi_commesse_lettura on public.struttura_mesi_commesse for select to authenticated
  using (coalesce((private.office_company_rights(company_id) ->> 'costs')::boolean, false));
drop policy if exists blocco_utente_bloccato on public.struttura_mesi_foto;
create policy blocco_utente_bloccato on public.struttura_mesi_foto as restrictive for all to authenticated
  using (not (select public.utente_bloccato())) with check (not (select public.utente_bloccato()));
drop policy if exists blocco_utente_bloccato on public.struttura_mesi_commesse;
create policy blocco_utente_bloccato on public.struttura_mesi_commesse as restrictive for all to authenticated
  using (not (select public.utente_bloccato())) with check (not (select public.utente_bloccato()));

-- Riaprire il mese, da qualunque strada, mette da parte la fotografia.
create or replace function private.struttura_foto_superata()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  update public.struttura_mesi_foto set superata_il = now()
   where company_id = new.company_id and mese = new.mese and superata_il is null;
  return null;
end $$;
revoke all on function private.struttura_foto_superata() from public, anon, authenticated;
drop trigger if exists struttura_foto_superata on public.fiscalita_periodi;
create trigger struttura_foto_superata after update of stato on public.fiscalita_periodi
  for each row when (new.stato = 'aperto') execute function private.struttura_foto_superata();

-- Salva la fotografia di un mese già chiuso. Serve anche ai mesi chiusi prima di oggi, se qualcuno lo chiede.
create or replace function public.struttura_fotografa_mese(p_company uuid, p_mese date, p_revisione integer, p_foto jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  v_foto public.struttura_mesi_foto;
  v_periodo public.fiscalita_periodi;
  v_giorni integer;
  v_n integer;
  v_commesse jsonb := p_foto -> 'commesse';
begin
  perform public.fiscalita_verifica_scrittura(p_company);
  if p_mese is null or p_revisione is null or jsonb_typeof(p_foto) is distinct from 'object'
     or jsonb_typeof(v_commesse) is distinct from 'array' or (p_foto ->> 'mese') is distinct from to_char(p_mese, 'YYYY-MM') then
    raise exception 'Fotografia della struttura non valida' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('fiscal-month:' || p_company || ':' || p_mese, 0));
  select * into v_periodo from public.fiscalita_periodi where company_id = p_company and mese = p_mese;
  if v_periodo.stato is distinct from 'chiuso' or v_periodo.revisione <> p_revisione then
    raise exception 'Il mese non è chiuso o è cambiato: aggiorna prima di confermare';
  end if;
  if exists (select 1 from public.struttura_mesi_foto where company_id = p_company and mese = p_mese and superata_il is null) then
    raise exception 'La struttura di questo mese è già congelata';
  end if;
  v_giorni := extract(day from p_mese + interval '1 month' - interval '1 day');

  insert into public.struttura_mesi_foto (company_id, mese, revisione, origine_cent, attribuito_cent, azienda_cent, giorni_scoperti, calcolata_da)
  values (p_company, p_mese, p_revisione, (p_foto ->> 'origine')::bigint, (p_foto ->> 'attribuito')::bigint,
          (p_foto ->> 'azienda')::bigint, (p_foto ->> 'giorni_scoperti')::integer, auth.uid())
  returning * into v_foto;

  insert into public.struttura_mesi_commesse (foto_id, company_id, order_id, giorni, minimo, massimo, quota_cent, spese)
  select v_foto.id, p_company, c.order_id, c.giorni, c.min, c.max, c.quota,
         coalesce((select jsonb_agg(jsonb_build_object('categoria', s.categoria, 'id', s.id, 'nome', s.nome, 'quota', s.quota)
                                    order by s.categoria, s.id)
                     from jsonb_to_recordset(c.spese) s(categoria text, id text, nome text, quota bigint)), '[]'::jsonb)
    from jsonb_to_recordset(v_commesse) c(order_id uuid, giorni integer, min integer, max integer, quota bigint, spese jsonb);

  if (select coalesce(sum(quota_cent), 0) from public.struttura_mesi_commesse where foto_id = v_foto.id) <> v_foto.attribuito_cent
     or exists (select 1 from public.struttura_mesi_commesse c
                 where c.foto_id = v_foto.id
                   and (c.giorni > v_giorni
                     or c.quota_cent <> (select coalesce(sum((s ->> 'quota')::bigint), 0) from jsonb_array_elements(c.spese) s))) then
    raise exception 'La fotografia della struttura non quadra al centesimo' using errcode = '22023';
  end if;
  if exists (select 1 from public.struttura_mesi_commesse c
              where c.foto_id = v_foto.id
                and not exists (select 1 from public.orders o where o.id = c.order_id and o.company_id = p_company)) then
    raise exception 'Una commessa della fotografia non è di questa azienda' using errcode = '42501';
  end if;
  -- Ogni spesa è un costo dell'azienda oppure un aggregato senza nomi: gli stipendi non entrano uno per uno.
  select count(*) into v_n
    from public.struttura_mesi_commesse c, jsonb_array_elements(c.spese) s
   where c.foto_id = v_foto.id
     and ((s ->> 'categoria') is null or (s ->> 'quota') is null or (s ->> 'quota')::bigint < 0
       or case when s ->> 'id' = 'aggregato' then (s ->> 'nome') is distinct from (s ->> 'categoria')
               else s ->> 'categoria' = 'Personale di struttura'
                 or not exists (select 1 from public.company_costs k where k.id::text = s ->> 'id' and k.company_id = p_company) end);
  if v_n > 0 then
    raise exception 'Una spesa della fotografia non è valida per questa azienda' using errcode = '42501';
  end if;
  return jsonb_build_object('id', v_foto.id, 'mese', to_char(v_foto.mese, 'YYYY-MM'), 'revisione', v_foto.revisione, 'calcolata_il', v_foto.calcolata_il);
end $$;
revoke all on function public.struttura_fotografa_mese(uuid, date, integer, jsonb) from public, anon;
grant execute on function public.struttura_fotografa_mese(uuid, date, integer, jsonb) to authenticated;

-- Chiude il mese e lo fotografa insieme: o tutt'e due o niente. Coi permessi di chi chiama.
create or replace function public.struttura_chiudi_mese(p_company uuid, p_mese date, p_revisione integer, p_motivo text, p_foto jsonb)
returns jsonb language plpgsql set search_path to '' as $$
declare v_periodo jsonb;
begin
  v_periodo := public.fiscalita_transizione_periodo(p_company, p_mese, p_revisione, 'chiuso', p_motivo);
  return v_periodo || jsonb_build_object('struttura',
    public.struttura_fotografa_mese(p_company, p_mese, (v_periodo ->> 'revisione')::integer, p_foto));
end $$;
revoke all on function public.struttura_chiudi_mese(uuid, date, integer, text, jsonb) from public, anon;
grant execute on function public.struttura_chiudi_mese(uuid, date, integer, text, jsonb) to authenticated;

-- Le fotografie valide, in una chiamata sola. Chi non vede i costi riceve un elenco vuoto, come già per le spese.
create or replace function public.struttura_fotografie(p_company uuid)
returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'mese', to_char(f.mese, 'YYYY-MM'), 'revisione', f.revisione, 'calcolataIl', f.calcolata_il,
           'origine', f.origine_cent, 'attribuito', f.attribuito_cent, 'azienda', f.azienda_cent, 'giorni_scoperti', f.giorni_scoperti,
           'commesse', (select coalesce(jsonb_agg(jsonb_build_object('order_id', c.order_id, 'giorni', c.giorni,
                                 'min', c.minimo, 'max', c.massimo, 'quota', c.quota_cent, 'spese', c.spese) order by c.order_id), '[]'::jsonb)
                          from public.struttura_mesi_commesse c where c.foto_id = f.id)) order by f.mese), '[]'::jsonb)
    from public.struttura_mesi_foto f
   where f.company_id = p_company and f.superata_il is null
     and coalesce((private.office_company_rights(p_company) ->> 'costs')::boolean, false)
$$;
revoke all on function public.struttura_fotografie(uuid) from public, anon;
grant execute on function public.struttura_fotografie(uuid) to authenticated;

reset lock_timeout;
reset statement_timeout;

-- Ritorno indietro (toglie le fotografie, non le chiusure; i mesi tornano ricalcolati):
--   drop trigger if exists struttura_foto_superata on public.fiscalita_periodi;
--   drop function if exists private.struttura_foto_superata();
--   drop function if exists public.struttura_chiudi_mese(uuid, date, integer, text, jsonb);
--   drop function if exists public.struttura_fotografa_mese(uuid, date, integer, jsonb);
--   drop function if exists public.struttura_fotografie(uuid);
--   drop table if exists public.struttura_mesi_commesse, public.struttura_mesi_foto;
