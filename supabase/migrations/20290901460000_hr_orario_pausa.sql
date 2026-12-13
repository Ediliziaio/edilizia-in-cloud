-- Explicit lunch interval, without rewriting historical or closed days.
alter table public.hr_profili
  add column if not exists pausa_pranzo_inizio time,
  add column if not exists pausa_pranzo_fine time;

create or replace function public.hr_valida_pausa() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if (new.pausa_pranzo_inizio is null) <> (new.pausa_pranzo_fine is null) then
    raise exception 'Indica inizio e fine della pausa pranzo';
  end if;
  if new.pausa_pranzo_inizio is not null then
    if new.orario_inizio is null or new.orario_fine is null
       or new.pausa_pranzo_inizio < new.orario_inizio
       or new.pausa_pranzo_fine > new.orario_fine
       or new.pausa_pranzo_fine <= new.pausa_pranzo_inizio then
      raise exception 'Pausa fuori dall’orario di lavoro';
    end if;
    new.pausa_pranzo_minuti := extract(epoch from (new.pausa_pranzo_fine-new.pausa_pranzo_inizio))/60;
    new.ore_giornaliere := extract(epoch from (new.orario_fine-new.orario_inizio))/3600-new.pausa_pranzo_minuti/60.0;
  end if;
  return new;
end $$;
create trigger hr_valida_pausa before insert or update of orario_inizio,orario_fine,pausa_pranzo_inizio,pausa_pranzo_fine,pausa_pranzo_minuti on public.hr_profili
for each row execute function public.hr_valida_pausa();

create or replace function public.ricalcola_giornata_hr(p_profilo uuid, p_data date)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  p public.hr_profili%rowtype;
  c jsonb;
  e record;
  prima time; ultima time; segmento time; pausa time;
  lavorate numeric := 0; pausa_ore numeric := 0; prevista numeric;
  ha_pausa boolean; coppie integer := 0;
begin
  if p_profilo is null or p_data is null then return; end if;
  if exists(select 1 from hr_giornate where profilo_id=p_profilo and data=p_data and bloccata) then return; end if;
  select * into p from hr_profili where id=p_profilo;
  if not found then return; end if;
  select dati into c from hr_contratti_configurati
    where company_id=p.company_id and (profilo_id=p.id or profilo_id is null) and valido_dal<=p_data
    order by (profilo_id is not null) desc,valido_dal desc,revisione desc limit 1;
  prevista := coalesce((c->'eccezioni'->>p_data::text)::numeric,
    (c->'minutiSettimana'->>extract(dow from p_data)::integer)::numeric)/60;
  prevista := coalesce(prevista,p.ore_giornaliere,8);
  select exists(select 1 from hr_timbrature where profilo_id=p.id and data_evento=p_data
    and tipo in ('pausa_inizio','pausa_fine','inizio_pausa','fine_pausa')) into ha_pausa;
  for e in select tipo,ora_evento from hr_timbrature where profilo_id=p.id and data_evento=p_data order by ora_evento,id loop
    if e.tipo='entrata' then
      prima := coalesce(prima,e.ora_evento);
      segmento := coalesce(segmento,e.ora_evento);
    elsif e.tipo in ('pausa_inizio','inizio_pausa') and segmento is not null then
      lavorate := lavorate + greatest(0,extract(epoch from(e.ora_evento-segmento))/3600);
      segmento := null; pausa := e.ora_evento;
    elsif e.tipo in ('pausa_fine','fine_pausa') and pausa is not null then
      pausa_ore := pausa_ore + greatest(0,extract(epoch from(e.ora_evento-pausa))/3600);
      segmento := e.ora_evento; pausa := null;
    elsif e.tipo='uscita' then
      ultima := e.ora_evento;
      if segmento is not null then
        lavorate := lavorate + greatest(0,extract(epoch from(e.ora_evento-segmento))/3600);
        coppie := coppie+1;
        if not ha_pausa and p.pausa_pranzo_inizio is not null then
          pausa_ore := pausa_ore + greatest(0,extract(epoch from(least(e.ora_evento,p.pausa_pranzo_fine)-greatest(segmento,p.pausa_pranzo_inizio)))/3600);
        end if;
        segmento := null;
      end if;
    end if;
  end loop;
  -- Timbrature already remove actual breaks. A scheduled break is only removed
  -- for its overlap with worked intervals; split entry/exit shifts are not charged twice.
  if not ha_pausa then
    if p.pausa_pranzo_inizio is null and coppie=1
       and lavorate>=prevista+coalesce(p.pausa_pranzo_minuti,0)/60.0 then
      pausa_ore := coalesce(p.pausa_pranzo_minuti,0)/60.0;
    end if;
    lavorate := greatest(0,lavorate-pausa_ore);
  end if;
  if prima is null and ultima is null then
    update hr_giornate set ore_lavorate=0,ore_pausa=0,ore_straordinario=0,prima_entrata=null,ultima_uscita=null,updated_at=now()
      where profilo_id=p.id and data=p_data;
    return;
  end if;
  insert into hr_giornate(company_id,profilo_id,data,ore_previste,ore_lavorate,ore_pausa,ore_straordinario,prima_entrata,ultima_uscita)
    values(p.company_id,p.id,p_data,prevista,round(lavorate,2),round(pausa_ore,2),round(greatest(0,lavorate-prevista),2),prima,ultima)
  on conflict(profilo_id,data) do update set ore_previste=excluded.ore_previste,ore_lavorate=excluded.ore_lavorate,
    ore_pausa=excluded.ore_pausa,ore_straordinario=excluded.ore_straordinario,prima_entrata=excluded.prima_entrata,ultima_uscita=excluded.ultima_uscita,updated_at=now();
end $$;
revoke all on function public.ricalcola_giornata_hr(uuid,date) from public,anon,authenticated;
