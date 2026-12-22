-- Riferimenti secondari, senza copiare contenuti, etichette o dati di contatto nelle attività.
begin;
set local lock_timeout='3s';
do $$begin
 if exists(select from information_schema.columns where table_schema='public' and table_name='tasks' and column_name='linked_documents_backup_20291228') then
   alter table public.tasks rename column linked_documents_backup_20291228 to linked_documents;
 end if;
end$$;
alter table public.tasks add column if not exists linked_documents jsonb not null default '[]';
create index if not exists tasks_linked_docs_idx on public.tasks using gin(linked_documents jsonb_path_ops);

create or replace function public.attivita_collegamenti(p_company uuid,p_kind text,p_id uuid default null,p_search text default '')
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare perm text; caption text; parent_col text; predicate text; result jsonb;
begin
 if auth.uid() is null or p_company is null or p_company is distinct from public.get_effective_company_id()
    or public.utente_bloccato() is not false or public.utente_e_cliente_esterno() is not false then raise insufficient_privilege; end if;
 -- Espressioni fisse. Solo i valori della ricerca vengono passati dal chiamante.
 select v.p,v.c,v.parent,v.cond into perm,caption,parent_col,predicate from (values
 ('quotes','can_view_preventivi',null,null,null),
 ('purchase_orders','can_view_orders',null,null,null),
 ('invoices','can_manage_payments',null,null,null),
 ('tickets','can_view_tickets',null,null,null),
 ('ddt_ricezione','can_view_orders',null,null,null),
 ('campo_rapportini','can_view_orders',null,null,null),
 ('suppliers','can_view_settings_suppliers','d.name',null,'d.is_active is not false'),
 ('fatture_ricevute','can_view_billing','d.numero_fattura',null,null),
 ('invoice_payments','can_manage_payments','concat_ws('' · '',d.payment_date,d.reference)','d.invoice_id',null),
 ('scadenze','can_view_scadenzario','concat_ws('' · '',d.due_date,d.description)',null,null),
 ('appointments','can_view_marketing_appointments','concat_ws('' · '',d.appointment_date,d.title)',null,null),
 ('surveys','can_view_sopralluoghi','concat_ws('' · '',d.code,d.address)',null,'d.deleted_at is null'),
 ('signature_requests','can_view_orders','concat_ws('' · '',d.created_at::date,d.status)','d.order_id','d.categoria=''verbale_consegna'''),
 ('ai_fish_calls','can_view_marketing_ai_agent','concat_ws('' · '',d.created_at::timestamp(0),d.direction)',null,null),
 ('whatsapp_messages','can_view_marketing_whatsapp','concat_ws('' · '',d.created_at::timestamp(0),d.direction)',null,null)
 ) as v(k,p,c,parent,cond) where v.k=p_kind;
 if perm is null then raise invalid_parameter_value; end if;
 if public.e_amministratore_di(p_company) is not true then
   if public.has_permission_for_company(auth.uid(),perm,p_company) is not true then raise insufficient_privilege; end if;
   if p_kind='appointments' and public.has_permission_for_company(auth.uid(),'can_view_all_team_calendar',p_company) is not true then
     predicate:='d.assigned_to=auth.uid()';
   end if;
   if p_kind='whatsapp_messages' and (
     public.has_permission_for_company(auth.uid(),'only_assigned',p_company) or
     public.has_permission_for_company(auth.uid(),'only_my_warehouse',p_company) or
     (public.has_permission_for_company(auth.uid(),'can_view_marketing_contacts',p_company) or
      public.has_permission_for_company(auth.uid(),'can_view_marketing',p_company)) is not true
   ) then raise insufficient_privilege; end if;
 end if;
 if caption is null then return public.attivita_fonti(p_company,p_kind,p_id,p_search); end if;
 execute format('select coalesce(jsonb_agg(r),''[]''::jsonb) from (
   select d.id,left(coalesce(nullif((%1$s)::text,''''),d.id::text),120) as label,%2$s as parent
   from public.%3$I d where d.company_id=$1 and (%4$s) and ($2 is null or d.id=$2)
   and ($2 is not null or strpos(lower(coalesce((%1$s)::text,'''')), lower($3))>0)
   order by d.created_at desc,d.id limit 35) r',caption,coalesce(parent_col,'null::uuid'),p_kind,coalesce(predicate,'true'))
 into result using p_company,p_id,left(coalesce(p_search,''),90);
 return result;
end $$;
revoke all on function public.attivita_collegamenti(uuid,text,uuid,text) from public,anon;
grant execute on function public.attivita_collegamenti(uuid,text,uuid,text) to authenticated;

create or replace function public.task_links_guard() returns trigger language plpgsql security invoker set search_path='' as $$
declare item jsonb; k text; ref uuid; seen jsonb:='[]'; prior jsonb:='[]';
begin
 if tg_op='UPDATE' and old.company_id=new.company_id then prior:=old.linked_documents; end if;
 if jsonb_typeof(new.linked_documents)<>'array' or jsonb_array_length(new.linked_documents)>20 then raise invalid_parameter_value; end if;
 for item in select value from jsonb_array_elements(new.linked_documents) loop
   k:=item->>'kind'; ref:=(item->>'id')::uuid;
   if k is null or ref is null or item<>jsonb_build_object('kind',k,'id',ref) or seen @> jsonb_build_array(item)
     or (new.source_kind=k and new.source_id=ref) then raise invalid_parameter_value; end if;
   if not (prior @> jsonb_build_array(item)) and
      jsonb_array_length(public.attivita_collegamenti(new.company_id,k,ref)) is distinct from 1 then raise insufficient_privilege; end if;
   seen:=seen||jsonb_build_array(item);
 end loop;
 return new;
end $$;
revoke all on function public.task_links_guard() from public,anon;
create trigger task_links_guard before insert or update of linked_documents,company_id,source_kind,source_id on public.tasks
for each row execute function public.task_links_guard();
-- Spostamento esplicito, solo di attività di ufficio autonome. Non modifica figli o oggetti collegati.
create function public.attivita_sposta(p_company uuid,p_task uuid,p_from uuid,p_to uuid,p_version timestamptz)
returns uuid language plpgsql security invoker set search_path='' as $$
declare t public.tasks%rowtype; moved uuid;
begin
 if auth.uid() is null or p_company is null or p_company is distinct from public.get_effective_company_id()
    or public.e_amministratore_di(p_company) is not true or public.utente_bloccato() is not false
    or public.utente_e_cliente_esterno() is not false or public.utente_sola_lettura(p_company) is not false
    or p_from is null or p_to is null or p_from=p_to then raise insufficient_privilege; end if;
 select * into strict t from public.tasks where company_id=p_company and id=p_task and order_id=p_from and updated_at=p_version for update;
 if t.activity_scope is distinct from 'ufficio' or t.completed_at is not null or t.is_recurring is true
   or t.source_id is not null or t.linked_documents <> '[]'::jsonb
   or (jsonb_strip_nulls(to_jsonb(t)) ?| array['parent_task_id','bloccata_da_task_id','attende_fase_id','fase_al_completamento_id',
     'chiudi_su_evento','acceptance_report_id','internal_project_id','contact_id','opportunity_id','ticket_id','cost_id','stock_item_id','fish_call_id'])
   or coalesce(to_jsonb(t)->>'office_stage','altro')<>'altro'
   or exists(select from public.tasks where company_id=p_company and (parent_task_id=t.id or bloccata_da_task_id=t.id))
   or exists(select from public.task_dependencies where task_id=t.id or depends_on_id=t.id)
   or exists(select from public.task_source_checks where task_id=t.id)
   or exists(select from public.task_attachments where task_id=t.id)
   or (select count(*) from public.orders where company_id=p_company and id in (p_from,p_to)
     and deleted_at is null and workflow_kind is distinct from 'generale')<>2 then raise insufficient_privilege; end if;
 update public.tasks set order_id=p_to, updated_at=clock_timestamp()
 where company_id=p_company and id=p_task and order_id=p_from and updated_at=p_version returning id into strict moved;
 return moved;
end$$;
revoke all on function public.attivita_sposta(uuid,uuid,uuid,uuid,timestamptz) from public,anon;
grant execute on function public.attivita_sposta(uuid,uuid,uuid,uuid,timestamptz) to authenticated;
commit;
