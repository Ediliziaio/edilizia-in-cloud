-- Solo dopo il ripristino completo del laboratorio. Nessuna modifica alle ACL.
begin read only;
do $$
begin
 if not exists(select from companies where id='d3000000-0000-4000-a000-000000000001' and name='Demo Azienda 2 · Locale')
 then raise exception 'Demo locale assente'; end if;
 if not has_table_privilege('authenticated','public.tasks_personali_e_aree','SELECT')
 or not has_table_privilege('authenticated','public.tasks','SELECT')
 or has_table_privilege('anon','public.tasks_personali_e_aree','SELECT')
 or not exists(select from pg_class where oid='public.tasks_personali_e_aree'::regclass and 'security_invoker=true'=any(reloptions))
 or not exists(select from pg_class where oid='public.tasks'::regclass and relrowsecurity)
 then raise exception 'Verificare il ripristino delle autorizzazioni e RLS delle attività'; end if;
end $$;
set local role authenticated;
do $$
declare op uuid;
begin
 foreach op in array array['d3000000-0000-4000-a000-000000000010'::uuid,'d3000000-0000-4000-a000-000000000011'::uuid] loop
   perform set_config('request.jwt.claim.sub',op::text,true);
   if not exists(select from public.estere_pilota where operatore=op) then raise exception 'Operatore assente'; end if;
   perform due_date from public.tasks_personali_e_aree where company_id='d3000000-0000-4000-a000-000000000001' order by due_date limit 1;
 end loop;
end $$;
rollback;
