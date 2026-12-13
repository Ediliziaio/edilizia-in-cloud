-- Solo DDL dei dispatcher/corpi RLS effettivi di main, dati assenti.
create function private.commercial_rpc_restricted(c uuid default null,e uuid[]default '{}')returns boolean language sql stable as $$select coalesce(current_setting('test.commercial_active',true),'false')='true'and auth.uid()is distinct from 'a0000000-0000-4000-a000-000000000002'::uuid$$;
create function private.commercial_rpc_assert_legacy(c uuid,e uuid[])returns void language plpgsql as $$begin if private.commercial_rpc_restricted(c,e)then raise exception 'Restricted legacy source'using errcode='42501';end if;end$$;
CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_1071529(p_order_id uuid)
 RETURNS TABLE(user_id uuid, nome text, ruolo text, is_capocantiere boolean, entrata timestamp with time zone, uscita timestamp with time zone, in_cantiere boolean, ore numeric, rapportino_inviato boolean, squadra text, telefono text)
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
declare
  v_company uuid;
  v_me uuid := auth.uid();
  v_oggi date := (now() at time zone 'Europe/Rome')::date;
  v_tutto boolean;
  v_mie uuid[];
begin
  select o.company_id into v_company from public.orders o where o.id = p_order_id;
  if v_company is null then return; end if;
  -- Gli operai hanno anche il ruolo company_staff: «ufficio» è solo chi non è operaio né ditta, oppure l'amministratore.
  v_tutto := public.e_amministratore_di(v_company)
             or (public.campo_e_ufficio(v_company)
                 and not exists (select 1 from public.user_roles ur where ur.user_id = v_me and ur.role in ('employee', 'subcontractor')))
             or exists (select 1 from public.order_campo_assignments a
                         where a.order_id = p_order_id and a.user_id = v_me and a.is_capocantiere);
  v_mie := array(select sc.squadra_id from public.squadre_commesse sc
                  where sc.order_id = p_order_id and sc.squadra_id in (select public.campo_mie_squadre_capo()));
  if not v_tutto and cardinality(v_mie) = 0 then
    raise exception 'Solo il capocantiere, il caposquadra o l''ufficio possono vedere la squadra' using errcode = '42501';
  end if;

  return query
  select x.user_id, x.nome, x.ruolo, x.is_capocantiere, x.entrata, x.uscita, x.in_cantiere, x.ore, x.rapportino_inviato, x.squadra, x.telefono
  from (
    with squadre_oggi as (
      select sc.squadra_id, t.name as nome_squadra, t.responsabile_hr_profilo_id
        from public.squadre_commesse sc
        join public.external_teams t on t.id = sc.squadra_id and t.is_active
       where sc.order_id = p_order_id
         and (v_tutto or sc.squadra_id = any(v_mie))
         and (sc.dal is null or sc.dal <= v_oggi) and (sc.al is null or sc.al >= v_oggi)
    ),
    membri as (
      select distinct on (h.id) h.id as profilo_id, h.user_id, so.nome_squadra, h.telefono,
             trim(coalesce(h.nome, '') || ' ' || coalesce(h.cognome, '')) as nome
        from squadre_oggi so
        join public.hr_profili h
          on coalesce(h.attivo, true)
         and (h.id = so.responsabile_hr_profilo_id
              or exists (select 1 from public.squadre_componenti c where c.squadra_id = so.squadra_id and c.hr_profilo_id = h.id))
       order by h.id, so.nome_squadra
    ),
    squadra as (
      -- con l'app: chi ha l'accesso in questo giorno (il capocantiere tutti,
      -- il caposquadra solo i suoi)
      select a.user_id, bool_or(a.is_capocantiere) as capo, max(a.role_type) as role_type
        from public.order_campo_assignments a
       where a.order_id = p_order_id and a.user_id is not null
         and (a.data_inizio is null or a.data_inizio <= v_oggi)
         and (a.data_fine_prevista is null or a.data_fine_prevista >= v_oggi)
         and (v_tutto or a.user_id in (select m.user_id from membri m where m.user_id is not null))
       group by a.user_id
    ),
    eventi as (
      select t.user_id, t.tipo, t.timestamp_evento
        from public.campo_timbrature t
       where t.company_id = v_company and (t.timestamp_evento at time zone 'Europe/Rome')::date = v_oggi
         and (t.order_id = p_order_id or t.order_id is null)
    ),
    agg as (
      select e.user_id,
             min(e.timestamp_evento) filter (where e.tipo = 'entrata') as entrata,
             max(e.timestamp_evento) filter (where e.tipo = 'uscita')  as uscita,
             (array_agg(e.tipo order by e.timestamp_evento desc))[1] = 'entrata' as dentro
        from eventi e group by e.user_id
    ),
    ore as (
      select y.user_id, round((sum(extract(epoch from (coalesce(y.fine, now()) - y.inizio))) / 3600)::numeric, 1) as ore
        from (
          select e.user_id, e.timestamp_evento as inizio,
                 lead(e.timestamp_evento) over (partition by e.user_id order by e.timestamp_evento) as fine,
                 e.tipo
            from eventi e
        ) y where y.tipo = 'entrata' group by y.user_id
    ),
    senza_app as (
      select m.profilo_id, m.nome, m.nome_squadra, m.telefono
        from membri m
       where m.user_id is null
    ),
    timbri_hr as (
      select s.profilo_id,
             min(ht.timestamp) filter (where ht.tipo = 'entrata') as entrata,
             max(ht.timestamp) filter (where ht.tipo = 'uscita') as uscita,
             (array_agg(ht.tipo order by ht.timestamp desc))[1] in ('entrata', 'pausa_fine') as dentro
        from senza_app s
        join public.hr_timbrature ht on ht.profilo_id = s.profilo_id and ht.data_evento = v_oggi
       group by s.profilo_id
    )
    select s.user_id,
           trim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')) as nome,
           case when ur.role = 'subcontractor' then 'sub' else 'dipendente' end as ruolo,
           s.capo as is_capocantiere,
           a.entrata, a.uscita, coalesce(a.dentro, false) as in_cantiere, coalesce(o.ore, 0) as ore,
           exists (select 1 from public.campo_rapportini cr
                    where cr.user_id = s.user_id and cr.order_id = p_order_id and cr.data_lavoro = v_oggi) as rapportino_inviato,
           (select m.nome_squadra from membri m where m.user_id = s.user_id limit 1) as squadra,
           coalesce(
             (select nullif(h2.telefono, '') from public.hr_profili h2
               where h2.user_id = s.user_id and h2.company_id = v_company limit 1),
             nullif(p.phone, '')
           ) as telefono
      from squadra s
      join public.profiles p on p.id = s.user_id
      left join lateral (select ur2.role from public.user_roles ur2 where ur2.user_id = s.user_id
                          order by (ur2.role = 'subcontractor') desc limit 1) ur on true
      left join agg a on a.user_id = s.user_id
      left join ore o on o.user_id = s.user_id
    union all
    select null::uuid, s.nome, 'dipendente', false,
           th.entrata, th.uscita, coalesce(th.dentro, false),
           coalesce(round(public.manodopera_ore_timbrate(s.profilo_id, v_oggi), 1), 0),
           false, s.nome_squadra, nullif(s.telefono, '')
      from senza_app s
      left join timbri_hr th on th.profilo_id = s.profilo_id
  ) x
  order by x.is_capocantiere desc, x.squadra nulls last, x.nome;
end $function$
;
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_1071529(p_order_id uuid)
 RETURNS TABLE(user_id uuid, nome text, ruolo text, is_capocantiere boolean, entrata timestamp with time zone, uscita timestamp with time zone, in_cantiere boolean, ore numeric, rapportino_inviato boolean, squadra text, telefono text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
declare
  v_company uuid;
  v_me uuid := auth.uid();
  v_oggi date := (now() at time zone 'Europe/Rome')::date;
  v_tutto boolean;
  v_mie uuid[];
begin
  select o.company_id into v_company from public.orders o where o.id = p_order_id;
  if v_company is null then return; end if;
  -- Gli operai hanno anche il ruolo company_staff: «ufficio» è solo chi non è operaio né ditta, oppure l'amministratore.
  v_tutto := public.e_amministratore_di(v_company)
             or (public.campo_e_ufficio(v_company)
                 and not exists (select 1 from public.user_roles ur where ur.user_id = v_me and ur.role in ('employee', 'subcontractor')))
             or exists (select 1 from public.order_campo_assignments a
                         where a.order_id = p_order_id and a.user_id = v_me and a.is_capocantiere);
  v_mie := array(select sc.squadra_id from public.squadre_commesse sc
                  where sc.order_id = p_order_id and sc.squadra_id in (select public.campo_mie_squadre_capo()));
  if not v_tutto and cardinality(v_mie) = 0 then
    raise exception 'Solo il capocantiere, il caposquadra o l''ufficio possono vedere la squadra' using errcode = '42501';
  end if;

  return query
  select x.user_id, x.nome, x.ruolo, x.is_capocantiere, x.entrata, x.uscita, x.in_cantiere, x.ore, x.rapportino_inviato, x.squadra, x.telefono
  from (
    with squadre_oggi as (
      select sc.squadra_id, t.name as nome_squadra, t.responsabile_hr_profilo_id
        from public.squadre_commesse sc
        join public.external_teams t on t.id = sc.squadra_id and t.is_active
       where sc.order_id = p_order_id
         and (v_tutto or sc.squadra_id = any(v_mie))
         and (sc.dal is null or sc.dal <= v_oggi) and (sc.al is null or sc.al >= v_oggi)
    ),
    membri as (
      select distinct on (h.id) h.id as profilo_id, h.user_id, so.nome_squadra, h.telefono,
             trim(coalesce(h.nome, '') || ' ' || coalesce(h.cognome, '')) as nome
        from squadre_oggi so
        join public.hr_profili h
          on coalesce(h.attivo, true)
         and (h.id = so.responsabile_hr_profilo_id
              or exists (select 1 from public.squadre_componenti c where c.squadra_id = so.squadra_id and c.hr_profilo_id = h.id))
       order by h.id, so.nome_squadra
    ),
    squadra as (
      -- con l'app: chi ha l'accesso in questo giorno (il capocantiere tutti,
      -- il caposquadra solo i suoi)
      select a.user_id, bool_or(a.is_capocantiere) as capo, max(a.role_type) as role_type
        from public.order_campo_assignments a
       where a.order_id = p_order_id and a.user_id is not null
         and (a.data_inizio is null or a.data_inizio <= v_oggi)
         and (a.data_fine_prevista is null or a.data_fine_prevista >= v_oggi)
         and (v_tutto or a.user_id in (select m.user_id from membri m where m.user_id is not null))
       group by a.user_id
    ),
    eventi as (
      select t.user_id, t.tipo, t.timestamp_evento
        from public.campo_timbrature t
       where t.company_id = v_company and (t.timestamp_evento at time zone 'Europe/Rome')::date = v_oggi
         and (t.order_id = p_order_id or t.order_id is null)
    ),
    agg as (
      select e.user_id,
             min(e.timestamp_evento) filter (where e.tipo = 'entrata') as entrata,
             max(e.timestamp_evento) filter (where e.tipo = 'uscita')  as uscita,
             (array_agg(e.tipo order by e.timestamp_evento desc))[1] = 'entrata' as dentro
        from eventi e group by e.user_id
    ),
    ore as (
      select y.user_id, round((sum(extract(epoch from (coalesce(y.fine, now()) - y.inizio))) / 3600)::numeric, 1) as ore
        from (
          select e.user_id, e.timestamp_evento as inizio,
                 lead(e.timestamp_evento) over (partition by e.user_id order by e.timestamp_evento) as fine,
                 e.tipo
            from eventi e
        ) y where y.tipo = 'entrata' group by y.user_id
    ),
    senza_app as (
      select m.profilo_id, m.nome, m.nome_squadra, m.telefono
        from membri m
       where m.user_id is null
    ),
    timbri_hr as (
      select s.profilo_id,
             min(ht.timestamp) filter (where ht.tipo = 'entrata') as entrata,
             max(ht.timestamp) filter (where ht.tipo = 'uscita') as uscita,
             (array_agg(ht.tipo order by ht.timestamp desc))[1] in ('entrata', 'pausa_fine') as dentro
        from senza_app s
        join public.hr_timbrature ht on ht.profilo_id = s.profilo_id and ht.data_evento = v_oggi
       group by s.profilo_id
    )
    select s.user_id,
           trim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')) as nome,
           case when ur.role = 'subcontractor' then 'sub' else 'dipendente' end as ruolo,
           s.capo as is_capocantiere,
           a.entrata, a.uscita, coalesce(a.dentro, false) as in_cantiere, coalesce(o.ore, 0) as ore,
           exists (select 1 from public.campo_rapportini cr
                    where cr.user_id = s.user_id and cr.order_id = p_order_id and cr.data_lavoro = v_oggi) as rapportino_inviato,
           (select m.nome_squadra from membri m where m.user_id = s.user_id limit 1) as squadra,
           coalesce(
             (select nullif(h2.telefono, '') from public.hr_profili h2
               where h2.user_id = s.user_id and h2.company_id = v_company limit 1),
             nullif(p.phone, '')
           ) as telefono
      from squadra s
      join public.profiles p on p.id = s.user_id
      left join lateral (select ur2.role from public.user_roles ur2 where ur2.user_id = s.user_id
                          order by (ur2.role = 'subcontractor') desc limit 1) ur on true
      left join agg a on a.user_id = s.user_id
      left join ore o on o.user_id = s.user_id
    union all
    select null::uuid, s.nome, 'dipendente', false,
           th.entrata, th.uscita, coalesce(th.dentro, false),
           coalesce(round(public.manodopera_ore_timbrate(s.profilo_id, v_oggi), 1), 0),
           false, s.nome_squadra, nullif(s.telefono, '')
      from senza_app s
      left join timbri_hr th on th.profilo_id = s.profilo_id
  ) x
  order by x.is_capocantiere desc, x.squadra nulls last, x.nome;
end $function$
;
CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_747437(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object(
           'capocantiere', exists (select 1 from public.order_campo_assignments a
                                    where a.order_id = p_order_id and a.user_id = auth.uid() and a.is_capocantiere),
           'esiste_capo', exists (select 1 from public.order_campo_assignments a
                                   where a.order_id = p_order_id and a.is_capocantiere),
           'caposquadra', exists (select 1 from public.squadre_commesse sc
                                   where sc.order_id = p_order_id
                                     and sc.squadra_id in (select public.campo_mie_squadre_capo())))
$function$
;
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_747437(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object(
           'capocantiere', exists (select 1 from public.order_campo_assignments a
                                    where a.order_id = p_order_id and a.user_id = auth.uid() and a.is_capocantiere),
           'esiste_capo', exists (select 1 from public.order_campo_assignments a
                                   where a.order_id = p_order_id and a.is_capocantiere),
           'caposquadra', exists (select 1 from public.squadre_commesse sc
                                   where sc.order_id = p_order_id
                                     and sc.squadra_id in (select public.campo_mie_squadre_capo())))
$function$
;
CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_747446(p_order_id uuid, p_giorno date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_company uuid;
  v_giorno date := coalesce(p_giorno, (now() at time zone 'Europe/Rome')::date);
  v_tutto boolean;
  v_mie uuid[];
begin
  select company_id into v_company from public.orders where id = p_order_id and deleted_at is null;
  if v_uid is null or v_company is null then
    return '[]'::jsonb;
  end if;
  v_tutto := public.campo_e_ufficio(v_company)
             or exists (select 1 from public.order_campo_assignments a
                         where a.order_id = p_order_id and a.user_id = v_uid and a.is_capocantiere);
  v_mie := array(select sc.squadra_id from public.squadre_commesse sc
                  where sc.order_id = p_order_id and sc.squadra_id in (select public.campo_mie_squadre_capo()));
  if not v_tutto and cardinality(v_mie) = 0 then
    return '[]'::jsonb;
  end if;

  return coalesce((
    with righe as (
      select coalesce('emp-' || x.emp_id::text, 'hr-' || h.id::text) as key,
             x.emp_id as employee_id, null::uuid as subappaltatore_id, h.user_id,
             trim(coalesce(h.nome, '') || ' ' || coalesce(h.cognome, '')) as nome,
             t.name as squadra, 1 as prio, h.id as profilo_id
        from public.squadre_commesse sc
        join public.external_teams t on t.id = sc.squadra_id and t.is_active
        join public.hr_profili h
          on h.company_id = sc.company_id and coalesce(h.attivo, true)
         and (h.id = t.responsabile_hr_profilo_id
              or exists (select 1 from public.squadre_componenti c where c.squadra_id = t.id and c.hr_profilo_id = h.id))
        cross join lateral (select coalesce(
                 (select e.id from public.employees e where e.user_id = h.user_id and e.company_id = v_company limit 1),
                 h.employee_id) as emp_id) x
       where sc.order_id = p_order_id
         and (v_tutto or sc.squadra_id = any(v_mie))
         and (sc.dal is null or sc.dal <= v_giorno) and (sc.al is null or sc.al >= v_giorno)
      union all
      select 'emp-' || e.id::text, e.id, null, e.user_id,
             trim(coalesce(e.first_name, '') || ' ' || coalesce(e.last_name, '')), null, 2,
             (select hp.id from public.hr_profili hp
               where hp.employee_id = e.id and hp.company_id = v_company
               order by coalesce(hp.attivo, true) desc limit 1)
        from public.order_employees oe
        join public.employees e on e.id = oe.employee_id and coalesce(e.is_active, true)
        left join public.order_work_phases ph on ph.id = oe.phase_id
       where v_tutto and oe.order_id = p_order_id
         and (ph.id is null or ((ph.start_date is null or ph.start_date <= v_giorno)
                                and (ph.end_date is null or ph.end_date >= v_giorno)))
      union all
      select 'sub-' || ss.id::text, null, ss.id, s.user_id, ss.ragione_sociale, 'Ditta', 3, null::uuid
        from public.subappaltatori_sicurezza ss
        left join public.subappaltatori s on s.id = ss.campo_subappaltatore_id
       where v_tutto and ss.order_id = p_order_id
      union all
      select 'usr-' || a.user_id::text, null, null, a.user_id,
             trim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), null, 4,
             public.hr_profilo_da_user(a.user_id, v_company)
        from public.order_campo_assignments a
        join public.profiles p on p.id = a.user_id
       where v_tutto and a.order_id = p_order_id and a.role_type = 'employee'
         and not exists (select 1 from public.employees e where e.user_id = a.user_id and e.company_id = v_company)
      union all
      select coalesce('emp-' || x.emp_id::text, 'hr-' || h.id::text), x.emp_id, null::uuid, h.user_id,
             trim(coalesce(h.nome, '') || ' ' || coalesce(h.cognome, '')), null, 5, h.id
        from public.hr_profili h
        cross join lateral (select coalesce(
                 (select e.id from public.employees e where e.user_id = h.user_id and e.company_id = v_company limit 1),
                 h.employee_id) as emp_id) x
       where v_tutto and h.company_id = v_company
         and exists (select 1 from public.hr_timbrature t
                      where t.profilo_id = h.id and t.order_id = p_order_id and t.data_evento = v_giorno)
      union all
      select 'emp-' || e.id::text, e.id, null, e.user_id,
             trim(coalesce(e.first_name, '') || ' ' || coalesce(e.last_name, '')), null, 6,
             (select hp.id from public.hr_profili hp
               where hp.employee_id = e.id and hp.company_id = v_company
               order by coalesce(hp.attivo, true) desc limit 1)
        from public.order_campo_assignments a
        join public.employees e on e.user_id = a.user_id and e.company_id = v_company and coalesce(e.is_active, true)
       where v_tutto and a.order_id = p_order_id and a.role_type = 'employee'
         and (a.data_inizio is null or a.data_inizio <= v_giorno)
         and (a.data_fine_prevista is null or a.data_fine_prevista >= v_giorno)
    ),
    uniche as (
      select distinct on (r.key) r.*
        from righe r
       where nullif(r.nome, '') is not null
       order by r.key, r.prio
    )
    select jsonb_agg(jsonb_build_object(
             'key', u.key,
             'employee_id', u.employee_id,
             'subappaltatore_id', u.subappaltatore_id,
             'nome', u.nome,
             'squadra', u.squadra,
             'sono_io', u.user_id is not null and u.user_id = v_uid,
             'rapportino_inviato', u.user_id is not null and u.user_id <> v_uid
                                   and exists (select 1 from public.campo_rapportini cr
                                                where cr.user_id = u.user_id and cr.order_id = p_order_id
                                                  and cr.data_lavoro = v_giorno),
             'ore_timbrate', (x.t->>'ore')::numeric,
             'timbratura_aperta', coalesce((x.t->>'aperta')::boolean, false),
             'gia_registrato_da_altri', u.employee_id is not null
                                   and exists (select 1
                                                 from public.campo_rapportini cr2
                                                 cross join lateral jsonb_array_elements(
                                                   case when jsonb_typeof(cr2.presenze) = 'array'
                                                        then cr2.presenze else '[]'::jsonb end) pz
                                                where cr2.order_id = p_order_id
                                                  and cr2.data_lavoro = v_giorno
                                                  and cr2.user_id is distinct from v_uid
                                                  and cr2.stato in ('inviato', 'approvato')
                                                  and pz->>'employee_id' = u.employee_id::text))
           order by (u.squadra is null), u.squadra, u.nome)
      from uniche u
      left join lateral (select public.campo_ore_timbrate_cantiere(u.profilo_id, p_order_id, v_giorno) as t) x on true
  ), '[]'::jsonb);
end;
$function$
;
CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_747446(p_order_id uuid, p_giorno date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_company uuid;
  v_giorno date := coalesce(p_giorno, (now() at time zone 'Europe/Rome')::date);
  v_tutto boolean;
  v_mie uuid[];
begin
  select company_id into v_company from public.orders where id = p_order_id and deleted_at is null;
  if v_uid is null or v_company is null then
    return '[]'::jsonb;
  end if;
  v_tutto := public.campo_e_ufficio(v_company)
             or exists (select 1 from public.order_campo_assignments a
                         where a.order_id = p_order_id and a.user_id = v_uid and a.is_capocantiere);
  v_mie := array(select sc.squadra_id from public.squadre_commesse sc
                  where sc.order_id = p_order_id and sc.squadra_id in (select public.campo_mie_squadre_capo()));
  if not v_tutto and cardinality(v_mie) = 0 then
    return '[]'::jsonb;
  end if;

  return coalesce((
    with righe as (
      select coalesce('emp-' || x.emp_id::text, 'hr-' || h.id::text) as key,
             x.emp_id as employee_id, null::uuid as subappaltatore_id, h.user_id,
             trim(coalesce(h.nome, '') || ' ' || coalesce(h.cognome, '')) as nome,
             t.name as squadra, 1 as prio, h.id as profilo_id
        from public.squadre_commesse sc
        join public.external_teams t on t.id = sc.squadra_id and t.is_active
        join public.hr_profili h
          on h.company_id = sc.company_id and coalesce(h.attivo, true)
         and (h.id = t.responsabile_hr_profilo_id
              or exists (select 1 from public.squadre_componenti c where c.squadra_id = t.id and c.hr_profilo_id = h.id))
        cross join lateral (select coalesce(
                 (select e.id from public.employees e where e.user_id = h.user_id and e.company_id = v_company limit 1),
                 h.employee_id) as emp_id) x
       where sc.order_id = p_order_id
         and (v_tutto or sc.squadra_id = any(v_mie))
         and (sc.dal is null or sc.dal <= v_giorno) and (sc.al is null or sc.al >= v_giorno)
      union all
      select 'emp-' || e.id::text, e.id, null, e.user_id,
             trim(coalesce(e.first_name, '') || ' ' || coalesce(e.last_name, '')), null, 2,
             (select hp.id from public.hr_profili hp
               where hp.employee_id = e.id and hp.company_id = v_company
               order by coalesce(hp.attivo, true) desc limit 1)
        from public.order_employees oe
        join public.employees e on e.id = oe.employee_id and coalesce(e.is_active, true)
        left join public.order_work_phases ph on ph.id = oe.phase_id
       where v_tutto and oe.order_id = p_order_id
         and (ph.id is null or ((ph.start_date is null or ph.start_date <= v_giorno)
                                and (ph.end_date is null or ph.end_date >= v_giorno)))
      union all
      select 'sub-' || ss.id::text, null, ss.id, s.user_id, ss.ragione_sociale, 'Ditta', 3, null::uuid
        from public.subappaltatori_sicurezza ss
        left join public.subappaltatori s on s.id = ss.campo_subappaltatore_id
       where v_tutto and ss.order_id = p_order_id
      union all
      select 'usr-' || a.user_id::text, null, null, a.user_id,
             trim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), null, 4,
             public.hr_profilo_da_user(a.user_id, v_company)
        from public.order_campo_assignments a
        join public.profiles p on p.id = a.user_id
       where v_tutto and a.order_id = p_order_id and a.role_type = 'employee'
         and not exists (select 1 from public.employees e where e.user_id = a.user_id and e.company_id = v_company)
      union all
      select coalesce('emp-' || x.emp_id::text, 'hr-' || h.id::text), x.emp_id, null::uuid, h.user_id,
             trim(coalesce(h.nome, '') || ' ' || coalesce(h.cognome, '')), null, 5, h.id
        from public.hr_profili h
        cross join lateral (select coalesce(
                 (select e.id from public.employees e where e.user_id = h.user_id and e.company_id = v_company limit 1),
                 h.employee_id) as emp_id) x
       where v_tutto and h.company_id = v_company
         and exists (select 1 from public.hr_timbrature t
                      where t.profilo_id = h.id and t.order_id = p_order_id and t.data_evento = v_giorno)
      union all
      select 'emp-' || e.id::text, e.id, null, e.user_id,
             trim(coalesce(e.first_name, '') || ' ' || coalesce(e.last_name, '')), null, 6,
             (select hp.id from public.hr_profili hp
               where hp.employee_id = e.id and hp.company_id = v_company
               order by coalesce(hp.attivo, true) desc limit 1)
        from public.order_campo_assignments a
        join public.employees e on e.user_id = a.user_id and e.company_id = v_company and coalesce(e.is_active, true)
       where v_tutto and a.order_id = p_order_id and a.role_type = 'employee'
         and (a.data_inizio is null or a.data_inizio <= v_giorno)
         and (a.data_fine_prevista is null or a.data_fine_prevista >= v_giorno)
    ),
    uniche as (
      select distinct on (r.key) r.*
        from righe r
       where nullif(r.nome, '') is not null
       order by r.key, r.prio
    )
    select jsonb_agg(jsonb_build_object(
             'key', u.key,
             'employee_id', u.employee_id,
             'subappaltatore_id', u.subappaltatore_id,
             'nome', u.nome,
             'squadra', u.squadra,
             'sono_io', u.user_id is not null and u.user_id = v_uid,
             'rapportino_inviato', u.user_id is not null and u.user_id <> v_uid
                                   and exists (select 1 from public.campo_rapportini cr
                                                where cr.user_id = u.user_id and cr.order_id = p_order_id
                                                  and cr.data_lavoro = v_giorno),
             'ore_timbrate', (x.t->>'ore')::numeric,
             'timbratura_aperta', coalesce((x.t->>'aperta')::boolean, false),
             'gia_registrato_da_altri', u.employee_id is not null
                                   and exists (select 1
                                                 from public.campo_rapportini cr2
                                                 cross join lateral jsonb_array_elements(
                                                   case when jsonb_typeof(cr2.presenze) = 'array'
                                                        then cr2.presenze else '[]'::jsonb end) pz
                                                where cr2.order_id = p_order_id
                                                  and cr2.data_lavoro = v_giorno
                                                  and cr2.user_id is distinct from v_uid
                                                  and cr2.stato in ('inviato', 'approvato')
                                                  and pz->>'employee_id' = u.employee_id::text))
           order by (u.squadra is null), u.squadra, u.nome)
      from uniche u
      left join lateral (select public.campo_ore_timbrate_cantiere(u.profilo_id, p_order_id, v_giorno) as t) x on true
  ), '[]'::jsonb);
end;
$function$
;
CREATE OR REPLACE FUNCTION public.commercial_guard_rpc_1071529(p_order_id uuid)
 RETURNS TABLE(user_id uuid, nome text, ruolo text, is_capocantiere boolean, entrata timestamp with time zone, uscita timestamp with time zone, in_cantiere boolean, ore numeric, rapportino_inviato boolean, squadra text, telefono text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ BEGIN  PERFORM private.commercial_rpc_assert_legacy(NULL::uuid,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]);RETURN QUERY SELECT * FROM private.commercial_raw_rpc_1071529($1); RETURN; END $function$
;
CREATE OR REPLACE FUNCTION public.commercial_guard_rpc_747437(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ BEGIN  PERFORM private.commercial_rpc_assert_legacy(NULL::uuid,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]);RETURN private.commercial_raw_rpc_747437($1); END $function$
;
CREATE OR REPLACE FUNCTION public.commercial_guard_rpc_747446(p_order_id uuid, p_giorno date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ BEGIN  PERFORM private.commercial_rpc_assert_legacy(NULL::uuid,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]);RETURN private.commercial_raw_rpc_747446($1,$2); END $function$
;
CREATE OR REPLACE FUNCTION public.campo_mio_ruolo(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$ BEGIN  IF coalesce(current_setting('role',true),'')='anon' AND auth.uid() IS NULL THEN RETURN public.commercial_guard_rpc_747437($1); END IF;IF private.commercial_rpc_restricted(NULL::uuid,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]) THEN IF coalesce(current_setting('role',true),'')<>'authenticated' OR current_user<>'authenticated' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';END IF;RETURN private.commercial_rls_rpc_747437($1); ELSE RETURN public.commercial_guard_rpc_747437($1); END IF;END $function$
;
CREATE OR REPLACE FUNCTION public.campo_squadra_oggi(p_order_id uuid)
 RETURNS TABLE(user_id uuid, nome text, ruolo text, is_capocantiere boolean, entrata timestamp with time zone, uscita timestamp with time zone, in_cantiere boolean, ore numeric, rapportino_inviato boolean, squadra text, telefono text)
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$ BEGIN  IF coalesce(current_setting('role',true),'')='anon' AND auth.uid() IS NULL THEN RETURN QUERY SELECT * FROM public.commercial_guard_rpc_1071529($1);RETURN; END IF;IF private.commercial_rpc_restricted(NULL::uuid,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]) THEN IF coalesce(current_setting('role',true),'')<>'authenticated' OR current_user<>'authenticated' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';END IF;RETURN QUERY SELECT * FROM private.commercial_rls_rpc_1071529($1); RETURN; ELSE RETURN QUERY SELECT * FROM public.commercial_guard_rpc_1071529($1);RETURN; END IF;END $function$
;
CREATE OR REPLACE FUNCTION public.campo_squadra_rapportino(p_order_id uuid, p_giorno date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$ BEGIN  IF coalesce(current_setting('role',true),'')='anon' AND auth.uid() IS NULL THEN RETURN public.commercial_guard_rpc_747446($1,$2); END IF;IF private.commercial_rpc_restricted(NULL::uuid,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]) THEN IF coalesce(current_setting('role',true),'')<>'authenticated' OR current_user<>'authenticated' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';END IF;RETURN private.commercial_rls_rpc_747446($1,$2); ELSE RETURN public.commercial_guard_rpc_747446($1,$2); END IF;END $function$
;
