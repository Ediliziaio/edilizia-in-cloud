-- Transactional fixture for the network-isolated complete history runner.
begin;
do $$
begin
  if has_function_privilege('anon','public.mcp_oauth_upsert_grant(text,uuid,text,boolean,text)','EXECUTE')
    or has_column_privilege('authenticated','public.mcp_oauth_grants','livello','UPDATE')
    or has_column_privilege('authenticated','public.mcp_oauth_grants','invii','UPDATE')
    or not has_column_privilege('authenticated','public.mcp_oauth_grants','revoked_at','UPDATE')
    then raise exception 'Privilegi MCP inattesi'; end if;
end $$;
set local session_replication_role=replica;
insert into companies(id,name,email,status,payment_method) values('af000000-0000-4000-a000-000000000001','Laboratorio aree CI','aree@example.test','active','comped');
insert into auth.users(id) select ('af000000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid from generate_series(2,4)n;
insert into profiles(id,company_id,first_name,last_name,email) select id,'af000000-0000-4000-a000-000000000001','Utente','Area',id||'@example.test' from auth.users where id::text like 'af000000-%';
insert into user_roles(user_id,role) select id,'company_staff' from profiles where company_id='af000000-0000-4000-a000-000000000001';
update companies set ai_connettore_dipendenti=true where id='af000000-0000-4000-a000-000000000001';
set local session_replication_role=origin;
set local request.jwt.claims='{"role":"authenticated","sub":"af000000-0000-4000-a000-000000000002"}';
set local request.jwt.claim.sub='af000000-0000-4000-a000-000000000002';
set local role authenticated;
do $$
declare cid constant uuid := 'af000000-0000-4000-a000-000000000001';
begin
  perform mcp_oauth_upsert_grant('qa-claude',cid,'operativo',true);
  perform mcp_oauth_upsert_grant('qa-chatgpt',cid,'proponi',true);
  begin
    perform mcp_oauth_upsert_grant_piattaforma('qa-claude','operativo',false);
    raise exception 'Il dipendente ha ottenuto accesso alla piattaforma';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
set local request.jwt.claims='{"role":"authenticated","sub":"af000000-0000-4000-a000-000000000003"}';
set local request.jwt.claim.sub='af000000-0000-4000-a000-000000000003';
set local role authenticated;
select mcp_oauth_upsert_grant('qa-claude','af000000-0000-4000-a000-000000000001','consulente',false);
reset role;
do $$
declare cid constant uuid := 'af000000-0000-4000-a000-000000000001';
begin
  if (select count(*) from mcp_oauth_grants where company_id=cid and not invii and mcp_authorize_principal('oauth',id)) <> 3 then
    raise exception 'Consensi personali o limite invii errati';
  end if;
end $$;
select set_config('test.mcp_id', (select id::text from mcp_oauth_grants where client_id='qa-claude' and user_id='af000000-0000-4000-a000-000000000002'), true);
set local role authenticated;
do $$
begin
  if exists(select from mcp_oauth_grants where id=current_setting('test.mcp_id')::uuid) then raise exception 'Consenso di un collega visibile'; end if;
  begin
    perform mcp_revoca_collegamento(current_setting('test.mcp_id')::uuid);
    raise exception 'Revoca di un collega consentita';
  exception when insufficient_privilege then null;
  end;
end $$;
set local request.jwt.claims='{"role":"authenticated","sub":"af000000-0000-4000-a000-000000000002"}';
set local request.jwt.claim.sub='af000000-0000-4000-a000-000000000002';
do $$
begin
  if mcp_revoca_collegamento(current_setting('test.mcp_id')::uuid) is distinct from true then raise exception 'Revoca personale negata'; end if;
  if mcp_revoca_collegamento(current_setting('test.mcp_id')::uuid) is distinct from false then raise exception 'Revoca duplicata'; end if;
end $$;
reset role;
do $$
declare cid constant uuid := 'af000000-0000-4000-a000-000000000001';
begin
  if (select count(*) from mcp_oauth_grants where company_id=cid and mcp_authorize_principal('oauth',id)) <> 2 then
    raise exception 'Revoca non isolata';
  end if;
  update companies set ai_connettore_dipendenti=false where id=cid;
  if exists(select from mcp_oauth_grants where company_id=cid and mcp_authorize_principal('oauth',id)) then
    raise exception 'Il blocco aziendale non ha interrotto le sessioni';
  end if;
end $$;
rollback;
