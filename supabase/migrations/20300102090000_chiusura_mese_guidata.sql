-- Chiusura del mese guidata: quante cose mancano e a chi, e le correzioni in blocco.
-- NON ancora applicata (22/12/2026). Va dopo 20291212100000, 20291228100000 e 20300101090000.
-- A novembre 2026 nessuna azienda aveva mai chiuso un mese: le verifiche erano centinaia, da sistemare un giorno alla volta.
set local lock_timeout = '3s';

-- L'elenco completo delle cose da sistemare esce dal controllo di oggi, che ne restituiva solo le prime 250.
-- Partite IVA e collaboratori non hanno giornate obbligatorie: non fermano più la chiusura.
do $migrazione$
declare
  v_def text; v_trovati integer; v_taglio integer; v_i integer;
  v_cambi constant text[] := array[
    'FUNCTION private.hr_verifica_mese(', 'FUNCTION private.hr_ostacoli_mese(',
    'RETURNS jsonb', 'RETURNS TABLE(tipo text, profilo_id uuid, data date, record_id uuid, order_id uuid)',
    'p.data_cessazione,p.giorni_lavorativi' || chr(10), 'p.data_cessazione,p.giorni_lavorativi,coalesce(p.tipo_contratto,'''') in (''partita_iva'',''collaborazione'',''consulenza'') autonomo' || chr(10),
    'from profili p where p.id in (select id from calendario_incompleto)', 'from profili p where not p.autonomo and p.id in (select id from calendario_incompleto)',
    'and p.id not in (select id from calendario_incompleto)', 'and not p.autonomo and p.id not in (select id from calendario_incompleto)'];
begin
  if to_regprocedure('private.hr_ostacoli_mese(uuid,date)') is not null then return; end if;
  v_def := pg_get_functiondef('private.hr_verifica_mese(uuid,date)'::regprocedure);
  for v_i in 1 .. array_length(v_cambi, 1) by 2 loop
    v_trovati := (length(v_def) - length(replace(v_def, v_cambi[v_i], ''))) / length(v_cambi[v_i]);
    if v_trovati <> 1 then raise exception 'hr_verifica_mese diversa da quella attesa (% trovati): %', v_trovati, v_cambi[v_i]; end if;
    v_def := replace(v_def, v_cambi[v_i], v_cambi[v_i + 1]);
  end loop;
  v_taglio := position('), prima_pagina as (' in v_def);
  if v_taglio = 0 then raise exception 'hr_verifica_mese diversa da quella attesa: manca prima_pagina'; end if;
  execute left(v_def, v_taglio - 1) || ')' || chr(10) || '  select o.tipo,o.profilo_id,o.data,o.record_id,o.order_id from ostacoli o;' || chr(10) || '$function$';
end $migrazione$;

-- Stesso risultato di prima, più «riepilogo»: per ogni cosa da sistemare quante volte, a chi, da quando a quando.
create or replace function private.hr_verifica_mese(p_company uuid, p_mese date) returns jsonb
language sql stable set search_path to 'public', 'pg_temp' as $$
  with ostacoli as materialized (select * from private.hr_ostacoli_mese(p_company, p_mese)),
  giornate as (select count(*) n from public.hr_giornate g where g.company_id = p_company and g.data between p_mese and (p_mese + interval '1 month - 1 day')::date),
  prima_pagina as (select * from ostacoli order by data, tipo, profilo_id, record_id limit 250),
  riepilogo as (select tipo, profilo_id, count(*) n, min(data) dal, max(data) al from ostacoli group by tipo, profilo_id)
  select jsonb_build_object(
    'ostacoli', coalesce((select jsonb_agg(to_jsonb(o)) from prima_pagina o), '[]'::jsonb),
    'riepilogo', coalesce((select jsonb_agg(to_jsonb(r) order by r.tipo, r.n desc, r.profilo_id) from riepilogo r), '[]'::jsonb),
    'totale', (select count(*) from ostacoli),
    'mese_concluso', p_mese < date_trunc('month', now() at time zone 'Europe/Rome')::date,
    'giornate', (select n from giornate),
    'pronto', p_mese < date_trunc('month', now() at time zone 'Europe/Rome')::date and (select n from giornate) > 0 and not exists (select 1 from ostacoli))
$$;

-- Una sola persona, un solo periodo: stesso calcolo delle presenze da orario, chiesto a mano per i giorni rimasti vuoti.
do $migrazione$
declare
  v_def text; v_trovati integer; v_i integer;
  v_cambi constant text[] := array[
    'FUNCTION private.hr_completa_presenze_interna(p_company uuid, p_dal date, p_al date)', 'FUNCTION private.hr_compila_da_orario(p_company uuid, p_dal date, p_al date, p_profilo uuid)',
    'for p in select * from private.hr_persone_da_orario(p_company) loop',
    'for p in select h.id, h.giorni_lavorativi::text[] giorni_lavorativi, h.ore_giornaliere::numeric ore_giornaliere, h.data_assunzione, h.data_cessazione, p_dal presenze_da_orario_dal, p_dal propria_dal
   from public.hr_profili h where h.company_id=p_company and h.id=p_profilo and (h.attivo or h.data_cessazione is not null) loop'];
begin
  if to_regprocedure('private.hr_compila_da_orario(uuid,date,date,uuid)') is not null then return; end if;
  v_def := pg_get_functiondef('private.hr_completa_presenze_interna(uuid,date,date)'::regprocedure);
  for v_i in 1 .. array_length(v_cambi, 1) by 2 loop
    v_trovati := (length(v_def) - length(replace(v_def, v_cambi[v_i], ''))) / length(v_cambi[v_i]);
    if v_trovati <> 1 then raise exception 'hr_completa_presenze_interna diversa da quella attesa (% trovati): %', v_trovati, v_cambi[v_i]; end if;
    v_def := replace(v_def, v_cambi[v_i], v_cambi[v_i + 1]);
  end loop;
  execute v_def;
end $migrazione$;

-- Correzioni in blocco. Tocca solo i giorni che il controllo segnala in questo momento: una giornata che esiste non si cambia mai.
-- p_voci: [{"profilo": uuid}] oppure, per le ore di cantiere, [{"profilo": uuid, "data": "AAAA-MM-GG", "ore": 8}].
create or replace function public.hr_sistema_giornate_mese(p_company uuid, p_mese date, p_tipo text, p_voci jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare v record; n integer := 0;
begin
  if auth.uid() is null or public.puo_modificare_persone(p_company) is distinct from true or public.utente_sola_lettura(p_company) then
    raise exception 'Modifica non autorizzata' using errcode = '42501'; end if;
  if p_mese is null or extract(day from p_mese) <> 1 or p_mese < date '2000-01-01' or p_mese > now()::date then raise exception 'Mese non valido'; end if;
  if p_tipo is null or p_tipo not in ('giornata_mancante', 'timbratura_orfana', 'rapportino_da_consolidare')
    or p_voci is null or jsonb_typeof(p_voci) <> 'array' or jsonb_array_length(p_voci) not between 1 and 2000 then raise exception 'Correzione non valida'; end if;
  perform pg_advisory_xact_lock(hashtextextended('hr-registro:' || p_company::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('hr-month:' || p_company::text || ':' || to_char(p_mese, 'YYYY-MM'), 0));
  if exists (select 1 from public.hr_chiusure_mensili c where c.company_id = p_company and c.mese = p_mese and c.stato = 'chiuso') then
    raise exception 'Mese HR % chiuso: serve una riapertura autorizzata con motivo', to_char(p_mese, 'YYYY-MM'); end if;
  -- Senza Natale in calendario il 25 dicembre risulterebbero tutti presenti.
  if p_tipo = 'giornata_mancante' then perform private.hr_assicura_festivita(p_company, extract(year from p_mese)::integer); end if;

  for v in
    select o.profilo_id, o.data, max(x.ore) ore, max(h.ore_giornaliere)::numeric previste
      from private.hr_ostacoli_mese(p_company, p_mese) o
      join jsonb_to_recordset(p_voci) as x(profilo uuid, data date, ore numeric) on x.profilo = o.profilo_id and (x.data = o.data or (x.data is null and p_tipo <> 'rapportino_da_consolidare'))
      join public.hr_profili h on h.id = o.profilo_id and h.company_id = p_company
     where o.tipo = p_tipo and o.data < (now() at time zone 'Europe/Rome')::date
       -- Chi ha chiesto un'assenza ancora da decidere non si segna presente: prima si risponde alla richiesta.
       and not (p_tipo = 'giornata_mancante' and exists (select 1 from public.hr_richieste q where q.company_id = p_company and q.profilo_id = o.profilo_id
         and q.stato = 'in_attesa' and q.data_inizio <= o.data and q.data_fine >= o.data
         and q.tipo not in ('straordinario', 'cambio_turno', 'rimborso', 'segnalazione', 'rettifica_timbratura', 'altro')))
     group by o.profilo_id, o.data order by o.data, o.profilo_id
  loop
    if p_tipo = 'giornata_mancante' then
      n := n + private.hr_compila_da_orario(p_company, v.data, v.data, v.profilo_id);
    elsif p_tipo = 'timbratura_orfana' then
      perform public.ricalcola_giornata_hr(v.profilo_id, v.data);
      if exists (select 1 from public.hr_giornate g where g.profilo_id = v.profilo_id and g.data = v.data) then n := n + 1; end if;
    else
      if v.ore is null or v.ore <= 0 or v.ore > 24 then raise exception 'Ore di cantiere non valide il %', to_char(v.data, 'DD/MM/YYYY'); end if;
      insert into public.hr_giornate (company_id, profilo_id, data, stato, ore_previste, ore_lavorate, ore_straordinario, bloccata, source, anomalia, updated_at)
      values (p_company, v.profilo_id, v.data, 'presente', v.previste, round(v.ore, 2), case when v.previste > 0 then round(greatest(0, v.ore - v.previste), 2) else 0 end, true, 'manual', false, clock_timestamp())
      on conflict (profilo_id, data) do nothing;
      if found then n := n + 1; end if;
    end if;
  end loop;

  if n > 0 then
    perform public.log_activity(p_company, 'modification', 'hr.days.completed', auth.uid(), 'hr_giornate', p_company::text, to_char(p_mese, 'MM/YYYY'),
      case p_tipo when 'giornata_mancante' then 'Giorni vuoti segnati presenti secondo l''orario: ' when 'timbratura_orfana' then 'Ore ricalcolate dalle timbrature: ' else 'Ore di cantiere riportate nelle presenze: ' end || n,
      null, null, null, 'high', jsonb_build_object('mese', p_mese, 'tipo', p_tipo, 'giornate', n, 'voci', p_voci), 'rpc:hr_sistema_giornate_mese', null);
  end if;
  return n;
end $$;

-- ── Permessi ───────────────────────────────────────────────────────────────
-- hr_ostacoli_mese gira coi diritti di chi legge, come hr_verifica_mese che la chiama.
revoke all on function private.hr_ostacoli_mese(uuid, date), private.hr_verifica_mese(uuid, date) from public, anon;
grant execute on function private.hr_ostacoli_mese(uuid, date), private.hr_verifica_mese(uuid, date) to authenticated;
revoke all on function private.hr_compila_da_orario(uuid, date, date, uuid) from public, anon, authenticated;
revoke all on function public.hr_sistema_giornate_mese(uuid, date, text, jsonb) from public, anon;
grant execute on function public.hr_sistema_giornate_mese(uuid, date, text, jsonb) to authenticated;
