begin;
set local lock_timeout='5s';
do $vista$
declare definition text;options text[];owner oid;acl aclitem[];
begin
 select reloptions,relowner,relacl into options,owner,acl from pg_class where oid='private.ordine_valori_protetti'::regclass;
 definition:=pg_get_viewdef('private.ordine_valori_protetti'::regclass,true);
 if cardinality(string_to_array(definition,'private.office_diritti_commessa_visibile(o.company_id) AS r)'))<>2 then raise exception 'Proiezione importi non riconosciuta';end if;
 -- OFFSET 0 impedisce al planner di espandere la chiamata STABLE in ogni CASE
 -- della vista. Identità e permessi rimangono valutati nella singola query;
 -- nessuna cache persistente, privilegio o regola di mascheramento cambia.
 execute 'create or replace view private.ordine_valori_protetti as '||replace(definition,'private.office_diritti_commessa_visibile(o.company_id) AS r)','private.office_diritti_commessa_visibile(o.company_id) AS r OFFSET 0)');
 if exists(select from pg_class where oid='private.ordine_valori_protetti'::regclass and (reloptions is distinct from options or relowner<>owner or relacl is distinct from acl)) then raise exception 'Contratto vista modificato';end if;
end $vista$;

-- Conserva un riferimento non eseguibile dai client per il confronto e per
-- un eventuale ripristino successivo. La ricorsione del riferimento resta autonoma.
do $$declare d text;begin
 d:=pg_get_functiondef('private.commercial_ancestor_allowed(uuid,uuid,jsonb,text,integer,text[])'::regprocedure);
 if position('FOREACH field IN ARRAY' in d)=0 then raise exception 'Algoritmo antenati inatteso';end if;
 execute replace(d,'private.commercial_ancestor_allowed','private.commercial_ancestor_riferimento_114000');
 revoke all on function private.commercial_ancestor_riferimento_114000(uuid,uuid,jsonb,text,integer,text[]) from public,anon,authenticated,service_role;
end$$;

-- Un solo attraversamento calcola la decisione richiesta e quella economica.
-- La precedente ricorsione rileggeva lo stesso sottografo prima per view e poi
-- per view_values. Le due decisioni restano distinte, con gli stessi padri,
-- controllo d'azienda, cicli, limite di profondità e negazioni.
create function private.commercial_ancestor_coppia(p_actor uuid,p_company uuid,p_row jsonb,p_action text,p_depth integer,p_seen text[])
returns table(allowed boolean,values_allowed boolean)
language plpgsql stable security definer set search_path='' as $$
declare comp uuid:=coalesce(p_company,private.commercial_uuid(p_row->>'company_id'));field text;tab text;rid uuid;r jsonb;parent_comp uuid;token text;seen text[]:=p_seen;child record;check_allowed boolean:=true;check_values boolean:=true;
begin
 if p_depth>12 then allowed:=false;values_allowed:=false;return next;return;end if;
 foreach field in array array['opportunity_id','commercial_opportunity_id','appointment_id','quote_id','order_id','invoice_id','task_id','survey_id','document_id','section_id','quote_section_id','survey_section_id'] loop
  if coalesce(p_row->>field,'') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then continue;end if;rid:=(p_row->>field)::uuid;
  tab:=case field when 'opportunity_id' then 'marketing_opportunities' when 'commercial_opportunity_id' then 'marketing_opportunities' when 'appointment_id' then 'appointments' when 'quote_id' then 'quotes' when 'order_id' then 'orders' when 'invoice_id' then 'invoices' when 'task_id' then 'tasks' when 'survey_id' then 'surveys' when 'document_id' then 'marketing_documents' when 'quote_section_id' then 'quote_sections' when 'survey_section_id' then 'survey_sections' when 'section_id' then case when p_row?'quote_id' then 'quote_sections' when p_row?'survey_id' then 'survey_sections' end end;
  if tab is null or to_regclass('public.'||tab) is null then continue;end if;
  token:=tab||':'||rid::text;if token=any(seen) then continue;end if;seen:=array_append(seen,token);
  execute format('SELECT to_jsonb(x) FROM public.%I x WHERE id=$1',tab) into r using rid;
  if r is null then allowed:=false;values_allowed:=false;return next;return;end if;
  parent_comp:=private.commercial_uuid(r->>'company_id');
  if parent_comp is not null and comp is not null and parent_comp<>comp then allowed:=false;values_allowed:=false;return next;return;end if;comp:=coalesce(comp,parent_comp);
  select * into strict child from private.commercial_ancestor_coppia(p_actor,comp,r,p_action,p_depth+1,seen);
  if child.allowed is false then check_allowed:=false;end if;
  if field in ('quote_id','order_id','invoice_id','quote_section_id','survey_id','survey_section_id') and child.values_allowed is false then check_allowed:=false;end if;
  if child.values_allowed is false then check_values:=false;end if;
  if not check_allowed and not check_values then allowed:=false;values_allowed:=false;return next;return;end if;
 end loop;
 if comp is null then allowed:=false;values_allowed:=false;return next;return;end if;
 values_allowed:=case when check_values then private.commercial_actor_row_allowed(p_actor,comp,p_row,'view_values') else false end;
 allowed:=case when p_action is not distinct from 'view_values' then values_allowed when check_allowed then private.commercial_actor_row_allowed(p_actor,comp,p_row,p_action) else false end;
 return next;
exception when invalid_text_representation then allowed:=false;values_allowed:=false;return next;
end$$;
revoke all on function private.commercial_ancestor_coppia(uuid,uuid,jsonb,text,integer,text[]) from public,anon,authenticated,service_role;

do $$declare d text;body text;begin
 select prosrc into body from pg_proc where oid='private.commercial_ancestor_allowed(uuid,uuid,jsonb,text,integer,text[])'::regprocedure;
 d:=pg_get_functiondef('private.commercial_ancestor_allowed(uuid,uuid,jsonb,text,integer,text[])'::regprocedure);
 execute replace(d,body,'DECLARE result boolean;BEGIN SELECT a.allowed INTO STRICT result FROM private.commercial_ancestor_coppia(p_actor,p_company,p_row,p_action,p_depth,p_seen) a;RETURN result;END');
end$$;
commit;
