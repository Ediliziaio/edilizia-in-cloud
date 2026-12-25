-- Marginalità delle commesse, ore dei dipendenti e rate incassate: gli stessi numeri, senza rifare i controlli a ogni riga.
--
-- Nei registri del 24/12/2026 la pagina Marginalità di Demo Azienda 2 aspettava 1,8 s per i conti e poi 2,2 s per ogni
-- gruppo di 50 commesse, uno dopo l'altro, solo per sommare le ore; Costi aziendali aspettava 7,4 s le rate incassate
-- (1,9 s in un'azienda con 4 rate). Tre cause:
--   1. le rate si leggono dalla vista protetta filtrando l'azienda con un collegamento: Postgres controllava le rate di
--      tutte le aziende, e le ricontrollava per ogni commessa;
--   2. le ore ricontrollavano la stessa commessa per ogni dipendente che ci ha lavorato;
--   3. i conti delle commesse chiedevano due volte se la commessa si vede, preparavano il conto dei subappalti anche
--      dove non ce ne sono e, per l'accesso ai documenti, risalivano due volte preventivo, contatto e commessa generale
--      di ogni commessa: 2,5 dei 5 ms che costava una commessa.
--
-- Nessun permesso cambia. Dove la risposta vale per tutta l'azienda si chiede una volta; in ogni altro caso si passa
-- dalle stesse viste e dalle stesse funzioni di prima.
set local lock_timeout='3s';
set local statement_timeout='60s';

-- La definizione che si sostituisce resta qui: supabase/rollback/20300130100600_marginalita_ore_rate_una_volta.sql rimette esattamente quella.
create table if not exists private.definizioni_sostituite(
  versione text not null, oggetto text not null, definizione text not null, conservata_il timestamptz not null default now(),
  primary key(versione,oggetto));
alter table private.definizioni_sostituite enable row level security;
revoke all on private.definizioni_sostituite from public,anon,authenticated;
insert into private.definizioni_sostituite(versione,oggetto,definizione)
  select '20300130100600',p.oid::regprocedure::text,pg_get_functiondef(p.oid) from pg_proc p
   where p.oid in ('private.office_order_economics_projection()'::regprocedure,'private.sal_sub_da_fatturare(uuid)'::regprocedure)
     and to_regprocedure('private.aziende_commessa_documento_certo()') is null
  on conflict do nothing;

do $prima$
begin
  if to_regprocedure('private.commercial_aziende_senza_regole()') is null then
    raise exception 'Prima 20300130100300_regole_attivita_rendiconti_una_volta'; end if;
end $prima$;

-- 1. Chi vede tutte le commesse dell'azienda in cui lavora: private.office_visible_order dice sì per ognuna.
--    can_see_order senza sapere quale commessa risponde sì solo a chi non ha limiti (cantiere, proprio magazzino).
create or replace function private.azienda_commesse_tutte_visibili()
returns uuid
language plpgsql stable security definer set search_path to ''
as $function$
declare v_uid uuid:=auth.uid(); v_azienda uuid;
begin
  if v_uid is null or coalesce(auth.role(),'')<>'authenticated' or public.utente_bloccato() is not false then return null; end if;
  v_azienda:=public.get_my_company_id();
  if v_azienda is null or public.has_permission(v_uid,'can_view_orders') is not true
     or public.can_see_order(null::uuid,null::uuid,null::uuid) is not true then return null; end if;
  return v_azienda;
end $function$;

-- 2. Vero se, oltre a vederle tutte, l'azienda non ha regole commerciali: allora anche le regole di orders dicono sì.
create or replace function private.azienda_commesse_senza_eccezioni(p_company uuid)
returns boolean
language plpgsql stable security definer set search_path to ''
as $function$
begin
  return coalesce(p_company=private.azienda_commesse_tutte_visibili(),false)
     and public.utente_e_cliente_esterno() is false
     and private.commercial_member(auth.uid(),p_company)
     and not private.commercial_governo_attivo(p_company);
end $function$;

-- 3. Le aziende in cui commercial_document_access dice sì di certo a una commessa dai legami semplici: nessuno, una commessa
--    generale che non ne ha altri, un preventivo classico col suo contatto. Per una riga così quella funzione chiede solo
--    che i genitori siano vivi e della stessa azienda, che l'utente sia dell'azienda e, sui contatti, che non sia limitato
--    a quelli assegnati a lui. Vale per i legami che quella funzione segue oggi: con una chiave esterna o una colonna in
--    più l'elenco torna vuoto e si passa da lei, più lenti ma con la risposta giusta.
create or replace function private.aziende_commessa_documento_certo()
returns uuid[]
language plpgsql stable security definer set search_path to ''
as $function$
declare v_uid uuid:=auth.uid();
begin
  if v_uid is null then return '{}'; end if;
  if (select string_agg(split_part(k.conrelid::regclass::text,'.',-1)||'.'||a.attname,',' order by split_part(k.conrelid::regclass::text,'.',-1) collate "C",a.attname collate "C")
        from pg_catalog.pg_constraint k join pg_catalog.pg_class c on c.oid=k.confrelid join pg_catalog.pg_namespace n on n.oid=c.relnamespace
        join pg_catalog.pg_attribute a on a.attrelid=k.conrelid and a.attnum=k.conkey[1]
       where k.conrelid in ('public.orders'::regclass,'public.quotes'::regclass,'public.marketing_contacts'::regclass) and k.contype='f' and cardinality(k.conkey)=1
         and n.nspname='public' and c.relname not in ('companies','profiles','quote_pdf_materials','preventivo_da_foto_runs') and private.commercial_storage_source_table(c.relname) is not null)
     is distinct from 'orders.commessa_generale_id,orders.opportunity_id,orders.parent_contract_id,orders.quote_id,quotes.computo_upload_id,quotes.contact_id,quotes.opportunity_id,quotes.parent_quote_id,quotes.variante_id'
     or exists(select 1 from pg_catalog.pg_attribute a
       where a.attrelid in ('public.orders'::regclass,'public.quotes'::regclass,'public.marketing_contacts'::regclass) and a.attnum>0 and not a.attisdropped
         and a.attname in ('appointment_id','order_id','invoice_id','task_id','survey_id','document_id','section_id','quote_section_id','survey_section_id',
           'commercial_unresolved','metadata','payload','context_json','calendar_id','matched_contact_id','entity_type','entity_id','pipeline_id'))
  then return '{}'; end if;
  return coalesce((select array_agg(a.id) from unnest(private.commercial_aziende_senza_regole()) a(id)
    where private.commercial_admin(v_uid,a.id)
       or not coalesce((select bool_or(sp.only_assigned) from public.staff_permissions sp where sp.user_id=v_uid and sp.company_id=a.id),false)),'{}');
end $function$;

revoke all on function private.azienda_commesse_tutte_visibili() from public,anon;
revoke all on function private.azienda_commesse_senza_eccezioni(uuid) from public,anon;
revoke all on function private.aziende_commessa_documento_certo() from public,anon;
grant execute on function private.azienda_commesse_tutte_visibili() to authenticated,service_role;
grant execute on function private.azienda_commesse_senza_eccezioni(uuid) to authenticated,service_role;
grant execute on function private.aziende_commessa_documento_certo() to authenticated,service_role;

-- 4. I conti delle commesse. La formula non si tocca (deve restare, parola per parola, quella della vista di base):
--    cambiano solo le domande su chi legge. Ogni pezzo deve esserci una volta sola, altrimenti ci si ferma.
do $riscrivi$
declare
  v_testo text:=pg_get_functiondef('private.office_order_economics_projection()'::regprocedure);
  r record;
begin
  if strpos(v_testo,'private.azienda_commesse_tutte_visibili')>0 then return; end if;
  for r in select * from (values
    ('diritti','select private.office_order_rights(b.id) rights offset 0',
     'select case when b.company_id=(select private.azienda_commesse_tutte_visibili()) then (select private.office_diritti_commessa_visibile(private.azienda_commesse_tutte_visibili())) else private.office_order_rights(b.id) end rights offset 0'),
    ('visibilità','where private.office_visible_order(b.id) AND (',
     'where (b.company_id=(select private.azienda_commesse_tutte_visibili()) or private.office_visible_order(b.id)) AND ('),
    ('documenti',$v$public.commercial_document_access(b.company_id,'orders',b.id,'view') IS TRUE$v$,
     $n$(b.company_id=any((select private.aziende_commessa_documento_certo())::uuid[]) and exists(select 1 from public.orders d
      where d.id=b.id and d.deleted_at is null
        and num_nonnulls(d.opportunity_id,d.parent_contract_id,d.commercial_opportunity_id,d.commercial_pipeline_id,d.commercial_calendar_id)=0
        and (d.commessa_generale_id is null or exists(select 1 from public.orders g
          where g.id=d.commessa_generale_id and g.company_id=d.company_id and g.deleted_at is null
            and num_nonnulls(g.quote_id,g.opportunity_id,g.parent_contract_id,g.commessa_generale_id,g.commercial_opportunity_id,g.commercial_pipeline_id,g.commercial_calendar_id)=0))
        and (d.quote_id is null or exists(select 1 from public.quotes q left join public.marketing_contacts mc on mc.id=q.contact_id
          where q.id=d.quote_id and q.company_id=d.company_id and q.deleted_at is null and coalesce(q.source,'') not like 'modulo:%'
            and num_nonnulls(q.opportunity_id,q.parent_quote_id,q.variante_id,q.commercial_opportunity_id,q.commercial_pipeline_id,q.commercial_calendar_id)=0
            and (q.contact_id is null or (mc.company_id=d.company_id and mc.deleted_at is null
              and num_nonnulls(mc.commercial_opportunity_id,mc.commercial_pipeline_id,mc.commercial_calendar_id)=0)))))) OR public.commercial_document_access(b.company_id,'orders',b.id,'view') IS TRUE$n$)
  ) v(pezzo,vecchio,nuovo) loop
    if cardinality(string_to_array(v_testo,r.vecchio))<>2 then
      raise exception 'office_order_economics_projection è cambiata (%): rileggerla prima di riscriverla',r.pezzo; end if;
    v_testo:=replace(v_testo,r.vecchio,r.nuovo);
  end loop;
  execute v_testo;
end $riscrivi$;

--    Senza contratti di subappalto il residuo è zero: lo si dice subito, invece di preparare ogni volta tutto il conto. Il
--    conto resta quello, parola per parola.
do $subappalti$
declare r record;
begin
  select p.prosrc,l.lanname into strict r from pg_catalog.pg_proc p join pg_catalog.pg_language l on l.oid=p.prolang where p.oid='private.sal_sub_da_fatturare(uuid)'::regprocedure;
  if r.lanname='plpgsql' then return; end if;
  execute format('create or replace function private.sal_sub_da_fatturare(p_order uuid) returns numeric language plpgsql stable security definer set search_path to %L as %L','',
    E'\nbegin\n  if not exists(select 1 from public.contratti_subappalto c where c.order_id=p_order) then return 0; end if;\n  return (' ||rtrim(r.prosrc,E' ;\n\r\t')||E'\n  );\nend\n');
end $subappalti$;

-- 5. Rate incassate di un'azienda da un certo giorno.
--    commercial_ancestor_access guarda solo i riferimenti della riga (commessa, fattura): tolte le colonne che non legge,
--    righe con gli stessi riferimenti si chiedono una volta. Una colonna nuova resta nella domanda da sola.
--    «offset 0» non è di troppo: senza, Postgres fa la domanda a ogni riga e solo dopo toglie i doppioni.
create or replace function private.rate_incassate_unite(p_company uuid,p_dal date)
returns jsonb
language plpgsql stable security definer set search_path to ''
as $function$
declare v_diritti jsonb;
begin
  if private.azienda_commesse_senza_eccezioni(p_company) is not true then return '[]'; end if;
  v_diritti:=private.office_diritti_commessa_visibile(p_company);
  if not (coalesce((v_diritti->>'amounts')::boolean,false) and coalesce((v_diritti->>'payments')::boolean,false)) then return '[]'; end if;
  return (with righe as materialized (
      select i.id,i.order_id,i.type,i.amount,i.paid_date,
             to_jsonb(i)-array['id','position','label','type','amount','is_paid','paid_date','expected_date','created_at','trigger_evento','trigger_status_id','giorni_preavviso','trigger_numero','documento_fiscale_id','importo_da_misurare','trigger_soglia','trigger_fase','termine_giorni','termine_fine_mese','documento_quota_lorda','documento_quota_offset'] riferimenti
        from public.orders o join public.order_installments i on i.order_id=o.id
       where o.company_id=p_company and i.is_paid and i.paid_date>=p_dal
    ), consentiti as materialized (
      select d.riferimenti from (select distinct r.riferimenti from righe r offset 0) d where public.commercial_ancestor_access(null::uuid,d.riferimenti)
    )
    select coalesce(jsonb_agg(jsonb_build_object('order_id',r.order_id,'type',r.type,'amount',r.amount,'paid_date',r.paid_date) order by r.id),'[]')
      from righe r where r.riferimenti in (select c.riferimenti from consentiti c));
end $function$;

create or replace function public.rate_incassate_azienda(p_company_id uuid,p_dal date)
returns jsonb
language plpgsql stable security invoker set search_path to ''
as $function$
begin
  if private.azienda_commesse_senza_eccezioni(p_company_id) then return private.rate_incassate_unite(p_company_id,p_dal); end if;
  -- Chi ha limiti, o un'azienda con regole commerciali: la vista protetta, partendo dalle commesse dell'azienda.
  return (select coalesce(jsonb_agg(jsonb_build_object('order_id',v.order_id,'type',v.type,'amount',v.amount,'paid_date',v.paid_date) order by v.id),'[]')
    from public.order_installments_visibili v
   where v.order_id=any(array(select c.id from public.orders_visibili c where c.company_id=p_company_id)) and v.is_paid and v.paid_date>=p_dal);
end $function$;

-- 6. Ore lavorate per commessa: {"<commessa>": ore}. Le commesse senza righe visibili non compaiono.
create or replace function private.ore_commesse_unite(p_company uuid,p_commesse uuid[])
returns jsonb
language plpgsql stable security definer set search_path to ''
as $function$
declare v_uid uuid:=auth.uid();
begin
  if private.azienda_commesse_senza_eccezioni(p_company) is not true
     or not coalesce((private.office_diritti_commessa_visibile(p_company)->>'personal')::boolean,false)
     or coalesce(public.utente_senza_costi_ufficio(),false)
     or not (public.has_role(v_uid,'super_admin'::public.app_role) or coalesce(p_company=public.get_user_company_id(v_uid),false)) then return '{}'; end if;
  return (with righe as materialized (
      select e.order_id,e.hours_worked,
             to_jsonb(e)-array['id','employee_id','hours_worked','hourly_rate','total_cost','notes','created_at','is_paid','paid_date','phase_id','cost_preventivo','planned_hours','planned_hourly_rate'] riferimenti
        from public.orders o join public.order_employees e on e.order_id=o.id
       where o.company_id=p_company and o.id=any(p_commesse)
    ), consentiti as materialized (
      select d.riferimenti from (select distinct r.riferimenti from righe r offset 0) d where public.commercial_ancestor_access(null::uuid,d.riferimenti)
    ), somme as (
      select r.order_id,sum(coalesce(r.hours_worked,0)) ore from righe r where r.riferimenti in (select c.riferimenti from consentiti c) group by r.order_id
    )
    select coalesce(jsonb_object_agg(s.order_id,s.ore),'{}') from somme s);
end $function$;

create or replace function public.ore_commesse(p_company_id uuid,p_commesse uuid[])
returns jsonb
language plpgsql stable security invoker set search_path to ''
as $function$
begin
  if private.azienda_commesse_senza_eccezioni(p_company_id)
     and (public.has_role(auth.uid(),'super_admin'::public.app_role) or coalesce(p_company_id=public.get_user_company_id(auth.uid()),false)) then
    return private.ore_commesse_unite(p_company_id,p_commesse);
  end if;
  -- La regola costi_solo_con_permesso lascia passare le chiamate a funzione: qui il controllo che fa sulle letture
  -- dirette si ripete, perché la risposta resti quella che dava la lettura della tabella.
  if coalesce(public.utente_senza_costi_ufficio(),false) then return '{}'; end if;
  return (select coalesce(jsonb_object_agg(s.order_id,s.ore),'{}') from (
    select v.order_id,sum(coalesce(v.hours_worked,0)) ore from public.order_employees_visibili v
     where v.order_id=any(array(select c.id from public.orders_visibili c where c.company_id=p_company_id and c.id=any(p_commesse)))
     group by v.order_id) s);
end $function$;

revoke all on function private.rate_incassate_unite(uuid,date) from public,anon;
revoke all on function private.ore_commesse_unite(uuid,uuid[]) from public,anon;
revoke all on function public.rate_incassate_azienda(uuid,date) from public,anon;
revoke all on function public.ore_commesse(uuid,uuid[]) from public,anon;
grant execute on function private.rate_incassate_unite(uuid,date) to authenticated,service_role;
grant execute on function private.ore_commesse_unite(uuid,uuid[]) to authenticated,service_role;
grant execute on function public.rate_incassate_azienda(uuid,date) to authenticated,service_role;
grant execute on function public.ore_commesse(uuid,uuid[]) to authenticated,service_role;

comment on function public.rate_incassate_azienda(uuid,date) is
  'Rate incassate delle commesse di un''azienda dal giorno indicato: le stesse righe di order_installments_visibili. Un solo jsonb: il tetto delle mille righe non la taglia.';
comment on function public.ore_commesse(uuid,uuid[]) is
  'Ore lavorate per commessa, sommate: le stesse righe di order_employees_visibili lette direttamente.';
