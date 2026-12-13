-- Incarichi continuativi, distinti da ore/costi e dalla giornata.
-- order_campo_assignments rappresenta un account autorizzato; order_employees
-- è una riga economica su una fase. Nessuna delle due rappresenta una persona
-- HR senza account con più ruoli e durata: il registro sotto colma quel vuoto.
-- Nessun backfill, nessuna notifica, nessuna riga economica o ora generata.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- can_see_order copre Campo/magazzino; resta obbligatorio lo scope commerciale.
create or replace function private.programmazione_scope_cantiere(p_company uuid,p_order uuid,p_actor uuid default auth.uid(),p_azione text default 'view')
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.orders o where o.id=p_order and o.company_id=p_company and o.deleted_at is null and
 case when p_actor is null then not private.commercial_governo_attivo(p_company)
 when p_actor=auth.uid()then public.commercial_ancestor_access(p_company,to_jsonb(o),p_azione)
 else private.commercial_ancestor_allowed(p_actor,p_company,to_jsonb(o),p_azione)end);
$$;
revoke all on function private.programmazione_scope_cantiere(uuid,uuid,uuid,text)from public,anon,authenticated;

create or replace function private.programmazione_scope_fonte(p_company uuid,p_row jsonb,p_actor uuid default auth.uid(),p_azione text default 'view')
returns boolean language sql stable security definer set search_path=''as $$
 select case when p_actor is null then not private.commercial_governo_attivo(p_company)
 when p_actor=auth.uid()then public.commercial_ancestor_access(p_company,p_row,p_azione)
 else private.commercial_ancestor_allowed(p_actor,p_company,p_row,p_azione)end;
$$;
revoke all on function private.programmazione_scope_fonte(uuid,jsonb,uuid,text)from public,anon,authenticated;

-- Risolve il corpo nativo dietro il dispatcher verificato di main. Non invoca
-- la funzione e non usa fallback su corpi/schemi non riconosciuti.
create or replace function private.programmazione_sorgente_nativa(p_firma text)
returns regprocedure language plpgsql stable security definer set search_path=''as $$
declare sig regprocedure:=to_regprocedure(p_firma);d text;numero text;args text;target regprocedure;
begin
 if sig is null then raise exception 'Sorgente nativa mancante: %',p_firma;end if;
 d:=pg_get_functiondef(sig);
 if position('private.commercial_rpc_restricted'in d)>0 then
  numero:=substring(d from 'commercial_guard_rpc_([0-9]+)');
  select oidvectortypes(p.proargtypes)into args from pg_proc p where p.oid=sig;
  target:=to_regprocedure(format('%I.%I(%s)','private','commercial_raw_rpc_'||numero,args));
  if numero is null or target is null then raise exception 'Dispatcher commerciale non riconosciuto: %',p_firma;end if;
  return target;
 end if;
 if position('commercial_'in d)>0 then raise exception 'Sorgente commerciale non riconosciuta: %',p_firma;end if;
 return sig;
end $$;
revoke all on function private.programmazione_sorgente_nativa(text)from public,anon,authenticated;

create table if not exists public.programmazione_incarichi_cantiere (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null references public.companies(id) on delete cascade,
 order_id uuid not null references public.orders(id) on delete cascade,
 hr_profilo_id uuid references public.hr_profili(id) on delete restrict,
 squadra_id uuid references public.external_teams(id) on delete restrict,
 ruolo text not null check (ruolo in ('responsabile','caposquadra','operaio','tecnico','geometra','project_manager','acquisti','commerciale','collaboratore','supervisore')),
 dal date, al date, fino_chiusura boolean not null default false,
 attivo boolean not null default true,
 versione integer not null default 1 check(versione>0),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 created_by uuid references public.profiles(id), updated_by uuid references public.profiles(id),
 check ((hr_profilo_id is null) <> (squadra_id is null)),
 check (al is null or dal is null or al >= dal), check(not fino_chiusura or al is null)
);
create unique index if not exists programmazione_incarichi_unici on public.programmazione_incarichi_cantiere
 (order_id,coalesce(hr_profilo_id,'00000000-0000-0000-0000-000000000000'::uuid),coalesce(squadra_id,'00000000-0000-0000-0000-000000000000'::uuid),ruolo);
create index if not exists programmazione_incarichi_azienda on public.programmazione_incarichi_cantiere(company_id,order_id) where attivo;
create index if not exists programmazione_incarichi_persona on public.programmazione_incarichi_cantiere(hr_profilo_id,order_id) where attivo;
alter table public.programmazione_incarichi_cantiere enable row level security;
revoke all on public.programmazione_incarichi_cantiere from public,anon,authenticated;
grant select on public.programmazione_incarichi_cantiere to authenticated;
drop policy if exists incarichi_lettura on public.programmazione_incarichi_cantiere;
create policy incarichi_lettura on public.programmazione_incarichi_cantiere for select to authenticated using (
 company_id = public.get_effective_company_id() and not public.utente_bloccato() and not public.utente_e_cliente_esterno()
 and public.has_permission_for_company((select auth.uid()),'can_view_orders',company_id)
 and exists(select 1 from public.orders o where o.id=programmazione_incarichi_cantiere.order_id and o.company_id=programmazione_incarichi_cantiere.company_id and public.can_see_order(o.id,o.assigned_to,o.destination_warehouse_id)and public.commercial_ancestor_access(o.company_id,to_jsonb(o),'view'))
);

-- Dizionario unico condiviso da server e UI; questi sono ruoli operativi,
-- NON ruoli aziendali e NON concedono accesso a margini o dati finanziari.
create or replace function private.programmazione_ruoli() returns jsonb language sql immutable set search_path='' as $$
 select '[{"id":"responsabile","nome":"Responsabile di cantiere"},{"id":"caposquadra","nome":"Caposquadra"},{"id":"operaio","nome":"Operaio"},{"id":"tecnico","nome":"Tecnico"},{"id":"geometra","nome":"Geometra"},{"id":"project_manager","nome":"Project manager"},{"id":"acquisti","nome":"Responsabile acquisti"},{"id":"commerciale","nome":"Commerciale"},{"id":"collaboratore","nome":"Collaboratore esterno"},{"id":"supervisore","nome":"Supervisore"}]'::jsonb;
$$;
revoke all on function private.programmazione_ruoli() from public,anon,authenticated;

create or replace function private.programmazione_incarichi_autorizza(p_company uuid,p_scrive boolean)
returns void language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or p_company is distinct from public.get_effective_company_id()
  or public.utente_bloccato() or public.utente_e_cliente_esterno()
  or not coalesce(public.has_permission_for_company(auth.uid(),'can_view_orders',p_company),false)
  or (p_scrive and (coalesce(public.utente_sola_lettura(p_company),false)or not coalesce(public.has_permission_for_company(auth.uid(),'can_edit_orders',p_company),false)))
 then raise exception 'Non puoi gestire la programmazione di questa azienda.' using errcode='42501';end if;
end $$;
revoke all on function private.programmazione_incarichi_autorizza(uuid,boolean) from public,anon,authenticated;

-- Espansione attuale della squadra, senza riscrivere rapportini o componenti storici.
create or replace function private.programmazione_incarichi_utenti(p_order uuid,p_giorno date)
returns table(user_id uuid,company_id uuid,dal date,al date,ruolo text)
language sql stable security definer set search_path='' as $$
 select distinct h.user_id,i.company_id,i.dal,i.al,case when i.squadra_id is not null and h.id is distinct from (select t.responsabile_hr_profilo_id from public.external_teams t where t.id=i.squadra_id) then 'operaio' else i.ruolo end
 from public.programmazione_incarichi_cantiere i
 join public.orders o on o.id=i.order_id and o.company_id=i.company_id and o.deleted_at is null
 join public.hr_profili h on h.company_id=i.company_id and coalesce(h.attivo,true)
  and h.user_id is not null and (h.id=i.hr_profilo_id or exists (
   select 1 from public.external_teams t where t.id=i.squadra_id and t.company_id=i.company_id and t.is_active and t.kind='interna'
   and (t.responsabile_hr_profilo_id=h.id or exists(select 1 from public.squadre_componenti sc where sc.squadra_id=t.id and sc.hr_profilo_id=h.id and sc.company_id=i.company_id))))
 where i.order_id=p_order and i.attivo and (i.dal is null or i.dal<=p_giorno) and (i.al is null or i.al>=p_giorno)
 and (not i.fino_chiusura or (public.commessa_aperta(o.company_id,o.current_status_id,o.status,o.fulfillment_status)and lower(coalesce(o.status,''))not in('annullato','cancelled','canceled','completato','completed','concluso','chiuso','archiviato','archived')))
 and public.account_della_azienda(h.user_id,i.company_id)and private.programmazione_scope_cantiere(i.company_id,i.order_id,h.user_id);
$$;
revoke all on function private.programmazione_incarichi_utenti(uuid,date) from public,anon,authenticated;

-- Permesso vivo: date, revoca, stato della persona e componenti squadra sono
-- ricontrollati a ogni richiesta. Non serve un cron per scadere un incarico.
-- La fonte vive separata: nessuna riga manuale/squadra/fase viene sovrascritta.
create or replace function public.user_assigned_to_order(p_order_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and not public.utente_bloccato() and (
  exists(select 1 from public.order_campo_assignments a where a.order_id=p_order_id and a.user_id=auth.uid())
  or (not public.utente_e_cliente_esterno()and exists(select 1 from private.programmazione_incarichi_utenti(p_order_id,(now() at time zone 'Europe/Rome')::date) u
   where u.user_id=auth.uid() and u.company_id=public.get_effective_company_id())));
$$;
revoke all on function public.user_assigned_to_order(uuid) from public,anon;
grant execute on function public.user_assigned_to_order(uuid) to authenticated;

-- Le nomine operative si leggono dalla stessa fonte viva delle autorizzazioni.
-- Responsabile = capocantiere operativo, caposquadra = solo squadra: non vengono
-- scritti user_roles, staff_permissions o altri privilegi aziendali.
create or replace function private.programmazione_campo_mio_ruolo_nativa(p_order_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
 'capocantiere',exists(select 1 from public.order_campo_assignments a where a.order_id=p_order_id and a.user_id=auth.uid()and a.is_capocantiere)
   or exists(select 1 from private.programmazione_incarichi_utenti(p_order_id,(now()at time zone'Europe/Rome')::date)u where u.user_id=auth.uid()and u.ruolo='responsabile'),
 'esiste_capo',exists(select 1 from public.order_campo_assignments a where a.order_id=p_order_id and a.is_capocantiere)
   or exists(select 1 from private.programmazione_incarichi_utenti(p_order_id,(now()at time zone'Europe/Rome')::date)u where u.ruolo='responsabile'),
 'caposquadra',exists(select 1 from public.squadre_commesse sc where sc.order_id=p_order_id and sc.squadra_id in(select public.campo_mie_squadre_capo()))
   or exists(select 1 from private.programmazione_incarichi_utenti(p_order_id,(now()at time zone'Europe/Rome')::date)u where u.user_id=auth.uid()and u.ruolo='caposquadra'))
 where auth.uid()is not null and not public.utente_bloccato()and not public.utente_e_cliente_esterno()
 and exists(select 1 from public.orders o where o.id=p_order_id and o.company_id=public.get_effective_company_id()and o.deleted_at is null
 and(public.user_assigned_to_order(o.id)or(public.has_permission_for_company(auth.uid(),'can_view_orders',o.company_id)and (public.can_see_order(o.id,o.assigned_to,o.destination_warehouse_id)and private.programmazione_scope_cantiere(o.company_id,o.id)))));
$$;
revoke all on function private.programmazione_campo_mio_ruolo_nativa(uuid)from public,anon;
revoke all on function private.programmazione_campo_mio_ruolo_nativa(uuid) from authenticated;

create or replace function public.programmazione_miei_cantieri(p_giorno date default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_oggi date:=coalesce(p_giorno,(now() at time zone 'Europe/Rome')::date);v_company uuid:=public.get_effective_company_id();
begin
 if auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno() then raise exception 'Accesso non consentito' using errcode='42501';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'company_id',o.company_id,'user_id',auth.uid(),'codice',o.order_code,'descrizione',o.description,'indirizzo',coalesce(o.work_address,o.indirizzo_lavori),'order_code',o.order_code,'description',o.description,'status',o.status,'indirizzo_lavori',o.indirizzo_lavori,'percentuale_avanzamento',o.percentuale_avanzamento,'work_start_date',o.work_start_date,'work_end_date',o.work_end_date,'work_lat',o.work_lat,'work_lng',o.work_lng,'work_address',o.work_address,'work_start_time',o.work_start_time,'work_end_time',o.work_end_time,'is_capocantiere',exists(select 1 from private.programmazione_incarichi_utenti(o.id,v_oggi)u where u.user_id=auth.uid()and u.ruolo='responsabile'),
 'ruoli',(select jsonb_agg(distinct i.ruolo) from public.programmazione_incarichi_cantiere i where i.order_id=o.id and i.attivo and (i.dal is null or i.dal<=v_oggi) and(i.al is null or i.al>=v_oggi)
 and exists(select 1 from public.hr_profili h where h.company_id=v_company and h.user_id=auth.uid() and (h.id=i.hr_profilo_id or exists(select 1 from public.squadre_componenti sc where sc.squadra_id=i.squadra_id and sc.hr_profilo_id=h.id))))) order by o.order_code,o.id)
 from public.orders o where o.company_id=v_company and o.deleted_at is null and exists(
 select 1 from private.programmazione_incarichi_utenti(o.id,v_oggi) u where u.user_id=auth.uid() and u.company_id=v_company)),'[]'::jsonb);
end $$;
revoke all on function public.programmazione_miei_cantieri(date) from public,anon;
grant execute on function public.programmazione_miei_cantieri(date) to authenticated;

-- Modello di lettura unico: gli incarichi nuovi convivono con gli accessi e
-- le assegnazioni di commessa già presenti. Le fonti storiche non diventano
-- mutabili dalla nuova operazione massiva.
create or replace function private.programmazione_incarichi_elenco(p_order uuid,p_company uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 with righe as (
 select i.id::text,i.hr_profilo_id,i.squadra_id,i.ruolo,i.dal,i.al,i.fino_chiusura,i.versione,
  coalesce(nullif(trim(concat_ws(' ',h.nome,h.cognome)),''),t.name,'Persona assegnata')nome,
  (i.dal is null or i.dal<=(now()at time zone'Europe/Rome')::date)and(i.al is null or i.al>=(now()at time zone'Europe/Rome')::date)attivo_oggi,'incarico'::text origine
 from public.programmazione_incarichi_cantiere i left join public.hr_profili h on h.id=i.hr_profilo_id and h.company_id=p_company
 left join public.external_teams t on t.id=i.squadra_id and t.company_id=p_company
 where i.order_id=p_order and i.company_id=p_company and i.attivo and(i.al is null or i.al>=(now()at time zone'Europe/Rome')::date)
 union all
 select 'accesso:'||a.id::text,h.id,null::uuid,case when a.is_capocantiere then'responsabile'else'operaio'end,a.data_inizio,a.data_fine_prevista,false,0,
 coalesce(nullif(trim(concat_ws(' ',h.nome,h.cognome)),''),nullif(trim(concat_ws(' ',p.first_name,p.last_name)),''),'Account assegnato'),
 (a.data_inizio is null or a.data_inizio<=(now()at time zone'Europe/Rome')::date),'accesso_commessa'
 from public.order_campo_assignments a left join public.hr_profili h on h.user_id=a.user_id and h.company_id=p_company left join public.profiles p on p.id=a.user_id
 where a.order_id=p_order and a.company_id=p_company and(a.data_fine_prevista is null or a.data_fine_prevista>=(now()at time zone'Europe/Rome')::date)
 and not exists(select 1 from public.programmazione_incarichi_cantiere i where i.order_id=p_order and i.hr_profilo_id=h.id and i.attivo)
 union all
 select 'lavoro:'||e.id::text,h.id,null::uuid,'operaio',f.start_date,f.end_date,false,0,
 coalesce(nullif(trim(concat_ws(' ',h.nome,h.cognome)),''),nullif(trim(concat_ws(' ',ep.first_name,ep.last_name)),''),'Dipendente assegnato'),true,'lavorazione_commessa'
 from public.order_employees e join public.employees ep on ep.id=e.employee_id and ep.company_id=p_company
 left join public.hr_profili h on h.employee_id=e.employee_id and h.company_id=p_company left join public.order_work_phases f on f.id=e.phase_id
 where e.order_id=p_order and(f.end_date is null or f.end_date>=(now()at time zone'Europe/Rome')::date)
 and not exists(select 1 from public.order_campo_assignments a where a.order_id=p_order and a.user_id=ep.user_id)
 and not exists(select 1 from public.programmazione_incarichi_cantiere i where i.order_id=p_order and i.hr_profilo_id=h.id and i.attivo)
 union all
 select 'squadra:'||sc.id::text,null::uuid,sc.squadra_id,case when sc.capocantiere then'responsabile'else'operaio'end,sc.dal,sc.al,false,0,t.name,
 (sc.dal is null or sc.dal<=(now()at time zone'Europe/Rome')::date),'squadra_commessa'
 from public.squadre_commesse sc join public.external_teams t on t.id=sc.squadra_id and t.company_id=p_company and t.is_active
 where sc.order_id=p_order and sc.company_id=p_company and(sc.al is null or sc.al>=(now()at time zone'Europe/Rome')::date)
 and not exists(select 1 from public.programmazione_incarichi_cantiere i where i.order_id=p_order and i.squadra_id=sc.squadra_id and i.attivo)
 )select coalesce(jsonb_agg(to_jsonb(r)order by r.nome,r.ruolo,r.id),'[]'::jsonb)from righe r;
$$;
revoke all on function private.programmazione_incarichi_elenco(uuid,uuid)from public,anon,authenticated;

create or replace function public.programmazione_cantieri_elenco(p_company_id uuid,p_filtri jsonb default '{}',p_offset integer default 0,p_limit integer default 50)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_oggi date:=(now() at time zone 'Europe/Rome')::date;v_result jsonb;
begin
 perform private.programmazione_incarichi_autorizza(p_company_id,false);
 if p_offset is null or p_offset<0 or p_limit is null or p_limit not between 1 and 200 or jsonb_typeof(p_filtri) is distinct from 'object'
 then raise exception 'Filtri o pagina non validi.' using errcode='22023';end if;
 with base as materialized (
 select o.id,o.order_code codice,coalesce(nullif(p.business_name,''),nullif(trim(concat_ws(' ',p.first_name,p.last_name)),''),o.client_company,o.client_name) cliente,
 o.description descrizione,coalesce(o.work_address,o.indirizzo_lavori) indirizzo,coalesce(s.name,o.status,'Da iniziare') stato,
 (select coalesce(nullif(trim(concat_ws(' ',resp.first_name,resp.last_name)),''),resp.business_name,'Responsabile assegnato')from public.profiles resp where resp.id=o.assigned_to)responsabile,
 (public.commessa_aperta(o.company_id,o.current_status_id,o.status,o.fulfillment_status)and lower(coalesce(o.status,''))not in('annullato','cancelled','canceled','completato','completed','concluso','chiuso','archiviato','archived')) aperta,
 o.percentuale_avanzamento avanzamento,o.work_end_date fine_prevista,
 (select min(g.giorno) from public.programmazione_interventi i join public.programmazione_giornate g on g.id=i.giornata_id where i.order_id=o.id and g.company_id=p_company_id and g.giorno>=v_oggi) prossima_attivita,
 (select max(r.data_lavoro) from public.campo_rapportini r where r.order_id=o.id and r.company_id=p_company_id and public.commercial_ancestor_access(r.company_id,to_jsonb(r),'view')) ultimo_rapportino,
 incarichi.righe incarichi,
 (jsonb_array_length(incarichi.righe)>0) ha_personale,
 (o.assigned_to is not null or exists(select 1 from jsonb_array_elements(incarichi.righe)i where i->>'ruolo' in('responsabile','project_manager','supervisore')))ha_responsabile
 from public.orders o left join public.profiles p on p.id=o.customer_id left join public.order_statuses s on s.id=o.current_status_id
 cross join lateral(select private.programmazione_incarichi_elenco(o.id,p_company_id)righe)incarichi
 where o.company_id=p_company_id and o.deleted_at is null and (public.can_see_order(o.id,o.assigned_to,o.destination_warehouse_id)and private.programmazione_scope_cantiere(o.company_id,o.id))
 ), filtrati as materialized (
 select b.* from base b where
 (coalesce(p_filtri->>'stato','aperte')='tutte' or b.aperta)
 and(coalesce(p_filtri->>'stato','aperte') not in('in_corso','da_iniziare','sospese') or case p_filtri->>'stato' when 'in_corso' then lower(b.stato) in('in corso','in_corso','in lavorazione') when 'da_iniziare' then lower(b.stato) in('da iniziare','da_iniziare','confermato','pending') when 'sospese' then lower(b.stato) in('sospeso','sospesa','sospese','suspended') end)
 and(coalesce(p_filtri->>'ricerca','')='' or concat_ws(' ',b.codice,b.cliente,b.descrizione,b.indirizzo) ilike '%'||replace(replace(replace(left(p_filtri->>'ricerca',200),'\','\\'),'%','\%'),'_','\_')||'%')
 and(coalesce(p_filtri->>'solo','')='' or case p_filtri->>'solo' when 'senza_personale' then not b.ha_personale when 'senza_responsabile' then not b.ha_responsabile when 'senza_programmazione' then b.prossima_attivita is null when 'in_ritardo' then b.aperta and b.fine_prevista<v_oggi else false end)
 and(coalesce(p_filtri->>'persona_id','')='' or exists(select 1 from jsonb_array_elements(b.incarichi)i where i->>'hr_profilo_id'=p_filtri->>'persona_id' or exists(select 1 from public.external_teams t where t.id::text=i->>'squadra_id'and(t.responsabile_hr_profilo_id::text=p_filtri->>'persona_id'or exists(select 1 from public.squadre_componenti sc where sc.squadra_id=t.id and sc.hr_profilo_id::text=p_filtri->>'persona_id')))))
 )
 select jsonb_build_object('cantieri',coalesce((select jsonb_agg(to_jsonb(x) order by x.codice,x.id)from(select*from filtrati order by codice,id offset p_offset limit p_limit)x),'[]'::jsonb),
 'totale',(select count(*)from filtrati),'indicatori',jsonb_build_object('aperti',(select count(*)from base where aperta),'senza_personale',(select count(*)from base where aperta and not ha_personale),'senza_responsabile',(select count(*)from base where aperta and not ha_responsabile),'senza_programmazione',(select count(*)from base where aperta and prossima_attivita is null)),
 'persone',coalesce((select jsonb_agg(jsonb_build_object('id',h.id,'nome',h.nome,'cognome',h.cognome,'user_id',h.user_id,'attivo',coalesce(h.attivo,true))order by h.cognome,h.nome,h.id)from public.hr_profili h where h.company_id=p_company_id and coalesce(h.attivo,true)),'[]'::jsonb),
 'squadre',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'nome',t.name,'componenti',coalesce((select jsonb_agg(x.id order by x.id)from(select sc.hr_profilo_id id from public.squadre_componenti sc where sc.squadra_id=t.id and sc.company_id=p_company_id union select t.responsabile_hr_profilo_id where t.responsabile_hr_profilo_id is not null)x),'[]'::jsonb))order by t.name,t.id)from public.external_teams t where t.company_id=p_company_id and t.kind='interna' and t.is_active),'[]'::jsonb),
 'ruoli',private.programmazione_ruoli()) into v_result;
 return v_result;
end $$;
revoke all on function public.programmazione_cantieri_elenco(uuid,jsonb,integer,integer) from public,anon;
grant execute on function public.programmazione_cantieri_elenco(uuid,jsonb,integer,integer) to authenticated;

create or replace function public.programmazione_incarichi_operazione(
 p_company_id uuid,p_operazione text,p_cantieri uuid[],p_persone uuid[] default '{}',p_squadre uuid[] default '{}',p_ruolo text default 'operaio',
 p_dal date default null,p_al date default null,p_fino_chiusura boolean default false,p_anteprima boolean default true,p_versione text default null,
 p_ruolo_precedente text default null,p_persona_sostitutiva uuid default null,p_notifica boolean default false)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare v_orders uuid[];v_people uuid[];v_teams uuid[];v_id uuid;v_hr uuid;v_team uuid;v_row public.programmazione_incarichi_cantiere;
 v_token text;v_request jsonb;v_before jsonb;v_after jsonb;v_mod integer:=0;v_gia integer:=0;v_avvisati integer:=0;v_source text;v_target uuid;v_changes jsonb:='[]';v_oggi date:=(now()at time zone'Europe/Rome')::date;
begin
 perform private.programmazione_incarichi_autorizza(p_company_id,true);
 if coalesce(cardinality(p_cantieri),0)>200 or coalesce(cardinality(p_persone),0)>100 or coalesce(cardinality(p_squadre),0)>100 then raise exception 'Selezione troppo ampia.'using errcode='22023';end if;
 select coalesce(array_agg(distinct x order by x),'{}'::uuid[]) into v_orders from unnest(p_cantieri)x;
 select coalesce(array_agg(distinct x order by x),'{}'::uuid[]) into v_people from unnest(p_persone)x;
 select coalesce(array_agg(distinct x order by x),'{}'::uuid[]) into v_teams from unnest(p_squadre)x;
 if p_operazione is null or p_operazione not in('assegna','rimuovi','modifica_ruolo','sostituisci') or p_ruolo is null or not exists(select 1 from jsonb_array_elements(private.programmazione_ruoli())r where r->>'id'=p_ruolo)
 or cardinality(v_orders)=0 or cardinality(v_orders)>200 or cardinality(v_people)+cardinality(v_teams)=0 or cardinality(v_people)>100 or cardinality(v_teams)>100
 or cardinality(v_orders)*(cardinality(v_people)+cardinality(v_teams))>5000 or array_position(v_orders,null)is not null or array_position(v_people,null)is not null or array_position(v_teams,null)is not null
 or(p_al is not null and p_dal is not null and p_al<p_dal)or(p_fino_chiusura and p_al is not null)or p_fino_chiusura is null or p_anteprima is null or p_notifica is null
 then raise exception 'Selezione, ruolo o durata non validi (massimo 200 cantieri e 5.000 abbinamenti).' using errcode='22023';end if;
 if p_operazione='modifica_ruolo' and not exists(select 1 from jsonb_array_elements(private.programmazione_ruoli())r where r->>'id'=p_ruolo_precedente)
 then raise exception 'Indica il ruolo da sostituire.'using errcode='22023';end if;
 if p_operazione='sostituisci' and(cardinality(v_teams)>0 or p_persona_sostitutiva is null or p_persona_sostitutiva=any(v_people))
 then raise exception 'Scegli una persona sostitutiva diversa.'using errcode='22023';end if;
 -- Stesso lock per anteprima/applicazione; ordinamento stabile, nessun batch parziale.
 perform pg_advisory_xact_lock(hashtextextended('programmazione-incarichi:'||p_company_id::text,0));
 perform 1 from public.orders o where o.id=any(v_orders)and o.company_id=p_company_id and (public.can_see_order(o.id,o.assigned_to,o.destination_warehouse_id)and private.programmazione_scope_cantiere(o.company_id,o.id)) and private.programmazione_scope_cantiere(o.company_id,o.id,auth.uid(),'edit')order by o.id for update;
 if exists(select 1 from unnest(v_orders)x where not exists(select 1 from public.orders o where o.id=x and o.company_id=p_company_id and o.deleted_at is null
  and (public.can_see_order(o.id,o.assigned_to,o.destination_warehouse_id)and private.programmazione_scope_cantiere(o.company_id,o.id))and private.programmazione_scope_cantiere(o.company_id,o.id,auth.uid(),'edit')
  and(p_operazione='rimuovi' or (public.commessa_aperta(o.company_id,o.current_status_id,o.status,o.fulfillment_status)and lower(coalesce(o.status,''))not in('annullato','cancelled','canceled','completato','completed','concluso','chiuso','archiviato','archived')))))
 then raise exception 'Un cantiere non è più aperto o accessibile. Ricarica prima di confermare.'using errcode='PT409';end if;
 perform 1 from public.hr_profili h where h.company_id=p_company_id and(h.id=any(v_people)or h.id=p_persona_sostitutiva)order by h.id for update;
 if exists(select 1 from unnest(v_people||case when p_persona_sostitutiva is null then '{}'::uuid[] else array[p_persona_sostitutiva]end)x where not exists(select 1 from public.hr_profili h where h.id=x and h.company_id=p_company_id and coalesce(h.attivo,true)))
 then raise exception 'Una persona non è attiva in questa azienda.'using errcode='22023';end if;
 perform 1 from public.external_teams t where t.company_id=p_company_id and t.id=any(v_teams)order by t.id for update;
 if exists(select 1 from unnest(v_teams)x where not exists(select 1 from public.external_teams t where t.id=x and t.company_id=p_company_id and t.kind='interna' and t.is_active))
 then raise exception 'Una squadra non è attiva in questa azienda.'using errcode='22023';end if;
 -- Un caposquadra è il leader di una squadra REALE su ciascun cantiere,
 -- non una generica elevazione di privilegio su tutte le persone.
 if p_operazione<>'rimuovi'and p_ruolo='caposquadra'and exists(
  select 1 from unnest(v_orders)o(id)cross join unnest(case when p_operazione='sostituisci'then array[p_persona_sostitutiva]else v_people end)h(id)
  where not exists(select 1 from public.external_teams t where t.company_id=p_company_id and t.is_active and t.kind='interna'and t.responsabile_hr_profilo_id=h.id
   and(exists(select 1 from public.squadre_commesse sc where sc.order_id=o.id and sc.squadra_id=t.id)
    or exists(select 1 from public.programmazione_incarichi_cantiere i where i.order_id=o.id and i.squadra_id=t.id and i.attivo)
    or t.id=any(v_teams))))
 then raise exception 'Per nominare il caposquadra assegna la sua squadra al cantiere.'using errcode='22023';end if;
 v_request:=jsonb_build_object('azienda',p_company_id,'operazione',p_operazione,'cantieri',v_orders,'persone',v_people,'squadre',v_teams,'ruolo',p_ruolo,'dal',p_dal,'al',p_al,'fino_chiusura',p_fino_chiusura,'precedente',p_ruolo_precedente,'sostitutiva',p_persona_sostitutiva,'notifica',p_notifica);
 select md5(v_request::text||coalesce((select jsonb_agg(to_jsonb(i)order by i.id)::text from public.programmazione_incarichi_cantiere i where i.order_id=any(v_orders)),'[]')
 ||coalesce((select jsonb_agg(jsonb_build_array(o.id,o.status,o.current_status_id,o.fulfillment_status,o.work_end_date)order by o.id)::text from public.orders o where o.id=any(v_orders)),'[]')
 ||coalesce((select jsonb_agg(jsonb_build_array(h.id,h.user_id,h.attivo)order by h.id)::text from public.hr_profili h where h.company_id=p_company_id and(h.id=any(v_people)or h.id=p_persona_sostitutiva or exists(select 1 from public.squadre_componenti sc where sc.hr_profilo_id=h.id and sc.squadra_id=any(v_teams)))),'[]')
 ||coalesce((select jsonb_agg(jsonb_build_array(t.id,t.is_active,t.responsabile_hr_profilo_id)order by t.id)::text from public.external_teams t where t.id=any(v_teams)),'[]')
 ||coalesce((select jsonb_agg(jsonb_build_array(sc.squadra_id,sc.hr_profilo_id)order by sc.squadra_id,sc.hr_profilo_id)::text from public.squadre_componenti sc where sc.company_id=p_company_id and sc.squadra_id=any(v_teams)),'[]'))into v_token;
 v_source:=case when p_operazione='modifica_ruolo' then p_ruolo_precedente else p_ruolo end;
 foreach v_id in array v_orders loop
  for v_hr,v_team in select x,null::uuid from unnest(v_people)x union all select null::uuid,x from unnest(v_teams)x loop
   select*into v_row from public.programmazione_incarichi_cantiere i where i.order_id=v_id and i.hr_profilo_id is not distinct from v_hr and i.squadra_id is not distinct from v_team and i.ruolo=v_source;
   v_before:=case when v_row.id is null then null else to_jsonb(v_row)end;
   if p_operazione in('rimuovi','modifica_ruolo','sostituisci')and(v_row.id is null or not v_row.attivo)then v_gia:=v_gia+1;continue;end if;
   if p_operazione='assegna'and v_row.attivo and v_row.dal is not distinct from p_dal and v_row.al is not distinct from p_al and v_row.fino_chiusura=p_fino_chiusura
   then v_gia:=v_gia+1;continue;end if;
   if p_operazione='modifica_ruolo'and p_ruolo=p_ruolo_precedente then v_gia:=v_gia+1;continue;end if;
   v_mod:=v_mod+1;
   v_changes:=v_changes||jsonb_build_array(jsonb_build_object('cantiere_id',v_id,'hr_profilo_id',v_hr,'squadra_id',v_team,'operazione',p_operazione,'ruolo',p_ruolo,'dal',p_dal,'al',p_al));
   if p_anteprima then continue;end if;
   if p_operazione in('rimuovi','modifica_ruolo','sostituisci')then
    update public.programmazione_incarichi_cantiere set attivo=false,versione=versione+1,updated_at=now(),updated_by=auth.uid()where id=v_row.id returning to_jsonb(programmazione_incarichi_cantiere.*)into v_after;
    insert into public.central_audit_log(actor_user_id,company_id,table_name,operation,row_pk,before_data,after_data,notes)values(auth.uid(),p_company_id,'programmazione_incarichi_cantiere','UPDATE',v_row.id::text,v_before,v_after,'Revoca selettiva: '||p_operazione);
   end if;
   if p_operazione<>'rimuovi'then
    v_target:=case when p_operazione='sostituisci'then p_persona_sostitutiva else v_hr end;
    select to_jsonb(i)into v_before from public.programmazione_incarichi_cantiere i where i.order_id=v_id and i.hr_profilo_id is not distinct from v_target and i.squadra_id is not distinct from v_team and i.ruolo=p_ruolo;
    insert into public.programmazione_incarichi_cantiere(company_id,order_id,hr_profilo_id,squadra_id,ruolo,dal,al,fino_chiusura,created_by,updated_by)
    values(p_company_id,v_id,v_target,v_team,p_ruolo,p_dal,p_al,p_fino_chiusura,auth.uid(),auth.uid())
    on conflict(order_id,coalesce(hr_profilo_id,'00000000-0000-0000-0000-000000000000'::uuid),coalesce(squadra_id,'00000000-0000-0000-0000-000000000000'::uuid),ruolo)
    do update set dal=excluded.dal,al=excluded.al,fino_chiusura=excluded.fino_chiusura,attivo=true,versione=programmazione_incarichi_cantiere.versione+1,updated_at=now(),updated_by=auth.uid()
    returning to_jsonb(programmazione_incarichi_cantiere.*)into v_after;
    insert into public.central_audit_log(actor_user_id,company_id,table_name,operation,row_pk,before_data,after_data,notes)values(auth.uid(),p_company_id,'programmazione_incarichi_cantiere',case when v_before is null then'INSERT'else'UPDATE'end,v_after->>'id',v_before,v_after,'Incarico operativo: '||p_operazione);
   end if;
  end loop;
 end loop;
 -- Un retry senza cambiamenti è innocuo; ogni mutazione con anteprima vecchia
 -- solleva un conflitto e annulla TUTTE le scritture e gli audit della chiamata.
 if not p_anteprima and v_mod>0 and p_versione is distinct from v_token then raise exception 'I dati sono cambiati dopo l’anteprima. Rivedi il riepilogo.'using errcode='PT409';end if;
 if not p_anteprima and p_notifica and v_mod>0 then
  -- Una notifica interna per account nell'intero lotto, solo per righe cambiate.
  -- Nessun invio WhatsApp/email/push o chiamata a provider esterni.
  insert into public.notifications(company_id,user_id,type,title,body,entity_type,entity_id,action_url)
  select p_company_id,h.user_id,'programmazione','Incarichi di cantiere aggiornati',
   format('Aggiornati gli incarichi su %s cantieri. Apri I miei cantieri per i dettagli; la programmazione degli orari resta distinta.',cardinality(v_orders)),
   'programmazione',gen_random_uuid(),'/campo/lavori'
  from public.hr_profili h where h.company_id=p_company_id and coalesce(h.attivo,true)and h.user_id is not null
  and public.account_della_azienda(h.user_id,p_company_id)and not exists(select 1 from unnest(v_orders)oid where not private.programmazione_scope_cantiere(p_company_id,oid,h.user_id))
  and(exists(select 1 from jsonb_array_elements(v_changes)c where c->>'hr_profilo_id'=h.id::text
   or exists(select 1 from public.external_teams t where t.id::text=c->>'squadra_id'and(t.responsabile_hr_profilo_id=h.id or exists(select 1 from public.squadre_componenti sc where sc.squadra_id=t.id and sc.hr_profilo_id=h.id and sc.company_id=p_company_id))))
   or(p_operazione='sostituisci'and h.id=p_persona_sostitutiva))
  group by h.user_id;
  get diagnostics v_avvisati=row_count;
 end if;
 return jsonb_build_object('versione',v_token,'cantieri',cardinality(v_orders),'persone',cardinality(v_people),'squadre',cardinality(v_teams),'modifiche',v_mod,'gia_presenti',v_gia,'applicata',not p_anteprima,'avvisati',v_avvisati,'dettagli',v_changes,
 'senza_account',(select count(distinct h.id)from public.hr_profili h where h.company_id=p_company_id and h.user_id is null and(h.id=any(v_people)or exists(select 1 from public.external_teams t where t.id=any(v_teams)and(t.responsabile_hr_profilo_id=h.id or exists(select 1 from public.squadre_componenti sc where sc.squadra_id=t.id and sc.hr_profilo_id=h.id))))));
end $$;
revoke all on function public.programmazione_incarichi_operazione(uuid,text,uuid[],uuid[],uuid[],text,date,date,boolean,boolean,text,text,uuid,boolean)from public,anon;
grant execute on function public.programmazione_incarichi_operazione(uuid,text,uuid[],uuid[],uuid[],text,date,date,boolean,boolean,text,text,uuid,boolean)to authenticated;

-- I rapportini mantengono l'autore autenticato e la stessa azienda del
-- cantiere; il nuovo ramo riguarda SOLO gli incarichi operativi validi.
-- Non apre l'ufficio, la lettura contabile né l'approvazione dei rapportini.
create or replace function private.programmazione_mio_incarico(p_order uuid,p_company uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and p_company=public.get_effective_company_id()
 and not public.utente_bloccato() and not public.utente_e_cliente_esterno()
 and exists(select 1 from private.programmazione_incarichi_utenti(p_order,(now()at time zone'Europe/Rome')::date)u where u.user_id=auth.uid()and u.company_id=p_company);
$$;
revoke all on function private.programmazione_mio_incarico(uuid,uuid)from public,anon;
grant execute on function private.programmazione_mio_incarico(uuid,uuid)to authenticated;
drop policy if exists rapportino_da_incarico on public.campo_rapportini;
create policy rapportino_da_incarico on public.campo_rapportini for insert to authenticated
 with check(user_id=(select auth.uid())and not coalesce(approvato,false)and not coalesce(public.utente_sola_lettura(company_id),false)and private.programmazione_mio_incarico(order_id,company_id));
drop policy if exists mio_rapportino_da_incarico on public.campo_rapportini;
create policy mio_rapportino_da_incarico on public.campo_rapportini for select to authenticated
 using(user_id=(select auth.uid())and private.programmazione_mio_incarico(order_id,company_id));

-- Il personale operativo degli incarichi, inclusi HR senza account.
create or replace function private.programmazione_incarichi_personale(p_order uuid,p_giorno date)
returns table(hr_profilo_id uuid,employee_id uuid,user_id uuid,nome text,squadra_id uuid,squadra text,ruolo text)
language sql stable security definer set search_path='' as $$
 select distinct h.id,h.employee_id,h.user_id,trim(concat_ws(' ',h.nome,h.cognome)),i.squadra_id,t.name,
 case when i.squadra_id is not null and h.id is distinct from t.responsabile_hr_profilo_id then'operaio'else i.ruolo end
 from public.programmazione_incarichi_cantiere i join public.orders o on o.id=i.order_id and o.company_id=i.company_id and o.deleted_at is null
 left join public.external_teams t on t.id=i.squadra_id and t.company_id=i.company_id and t.is_active and t.kind='interna'
 join public.hr_profili h on h.company_id=i.company_id and coalesce(h.attivo,true)and(h.id=i.hr_profilo_id or(t.id is not null and(h.id=t.responsabile_hr_profilo_id or exists(select 1 from public.squadre_componenti sc where sc.squadra_id=t.id and sc.hr_profilo_id=h.id and sc.company_id=i.company_id))))
 where i.order_id=p_order and private.programmazione_scope_cantiere(i.company_id,i.order_id)and i.attivo and(i.dal is null or i.dal<=p_giorno)and(i.al is null or i.al>=p_giorno)
 and(not i.fino_chiusura or(public.commessa_aperta(o.company_id,o.current_status_id,o.status,o.fulfillment_status)and lower(coalesce(o.status,''))not in('annullato','cancelled','canceled','completato','completed','concluso','chiuso','archiviato','archived')));
$$;
revoke all on function private.programmazione_incarichi_personale(uuid,date)from public,anon,authenticated;

create or replace function private.programmazione_campo_squadra_rapportino_nativa(p_order_id uuid, p_giorno date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_company uuid;
  v_giorno date := coalesce(p_giorno, (now() at time zone 'Europe/Rome')::date);
  v_tutto boolean;
  v_mie uuid[];
begin
  select company_id into v_company from public.orders where id = p_order_id and deleted_at is null;
  if v_uid is null or v_company is null or v_company is distinct from public.get_effective_company_id()or public.utente_bloccato()or public.utente_e_cliente_esterno()or not private.programmazione_scope_cantiere(v_company,p_order_id)then
    return '[]'::jsonb;
  end if;
  v_tutto := public.e_amministratore_di(v_company)or(public.campo_e_ufficio(v_company)and not exists(select 1 from public.user_roles ur where ur.user_id=auth.uid()and ur.role in('employee','subcontractor')))
             or exists (select 1 from public.order_campo_assignments a
                         where a.order_id = p_order_id and a.user_id = v_uid and a.is_capocantiere)
             or exists(select 1 from private.programmazione_incarichi_personale(p_order_id,(now()at time zone'Europe/Rome')::date)x where x.user_id=v_uid and x.ruolo='responsabile');
  v_mie := array(select sc.squadra_id from public.squadre_commesse sc
                  where sc.order_id = p_order_id and sc.squadra_id in (select public.campo_mie_squadre_capo())
                  union select x.squadra_id from private.programmazione_incarichi_personale(p_order_id,(now()at time zone'Europe/Rome')::date)x where x.user_id=auth.uid()and x.ruolo='caposquadra'and x.squadra_id is not null
                  union select t.id from public.external_teams t join public.hr_profili h on h.id=t.responsabile_hr_profilo_id and h.user_id=auth.uid()and h.company_id=v_company
                  where t.company_id=v_company and t.is_active and t.kind='interna'
                  and exists(select 1 from private.programmazione_incarichi_personale(p_order_id,(now()at time zone'Europe/Rome')::date)x where x.squadra_id=t.id)
                  and exists(select 1 from private.programmazione_incarichi_personale(p_order_id,(now()at time zone'Europe/Rome')::date)x where x.user_id=auth.uid()and x.ruolo='caposquadra'));
  if not v_tutto and cardinality(v_mie) = 0 then
    return '[]'::jsonb;
  end if;

  return coalesce((
    with righe as (
      -- le squadre del giorno
      select coalesce('emp-' || h.employee_id::text, 'hr-' || h.id::text) as key,
             h.employee_id, null::uuid as subappaltatore_id, h.user_id,
             trim(coalesce(h.nome, '') || ' ' || coalesce(h.cognome, '')) as nome,
             t.name as squadra, 1 as prio
        from public.squadre_commesse sc
        join public.external_teams t on t.id = sc.squadra_id and t.is_active
        join public.hr_profili h
          on h.company_id = sc.company_id and coalesce(h.attivo, true)
         and (h.id = t.responsabile_hr_profilo_id
              or exists (select 1 from public.squadre_componenti c where c.squadra_id = t.id and c.hr_profilo_id = h.id))
       where sc.order_id = p_order_id
         and (v_tutto or sc.squadra_id = any(v_mie))
         and (sc.dal is null or sc.dal <= v_giorno) and (sc.al is null or sc.al >= v_giorno)
      union all
      select coalesce('emp-'||x.employee_id::text,'hr-'||x.hr_profilo_id::text),x.employee_id,null::uuid,x.user_id,x.nome,x.squadra,0
      from private.programmazione_incarichi_personale(p_order_id,v_giorno)x
      where v_tutto or x.squadra_id=any(v_mie)
      -- persone messe sulle fasi di quel giorno (o su tutta la commessa)
      union all
      select 'emp-' || e.id::text, e.id, null, e.user_id,
             trim(coalesce(e.first_name, '') || ' ' || coalesce(e.last_name, '')), null, 2
        from public.order_employees oe
        join public.employees e on e.id = oe.employee_id and coalesce(e.is_active, true)
        left join public.order_work_phases ph on ph.id = oe.phase_id
       where v_tutto and oe.order_id = p_order_id
         and (ph.id is null or ((ph.start_date is null or ph.start_date <= v_giorno)
                                and (ph.end_date is null or ph.end_date >= v_giorno)))
      -- ditte in subappalto
      union all
      select 'sub-' || ss.id::text, null, ss.id, s.user_id, ss.ragione_sociale, 'Ditta', 3
        from public.subappaltatori_sicurezza ss
        left join public.subappaltatori s on s.id = ss.campo_subappaltatore_id
       where v_tutto and ss.order_id = p_order_id
      -- chi ha l'accesso senza scheda del Personale
      union all
      select 'usr-' || a.user_id::text, null, null, a.user_id,
             trim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), null, 4
        from public.order_campo_assignments a
        join public.profiles p on p.id = a.user_id
       where v_tutto and a.order_id = p_order_id and a.role_type = 'employee'
         and not exists (select 1 from public.employees e where e.user_id = a.user_id and e.company_id = v_company)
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
                                                  and cr.data_lavoro = v_giorno))
           order by (u.squadra is null), u.squadra, u.nome)
      from uniche u
  ), '[]'::jsonb);
end;
$$;
revoke all on function private.programmazione_campo_squadra_rapportino_nativa(uuid, date) from public, anon;
revoke all on function private.programmazione_campo_squadra_rapportino_nativa(uuid, date) from authenticated;

-- ── «Squadra di oggi»: anche il caposquadra, solo la sua squadra ────────────
create or replace function private.programmazione_campo_squadra_oggi_nativa(p_order_id uuid)
returns table(user_id uuid, nome text, ruolo text, is_capocantiere boolean, entrata timestamp with time zone,
              uscita timestamp with time zone, in_cantiere boolean, ore numeric, rapportino_inviato boolean, squadra text, telefono text)
language plpgsql
security definer
set search_path to 'public'
as $function$
#variable_conflict use_column
declare
  v_company uuid;
  v_me uuid := auth.uid();
  v_oggi date := (now() at time zone 'Europe/Rome')::date;
  v_tutto boolean;
  v_mie uuid[];
begin
  select o.company_id into v_company from public.orders o where o.id = p_order_id;
  if v_me is null or v_company is null or v_company is distinct from public.get_effective_company_id()or public.utente_bloccato()or public.utente_e_cliente_esterno()or not private.programmazione_scope_cantiere(v_company,p_order_id)then return;end if;
  v_tutto := public.e_amministratore_di(v_company)or(public.campo_e_ufficio(v_company)and not exists(select 1 from public.user_roles ur where ur.user_id=auth.uid()and ur.role in('employee','subcontractor')))
             or exists (select 1 from public.order_campo_assignments a
                         where a.order_id = p_order_id and a.user_id = v_me and a.is_capocantiere)
             or exists(select 1 from private.programmazione_incarichi_personale(p_order_id,v_oggi)x where x.user_id=v_me and x.ruolo='responsabile');
  v_mie := array(select sc.squadra_id from public.squadre_commesse sc
                  where sc.order_id = p_order_id and sc.squadra_id in (select public.campo_mie_squadre_capo())
                  union select x.squadra_id from private.programmazione_incarichi_personale(p_order_id,(now()at time zone'Europe/Rome')::date)x where x.user_id=auth.uid()and x.ruolo='caposquadra'and x.squadra_id is not null
                  union select t.id from public.external_teams t join public.hr_profili h on h.id=t.responsabile_hr_profilo_id and h.user_id=auth.uid()and h.company_id=v_company
                  where t.company_id=v_company and t.is_active and t.kind='interna'
                  and exists(select 1 from private.programmazione_incarichi_personale(p_order_id,(now()at time zone'Europe/Rome')::date)x where x.squadra_id=t.id)
                  and exists(select 1 from private.programmazione_incarichi_personale(p_order_id,(now()at time zone'Europe/Rome')::date)x where x.user_id=auth.uid()and x.ruolo='caposquadra'));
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
      union
      select distinct x.squadra_id,x.squadra,t.responsabile_hr_profilo_id
      from private.programmazione_incarichi_personale(p_order_id,v_oggi)x join public.external_teams t on t.id=x.squadra_id
      where v_tutto or x.squadra_id=any(v_mie)
    ),
    membri as (
      select distinct h.id as profilo_id, h.user_id, so.nome_squadra,
             trim(coalesce(h.nome, '') || ' ' || coalesce(h.cognome, '')) as nome,h.telefono
        from squadre_oggi so
        join public.hr_profili h
          on coalesce(h.attivo, true)
         and (h.id = so.responsabile_hr_profilo_id
              or exists (select 1 from public.squadre_componenti c where c.squadra_id = so.squadra_id and c.hr_profilo_id = h.id))
       union
       select x.hr_profilo_id,x.user_id,x.squadra,x.nome,(select hp.telefono from public.hr_profili hp where hp.id=x.hr_profilo_id and hp.company_id=v_company)from private.programmazione_incarichi_personale(p_order_id,v_oggi)x where v_tutto or x.squadra_id=any(v_mie)
    ),
    accessi_oggi as(
      select a.user_id,a.is_capocantiere,a.role_type from public.order_campo_assignments a where a.order_id=p_order_id and(a.data_inizio is null or a.data_inizio<=v_oggi)and(a.data_fine_prevista is null or a.data_fine_prevista>=v_oggi)
      union all select x.user_id,x.ruolo='responsabile','employee' from private.programmazione_incarichi_personale(p_order_id,v_oggi)x where x.user_id is not null
    ),
    squadra as (
      -- con l'app: chi ha l'accesso in questo giorno (il capocantiere tutti,
      -- il caposquadra solo i suoi)
      select a.user_id, bool_or(a.is_capocantiere) as capo, max(a.role_type) as role_type
        from accessi_oggi a
       where a.user_id is not null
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
      select distinct on(m.profilo_id)m.profilo_id, m.nome, m.nome_squadra,m.telefono
        from membri m
       where m.user_id is null order by m.profilo_id,m.nome_squadra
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
           (select m.nome_squadra from membri m where m.user_id = s.user_id limit 1) as squadra,coalesce((select nullif(h2.telefono,'')from public.hr_profili h2 where h2.user_id=s.user_id and h2.company_id=v_company limit 1),nullif(p.phone,''))as telefono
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
           false, s.nome_squadra,nullif(s.telefono,'')
      from senza_app s
      left join timbri_hr th on th.profilo_id = s.profilo_id
  ) x
  order by x.is_capocantiere desc, x.squadra nulls last, x.nome;
end $function$;
revoke all on function private.programmazione_campo_squadra_oggi_nativa(uuid) from public, anon;
revoke all on function private.programmazione_campo_squadra_oggi_nativa(uuid) from authenticated;


-- Endpoint interno per il processore WhatsApp, che lavora con service_role e
-- identità già verificata. Non accetta una identità suggerita dall'AI; non
-- concede permessi e restituisce soltanto gli ID dei nuovi incarichi validi.
create or replace function public.programmazione_cantieri_operatore(
 p_company_id uuid,p_user_id uuid default null,p_employee_id uuid default null,p_giorno date default null)
returns table(order_id uuid)language plpgsql stable security definer set search_path='' as $$
declare v_giorno date:=coalesce(p_giorno,(now()at time zone'Europe/Rome')::date);
begin
 if p_company_id is null or(p_user_id is null and p_employee_id is null)then return;end if;
 if p_user_id is not null and(not public.account_della_azienda(p_user_id,p_company_id)
  or exists(select 1 from public.profiles p where p.id=p_user_id and coalesce(p.is_blocked,false)))
 then raise exception 'Operatore non autorizzato in questa azienda.'using errcode='42501';end if;
 if not exists(select 1 from public.hr_profili h where h.company_id=p_company_id and coalesce(h.attivo,true)
  and(p_user_id is null or h.user_id=p_user_id)
  and(p_employee_id is null or(h.employee_id=p_employee_id and exists(select 1 from public.employees e where e.id=h.employee_id and e.company_id=p_company_id and coalesce(e.is_active,true)))))
 then raise exception 'Identità del personale non coerente con questa azienda.'using errcode='42501';end if;
 return query select distinct i.order_id
 from(select distinct r.order_id from public.programmazione_incarichi_cantiere r where r.company_id=p_company_id and r.attivo)i
 cross join lateral private.programmazione_incarichi_personale(i.order_id,v_giorno)persone
 where true
 and(p_user_id is null or persone.user_id=p_user_id)
 and(p_employee_id is null or persone.employee_id=p_employee_id);
end $$;
revoke all on function public.programmazione_cantieri_operatore(uuid,uuid,uuid,date)from public,anon,authenticated;
grant execute on function public.programmazione_cantieri_operatore(uuid,uuid,uuid,date)to service_role;

-- Conserva il dispatcher pubblico invoker e i confini commerciali di main.
-- Ponte self-only: soli dati operativi del cantiere, nessun accesso HR/costi.
create or replace function private.programmazione_contesto_operativo(p_order uuid)
returns jsonb language plpgsql stable security definer set search_path=''as $$
declare c uuid;u uuid:=auth.uid();oggi date:=(now()at time zone'Europe/Rome')::date;
begin
 if u is null or public.utente_bloccato()or public.utente_e_cliente_esterno()then return null;end if;
 select o.company_id into c from public.orders o where o.id=p_order and o.company_id=public.get_effective_company_id()and o.deleted_at is null;
 if c is null or not private.programmazione_scope_cantiere(c,p_order)then return null;end if;
 if not(public.user_assigned_to_order(p_order)or(public.has_permission_for_company(u,'can_view_orders',c)and exists(select 1 from public.orders o where o.id=p_order and public.can_see_order(o.id,o.assigned_to,o.destination_warehouse_id))))then return null;end if;
 return jsonb_build_object('company_id',c,
 'ufficio',public.e_amministratore_di(c)or(public.campo_e_ufficio(c)and not exists(select 1 from public.user_roles r where r.user_id=u and r.role in('employee','subcontractor'))),
 'capocantiere',exists(select 1 from public.order_campo_assignments a where a.order_id=p_order and a.user_id=u and a.is_capocantiere)or exists(select 1 from private.programmazione_incarichi_utenti(p_order,oggi)x where x.user_id=u and x.ruolo='responsabile'),
 'esiste_capo',exists(select 1 from public.order_campo_assignments a where a.order_id=p_order and a.is_capocantiere)or exists(select 1 from private.programmazione_incarichi_utenti(p_order,oggi)x where x.ruolo='responsabile'),
 'caposquadra',exists(select 1 from public.squadre_commesse sc where sc.order_id=p_order and sc.squadra_id in(select public.campo_mie_squadre_capo()))or exists(select 1 from private.programmazione_incarichi_utenti(p_order,oggi)x where x.user_id=u and x.ruolo='caposquadra'));
end $$;
revoke all on function private.programmazione_contesto_operativo(uuid)from public,anon;
grant execute on function private.programmazione_contesto_operativo(uuid)to authenticated;

create or replace function private.programmazione_personale_operativo(p_order uuid,p_giorno date)
returns table(hr_profilo_id uuid,employee_id uuid,user_id uuid,nome text,squadra_id uuid,squadra text,ruolo text)
language plpgsql stable security definer set search_path=''as $$
declare ctx jsonb:=private.programmazione_contesto_operativo(p_order);c uuid;
begin
 if ctx is null then return;end if;c:=(ctx->>'company_id')::uuid;
 return query select x.*from private.programmazione_incarichi_personale(p_order,p_giorno)x
 where coalesce((ctx->>'ufficio')::boolean,false)or coalesce((ctx->>'capocantiere')::boolean,false)
 or(coalesce((ctx->>'caposquadra')::boolean,false)and x.squadra_id in(
  select public.campo_mie_squadre_capo()
  union select t.id from public.external_teams t join public.hr_profili h on h.id=t.responsabile_hr_profilo_id and h.company_id=c and h.user_id=auth.uid()
  where t.company_id=c and t.is_active and t.kind='interna'));
end $$;
revoke all on function private.programmazione_personale_operativo(uuid,date)from public,anon;
grant execute on function private.programmazione_personale_operativo(uuid,date)to authenticated;

-- Il ramo raw resta protetto da assert_legacy; quello RLS resta INVOKER e
-- accede alla nuova fonte solo attraverso il ponte operativo self-only.
do $integra$declare nome text;sig regprocedure;src regprocedure;d text;target text;rls regprocedure;rls_nome text;begin
 foreach nome in array array['campo_mio_ruolo','campo_squadra_oggi','campo_squadra_rapportino']loop
  target:=case when nome='campo_squadra_rapportino'then'(uuid,date)'else'(uuid)'end;
  sig:=to_regprocedure('public.'||nome||target);
  d:=pg_get_functiondef(to_regprocedure('private.programmazione_'||nome||'_nativa'||target));
  if sig is null or pg_get_functiondef(sig)=regexp_replace(d,'^CREATE OR REPLACE FUNCTION [^(]+','CREATE OR REPLACE FUNCTION public.'||nome)then
   -- Fondazione isolata dei test: nessun endpoint precedente da scavalcare.
   execute regexp_replace(d,'^CREATE OR REPLACE FUNCTION [^(]+','CREATE OR REPLACE FUNCTION public.'||nome);
   execute format('REVOKE ALL ON FUNCTION public.%I%s FROM PUBLIC,anon',nome,target);
   execute format('GRANT EXECUTE ON FUNCTION public.%I%s TO authenticated',nome,target);
  else
   if position('private.commercial_rpc_restricted'in pg_get_functiondef(sig))=0 then raise exception 'Dispatcher Campo non riconosciuto: %',nome;end if;
   src:=private.programmazione_sorgente_nativa('public.'||nome||target);
   execute regexp_replace(d,'^CREATE OR REPLACE FUNCTION [^(]+','CREATE OR REPLACE FUNCTION '||(select format('%I.%I',n.nspname,p.proname)from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.oid=src));
   select replace(p.proname,'commercial_raw_rpc_','commercial_rls_rpc_')into rls_nome from pg_proc p where p.oid=src;
   rls:=to_regprocedure(format('%I.%I%s','private',rls_nome,target));
   if rls is null then raise exception 'Ramo commerciale RLS Campo mancante: %',nome;end if;
   if nome='campo_mio_ruolo'then
    execute format($ctx$create or replace function private.%I(p_order_id uuid)returns jsonb language sql stable security invoker set search_path=''as $body$select coalesce(private.programmazione_contesto_operativo(p_order_id)-'company_id'-'ufficio','{"capocantiere":false,"esiste_capo":false,"caposquadra":false}'::jsonb)$body$$ctx$,rls_nome);
   else
    d:=replace(d,'private.programmazione_incarichi_personale','private.programmazione_personale_operativo');
    d:=replace(d,'private.programmazione_scope_cantiere(v_company,p_order_id)','(private.programmazione_contesto_operativo(p_order_id)is not null)');
    d:=regexp_replace(d,'SECURITY DEFINER','SECURITY INVOKER','i');
    execute regexp_replace(d,'^CREATE OR REPLACE FUNCTION [^(]+','CREATE OR REPLACE FUNCTION private.'||rls_nome);
   end if;
  end if;
 end loop;
end $integra$;
