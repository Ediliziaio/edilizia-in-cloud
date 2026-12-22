-- Regole del personale scelte dall'azienda: presenze automatiche per chi non timbra e avviso dei contratti in scadenza.
-- NON ancora applicata (22/12/2026). Va dopo 20291228090000 e 20291228095000. Presenze automatiche spente finché l'azienda non le accende.
set local lock_timeout = '3s';

create table if not exists public.hr_personale_regole (
  company_id uuid primary key references public.companies(id) on delete cascade,
  -- Da questa data chi non timbra risulta presente secondo il suo orario. Vuota = come prima.
  presenze_da_orario_dal date,
  presenze_esclusi uuid[] not null default '{}',
  -- Le ore dei rapportini approvati diventano presenza (20300103090000).
  presenze_da_rapportini boolean not null default true,
  rapportino_vale_su_timbratura boolean not null default false,
  contratti_giorni_preavviso integer not null default 30 check (contratti_giorni_preavviso between 7 and 180),
  festivita_fino integer,
  updated_at timestamptz not null default now()
);
alter table public.hr_personale_regole enable row level security;
revoke all on public.hr_personale_regole from anon, authenticated;
grant select on public.hr_personale_regole to authenticated;
drop policy if exists hr_personale_regole_lettura on public.hr_personale_regole;
create policy hr_personale_regole_lettura on public.hr_personale_regole for select to authenticated
  using (company_id in (select unnest(public.aziende_con_permesso('can_view_persone'))) and not (select public.utente_e_cliente_esterno()));
drop policy if exists blocco_utente_bloccato on public.hr_personale_regole;
create policy blocco_utente_bloccato on public.hr_personale_regole as restrictive for all to authenticated
  using (not (select public.utente_bloccato()));

create index if not exists idx_hr_timbrature_profilo_giorno on public.hr_timbrature (profilo_id, data_evento);

-- ── Festività ──────────────────────────────────────────────────────────────
-- Molte aziende non hanno il calendario compilato: senza Natale in elenco il 25 dicembre risulterebbero tutti presenti.
create or replace function private.hr_assicura_festivita(p_company uuid, p_anno integer) returns integer
language plpgsql security definer set search_path = '' as $$
declare a int := p_anno % 19; b int := p_anno / 100; c int := p_anno % 100; h int; l int; m int; n int; v_pasqua date; v_fatte integer;
begin
  h := (19 * a + b - b / 4 - (b - (b + 8) / 25 + 1) / 3 + 15) % 30;
  l := (32 + 2 * (b % 4) + 2 * (c / 4) - h - c % 4) % 7;
  m := (a + 11 * h + 22 * l) / 451;
  n := h + l - 7 * m + 114;
  v_pasqua := make_date(p_anno, n / 31, n % 31 + 1);
  perform pg_advisory_xact_lock(hashtextextended('hr-holiday:' || p_company::text, 0));
  insert into public.hr_festivita (company_id, data, descrizione, ricorrente)
  select p_company, x.data, x.descrizione, x.ricorrente from (
    select make_date(p_anno, f.mese, f.giorno) as data, f.descrizione, true as ricorrente
      from (values (1, 1, 'Capodanno'), (1, 6, 'Epifania'), (4, 25, 'Festa della Liberazione'), (5, 1, 'Festa dei Lavoratori'),
        (6, 2, 'Festa della Repubblica'), (8, 15, 'Ferragosto'), (10, 4, 'San Francesco d’Assisi'), (11, 1, 'Tutti i Santi'),
        (12, 8, 'Immacolata Concezione'), (12, 25, 'Natale'), (12, 26, 'Santo Stefano')) f(mese, giorno, descrizione)
     where f.mese <> 10 or p_anno >= 2026
    union all select v_pasqua, 'Pasqua', false union all select v_pasqua + 1, 'Lunedì dell’Angelo', false) x
  where not exists (select 1 from public.hr_festivita e where e.company_id = p_company
    and (e.data = x.data or (e.ricorrente and to_char(e.data, 'MM-DD') = to_char(x.data, 'MM-DD'))));
  get diagnostics v_fatte = row_count;
  return v_fatte;
end $$;

-- ── Chi ha le presenze da orario ───────────────────────────────────────────
-- La scelta fatta sulla singola persona vale sempre. La regola dell'azienda lascia fuori chi è escluso a mano,
-- le partite IVA e i collaboratori.
create or replace function private.hr_persone_da_orario(p_company uuid)
returns table (id uuid, giorni_lavorativi text[], ore_giornaliere numeric, data_assunzione date, data_cessazione date, presenze_da_orario_dal date, propria_dal date)
language sql stable security definer set search_path = '' as $$
  select h.id, h.giorni_lavorativi::text[], h.ore_giornaliere::numeric, h.data_assunzione, h.data_cessazione, least(h.presenze_da_orario_dal, r.dal), h.presenze_da_orario_dal
    from public.hr_profili h
    left join lateral (select g.presenze_da_orario_dal dal from public.hr_personale_regole g
      where g.company_id = p_company and not (h.id = any (g.presenze_esclusi))
        and coalesce(h.tipo_contratto, '') not in ('partita_iva', 'collaborazione', 'consulenza')) r on true
   where h.company_id = p_company and (h.attivo or h.data_cessazione is not null)
     and (h.presenze_da_orario_dal is not null or r.dal is not null)
$$;

-- Chi timbra di solito (almeno 3 giorni negli ultimi 30) continua a contare con le timbrature: se un giorno se ne dimentica si deve vedere.
create or replace function private.hr_timbra_di_solito(p_profilo uuid, p_giorno date) returns boolean
language sql stable security definer set search_path = '' as $$
  select count(distinct t.data_evento) >= 3 from public.hr_timbrature t
   where t.profilo_id = p_profilo and t.data_evento between p_giorno - 30 and p_giorno - 1
$$;

-- Il calcolo di oggi passa in private, senza controllo dei permessi: lo usano la pagina (che lo controlla) e il giro notturno.
do $migrazione$
declare
  v_def text; v_trovati integer; v_i integer;
  v_cambi constant text[] := array[
    'FUNCTION public.hr_completa_presenze_orario(', 'FUNCTION private.hr_completa_presenze_interna(',
    'if auth.uid() is null or public.puo_vedere_persone(p_company) is distinct from true then raise exception ''Accesso non consentito'' using errcode=''42501'';end if;', '',
    'for p in select * from public.hr_profili where company_id=p_company and presenze_da_orario_dal is not null and (attivo or data_cessazione is not null) loop',
    'for p in select * from private.hr_persone_da_orario(p_company) loop',
    'if g.source=''hr_richiesta'' and coalesce(g.ore_lavorate,0)>0 then continue;end if;',
    'if g.source=''hr_richiesta'' and coalesce(g.ore_lavorate,0)>0 then continue;end if;
   if g.source is distinct from ''orario'' and (p.propria_dal is null or d<p.propria_dal) and private.hr_timbra_di_solito(p.id,d) then continue;end if;'];
begin
  if to_regprocedure('private.hr_completa_presenze_interna(uuid,date,date)') is not null then return; end if;
  v_def := pg_get_functiondef('public.hr_completa_presenze_orario(uuid,date,date)'::regprocedure);
  if position('hr_assenze_eventi' in v_def) = 0 then raise exception 'Manca la migrazione 20291228090000'; end if;
  for v_i in 1 .. array_length(v_cambi, 1) by 2 loop
    v_trovati := (length(v_def) - length(replace(v_def, v_cambi[v_i], ''))) / length(v_cambi[v_i]);
    if v_trovati <> 1 then raise exception 'hr_completa_presenze_orario diversa da quella attesa (% trovati): %', v_trovati, v_cambi[v_i]; end if;
    v_def := replace(v_def, v_cambi[v_i], v_cambi[v_i + 1]);
  end loop;
  execute v_def;
end $migrazione$;

create or replace function public.hr_completa_presenze_orario(p_company uuid, p_dal date, p_al date) returns integer
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or public.puo_vedere_persone(p_company) is distinct from true then raise exception 'Accesso non consentito' using errcode = '42501'; end if;
  -- Chi è in sola lettura guarda e basta: prima la pagina gli dava errore. Le giornate le scrive il giro notturno.
  if public.utente_sola_lettura(p_company) then return 0; end if;
  return private.hr_completa_presenze_interna(p_company, p_dal, p_al);
end $$;

-- La timbratura vince: se chi risultava presente da orario poi timbra, la giornata si ricalcola dalle timbrature.
-- Il nome fa partire questo trigger prima di trg_calcola_giornata_hr.
create or replace function private.hr_timbratura_vince() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.hr_giornate set bloccata = false, source = 'manual', ore_lavorate = 0, updated_at = clock_timestamp()
   where company_id = new.company_id and profilo_id = new.profilo_id and data = new.data_evento and source = 'orario' and stato = 'presente';
  return new;
end $$;
drop trigger if exists aa_hr_timbratura_vince on public.hr_timbrature;
create trigger aa_hr_timbratura_vince after insert on public.hr_timbrature for each row execute function private.hr_timbratura_vince();

-- ── Salvataggio delle regole ───────────────────────────────────────────────
create or replace function public.hr_salva_regole_personale(p_company uuid, p_regole jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_oggi date := (now() at time zone 'Europe/Rome')::date; prima public.hr_personale_regole%rowtype; dopo public.hr_personale_regole%rowtype;
begin
  if auth.uid() is null or public.puo_modificare_persone(p_company) is distinct from true then raise exception 'Modifica non autorizzata' using errcode = '42501'; end if;
  insert into public.hr_personale_regole (company_id) values (p_company) on conflict (company_id) do nothing;
  select * into prima from public.hr_personale_regole where company_id = p_company for update;
  dopo := prima;
  if p_regole ? 'presenze_da_orario_dal' then dopo.presenze_da_orario_dal := (p_regole->>'presenze_da_orario_dal')::date; end if;
  if dopo.presenze_da_orario_dal is distinct from prima.presenze_da_orario_dal
    and dopo.presenze_da_orario_dal not between v_oggi - 366 and v_oggi + 366 then raise exception 'La data di partenza è troppo lontana'; end if;
  if p_regole ? 'presenze_esclusi' then
    select coalesce(array_agg(h.id order by h.id), '{}') into dopo.presenze_esclusi from public.hr_profili h
     where h.company_id = p_company and h.id::text in (select jsonb_array_elements_text(p_regole->'presenze_esclusi'));
  end if;
  if p_regole ? 'presenze_da_rapportini' then dopo.presenze_da_rapportini := coalesce((p_regole->>'presenze_da_rapportini')::boolean, true); end if;
  if p_regole ? 'rapportino_vale_su_timbratura' then dopo.rapportino_vale_su_timbratura := coalesce((p_regole->>'rapportino_vale_su_timbratura')::boolean, false); end if;
  if p_regole ? 'contratti_giorni_preavviso' then dopo.contratti_giorni_preavviso := (p_regole->>'contratti_giorni_preavviso')::integer; end if;
  if dopo.presenze_da_orario_dal is not null and prima.presenze_da_orario_dal is null then
    for v_anno in least(extract(year from dopo.presenze_da_orario_dal), extract(year from v_oggi))::integer .. extract(year from v_oggi + 31)::integer loop
      perform private.hr_assicura_festivita(p_company, v_anno); dopo.festivita_fino := v_anno;
    end loop;
  end if;
  update public.hr_personale_regole set presenze_da_orario_dal = dopo.presenze_da_orario_dal, presenze_da_rapportini = dopo.presenze_da_rapportini, rapportino_vale_su_timbratura = dopo.rapportino_vale_su_timbratura, presenze_esclusi = dopo.presenze_esclusi,
    contratti_giorni_preavviso = dopo.contratti_giorni_preavviso, festivita_fino = dopo.festivita_fino, updated_at = now() where company_id = p_company;
  perform public.log_activity(p_company, 'modification', 'hr.rules.updated', auth.uid(), 'hr_personale_regole', p_company::text, 'Regole del personale', 'Regole del personale aggiornate',
    null, to_jsonb(prima), to_jsonb(dopo), 'normal', null, 'rpc:hr_salva_regole_personale', null);
  -- La scelta vale dal mese scorso, che di solito è ancora da chiudere. I mesi chiusi non cambiano.
  -- Il ricalcolo nasce in 20300103090000: finché manca, la scelta si salva e basta.
  if dopo.presenze_da_rapportini and (dopo.presenze_da_rapportini, dopo.rapportino_vale_su_timbratura) is distinct from (prima.presenze_da_rapportini, prima.rapportino_vale_su_timbratura)
    and to_regprocedure('private.hr_rifai_da_rapportini(uuid,date)') is not null then
    perform private.hr_rifai_da_rapportini(p_company, (date_trunc('month', v_oggi) - interval '1 month')::date);
  end if;
end $$;

-- ── Giro notturno ──────────────────────────────────────────────────────────
create or replace function public.hr_presenze_da_orario_notte() returns integer
language plpgsql security definer set search_path = '' as $$
declare v_oggi date := (now() at time zone 'Europe/Rome')::date; a record; n integer := 0;
begin
  for a in select c.id, r.presenze_da_orario_dal dal, r.festivita_fino fino from public.companies c left join public.hr_personale_regole r on r.company_id = c.id
    where r.presenze_da_orario_dal is not null or exists (select 1 from public.hr_profili h where h.company_id = c.id and h.presenze_da_orario_dal is not null) loop
    -- Un'azienda con un problema non ferma le altre.
    begin
      if a.dal is not null and coalesce(a.fino, 0) < extract(year from v_oggi + 31) then
        perform private.hr_assicura_festivita(a.id, extract(year from v_oggi + 31)::integer);
        update public.hr_personale_regole set festivita_fino = extract(year from v_oggi + 31)::integer where company_id = a.id;
      end if;
      n := n + private.hr_completa_presenze_interna(a.id, v_oggi - 7, v_oggi);
    exception when others then raise warning 'Presenze da orario, azienda %: %', a.id, sqlerrm;
    end;
  end loop;
  return n;
end $$;

-- ── Contratti in scadenza ──────────────────────────────────────────────────
-- Un avviso quando si entra nel preavviso e uno a 7 giorni. Se la scadenza cambia (proroga) il conto riparte da solo.
create or replace function public.hr_contratti_promemoria() returns integer
language plpgsql security definer set search_path = '' as $$
declare v_oggi date := (now() at time zone 'Europe/Rome')::date; n integer;
begin
  insert into public.notifications (company_id, user_id, type, title, body, entity_type, entity_id, action_url)
  select p.company_id, d.id, 'hr_contratto_scadenza',
    'Contratto in scadenza: ' || btrim(concat_ws(' ', p.nome, p.cognome)),
    case p.data_cessazione - v_oggi when 0 then 'Finisce oggi' when 1 then 'Finisce domani' else 'Finisce fra ' || (p.data_cessazione - v_oggi) || ' giorni' end
      || ' (' || to_char(p.data_cessazione, 'DD/MM/YYYY') || '). Rinnova o prepara la chiusura.',
    'hr_profilo', p.id, '/azienda/personale?tab=profili&hr_profilo=' || p.id
  from public.hr_profili p
  left join public.hr_personale_regole r on r.company_id = p.company_id
  cross join lateral (select coalesce(r.contratti_giorni_preavviso, 30) giorni) g
  join public.profiles d on d.company_id = p.company_id and not coalesce(d.is_blocked, false)
   and exists (select 1 from public.user_roles ur where ur.user_id = d.id and ur.role::text = 'company_admin')
  where p.attivo and p.data_cessazione between v_oggi and v_oggi + g.giorni
    and not exists (select 1 from public.notifications x where x.user_id = d.id and x.entity_id = p.id and x.type = 'hr_contratto_scadenza'
      and (x.created_at at time zone 'Europe/Rome')::date >= case when p.data_cessazione - v_oggi <= 7 then p.data_cessazione - 7 else p.data_cessazione - g.giorni end);
  get diagnostics n = row_count;
  return n;
end $$;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('hr-presenze-da-orario', '17 3 * * *', 'select public.hr_presenze_da_orario_notte()');
    perform cron.schedule('hr-contratti-promemoria', '52 6 * * *', 'select public.hr_contratti_promemoria()');
  end if;
end $$;

-- ── Permessi ───────────────────────────────────────────────────────────────
revoke all on function private.hr_assicura_festivita(uuid, integer), private.hr_persone_da_orario(uuid), private.hr_timbra_di_solito(uuid, date),
  private.hr_completa_presenze_interna(uuid, date, date), private.hr_timbratura_vince() from public, anon, authenticated;
revoke all on function public.hr_presenze_da_orario_notte(), public.hr_contratti_promemoria() from public, anon, authenticated;
revoke all on function public.hr_salva_regole_personale(uuid, jsonb), public.hr_completa_presenze_orario(uuid, date, date) from public, anon;
grant execute on function public.hr_salva_regole_personale(uuid, jsonb), public.hr_completa_presenze_orario(uuid, date, date) to authenticated;
