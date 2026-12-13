-- Read-time bridge: approved legacy requests reserve configured minutes once.
-- Legacy balances in days are never converted or mutated by this bridge.
create or replace function public.hr_proietta_richieste_persona(p_company uuid,p_profilo uuid,p_rows jsonb)returns jsonb
language plpgsql security invoker set search_path=public,pg_temp as $$
declare result jsonb:=p_rows;r record;active jsonb;base jsonb;days date[];day date;minutes numeric;explicit_hours numeric;total numeric;giorni jsonb;c jsonb;causale text;message text;
begin
 if auth.uid()is null or public.puo_vedere_persone(p_company)is distinct from true then raise exception 'Accesso non consentito'using errcode='42501';end if;
 if p_profilo is null then return result;end if;
 if not exists(select 1 from public.hr_profili where id=p_profilo and company_id=p_company)then raise exception 'Persona non accessibile';end if;
 for r in select * from public.hr_richieste where company_id=p_company and profilo_id=p_profilo and tipo in('ferie','permesso')order by id loop
  causale:=case when r.tipo='ferie'then 'ferie'else 'permesso_retribuito'end;
  select x into active from(select distinct on(x->>'entita_id')x from jsonb_array_elements(p_rows)x where x->>'tipo'='movimento' order by x->>'entita_id',(x->>'revisione')::integer desc)v where x->'dati'->>'origine'='hr_richieste:'||r.id::text and x->'dati'->>'stato'<>'annullata'limit 1;
  base:=jsonb_build_object('id',r.id,'entita_id',r.id,'company_id',p_company,'profilo_id',p_profilo,'revisione',0,'richiesta_id',r.id,'created_at',coalesce(r.updated_at,r.created_at),'created_by',null);
  message:=null;
  if active is not null then
   if r.stato<>'approvata'or(active->'dati'->>'origineVersione')::timestamptz is distinct from r.updated_at then message:='Richiesta HR modificata dopo la consuntivazione: verifica '||r.data_inizio;else continue;end if;
  elsif r.stato='approvata'then
   begin
    select array_agg(distinct d order by d)into days from unnest(case when cardinality(r.consumo_calendario)>0 then r.consumo_calendario when r.data_inizio=r.data_fine then array[r.data_inizio]else array[]::date[]end)d;
    if coalesce(cardinality(days),0)not between 1 and 366 then raise exception 'Calendario approvato da verificare';end if;
    explicit_hours:=case when r.tipo='permesso'then coalesce(r.consumo_permessi,r.ore_richieste)else r.ore_richieste end;
    giorni:='[]';total:=0;
    foreach day in array days loop
     if day<r.data_inizio or day>r.data_fine then raise exception 'Calendario approvato fuori periodo';end if;
     if cardinality(days)=1 and explicit_hours is not null then minutes:=explicit_hours*60;
     else
      select dati into c from public.hr_contratti_configurati where company_id=p_company and(profilo_id=p_profilo or profilo_id is null)and valido_dal<=day order by(profilo_id is not null)desc,valido_dal desc,revisione desc limit 1;
      if c is null then raise exception 'Contratto con decorrenza da configurare';end if;
      minutes:=coalesce((c->'eccezioni'->>day::text)::numeric,(c->'minutiSettimana'->>extract(dow from day)::integer)::numeric);
     end if;
     if minutes is null or minutes<>trunc(minutes)or minutes not between 1 and 1440 then raise exception 'Durata approvata da verificare';end if;
     total:=total+minutes;giorni:=giorni||jsonb_build_array(jsonb_build_object('data',day,'minuti',minutes,'orderId',null));
    end loop;
    if cardinality(days)>1 and explicit_hours is not null and total<>explicit_hours*60 then raise exception 'Durata su più giornate da ripartire';end if;
    result:=result||jsonb_build_array(base||jsonb_build_object('tipo','movimento','dati',jsonb_build_object('causale',causale,'tipo','assenza','stato','approvata','giorni',giorni,'nota','Richiesta HR approvata · '||r.data_inizio||' / '||r.data_fine,'origine','hr_richieste:'||r.id::text,'origineVersione',r.updated_at)));
   exception when others then message:=sqlerrm||' · '||r.data_inizio||' / '||r.data_fine;end;
  else continue;end if;
  if message is not null then result:=result||jsonb_build_array(base||jsonb_build_object('tipo','avviso','dati',jsonb_build_object('causale',causale,'dal',r.data_inizio,'al',r.data_fine,'nota',message,'richiesta',r.id)));end if;
 end loop;
 return result;
end $$;
revoke all on function public.hr_proietta_richieste_persona(uuid,uuid,jsonb)from public,anon;
grant execute on function public.hr_proietta_richieste_persona(uuid,uuid,jsonb)to authenticated;

create or replace function public.hr_leggi_registro_personale(p_company uuid,p_profilo uuid,p_documenti_azienda boolean default false)returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare result jsonb;
begin
 if auth.uid()is null or public.puo_vedere_persone(p_company)is distinct from true then raise exception 'Accesso non consentito'using errcode='42501';end if;
 if p_profilo is not null and not exists(select 1 from public.hr_profili where id=p_profilo and company_id=p_company)then raise exception 'Persona non accessibile';end if;
 select coalesce(jsonb_agg(to_jsonb(r)-'comando'order by r.created_at desc,r.revisione desc),'[]'::jsonb)into result from public.hr_personale_registro r
 where r.company_id=p_company and case when p_documenti_azienda then r.tipo='documento'and(p_profilo is null or r.profilo_id=p_profilo)else(r.profilo_id is null or r.profilo_id=p_profilo)end;
 if not p_documenti_azienda then result:=public.hr_proietta_richieste_persona(p_company,p_profilo,result);end if;
 return result;
end $$;

create or replace function public.hr_registro_verifica_fonti()returns trigger language plpgsql security invoker set search_path=public,pg_temp as $$
declare rows jsonb;projected jsonb;source jsonb;previous jsonb;negative_allowed boolean;bad boolean;
begin
 if new.tipo not in('movimento','export')then return new;end if;
 if auth.uid()is null or public.puo_modificare_persone(new.company_id)is distinct from true then raise exception 'Operazione non consentita'using errcode='42501';end if;
 select coalesce(jsonb_agg(to_jsonb(r)-'comando'),'[]'::jsonb)into rows from public.hr_personale_registro r where r.company_id=new.company_id and(r.profilo_id is null or r.profilo_id=new.profilo_id);
 if new.tipo='export'then
  projected:=public.hr_proietta_richieste_persona(new.company_id,new.profilo_id,rows);
  new.dati:=new.dati||jsonb_build_object('movimenti',coalesce((select jsonb_agg(x)from jsonb_array_elements(projected)x where x->>'tipo'='movimento'),'[]'::jsonb),'avvisi',coalesce((select jsonb_agg(x->'dati'->>'nota')from jsonb_array_elements(projected)x where x->>'tipo'='avviso'and x->'dati'->>'dal'<=((new.dati->>'mese')||'-31')and x->'dati'->>'al'>=((new.dati->>'mese')||'-01')),'[]'::jsonb));
  if octet_length(new.dati::text)>1048576 then raise exception 'Copia storica troppo estesa';end if;return new;
 end if;
 select x into previous from jsonb_array_elements(rows)x where x->>'entita_id'=new.entita_id::text order by(x->>'revisione')::integer desc limit 1;
 if previous is null and new.dati->>'origine'like 'hr_richieste:%'then
  perform 1 from public.hr_richieste where company_id=new.company_id and profilo_id=new.profilo_id and id=substring(new.dati->>'origine'from 14)::uuid for share;
  projected:=public.hr_proietta_richieste_persona(new.company_id,new.profilo_id,rows);
  select x->'dati'into source from jsonb_array_elements(projected)x where x->>'tipo'='movimento'and x->>'revisione'='0'and x->'dati'->>'origine'=new.dati->>'origine';
  if source is null or new.dati is distinct from(source||'{"stato":"consuntivata"}'::jsonb)then raise exception 'Richiesta HR aggiornata: ricarica prima di consuntivare';end if;
 end if;
 projected:=public.hr_proietta_richieste_persona(new.company_id,new.profilo_id,rows||jsonb_build_array(to_jsonb(new)-'comando'));
 with latest as(select distinct on(x->>'entita_id')x->'dati'd from jsonb_array_elements(projected)x where x->>'tipo'='movimento'order by x->>'entita_id',(x->>'revisione')::integer desc),daily as(select g->>'data'data,sum((g->>'minuti')::numeric)minutes from latest cross join lateral jsonb_array_elements(d->'giorni')g where d->>'tipo'='assenza'and d->>'stato'<>'annullata'group by g->>'data')select exists(select 1 from daily where minutes>1440)into bad;
 if bad then raise exception 'Le assenze superano 24 ore nella stessa giornata';end if;
 select coalesce((x->'dati'->>'consentiSaldoNegativo')::boolean,false)into negative_allowed from jsonb_array_elements(rows)x where x->>'tipo'='regole'order by(x->>'profilo_id'is not null)desc,(x->>'created_at')::timestamptz desc limit 1;
 if not coalesce(negative_allowed,false)then
  with latest as(select distinct on(x->>'entita_id')x->'dati'd from jsonb_array_elements(projected)x where x->>'tipo'='movimento'order by x->>'entita_id',(x->>'revisione')::integer desc),opening as(select min(g->>'data')dal from latest cross join lateral jsonb_array_elements(d->'giorni')g where d->>'tipo'='saldo_iniziale'and d->>'causale'=new.dati->>'causale'and d->>'stato'<>'annullata'),total as(select sum(case when d->>'tipo'='assenza'then -(g->>'minuti')::numeric else(g->>'minuti')::numeric end)saldo from latest cross join lateral jsonb_array_elements(d->'giorni')g cross join opening where dal is not null and g->>'data'>=dal and d->>'causale'=new.dati->>'causale'and d->>'stato'<>'annullata'and(d->>'tipo'='assenza'or(g->>'data')::date<=(current_timestamp at time zone 'Europe/Rome')::date))select exists(select 1 from total where saldo<0)into bad;
  if bad then raise exception 'Saldo insufficiente, comprese le richieste HR prenotate';end if;
 end if;
 return new;
end $$;
revoke all on function public.hr_registro_verifica_fonti()from public,anon,authenticated;
drop trigger if exists zy_hr_registro_fonti on public.hr_personale_registro;
create trigger zy_hr_registro_fonti before insert on public.hr_personale_registro for each row execute function public.hr_registro_verifica_fonti();
