-- Le ore del rapportino approvato diventano presenza da sole (22/12/2026), applicata lo stesso giorno: va dopo 20300101090000.
-- Prima finivano solo nel costo della commessa: chi non timbrava restava senza presenza nel file per il consulente.
-- Vince la timbratura, se sta in piedi: entrata e uscita a pochi secondi, uscita dimenticata o meno della metà delle ore
-- del rapportino non sono una giornata, e allora valgono le ore del rapportino con la segnalazione. Quello che l'ufficio
-- scrive a mano, le ferie e i mesi chiusi non si toccano. Spegnibile per azienda. In fondo recupera novembre e dicembre 2026.
set local lock_timeout = '3s';

alter table public.hr_personale_regole add column if not exists presenze_da_rapportini boolean not null default true;
-- C'è chi timbra solo per dire «ci sono» e tiene le ore vere nel rapportino: può far valere quelle.
alter table public.hr_personale_regole add column if not exists rapportino_vale_su_timbratura boolean not null default false;
-- Le ultime ore approvate viste dalla giornata: dicono se la correzione dell'ufficio era uguale al rapportino o diversa per scelta.
alter table public.hr_giornate add column if not exists ore_rapportino numeric;

-- Ore attese quel giorno. Sabato, domenica e feste fuori orario valgono zero: chi lavora fa straordinario, non «ore mancanti».
create or replace function private.hr_ore_previste(p_profilo uuid, p_data date) returns numeric
language plpgsql stable security definer set search_path = '' as $$
declare p record; c jsonb; v numeric;
begin
  select h.company_id, h.ore_giornaliere, h.giorni_lavorativi::text[] giorni into p from public.hr_profili h where h.id = p_profilo;
  if not found then return 8; end if;
  select k.dati into c from public.hr_contratti_configurati k
   where k.company_id = p.company_id and (k.profilo_id = p_profilo or k.profilo_id is null) and k.valido_dal <= p_data
   order by (k.profilo_id is not null) desc, k.valido_dal desc, k.revisione desc limit 1;
  v := (c->'eccezioni'->>p_data::text)::numeric / 60;
  if v is not null then return v; end if;
  if exists (select 1 from public.hr_festivita f where f.company_id = p.company_id
    and (f.data = p_data or (f.ricorrente and to_char(f.data, 'MM-DD') = to_char(p_data, 'MM-DD')))) then return 0; end if;
  v := (c->'minutiSettimana'->>extract(dow from p_data)::integer)::numeric / 60;
  if v is not null then return v; end if;
  if cardinality(p.giorni) > 0 and not ((array['Dom','Lun','Mar','Mer','Gio','Ven','Sab'])[extract(dow from p_data)::integer + 1] = any (p.giorni)) then return 0; end if;
  return coalesce(p.ore_giornaliere, 8);
end $$;

-- Ore approvate della persona in quel giorno, su tutti i cantieri, come fissate con l'approvazione.
create or replace function private.hr_ore_rapportini(p_company uuid, p_employee uuid, p_data date) returns numeric
language sql stable security definer set search_path = '' as $$
  select round(coalesce(sum(replace(x->>'ore', ',', '.')::numeric), 0), 2)
    from public.campo_rapportini r
    cross join lateral jsonb_array_elements(case when jsonb_typeof(r.presenze_registrate) = 'array' then r.presenze_registrate else public.campo_presenze_effettive(r) end) x
   where r.company_id = p_company and r.data_lavoro = p_data and r.stato = 'approvato' and r.annullato_at is null
     and x->>'employee_id' = p_employee::text and x->>'ore' ~ '^[0-9]+([.,][0-9]+)?$'
$$;

-- Una giornata scritta a mano dopo l'approvazione ricorda le ore del rapportino di quel momento.
create or replace function private.hr_giornata_ore_viste() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.source = 'manual' and new.stato = 'presente' and new.ore_rapportino is null then
    select nullif(private.hr_ore_rapportini(h.company_id, h.employee_id, new.data), 0) into new.ore_rapportino from public.hr_profili h where h.id = new.profilo_id and h.employee_id is not null;
  end if;
  return new;
end $$;
drop trigger if exists hr_giornata_ore_viste on public.hr_giornate;
create trigger hr_giornata_ore_viste before insert on public.hr_giornate for each row execute function private.hr_giornata_ore_viste();

create or replace function private.hr_giornata_da_rapportini(p_company uuid, p_employee uuid, p_data date) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.hr_profili%rowtype; g public.hr_giornate%rowtype; v_ore numeric; v_previste numeric; v_extra numeric; v_quanti integer;
  v_timbrato boolean; v_vale boolean; v_incompleta boolean; v_viste numeric;
  c_motivo constant text := 'Timbrature incomplete: ore prese dal rapportino';
begin
  if p_company is null or p_employee is null or p_data is null then return; end if;
  if exists (select 1 from public.hr_personale_regole r where r.company_id = p_company and not r.presenze_da_rapportini) then return; end if;
  v_vale := exists (select 1 from public.hr_personale_regole r where r.company_id = p_company and r.rapportino_vale_su_timbratura);
  -- Due schede per la stessa persona: non si sceglie a caso, resta la segnalazione nella chiusura del mese.
  select count(*) into v_quanti from public.hr_profili h where h.company_id = p_company and h.employee_id = p_employee;
  if v_quanti <> 1 then return; end if;
  select * into p from public.hr_profili h where h.company_id = p_company and h.employee_id = p_employee;
  if p.data_assunzione > p_data or p.data_cessazione < p_data then return; end if;
  if exists (select 1 from public.hr_chiusure_mensili m where m.company_id = p_company and m.mese = date_trunc('month', p_data)::date and m.stato = 'chiuso') then return; end if;

  -- Tutti i cantieri del giorno insieme, dalle ore fissate con l'approvazione.
  v_ore := private.hr_ore_rapportini(p_company, p_employee, p_data);
  if v_ore > 24 then return; end if;

  select * into g from public.hr_giornate where profilo_id = p.id and data = p_data for update;
  v_timbrato := exists (select 1 from public.hr_timbrature t where t.profilo_id = p.id and t.data_evento = p_data);
  v_viste := g.ore_rapportino;
  if g.id is not null and v_ore > 0 and v_viste is distinct from v_ore then update public.hr_giornate set ore_rapportino = v_ore where id = g.id; end if;

  if v_timbrato then
    -- Niente da confrontare e niente da rimettere a posto.
    if v_ore = 0 and g.source is distinct from 'campo' and g.anomalia_motivo is distinct from c_motivo then return; end if;
    if coalesce(g.bloccata, false) or coalesce(g.stato, 'presente') <> 'presente' then return; end if;
    perform public.ricalcola_giornata_hr(p.id, p_data);
    select * into g from public.hr_giornate where profilo_id = p.id and data = p_data for update;
    if g.id is null then return; end if;
    v_incompleta := g.prima_entrata is null or g.ultima_uscita is null or g.ultima_uscita < g.prima_entrata or coalesce(g.ore_lavorate, 0) <= v_ore / 2
      or (select t.tipo from public.hr_timbrature t where t.profilo_id = p.id and t.data_evento = p_data order by t.ora_evento desc, t.id desc limit 1) <> 'uscita';
    if v_ore > 0 and (v_vale or v_incompleta) then
      update public.hr_giornate set ore_lavorate = v_ore, ore_straordinario = round(greatest(0, v_ore - coalesce(g.ore_previste, 8)), 2), source = 'campo',
        anomalia = not v_vale, anomalia_motivo = case when not v_vale then c_motivo end, updated_at = clock_timestamp() where id = g.id;
    elsif g.source = 'campo' or g.anomalia_motivo = c_motivo then
      update public.hr_giornate set source = 'manual', anomalia = false, anomalia_motivo = null, updated_at = clock_timestamp() where id = g.id;
    end if;
    return;
  end if;

  if g.id is null then
    if v_ore = 0 then return; end if;
    -- In ferie o malattia e insieme al lavoro: decide l'ufficio.
    if exists (select 1 from public.hr_richieste q where q.company_id = p_company and q.profilo_id = p.id and q.stato = 'approvata'
      and q.data_inizio <= p_data and q.data_fine >= p_data
      and q.tipo not in ('straordinario', 'cambio_turno', 'rimborso', 'segnalazione', 'rettifica_timbratura', 'trasferta', 'smart_working', 'altro')) then return; end if;
    v_previste := private.hr_ore_previste(p.id, p_data);
    insert into public.hr_giornate (company_id, profilo_id, data, stato, ore_previste, ore_lavorate, ore_straordinario, ore_pausa, source, bloccata, anomalia, ore_rapportino, updated_at)
    values (p_company, p.id, p_data, 'presente', v_previste, v_ore, round(greatest(0, v_ore - v_previste), 2), 0, 'campo', false, false, v_ore, clock_timestamp())
    on conflict (profilo_id, data) do nothing;
    return;
  end if;

  v_extra := round(greatest(0, v_ore - coalesce(g.ore_previste, 8)), 2);
  if g.source = 'campo' and g.stato = 'presente' and not coalesce(g.bloccata, false) then
    if v_ore = 0 then delete from public.hr_giornate where id = g.id; return; end if;
  elsif v_ore > 0 and g.stato = 'presente' and (g.source = 'orario'
      -- Rimasta vuota dopo aver tolto le timbrature.
      or (not coalesce(g.bloccata, false) and coalesce(g.ore_lavorate, 0) = 0 and g.prima_entrata is null)) then null;
  elsif g.stato in ('permesso', 'rol') and g.source = 'hr_richiesta' and not coalesce(g.bloccata, false) then
    -- Permesso di qualche ora: la causale resta, si scrivono le ore lavorate.
    if g.ore_lavorate is distinct from v_ore then
      update public.hr_giornate set ore_lavorate = v_ore, ore_straordinario = v_extra, updated_at = clock_timestamp() where id = g.id;
    end if;
    return;
  elsif g.stato = 'presente' and g.source = 'manual' and g.prima_entrata is null and v_ore > 0 and g.ore_lavorate = v_viste and v_ore <> v_viste then
    -- Scritta dall'ufficio con le stesse ore del rapportino: se il rapportino si corregge, resta uguale. Se era diversa per scelta, non cambia.
    update public.hr_giornate set ore_lavorate = v_ore, updated_at = clock_timestamp(), ore_straordinario = case
        when g.ore_straordinario = greatest(0, g.ore_lavorate - coalesce(g.ore_previste, 8)) then v_extra
        when g.ore_straordinario >= g.ore_lavorate then v_ore else least(g.ore_straordinario, v_ore) end where id = g.id;
    return;
  else return;
  end if;
  if g.source = 'campo' and g.ore_lavorate = v_ore and g.anomalia_motivo is null then return; end if;
  update public.hr_giornate set ore_lavorate = v_ore, ore_straordinario = v_extra, source = 'campo', bloccata = false, prima_entrata = null, ultima_uscita = null,
    anomalia = false, anomalia_motivo = null, updated_at = clock_timestamp() where id = g.id;
end $$;

-- Approvazione, correzione, ritiro o cancellazione: si rifanno i conti delle persone toccate, prima e dopo.
create or replace function private.hr_rapportino_su_presenze() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v record; v_voci jsonb := '[]'::jsonb;
begin
  -- Le ore possono cambiare per mano di un altro trigger: si confronta la riga, non le colonne scritte da chi salva.
  if tg_op = 'UPDATE' and (old.stato, old.presenze_registrate, old.presenze, old.ore_lavorate, old.ore_straordinario, old.data_lavoro, old.annullato_at, old.company_id, old.user_id)
    is not distinct from (new.stato, new.presenze_registrate, new.presenze, new.ore_lavorate, new.ore_straordinario, new.data_lavoro, new.annullato_at, new.company_id, new.user_id) then return null; end if;
  if tg_op <> 'INSERT' and old.stato = 'approvato' then
    v_voci := v_voci || (select coalesce(jsonb_agg(jsonb_build_object('c', old.company_id, 'd', old.data_lavoro, 'e', x->>'employee_id')), '[]') from jsonb_array_elements(case when jsonb_typeof(old.presenze_registrate) = 'array' then old.presenze_registrate else public.campo_presenze_effettive(old) end) x);
  end if;
  if tg_op <> 'DELETE' and new.stato = 'approvato' then
    v_voci := v_voci || (select coalesce(jsonb_agg(jsonb_build_object('c', new.company_id, 'd', new.data_lavoro, 'e', x->>'employee_id')), '[]') from jsonb_array_elements(case when jsonb_typeof(new.presenze_registrate) = 'array' then new.presenze_registrate else public.campo_presenze_effettive(new) end) x);
  end if;
  for v in select distinct (x->>'c')::uuid c, (x->>'d')::date d, (x->>'e')::uuid e from jsonb_array_elements(v_voci) x where x->>'e' ~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' order by 1, 2, 3 loop
    -- Una presenza che non si scrive non deve fermare l'approvazione: la chiusura del mese la segnala.
    begin
      perform private.hr_giornata_da_rapportini(v.c, v.e, v.d);
    exception when others then raise warning 'Presenza da rapportino, persona % giorno %: %', v.e, v.d, sqlerrm;
    end;
  end loop;
  return null;
end $$;
drop trigger if exists zz_hr_rapportino_su_presenze on public.campo_rapportini;
create trigger zz_hr_rapportino_su_presenze
  after insert or update or delete on public.campo_rapportini
  for each row execute function private.hr_rapportino_su_presenze();

-- La timbratura arrivata dopo si riconfronta col rapportino; tolta l'ultima, si torna alle ore del rapportino.
create or replace function private.hr_timbratura_vince() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.hr_giornate set bloccata = false, source = 'manual', ore_lavorate = 0, ore_straordinario = 0, updated_at = clock_timestamp()
   where company_id = new.company_id and profilo_id = new.profilo_id and data = new.data_evento and source in ('orario', 'campo') and stato = 'presente';
  return new;
end $$;

create or replace function private.hr_timbratura_e_rapportino() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v record;
begin
  for v in select distinct h.company_id c, h.employee_id e, x.d from public.hr_profili h
    join (values (case when tg_op <> 'INSERT' then old.profilo_id end, case when tg_op <> 'INSERT' then old.data_evento end),
                 (case when tg_op <> 'DELETE' then new.profilo_id end, case when tg_op <> 'DELETE' then new.data_evento end)) x(p, d) on x.p = h.id
    where h.employee_id is not null loop
    begin
      perform private.hr_giornata_da_rapportini(v.c, v.e, v.d);
    exception when others then raise warning 'Presenza da rapportino, persona % giorno %: %', v.e, v.d, sqlerrm;
    end;
  end loop;
  return null;
end $$;
-- Il nome lo fa partire dopo il ricalcolo delle timbrature (trg_calcola_giornata_hr).
drop trigger if exists zzz_hr_timbratura_e_rapportino on public.hr_timbrature;
create trigger zzz_hr_timbratura_e_rapportino after insert or update or delete on public.hr_timbrature
  for each row execute function private.hr_timbratura_e_rapportino();

-- Rifà i conti dei rapportini approvati da una data in poi: alla partenza per tutti, e per un'azienda quando cambia la regola.
create or replace function private.hr_rifai_da_rapportini(p_company uuid, p_dal date) returns void
language plpgsql security definer set search_path = '' as $$
declare v record;
begin
  for v in select distinct r.company_id c, r.data_lavoro d, (x->>'employee_id')::uuid e
      from public.campo_rapportini r
      cross join lateral jsonb_array_elements(case when jsonb_typeof(r.presenze_registrate) = 'array' then r.presenze_registrate else public.campo_presenze_effettive(r) end) x
     where r.stato = 'approvato' and r.annullato_at is null and r.data_lavoro >= p_dal and (p_company is null or r.company_id = p_company) and x->>'employee_id' ~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$'
     order by 1, 2, 3 loop
    begin
      perform private.hr_giornata_da_rapportini(v.c, v.e, v.d);
    exception when others then raise warning 'Arretrato, persona % giorno %: %', v.e, v.d, sqlerrm;
    end;
  end loop;
end $$;

revoke all on function private.hr_ore_previste(uuid, date), private.hr_ore_rapportini(uuid, uuid, date), private.hr_giornata_ore_viste(), private.hr_rifai_da_rapportini(uuid, date), private.hr_giornata_da_rapportini(uuid, uuid, date), private.hr_rapportino_su_presenze(), private.hr_timbratura_e_rapportino(), private.hr_timbratura_vince() from public, anon, authenticated;

-- Gli arretrati: poche centinaia di giornate (contate il 22/12/2026). I mesi chiusi e le giornate scritte a mano restano come sono.
set local statement_timeout = '60s';
select private.hr_rifai_da_rapportini(null, date '2026-11-01');
