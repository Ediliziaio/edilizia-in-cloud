-- Segue il registro della manodopera. Usa il lock condiviso dalle scritture HR.
set local lock_timeout = '3s';

create or replace function private.hr_verifica_mese(p_company uuid, p_mese date)
returns jsonb language sql stable set search_path = public, pg_temp as $$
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
$$;
revoke all on function private.hr_verifica_mese(uuid,date) from public,anon,authenticated;

create or replace function public.hr_verifica_mese(p_company uuid,p_mese date)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno()
    or (public.e_amministratore_di(p_company) or public.has_role(auth.uid(),'super_admin'::public.app_role)) is distinct from true then
    raise exception 'Controllo mensile non autorizzato' using errcode='42501';
  end if;
  if p_mese is null or extract(day from p_mese)<>1 or p_mese<date '1900-01-01' or p_mese>date '2199-12-01' then
    raise exception 'Mese non valido';
  end if;
  return private.hr_verifica_mese(p_company,p_mese);
end $$;

revoke all on function public.hr_verifica_mese(uuid,date) from public,anon;
grant execute on function public.hr_verifica_mese(uuid,date) to authenticated;

create or replace function private.hr_snapshot_mese(p_company uuid,p_mese date,v_end date)
returns jsonb language sql stable set search_path=public,pg_temp as $$
  select jsonb_build_object(
    'versione',1,
    'rilevato_il',now(),
    'giornate',coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',g.id,'profilo_id',g.profilo_id,'data',g.data,'stato',g.stato,'source',g.source,
        'ore_lavorate',g.ore_lavorate,'ore_straordinario',g.ore_straordinario,'ore_previste',g.ore_previste
      ) order by g.data,g.id)
      from public.hr_giornate g where g.company_id=p_company and g.data between p_mese and v_end
    ),'[]'::jsonb),
    'causali',coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',r.id,'profilo_id',r.profilo_id,'tipo',r.tipo,'data_inizio',r.data_inizio,'data_fine',r.data_fine,
        'ore_richieste',r.ore_richieste,'calendario',r.consumo_calendario,'stato',r.stato
      ) order by r.data_inizio,r.id)
      from public.hr_richieste r where r.company_id=p_company and r.data_inizio<=v_end and r.data_fine>=p_mese
        and r.stato='approvata'
        and r.tipo in ('ferie','permesso','rol','malattia','infortunio','maternita','paternita','lutto')
    ),'[]'::jsonb),
    'rapportini',coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',r.id,'data',r.data_lavoro,'order_id',r.order_id,'commessa',o.order_code,'descrizione',r.descrizione_lavori,
        'stato',r.stato,'fonte',r.source,'ruolo',r.role_type,'user_id',r.user_id,'ufficio_employee_id',r.ufficio_employee_id,
        'ore_lavorate',r.ore_lavorate,'ore_straordinario',r.ore_straordinario,
        'presenze',r.presenze,'presenze_registrate',r.presenze_registrate,'costo_registrato_at',r.costo_registrato_at
      ) order by r.data_lavoro,r.id)
      from public.campo_rapportini r
      join public.orders o on o.id=r.order_id and o.company_id=r.company_id and o.deleted_at is null
      where r.company_id=p_company and r.data_lavoro between p_mese and v_end
        and r.stato in ('inviato','approvato','rifiutato') and r.annullato_at is null
    ),'[]'::jsonb)
  );
$$;

revoke all on function private.hr_snapshot_mese(uuid,date,date) from public,anon,authenticated;

-- Lo storico con presenze registrate rimane privato. Accesso ai metadati
-- invariato tramite le policy HR già esistenti.
revoke select on public.hr_chiusure_storico from authenticated;
grant select(id,company_id,mese,revisione,stato,attore,motivo,registrato_il) on public.hr_chiusure_storico to authenticated;

create or replace function private.hr_mese_transizione()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_end date; v_actor uuid:=auth.uid(); controlli jsonb;
begin
  if v_actor is null or public.utente_bloccato() or public.utente_e_cliente_esterno() or public.utente_sola_lettura(new.company_id)
    or (public.e_amministratore_di(new.company_id) or public.has_role(v_actor,'super_admin'::public.app_role)) is distinct from true then
    raise exception 'Permessi insufficienti per la chiusura HR';
  end if;
  if tg_op='UPDATE' and (new.company_id<>old.company_id or new.mese<>old.mese) then raise exception 'Periodo e azienda non modificabili'; end if;
  if new.mese<>date_trunc('month',new.mese)::date or new.mese is null then raise exception 'Mese non valido'; end if;
  perform pg_advisory_xact_lock(hashtextextended('hr-month:'||new.company_id::text||':'||to_char(new.mese,'YYYY-MM'),0));
  if nullif(btrim(new.motivo),'') is null or length(btrim(new.motivo))<5 or length(new.motivo)>2000 then raise exception 'Inserisci un motivo tra 5 e 2000 caratteri'; end if;
  if tg_op='INSERT' and new.stato<>'chiuso' then raise exception 'Non esiste un mese chiuso da riaprire'; end if;
  if tg_op='UPDATE' and new.stato=old.stato then raise exception 'Il mese è già in questo stato'; end if;
  new.revisione:=case when tg_op='INSERT' then 1 else old.revisione+1 end;
  new.motivo:=btrim(new.motivo);
  v_end:=(new.mese+interval '1 month'-interval '1 day')::date;
  if new.stato='chiuso' then
    controlli:=private.hr_verifica_mese(new.company_id,new.mese);
    if not (controlli->>'mese_concluso')::boolean then raise exception 'Puoi chiudere soltanto un mese concluso'; end if;
    if (controlli->>'totale')::integer>0 then raise exception 'Restano % registrazioni da verificare. Aggiorna il controllo mensile.',controlli->>'totale'; end if;
    if not (controlli->>'pronto')::boolean then raise exception 'Nessuna giornata HR da chiudere'; end if;
    new.snapshot:=private.hr_snapshot_mese(new.company_id,new.mese,v_end);
    new.chiuso_il:=now();new.chiuso_da:=v_actor;
  elsif new.stato='aperto' then
    new.riaperto_il:=now();new.snapshot:=old.snapshot;new.chiuso_il:=old.chiuso_il;new.chiuso_da:=old.chiuso_da;
  else raise exception 'Stato non valido'; end if;
  insert into public.hr_chiusure_storico(company_id,mese,revisione,stato,attore,motivo,snapshot)
    values(new.company_id,new.mese,new.revisione,new.stato,v_actor,new.motivo,case when new.stato='chiuso' then new.snapshot else '{}'::jsonb end);
  return new;
end $$;

-- Il mese si decide su entrambi i lati di una modifica. Lo stesso lock
-- serializza la chiusura con l'approvazione, la rettifica e l'annullamento.
create or replace function private.hr_blocca_rapportino_mese_chiuso()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_periodi jsonb := '[]'::jsonb; r record;
begin
  if tg_op <> 'INSERT' and old.annullato_at is null and old.stato in ('inviato','approvato','rifiutato') then
    v_periodi := v_periodi || jsonb_build_array(jsonb_build_object('company_id',old.company_id,'data',old.data_lavoro));
  end if;
  if tg_op <> 'DELETE' and new.annullato_at is null and new.stato in ('inviato','approvato','rifiutato') then
    v_periodi := v_periodi || jsonb_build_array(jsonb_build_object('company_id',new.company_id,'data',new.data_lavoro));
  end if;
  for r in select distinct (x->>'company_id')::uuid company_id,date_trunc('month',(x->>'data')::date)::date mese
    from jsonb_array_elements(v_periodi) x order by 1,2
  loop
    perform pg_advisory_xact_lock(hashtextextended('hr-month:'||r.company_id::text||':'||to_char(r.mese,'YYYY-MM'),0));
    if exists(select 1 from public.hr_chiusure_mensili c
      where c.company_id=r.company_id and c.mese=r.mese and c.stato='chiuso') then
      raise exception 'Mese HR % chiuso: serve una riapertura autorizzata con motivo',to_char(r.mese,'YYYY-MM');
    end if;
  end loop;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;

revoke all on function private.hr_blocca_rapportino_mese_chiuso() from public,anon,authenticated;
drop trigger if exists hr_guard_mese_rapportini on public.campo_rapportini;
drop trigger if exists aa_hr_guard_mese_rapportini on public.campo_rapportini;
create trigger aa_hr_guard_mese_rapportini before insert or delete or
  update of company_id,order_id,user_id,role_type,data_lavoro,stato,annullato_at,source,ufficio_employee_id,
    ore_lavorate,ore_straordinario,presenze,presenze_registrate,costo_registrato_at,descrizione_lavori
  on public.campo_rapportini for each row execute function private.hr_blocca_rapportino_mese_chiuso();
alter table public.campo_rapportini enable always trigger aa_hr_guard_mese_rapportini;

-- Il registro consolidato è rettificabile senza cambiare la timbratura di origine.
-- Il blocco della giornata usa la stessa precedenza delle richieste approvate.
create or replace function public.hr_rettifica_giornata(
  p_company uuid, p_profilo uuid, p_data date, p_versione timestamptz, p_stato text,
  p_ore numeric, p_straordinario numeric, p_entrata time, p_uscita time, p_motivo text
) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare
  profilo record;
  prima public.hr_giornate%rowtype;
  dopo public.hr_giornate%rowtype;
  v_mese date;
begin
  if auth.uid() is null or public.puo_modificare_persone(p_company) is distinct from true then
    raise exception 'Rettifica giornata non autorizzata' using errcode='42501';
  end if;
  if p_data is null or p_data<date '1900-01-01' or p_data>(now() at time zone 'Europe/Rome')::date
    or p_stato is null or nullif(btrim(p_motivo),'') is null or length(btrim(p_motivo)) not between 5 and 500
    or p_ore is null or p_ore<0 or p_ore>24 or round(p_ore,2)<>p_ore
    or p_straordinario is null or p_straordinario<0 or p_straordinario>p_ore or round(p_straordinario,2)<>p_straordinario
    or ((p_entrata is null)<>(p_uscita is null)) or (p_entrata is not null and p_uscita<=p_entrata) then
    raise exception 'Controlla data, ingresso e uscita, ore lavorate e motivo della rettifica';
  end if;
  if p_stato in ('assente','ferie','malattia','infortunio','maternita','paternita','lutto','non_lavorativo','festivita')
    and (p_ore>0 or p_entrata is not null) then
    raise exception 'La causale di assenza intera non può contenere ore di lavoro o orari consolidati';
  end if;
  v_mese := date_trunc('month',p_data)::date;
  perform pg_advisory_xact_lock(hashtextextended('hr-month:'||p_company::text||':'||to_char(v_mese,'YYYY-MM'),0));
  if exists(select 1 from public.hr_chiusure_mensili c where c.company_id=p_company and c.mese=v_mese and c.stato='chiuso') then
    raise exception 'Mese HR % chiuso: serve una riapertura autorizzata con motivo',to_char(v_mese,'YYYY-MM');
  end if;

  select p.nome,p.cognome,p.ore_giornaliere,p.attivo,p.data_assunzione,p.data_cessazione
    into profilo from public.hr_profili p where p.company_id=p_company and p.id=p_profilo;
  if not found then raise exception 'Profilo HR non disponibile'; end if;
  select * into prima from public.hr_giornate g where g.company_id=p_company and g.profilo_id=p_profilo and g.data=p_data for update;
  if prima.updated_at is distinct from p_versione or (prima.id is not null and p_versione is null) then
    raise exception 'La giornata è cambiata. Riapri il dettaglio e controlla i dati';
  end if;
  if p_stato is distinct from prima.stato and (
    p_stato not in ('presente','assente') or prima.stato in ('ferie','permesso','rol','malattia','infortunio','maternita','paternita','lutto')
  ) then
    raise exception 'Cambia le causali approvate da Richieste HR';
  end if;
  if prima.id is null and ((not coalesce(profilo.attivo,false) and profilo.data_cessazione is null)
      or profilo.data_assunzione>p_data or profilo.data_cessazione<p_data) then
    raise exception 'La data è fuori dal periodo di impiego della persona';
  end if;

  if p_stato in ('permesso','rol') and coalesce(prima.ore_previste,profilo.ore_giornaliere,0)>0
    and p_ore-p_straordinario+coalesce((select sum(q.ore_richieste) from public.hr_richieste q
      where q.company_id=p_company and q.profilo_id=p_profilo and q.stato='approvata'
        and q.tipo in ('permesso','rol') and q.data_inizio=p_data and q.data_fine=p_data and q.ore_richieste>0),0)
      >coalesce(prima.ore_previste,profilo.ore_giornaliere) then
    raise exception 'Ore ordinarie e permessi approvati superano le ore previste: verifica il lavoro o la richiesta HR' using errcode='23514';
  end if;

  insert into public.hr_giornate(company_id,profilo_id,data,stato,ore_previste,ore_lavorate,ore_straordinario,
    prima_entrata,ultima_uscita,bloccata,source,anomalia,updated_at)
  values(p_company,p_profilo,p_data,p_stato,coalesce(prima.ore_previste,profilo.ore_giornaliere),p_ore,p_straordinario,
    p_entrata,p_uscita,true,'manual',false,clock_timestamp())
  on conflict(profilo_id,data) do update set stato=excluded.stato,ore_lavorate=excluded.ore_lavorate,
    ore_straordinario=excluded.ore_straordinario,prima_entrata=excluded.prima_entrata,ultima_uscita=excluded.ultima_uscita,
    bloccata=true,source='manual',anomalia=false,anomalia_motivo=null,updated_at=excluded.updated_at
  returning * into dopo;

  perform public.log_activity(p_company,'modification','hr.day.corrected',auth.uid(),
    'hr_giornate',dopo.id::text,profilo.nome||' '||profilo.cognome,
    'Giornata HR rettificata',null,
    case when prima.id is not null then to_jsonb(prima) end,to_jsonb(dopo),'high',
    jsonb_build_object('motivo',btrim(p_motivo),'profilo_id',p_profilo,'data',p_data),
    'rpc:hr_rettifica_giornata',null);
  return dopo.id;
end $$;

revoke all on function public.hr_rettifica_giornata(uuid,uuid,date,timestamptz,text,numeric,numeric,time,time,text) from public,anon;
grant execute on function public.hr_rettifica_giornata(uuid,uuid,date,timestamptz,text,numeric,numeric,time,time,text) to authenticated;

-- Il ricalcolo nativo mantiene le giornate bloccate. Se cambia una timbratura
-- dopo la rettifica, la giornata manuale conserva ore e orari e torna in verifica.
create or replace function private.hr_segnala_timbratura_dopo_rettifica()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if tg_op='UPDATE' and (old.company_id,old.profilo_id,old.data_evento,old.ora_evento,old.tipo)
    is not distinct from (new.company_id,new.profilo_id,new.data_evento,new.ora_evento,new.tipo) then return new; end if;
  if tg_op<>'INSERT' then
    update public.hr_giornate set anomalia=true, anomalia_motivo='Timbratura cambiata dopo la rettifica manuale',updated_at=clock_timestamp()
      where company_id=old.company_id and profilo_id=old.profilo_id and data=old.data_evento and bloccata and source='manual';
  end if;
  if tg_op<>'DELETE' and (tg_op='INSERT' or (old.company_id,old.profilo_id,old.data_evento) is distinct from
    (new.company_id,new.profilo_id,new.data_evento)) then
    update public.hr_giornate set anomalia=true, anomalia_motivo='Timbratura cambiata dopo la rettifica manuale',updated_at=clock_timestamp()
      where company_id=new.company_id and profilo_id=new.profilo_id and data=new.data_evento and bloccata and source='manual';
  end if;
  return coalesce(new,old);
end $$;

revoke all on function private.hr_segnala_timbratura_dopo_rettifica() from public,anon,authenticated;
drop trigger if exists zz_hr_segnala_timbratura_dopo_rettifica on public.hr_timbrature;
create trigger zz_hr_segnala_timbratura_dopo_rettifica
  after insert or delete or update of company_id,profilo_id,data_evento,ora_evento,tipo on public.hr_timbrature
  for each row execute function private.hr_segnala_timbratura_dopo_rettifica();

-- Il prospetto personale usa il tenant del profilo autenticato per ore e
-- revisione. Per ogni attività deve esistere una riga di ore propria.
create or replace function public.campo_mie_ore(p_mese date)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare
  v_uid uuid := auth.uid();
  v_azienda uuid;
  v_dal date := date_trunc('month',coalesce(p_mese,(now() at time zone 'Europe/Rome')::date))::date;
  v_al date := (v_dal+interval '1 month - 1 day')::date;
  v_miei text[];
  v_profili uuid[];
begin
  if v_uid is null or public.utente_bloccato() or public.utente_e_cliente_esterno() then
    raise exception 'Sessione non autorizzata' using errcode='42501';
  end if;
  select company_id into v_azienda from public.profiles where id=v_uid;
  if v_azienda is null then return jsonb_build_object('mese',to_char(v_dal,'YYYY-MM'),'giorni','[]'::jsonb); end if;
  select coalesce(array_agg(e.id::text),'{}') into v_miei from public.employees e where e.user_id=v_uid and e.company_id=v_azienda;
  select coalesce(array_agg(p.id),'{}') into v_profili from public.hr_profili p
    where p.company_id=v_azienda and (p.user_id=v_uid or p.employee_id::text=any(v_miei));

  return (
    with rapporti as (
      select r.data_lavoro giorno,
        case when r.stato='approvato' and r.costo_registrato_at is null then 'inviato' else r.stato end stato,
        o.order_code,nullif(btrim(r.descrizione_lavori),'') attivita,r.user_id,r.role_type,
        coalesce(r.ore_lavorate,0)+coalesce(r.ore_straordinario,0) ore_proprie,
        case when jsonb_typeof(r.presenze)='array' then r.presenze else '[]'::jsonb end dichiarate,
        case when r.stato='approvato' and r.costo_registrato_at is not null and jsonb_typeof(r.presenze_registrate)='array'
          then r.presenze_registrate else '[]'::jsonb end confermate
      from public.campo_rapportini r join public.orders o
        on o.id=r.order_id and o.company_id=r.company_id and o.deleted_at is null
      where r.company_id=v_azienda and r.data_lavoro between v_dal and v_al
        and r.stato in ('inviato','approvato','rifiutato') and r.annullato_at is null
    ), mie as (
      select r.giorno,r.stato,r.order_code,r.attivita,ore.ore
      from rapporti r cross join lateral (
        select coalesce(c.ore,d.ore) ore
        from (
          select v->>'employee_id' id,sum((v->>'ore')::numeric) ore
          from jsonb_array_elements(r.dichiarate) v
          where v->>'employee_id'=any(v_miei) and v->>'ore' ~ '^[0-9]+([.][0-9]+)?$'
          group by v->>'employee_id'
        ) d full join (
          select v->>'employee_id' id,sum((v->>'ore')::numeric) ore
          from jsonb_array_elements(r.confermate) v
          where v->>'employee_id'=any(v_miei) and v->>'ore' ~ '^[0-9]+([.][0-9]+)?$'
          group by v->>'employee_id'
        ) c on d.id=c.id
      ) ore
      union all
      select r.giorno,r.stato,r.order_code,r.attivita,r.ore_proprie
      from rapporti r
      where jsonb_array_length(r.dichiarate)=0 and jsonb_array_length(r.confermate)=0
        and r.user_id=v_uid and r.role_type<>'subcontractor' and cardinality(v_miei)=1 and r.ore_proprie>0
    ), per_giorno as (
      select giorno,
        sum(ore) filter(where stato='approvato') approvate,
        sum(ore) filter(where stato='inviato') da_approvare,
        sum(ore) filter(where stato='rifiutato') respinte,
        array_agg(distinct order_code order by order_code) filter(where order_code is not null) cantieri,
        array_agg(distinct attivita order by attivita) filter(where attivita is not null) attivita
      from mie where ore>0 group by giorno
    ), correzioni as (
      select (c.ora_richiesta at time zone 'Europe/Rome')::date giorno,'Timbratura: '||c.tipo||' ('||c.stato||')' descrizione
      from public.campo_timbrature_correzioni c
      where c.user_id=v_uid and c.company_id=v_azienda
        and c.ora_richiesta >= v_dal::timestamp at time zone 'Europe/Rome'
        and c.ora_richiesta < (v_al+1)::timestamp at time zone 'Europe/Rome'
      union all
      select greatest(q.data_inizio,v_dal),'Richiesta HR: '||q.stato
      from public.hr_richieste q
      where q.company_id=v_azienda and (q.profilo_id=any(v_profili) or (q.profilo_id is null and q.user_id=v_uid))
        and q.tipo='rettifica_timbratura' and q.data_inizio<=v_al and q.data_fine>=v_dal
    ), anomalie as (
      select g.data giorno,coalesce(nullif(g.anomalia_motivo,''),'Giornata HR da verificare') descrizione
      from public.hr_giornate g
      where g.company_id=v_azienda and g.profilo_id=any(v_profili) and g.data between v_dal and v_al
        and (coalesce(g.anomalia,false) or (g.prima_entrata is not null and g.ultima_uscita is null
          and g.data<(now() at time zone 'Europe/Rome')::date))
    ), giorni as (
      select giorno from per_giorno union select giorno from correzioni union select giorno from anomalie
    )
    select jsonb_build_object(
      'mese',to_char(v_dal,'YYYY-MM'),
      'stato_periodo',coalesce((select c.stato from public.hr_chiusure_mensili c where c.company_id=v_azienda and c.mese=v_dal),'aperto'),
      'revisione',(select c.revisione from public.hr_chiusure_mensili c where c.company_id=v_azienda and c.mese=v_dal),
      'totale_approvate',coalesce((select sum(approvate) from per_giorno),0),
      'totale_da_approvare',coalesce((select sum(da_approvare) from per_giorno),0),
      'giorni',coalesce((select jsonb_agg(jsonb_build_object(
        'giorno',k.giorno,'approvate',coalesce(g.approvate,0),'da_approvare',coalesce(g.da_approvare,0),
        'respinte',coalesce(g.respinte,0),'cantieri',coalesce(g.cantieri,'{}'::text[]),'attivita',coalesce(g.attivita,'{}'::text[]),
        'anomalie',array(select distinct a.descrizione from anomalie a where a.giorno=k.giorno order by a.descrizione),
        'correzioni',array(select distinct c.descrizione from correzioni c where c.giorno=k.giorno order by c.descrizione)
      ) order by k.giorno desc) from giorni k left join per_giorno g on g.giorno=k.giorno),'[]'::jsonb))
  );
end $$;

revoke all on function public.campo_mie_ore(date) from public,anon;
grant execute on function public.campo_mie_ore(date) to authenticated;

-- Lettura paginata del prospetto HR: una verifica di accesso per richiesta.
create or replace function public.hr_timbrature_mensili(
  p_company uuid, p_da date, p_a date, p_offset integer default 0, p_limit integer default 500
) returns table(id uuid, profilo_id uuid, data_evento date, ora_evento time, tipo text, fonte text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or public.utente_bloccato() is not false or public.utente_e_cliente_esterno() is not false
    or p_company is null or p_company is distinct from public.get_effective_company_id()
    or public.puo_vedere_persone(p_company) is not true then
    raise exception 'Lettura delle timbrature HR non consentita' using errcode = '42501';
  end if;
  if p_da is null or p_a is null or not isfinite(p_da) or not isfinite(p_a) or p_da > p_a
    or extract(year from p_da) <> extract(year from p_a) or extract(month from p_da) <> extract(month from p_a)
    or p_offset is null or p_offset < 0 or p_limit is null or p_limit not between 1 and 500 then
    raise exception 'Periodo o pagina delle timbrature non validi' using errcode = '22023';
  end if;
  return query
    select t.id,t.profilo_id,t.data_evento,t.ora_evento,t.tipo,t.fonte
    from public.hr_timbrature t
    where t.company_id = p_company and t.data_evento between p_da and p_a
      and exists (select 1 from public.hr_profili p where p.id = t.profilo_id and p.company_id = p_company)
    order by t.data_evento,t.ora_evento,t.id
    limit p_limit offset p_offset;
end $$;

revoke all on function public.hr_timbrature_mensili(uuid,date,date,integer,integer) from public,anon;
grant execute on function public.hr_timbrature_mensili(uuid,date,date,integer,integer) to authenticated;
