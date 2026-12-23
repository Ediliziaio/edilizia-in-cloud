-- Più o meno ore del previsto, corrette in un punto solo (22/12/2026), applicata lo stesso giorno: va dopo 20300103090000.
-- Prima la correzione fatta in Presenze non arrivava al rapportino né al costo del cantiere, e chi lavorava il sabato
-- risultava con «ore mancanti» invece che con lo straordinario.
set local lock_timeout = '3s';

-- Il sabato lavorato è straordinario anche per chi timbra e per chi viene segnato a mano. Si cambia solo la riga che serve:
-- la pausa pranzo continua a guardare l'orario normale.
do $migrazione$
declare
  v_def text; v_trovati integer; v_i integer;
  v_cambi constant text[] := array[
    'public.ricalcola_giornata_hr(uuid,date)',
    'if prima is null and ultima is null then',
    'prevista := private.hr_ore_previste(p.id, p_data);
  if prima is null and ultima is null then',
    'public.hr_rettifica_giornata(uuid,uuid,date,timestamptz,text,numeric,numeric,time,time,text)',
    'coalesce(prima.ore_previste,profilo.ore_giornaliere),p_ore,p_straordinario',
    'coalesce(prima.ore_previste,private.hr_ore_previste(p_profilo,p_data)),p_ore,p_straordinario',
    'public.hr_sistema_giornate_mese(uuid,date,text,jsonb)',
    'max(h.ore_giornaliere)::numeric previste',
    'private.hr_ore_previste(o.profilo_id, o.data) previste'];
begin
  for v_i in 1 .. array_length(v_cambi, 1) by 3 loop
    if to_regprocedure(v_cambi[v_i]) is null then raise exception 'Manca %', v_cambi[v_i]; end if;
    v_def := pg_get_functiondef(v_cambi[v_i]::regprocedure);
    if position('hr_ore_previste' in v_def) > 0 then continue; end if;
    v_trovati := (length(v_def) - length(replace(v_def, v_cambi[v_i + 1], ''))) / length(v_cambi[v_i + 1]);
    if v_trovati <> 1 then raise exception '% diversa da quella attesa (% trovati)', v_cambi[v_i], v_trovati; end if;
    execute replace(v_def, v_cambi[v_i + 1], v_cambi[v_i + 2]);
  end loop;
end $migrazione$;

-- La giornata e i suoi rapportini in un colpo solo: o cambiano tutti o nessuno. Gira coi permessi di chi salva, e ognuna delle
-- due correzioni fa i propri controlli (mese chiuso, rendiconto confermato, giornale firmato, versione letta) e lascia il suo storico.
create or replace function public.hr_correggi_ore_giorno(p_company uuid, p_profilo uuid, p_data date, p_versione timestamptz, p_stato text,
  p_ore numeric, p_straordinario numeric, p_entrata time, p_uscita time, p_motivo text, p_cantieri jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare v_id uuid; v_persona uuid; v record; r record; v_campi jsonb; v_extra numeric;
begin
  if jsonb_typeof(p_cantieri) is distinct from 'array' or jsonb_array_length(p_cantieri) not between 1 and 20 then raise exception 'Ore di cantiere non valide' using errcode = '22023'; end if;
  v_id := public.hr_rettifica_giornata(p_company, p_profilo, p_data, p_versione, p_stato, p_ore, p_straordinario, p_entrata, p_uscita, p_motivo);
  select h.employee_id into v_persona from public.hr_profili h where h.id = p_profilo and h.company_id = p_company;
  if v_persona is null then raise exception 'La persona non è collegata ai rapportini: correggi le ore dal rapportino' using errcode = '23514'; end if;
  for v in select (x->>'id')::uuid id, (x->>'versione')::timestamptz versione, (x->>'ore')::numeric ore from jsonb_array_elements(p_cantieri) x order by 1 loop
    if v.ore is null or v.ore not between 0 and 24 or round(v.ore, 2) <> v.ore then raise exception 'Ore di cantiere non valide' using errcode = '22023'; end if;
    select c.id, c.presenze, c.ore_straordinario, c.ufficio_employee_id, c.user_id into r from public.campo_rapportini c
     where c.id = v.id and c.company_id = p_company and c.data_lavoro = p_data and c.annullato_at is null;
    if not found then raise exception 'Rapportino non disponibile: riapri la giornata e controlla i dati' using errcode = '23514'; end if;
    v_extra := least(coalesce(r.ore_straordinario, 0), v.ore);
    v_campi := jsonb_build_object('ore_lavorate', v.ore - v_extra, 'ore_straordinario', v_extra);
    if jsonb_typeof(r.presenze) = 'array' and jsonb_array_length(r.presenze) > 0 then
      if (select count(*) from jsonb_array_elements(r.presenze) x where x->>'employee_id' = v_persona::text) <> 1 then
        raise exception 'Nel rapportino questa persona non compare una volta sola: correggi le ore dal rapportino' using errcode = '23514';
      end if;
      -- Con le persone elencate contano le loro ore; quelle in testata servono solo alle registrazioni dell'ufficio.
      if r.ufficio_employee_id is null then v_campi := '{}'; end if;
      v_campi := v_campi || jsonb_build_object('presenze', (select jsonb_agg(case when x->>'employee_id' = v_persona::text then x || jsonb_build_object('ore', v.ore) else x end order by n)
        from jsonb_array_elements(r.presenze) with ordinality e(x, n)));
    elsif not exists (select 1 from public.employees e where e.id = v_persona and e.company_id = p_company and e.user_id = r.user_id) then
      raise exception 'Queste ore non sono di questa persona: correggi le ore dal rapportino' using errcode = '23514';
    end if;
    perform public.rapportino_correggi(r.id, v.versione, v_campi, p_motivo);
  end loop;
  return v_id;
end $$;
revoke all on function public.hr_correggi_ore_giorno(uuid, uuid, date, timestamptz, text, numeric, numeric, time, time, text, jsonb) from public, anon;
grant execute on function public.hr_correggi_ore_giorno(uuid, uuid, date, timestamptz, text, numeric, numeric, time, time, text, jsonb) to authenticated;
