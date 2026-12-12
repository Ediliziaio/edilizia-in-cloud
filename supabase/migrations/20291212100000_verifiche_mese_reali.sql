-- Verifiche del mese: niente falsi errori sulle giornate future o sui profili
-- senza calendario, e i giorni coperti da un rapportino attribuito diventano
-- «da consolidare» invece di «giornata senza registrazione».
--
-- Prima: per PAVING STONE, dicembre 2026 produceva 338 verifiche, di cui 232
-- «giornata mancante» — 14 persone per 23 giorni lavorativi, comprese le date
-- future e le stesse 14 persone già segnalate per il calendario incompleto.
create or replace function private.hr_verifica_mese(p_company uuid, p_mese date)
 returns jsonb
 language sql
 stable
 set search_path to 'public', 'pg_temp'
as $function$
  with limiti as (
    select (p_mese + interval '1 month - 1 day')::date fine,
      least((p_mese + interval '1 month - 1 day')::date,
            (now() at time zone 'Europe/Rome')::date) fine_trascorsa
  ), giornate as (
    select g.id,g.profilo_id,g.data,g.stato,g.anomalia,g.anomalia_motivo,
      g.prima_entrata,g.ultima_uscita,g.ore_lavorate,g.ore_straordinario,g.ore_previste
    from public.hr_giornate g, limiti
    where g.company_id = p_company and g.data between p_mese and fine
  ), profili as (
    select p.id,p.employee_id,p.user_id,p.data_assunzione,p.data_cessazione,p.giorni_lavorativi
    from public.hr_profili p, limiti
    where p.company_id = p_company and (p.attivo or p.data_cessazione is not null)
      and coalesce(p.data_assunzione, p_mese) <= fine
      and coalesce(p.data_cessazione, fine) >= p_mese
  ), calendario_incompleto as (
    -- Senza assunzione o giorni lavorativi non si sa quali giornate aspettarsi:
    -- si segnala la configurazione una volta, non un errore al giorno.
    select p.id from profili p
    where p.data_assunzione is null or coalesce(cardinality(p.giorni_lavorativi),0)=0
      or exists(select 1 from unnest(p.giorni_lavorativi) x where x is null or x not in ('Lun','Mar','Mer','Gio','Ven','Sab','Dom'))
  ), rapportini as (
    select r.id,r.order_id,r.data_lavoro,r.stato,r.presenze,r.presenze_registrate,r.role_type,r.user_id,
      r.ore_lavorate,r.ore_straordinario
    from public.campo_rapportini r
    join public.orders o on o.id = r.order_id and o.company_id = r.company_id and o.deleted_at is null
    cross join limiti
    where r.company_id = p_company and r.data_lavoro between p_mese and fine
      and r.stato in ('inviato', 'approvato') and r.annullato_at is null
  ), attribuite as (
    select distinct r.id, r.order_id, r.data_lavoro, p.id profilo_id
    from rapportini r join profili p on (
      p.employee_id is not null and
      (exists(
          select 1 from jsonb_array_elements(
            (case when jsonb_typeof(r.presenze)='array' then r.presenze else '[]'::jsonb end) ||
            (case when jsonb_typeof(r.presenze_registrate)='array' then r.presenze_registrate else '[]'::jsonb end)
          ) v
          where v->>'employee_id'=p.employee_id::text
            and (case when v->>'ore' ~ '^[0-9]+([.][0-9]+)?$' then (v->>'ore')::numeric>0 else false end)
        )
        or (case when jsonb_typeof(r.presenze)='array' then jsonb_array_length(r.presenze)=0 else true end
          and r.role_type <> 'subcontractor' and r.user_id=p.user_id
          and coalesce(r.ore_lavorate,0)+coalesce(r.ore_straordinario,0)>0
          and exists(select 1 from public.employees e where e.id=p.employee_id and e.company_id=p_company and e.user_id=r.user_id)
          and (select count(*) from public.employees e where e.company_id=p_company and e.user_id=r.user_id)=1)
      )
    )
  ), ostacoli as (
    select 'giornata_hr'::text tipo, g.profilo_id, g.data, g.id record_id, null::uuid order_id
    from giornate g where (g.prima_entrata is not null and g.ultima_uscita is null)
      or (
        coalesce(g.anomalia,false) and not (
          coalesce(g.stato,'') in ('permesso','rol')
          and coalesce(g.anomalia_motivo,'')='Timbrature presenti su giornata con richiesta HR approvata'
          and coalesce(g.ore_lavorate,0)>0 and coalesce(g.ore_previste,0)>0
          and coalesce((select case when count(*)=1 then max(q.ore_richieste)+g.ore_lavorate <= g.ore_previste end from public.hr_richieste q
            where q.company_id=p_company and q.profilo_id=g.profilo_id and q.stato='approvata'
              and q.tipo=g.stato and q.data_inizio=g.data and q.data_fine=g.data and q.ore_richieste>0), false)
        )
      )
      or (g.stato in ('permesso','rol') and coalesce(g.ore_previste,0)>0
        and coalesce(g.ore_lavorate,0)-coalesce(g.ore_straordinario,0)+coalesce((
          select sum(q.ore_richieste) from public.hr_richieste q
          where q.company_id=p_company and q.profilo_id=g.profilo_id and q.stato='approvata'
            and q.tipo in ('permesso','rol') and q.data_inizio=g.data and q.data_fine=g.data and q.ore_richieste>0
        ),0)>g.ore_previste)
    union all
    select 'timbratura_orfana',t.profilo_id,t.data_evento,min(t.id::text)::uuid,null
    from public.hr_timbrature t,limiti
    where t.company_id=p_company and t.data_evento between p_mese and fine
      and not exists(select 1 from giornate g where g.profilo_id=t.profilo_id and g.data=t.data_evento)
    group by t.profilo_id,t.data_evento
    union all
    select 'richiesta',r.profilo_id,greatest(r.data_inizio,p_mese),r.id,null
    from public.hr_richieste r,limiti
    where r.company_id=p_company and r.stato='in_attesa' and r.data_inizio<=fine and r.data_fine>=p_mese
    union all
    select 'calendario',p.id,greatest(coalesce(p.data_assunzione,p_mese),p_mese),p.id,null
    from profili p where p.id in (select id from calendario_incompleto)
    union all
    -- Il giorno coperto da un rapportino attribuito non è «senza registrazione»:
    -- il lavoro c'è, manca il consolidamento in giornata HR.
    select 'rapportino_da_consolidare',a.profilo_id,a.data_lavoro,a.id,a.order_id
    from attribuite a, limiti
    where a.data_lavoro<=fine_trascorsa
      and not exists(select 1 from giornate g where g.profilo_id=a.profilo_id and g.data=a.data_lavoro)
    union all
    select 'giornata_mancante',p.id,d::date,null,null
    from profili p cross join limiti
    cross join lateral generate_series(greatest(p_mese,coalesce(p.data_assunzione,p_mese)),
      least(fine_trascorsa,coalesce(p.data_cessazione,fine_trascorsa)),interval '1 day') d
    where (array['Dom','Lun','Mar','Mer','Gio','Ven','Sab'])[extract(dow from d)::integer+1]=any(p.giorni_lavorativi)
      and p.id not in (select id from calendario_incompleto)
      and not exists(select 1 from public.hr_festivita f where f.company_id=p_company
        and (f.data=d::date or (f.ricorrente and to_char(f.data,'MM-DD')=to_char(d,'MM-DD'))))
      and not exists(select 1 from giornate g where g.profilo_id=p.id and g.data=d::date)
      and not exists(select 1 from attribuite a where a.profilo_id=p.id and a.data_lavoro=d::date)
    union all
    select 'assenza_rapportino',a.profilo_id,a.data_lavoro,a.id,a.order_id
    from attribuite a join giornate g on g.profilo_id=a.profilo_id and g.data=a.data_lavoro
    where g.stato in ('assente','ferie','malattia','infortunio','maternita','paternita','lutto')
    union all
    select 'rapportino_attesa',null,r.data_lavoro,r.id,r.order_id from rapportini r where r.stato='inviato'
    union all
    select 'profilo_ambiguo',null,a.data_lavoro,a.id,a.order_id from (
      select distinct x.id,x.order_id,x.data_lavoro,p.employee_id
      from attribuite x join profili p on p.id=x.profilo_id where p.employee_id is not null
      union
      select r.id,r.order_id,r.data_lavoro,e.id from rapportini r
      join public.employees e on e.company_id=p_company and e.user_id=r.user_id
      where r.role_type<>'subcontractor' and coalesce(r.ore_lavorate,0)+coalesce(r.ore_straordinario,0)>0
        and (case when jsonb_typeof(r.presenze)='array' then jsonb_array_length(r.presenze)=0 else true end)
        and (case when jsonb_typeof(r.presenze_registrate)='array' then jsonb_array_length(r.presenze_registrate)=0 else true end)
        and (select count(*) from public.employees e2 where e2.company_id=p_company and e2.user_id=r.user_id)=1
    ) a join profili p on p.employee_id=a.employee_id
      and coalesce(p.data_assunzione,a.data_lavoro)<=a.data_lavoro and coalesce(p.data_cessazione,a.data_lavoro)>=a.data_lavoro
    group by a.id,a.data_lavoro,a.order_id,a.employee_id having count(distinct p.id)>1
    union all
    select 'rapportino_senza_persona',null,r.data_lavoro,r.id,r.order_id from rapportini r where
      exists (select 1 from jsonb_array_elements(case when jsonb_typeof(r.presenze)='array' then r.presenze else '[]'::jsonb end) p
        where nullif(p->>'employee_id','') is null and nullif(p->>'subappaltatore_id','') is null
          and (case when p->>'ore' ~ '^[0-9]+([.][0-9]+)?$' then (p->>'ore')::numeric > 0 else false end))
      or (
        (case when jsonb_typeof(r.presenze)='array' then jsonb_array_length(r.presenze)=0 else true end)
        and r.role_type <> 'subcontractor' and coalesce(r.ore_lavorate,0)+coalesce(r.ore_straordinario,0)>0
        and (select count(*) from public.employees e where e.company_id=p_company and e.user_id=r.user_id) <> 1
        and not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(r.presenze_registrate)='array' then r.presenze_registrate else '[]'::jsonb end) p
          where nullif(p->>'employee_id','') is not null)
      )
  ), prima_pagina as (
    select * from ostacoli order by data,tipo,profilo_id,record_id limit 250
  )
  select jsonb_build_object(
    'ostacoli', coalesce((select jsonb_agg(to_jsonb(o)) from prima_pagina o),'[]'::jsonb),
    'totale', (select count(*) from ostacoli),
    'mese_concluso', p_mese<date_trunc('month',now() at time zone 'Europe/Rome')::date,
    'giornate', (select count(*) from giornate),
    'pronto', p_mese<date_trunc('month',now() at time zone 'Europe/Rome')::date
      and exists(select 1 from giornate) and not exists(select 1 from ostacoli)
  );
$function$;
