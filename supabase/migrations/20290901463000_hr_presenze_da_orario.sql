-- Opt-in schedule-based attendance. No fixed eight-hour assumption or synthetic punches.
alter table public.hr_profili add column if not exists presenze_da_orario_dal date;
alter table public.hr_giornate drop constraint if exists hr_giornate_source_check;
alter table public.hr_giornate add constraint hr_giornate_source_check check(source is null or source in('manual','whatsapp','campo','api','hr_richiesta','orario'));

create or replace function public.hr_completa_presenze_orario(p_company uuid,p_dal date,p_al date)
returns integer language plpgsql security definer set search_path=public,pg_temp as $$
declare p record; d date; c jsonb; h numeric; assenza numeric; r record; g public.hr_giornate%rowtype; v_stato text; da_verificare boolean; n integer:=0;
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
   if g.source='orario' and g.stato=v_stato and g.ore_lavorate=greatest(0,h-assenza) and coalesce(g.anomalia,false)=(assenza>h or da_verificare) then continue;end if;
   insert into public.hr_giornate(company_id,profilo_id,data,stato,ore_previste,ore_lavorate,ore_straordinario,ore_pausa,source,bloccata,anomalia,anomalia_motivo,updated_at)
   values(p_company,p.id,d,v_stato,h,greatest(0,h-assenza),0,0,'orario',true,assenza>h or da_verificare,case when da_verificare then 'Permesso su più giorni: verifica la ripartizione delle ore' when assenza>h then 'Assenze superiori alle ore previste' end,clock_timestamp())
   on conflict(profilo_id,data)do update set stato=excluded.stato,ore_lavorate=excluded.ore_lavorate,source='orario',bloccata=true,anomalia=excluded.anomalia,anomalia_motivo=excluded.anomalia_motivo,updated_at=excluded.updated_at;
   n:=n+1;
  end loop;
 end loop;
 return n;
end $$;
revoke all on function public.hr_completa_presenze_orario(uuid,date,date) from public,anon;
grant execute on function public.hr_completa_presenze_orario(uuid,date,date) to authenticated;

create or replace function public.hr_imposta_presenze_orario(p_company uuid,p_profilo uuid,p_dal date)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare old_date date;
begin
 if auth.uid() is null or public.puo_modificare_persone(p_company) is distinct from true then raise exception 'Modifica non autorizzata' using errcode='42501';end if;
 if p_dal is not null and(p_dal<(now() at time zone 'Europe/Rome')::date-366 or p_dal>(now() at time zone 'Europe/Rome')::date+366)then raise exception 'Decorrenza fuori intervallo';end if;
 select presenze_da_orario_dal into old_date from public.hr_profili where id=p_profilo and company_id=p_company for update;
 if not found then raise exception 'Profilo non accessibile';end if;
 update public.hr_profili set presenze_da_orario_dal=p_dal,updated_at=clock_timestamp() where id=p_profilo and company_id=p_company;
 perform public.log_activity(p_company,'modification','hr.schedule_attendance.configured',auth.uid(),'hr_profili',p_profilo::text,'Presenze da orario','Modalità presenze aggiornata',null,jsonb_build_object('dal',old_date),jsonb_build_object('dal',p_dal),'normal',null,'rpc:hr_imposta_presenze_orario',null);
end $$;
revoke all on function public.hr_imposta_presenze_orario(uuid,uuid,date) from public,anon;
grant execute on function public.hr_imposta_presenze_orario(uuid,uuid,date) to authenticated;

create or replace function public.hr_salva_assenza_presenze(
 p_company uuid,p_profilo uuid,p_data date,p_operazione uuid,p_tipo text,p_ore_assenza numeric,p_ore_lavorate numeric,
 p_motivo text,p_versione_giornata timestamptz,p_richiesta uuid default null,p_versione_richiesta timestamptz default null)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare ctx jsonb; old public.hr_richieste%rowtype; day public.hr_giornate%rowtype; expected numeric; rid uuid;
begin
 if auth.uid() is null or public.puo_modificare_persone(p_company) is distinct from true then raise exception 'Registrazione non autorizzata' using errcode='42501';end if;
 if p_operazione is null or p_data is null or p_data<date '1900-01-01' or p_data>(now() at time zone 'Europe/Rome')::date
 or p_tipo is null or p_tipo not in('ferie','permesso','annulla') or p_ore_assenza is null or p_ore_lavorate is null
 or p_ore_assenza<0 or p_ore_lavorate<0 or p_ore_lavorate>24 or round(p_ore_lavorate,2)<>p_ore_lavorate
 or p_ore_assenza*60<>trunc(p_ore_assenza*60) or p_ore_assenza>24
 or (p_tipo<>'annulla' and p_ore_assenza=0) or (p_tipo='annulla' and (p_richiesta is null or p_ore_assenza<>0))
 or p_motivo is null or length(btrim(p_motivo)) not between 5 and 500 then raise exception 'Controlla data, ore e motivo';end if;
 perform pg_advisory_xact_lock(hashtextextended('hr-registro:'||p_company::text,0));
 perform pg_advisory_xact_lock(hashtextextended('hr-month:'||p_company::text||':'||to_char(p_data,'YYYY-MM'),0));
 -- A retried successful creation cannot consume the balance twice.
 select id into rid from public.hr_richieste where motivo=btrim(p_motivo) and exists(select 1 from public.hr_giornate where company_id=p_company and profilo_id=p_profilo and data=p_data and ore_lavorate=p_ore_lavorate) and id=p_operazione and company_id=p_company and profilo_id=p_profilo and data_inizio=p_data and data_fine=p_data and tipo=p_tipo and ore_richieste=p_ore_assenza and stato='approvata';
 if found then return rid;end if;
 if exists(select 1 from public.hr_chiusure_mensili where company_id=p_company and mese=date_trunc('month',p_data)::date and stato='chiuso') then raise exception 'Mese HR chiuso: serve una riapertura autorizzata';end if;
 if not exists(select 1 from public.hr_profili where id=p_profilo and company_id=p_company and (attivo or data_cessazione is not null) and (data_assunzione is null or data_assunzione<=p_data) and(data_cessazione is null or data_cessazione>=p_data)) then raise exception 'Data fuori dal periodo di impiego';end if;
 select * into day from public.hr_giornate where company_id=p_company and profilo_id=p_profilo and data=p_data for update;
 if day.updated_at is distinct from p_versione_giornata then raise exception 'La giornata è cambiata: ricarica i dati';end if;
 ctx:=public.hr_contesto_assenza_presenze(p_company,p_profilo,p_data);
 expected:=(ctx->>'orePreviste')::numeric;
 if expected is null or expected<=0 then raise exception 'Nessuna ora prevista: verifica calendario e contratto';end if;
 if p_ore_lavorate-coalesce(day.ore_straordinario,0)+p_ore_assenza>expected or p_ore_lavorate<coalesce(day.ore_straordinario,0) then raise exception 'Ore ordinarie e assenza superano le ore previste';end if;
 if p_richiesta is not null then
   select * into old from public.hr_richieste where id=p_richiesta and company_id=p_company and profilo_id=p_profilo for update;
   if not found or old.stato<>'approvata' or old.updated_at is distinct from p_versione_richiesta or old.data_inizio<>p_data or old.data_fine<>p_data or old.tipo not in('ferie','permesso') then raise exception 'Richiesta cambiata o su più giorni: verifica in Richieste HR';end if;
   perform public.hr_update_richiesta_stato(old.id,'revocata',btrim(p_motivo));
 end if;
 if exists(select 1 from public.hr_richieste where company_id=p_company and profilo_id=p_profilo and stato in('in_attesa','approvata') and data_inizio<=p_data and data_fine>=p_data and tipo in('ferie','permesso','rol','malattia','infortunio','maternita','paternita','lutto','smart_working','trasferta')) then raise exception 'Esiste già una richiesta sulla giornata: verifica in Richieste HR';end if;
 if p_tipo<>'annulla' then
   insert into public.hr_richieste(id,company_id,profilo_id,tipo,data_inizio,data_fine,ore_richieste,motivo,stato)
   values(p_operazione,p_company,p_profilo,p_tipo,p_data,p_data,p_ore_assenza,btrim(p_motivo),'in_attesa');
   perform public.hr_update_richiesta_stato(p_operazione,'approvata',btrim(p_motivo));
 end if;
 insert into public.hr_giornate(company_id,profilo_id,data,stato,ore_previste,ore_lavorate,ore_straordinario,prima_entrata,ultima_uscita,bloccata,source,anomalia,updated_at,note)
 values(p_company,p_profilo,p_data,case when p_tipo='annulla' then case when p_ore_lavorate>0 then 'presente' else 'assente' end else p_tipo end,
 expected,p_ore_lavorate,coalesce(day.ore_straordinario,0),day.prima_entrata,day.ultima_uscita,true,case when day.source='orario' and p_ore_lavorate=greatest(0,expected-p_ore_assenza) then 'orario' else 'manual' end,false,clock_timestamp(),day.note)
 on conflict(profilo_id,data) do update set stato=excluded.stato,ore_previste=excluded.ore_previste,ore_lavorate=excluded.ore_lavorate,
 ore_straordinario=excluded.ore_straordinario,bloccata=true,source=excluded.source,anomalia=false,anomalia_motivo=null,updated_at=excluded.updated_at;
 perform public.log_activity(p_company,'modification','hr.day.leave_recorded',auth.uid(),'hr_giornate',coalesce(day.id,p_operazione)::text,
 'Presenze','Ferie o permesso registrato dalle presenze',null,to_jsonb(day),jsonb_build_object('ore_lavorate',p_ore_lavorate,'ore_assenza',p_ore_assenza,'tipo',p_tipo),'high',
 jsonb_build_object('motivo',btrim(p_motivo),'richiesta',p_operazione,'sostituita',p_richiesta),'rpc:hr_salva_assenza_presenze',null);
 return p_operazione;
end $$;
revoke all on function public.hr_salva_assenza_presenze(uuid,uuid,date,uuid,text,numeric,numeric,text,timestamptz,uuid,timestamptz) from public,anon;
grant execute on function public.hr_salva_assenza_presenze(uuid,uuid,date,uuid,text,numeric,numeric,text,timestamptz,uuid,timestamptz) to authenticated;

create or replace function private.hr_segnala_timbratura_dopo_rettifica()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if tg_op='UPDATE' and (old.company_id,old.profilo_id,old.data_evento,old.ora_evento,old.tipo)
    is not distinct from (new.company_id,new.profilo_id,new.data_evento,new.ora_evento,new.tipo) then return new; end if;
  if tg_op<>'INSERT' then
    update public.hr_giornate set anomalia=true, anomalia_motivo='Timbratura cambiata dopo la compilazione della giornata',updated_at=clock_timestamp()
      where company_id=old.company_id and profilo_id=old.profilo_id and data=old.data_evento and bloccata and source in('manual','orario');
  end if;
  if tg_op<>'DELETE' and (tg_op='INSERT' or (old.company_id,old.profilo_id,old.data_evento) is distinct from
    (new.company_id,new.profilo_id,new.data_evento)) then
    update public.hr_giornate set anomalia=true, anomalia_motivo='Timbratura cambiata dopo la compilazione della giornata',updated_at=clock_timestamp()
      where company_id=new.company_id and profilo_id=new.profilo_id and data=new.data_evento and bloccata and source in('manual','orario');
  end if;
  return coalesce(new,old);
end $$;

revoke all on function private.hr_segnala_timbratura_dopo_rettifica() from public,anon,authenticated;
