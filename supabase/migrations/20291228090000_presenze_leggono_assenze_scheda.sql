-- Le presenze da orario leggono anche le assenze registrate nella scheda della persona (hr_assenze_eventi).
-- Prima chi era in malattia, registrata nella scheda, risultava presente per tutte le ore previste.
-- Le giornate già compilate dall'orario si correggono alla prossima apertura di Presenze; i mesi chiusi non cambiano.
set local lock_timeout = '3s';
CREATE OR REPLACE FUNCTION public.hr_completa_presenze_orario(p_company uuid, p_dal date, p_al date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare p record; d date; c jsonb; h numeric; assenza numeric; r record; evento record; g public.hr_giornate%rowtype; v_stato text; da_verificare boolean; n integer:=0;
begin
 if auth.uid() is null or public.puo_vedere_persone(p_company) is distinct from true then raise exception 'Accesso non consentito' using errcode='42501';end if;
 if p_dal is null or p_al is null or p_al<p_dal or p_al-p_dal>366 then raise exception 'Periodo non valido';end if;
 perform pg_advisory_xact_lock(hashtextextended('hr-registro:'||p_company::text,0));
 for p in select * from public.hr_profili where company_id=p_company and presenze_da_orario_dal is not null and (attivo or data_cessazione is not null) loop
  for d in select x::date from generate_series(greatest(p_dal,p.presenze_da_orario_dal,coalesce(p.data_assunzione,p_dal)),least(p_al,(now() at time zone 'Europe/Rome')::date,coalesce(p.data_cessazione,p_al)),interval '1 day')x loop
   perform pg_advisory_xact_lock(hashtextextended('hr-month:'||p_company::text||':'||to_char(d,'YYYY-MM'),0));
   if exists(select 1 from public.hr_chiusure_mensili where company_id=p_company and mese=date_trunc('month',d)::date and stato='chiuso') then continue;end if;
   select * into g from public.hr_giornate where company_id=p_company and profilo_id=p.id and data=d for update;
   -- Existing real/manual work always wins, including an explicit zero-hour correction.
   if g.id is not null and g.source is distinct from 'orario' and g.source is distinct from 'hr_richiesta' then continue;end if;
   if exists(select 1 from public.hr_timbrature where company_id=p_company and profilo_id=p.id and data_evento=d) then continue;end if;
   if g.source='hr_richiesta' and coalesce(g.ore_lavorate,0)>0 then continue;end if;
   select dati into c from public.hr_contratti_configurati where company_id=p_company and(profilo_id=p.id or profilo_id is null)and valido_dal<=d
    order by(profilo_id is not null)desc,valido_dal desc,revisione desc limit 1;
   h:=case when c is not null then coalesce((c->'eccezioni'->>d::text)::numeric,(c->'minutiSettimana'->>extract(dow from d)::integer)::numeric)/60
     when (array['Dom','Lun','Mar','Mer','Gio','Ven','Sab'])[extract(dow from d)::integer+1]=any(p.giorni_lavorativi) then p.ore_giornaliere else 0 end;
   if not(coalesce(c->'eccezioni','{}') ? d::text) and exists(select 1 from public.hr_festivita where company_id=p_company and(data=d or(ricorrente and to_char(data,'MM-DD')=to_char(d,'MM-DD')))) then h:=0;end if;
   -- Freeze the original expected hours of already generated days.
   if g.source='orario' then h:=g.ore_previste;end if;
   if h is null or h<=0 or h>24 then continue;end if;
   assenza:=0;da_verificare:=false;v_stato:='presente';
   for r in select * from public.hr_richieste where company_id=p_company and profilo_id=p.id and stato='approvata' and data_inizio<=d and data_fine>=d
    and tipo in('ferie','permesso','rol','malattia','infortunio','maternita','paternita','lutto') loop
    if cardinality(r.consumo_calendario)>0 and not(d=any(r.consumo_calendario)) then continue;end if;
    v_stato:=r.tipo;
    if r.tipo in('permesso','rol') and r.data_inizio<>r.data_fine and r.consumo_minuti is null then da_verificare:=true;end if;
    assenza:=assenza+coalesce((select (x->>'minuti')::numeric/60 from jsonb_array_elements(r.consumo_minuti)x where x->>'data'=d::text),
      case when r.data_inizio=r.data_fine then r.ore_richieste end,h);
   end loop;
   if da_verificare then assenza:=h;end if;
   -- Malattie, infortuni e congedi scritti nella scheda. Se il giorno ha già una richiesta approvata vale quella: mai contati due volte.
   if v_stato='presente' then
    select case when a.tipo in('malattia','infortunio','maternita','paternita','permesso') then a.tipo else 'assente' end stato,
     case when a.data_inizio=coalesce(a.data_fine,a.data_inizio) and a.giorni>0 and a.giorni<1 then h*a.giorni else h end ore
     into evento from public.hr_assenze_eventi a where a.company_id=p_company and a.hr_profilo_id=p.id
     and a.data_inizio<=d and coalesce(a.data_fine,a.data_inizio)>=d order by a.data_inizio desc,a.id limit 1;
    if found then v_stato:=evento.stato;assenza:=evento.ore;end if;
   end if;
   if g.source='orario' and g.stato=v_stato and g.ore_lavorate=greatest(0,h-assenza) and coalesce(g.anomalia,false)=(assenza>h or da_verificare) then continue;end if;
   insert into public.hr_giornate(company_id,profilo_id,data,stato,ore_previste,ore_lavorate,ore_straordinario,ore_pausa,source,bloccata,anomalia,anomalia_motivo,updated_at)
   values(p_company,p.id,d,v_stato,h,greatest(0,h-assenza),0,0,'orario',true,assenza>h or da_verificare,case when da_verificare then 'Permesso su più giorni: verifica la ripartizione delle ore' when assenza>h then 'Assenze superiori alle ore previste' end,clock_timestamp())
   on conflict(profilo_id,data)do update set stato=excluded.stato,ore_lavorate=excluded.ore_lavorate,source='orario',bloccata=true,anomalia=excluded.anomalia,anomalia_motivo=excluded.anomalia_motivo,updated_at=excluded.updated_at;
   n:=n+1;
  end loop;
 end loop;
 return n;
end $function$;
