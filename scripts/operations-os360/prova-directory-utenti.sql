-- Prova annullata della directory utenti (dati di seed-directory-utenti.mjs).
\set ON_ERROR_STOP 1
begin;
-- persona_12 senza ruolo, persona_13 fuori da ogni azienda, persona_10 bloccata ma ancora collegata.
set local session_replication_role=replica;
delete from public.user_roles where user_id='d3b00000-0000-4000-a000-000000000012';
update public.profiles set company_id=null, is_blocked=false where email='persona_13@example.invalid';
delete from public.user_roles where user_id='d3b00000-0000-4000-a000-000000000013';
insert into public.user_roles(user_id,role) values('d3b00000-0000-4000-a000-000000000013','company_staff');
update public.profiles set is_blocked=true where email='persona_10@example.invalid';
update public.user_sessions set is_active=true,last_active_at=now() where user_id='d3b00000-0000-4000-a000-000000000010';
set local session_replication_role=origin;
insert into public.login_attempts(email,ip_address,success,failure_reason,created_at) select 'persona_8@example.invalid','203.0.113.9',false,'invalid_credentials',now()-g*interval '1 minute' from generate_series(1,6) g;
insert into public.login_attempts(email,ip_address,success,failure_reason,created_at) select 'persona_9@example.invalid','203.0.113.9',false,'invalid_credentials',now()-interval '1 minute';
insert into public.login_attempts(email,ip_address,success,failure_reason,created_at) values('persona_8@example.invalid','203.0.113.10',false,'invalid_credentials',now()-interval '90 days'),('persona_8@example.invalid','203.0.113.11',false,'invalid_credentials',now()-interval '2 minutes');
set local request.jwt.claims='{"sub":"d2000000-0000-4000-a000-000000001920","role":"authenticated"}'; set local role authenticated;
do $$
declare r record; e jsonb;
begin
  select * into r from admin_search_directory_users(p_search=>'persona\_8@');
  assert r.motivi_controllo[1]='troppi_tentativi' or r.bloccato, 'blocco per tentativi non segnalato';
  assert r.bloccato_fino > now() and r.tentativi_falliti=6, 'blocco per tentativi invisibile';
  assert not exists(select 1 from admin_search_directory_users(p_search=>'persona\_8@',p_stato=>'attivi')), 'bloccato fra gli attivi';
  assert exists(select 1 from admin_search_directory_users(p_search=>'persona\_8@',p_stato=>'bloccati')), 'manca fra i bloccati';
  select * into r from admin_search_directory_users(p_search=>'persona\_9@');
  assert r.bloccato_fino is null and r.tentativi_falliti=1, 'un errore solo non blocca';
  e:=admin_set_user_blocked('d3b00000-0000-4000-a000-000000000008',false,null);
  select * into r from admin_search_directory_users(p_search=>'persona\_8@');
  assert r.bloccato_fino is null and r.tentativi_falliti=0, 'sblocco incompleto';
  assert (select count(*)=1 from admin_search_directory_users(p_search=>'Bianchi 10 Dario')), 'parole in ordine diverso';
  assert (select count(*)=1 from admin_search_directory_users(p_search=>'+39000000010')), 'telefono senza spazi';
  assert (select array_agg(k order by n)=array_agg(k order by k) from (select row_number() over () n, lower(coalesce(nome,email)) k from admin_search_directory_users(p_ordine=>'nome',p_verso=>'asc',p_limit=>200)) x), 'ordine per nome';
  assert (select array_agg(id order by n)=array_agg(id order by ultimo_accesso desc nulls last,creato_il desc,id) from (select row_number() over () n,* from admin_search_directory_users(p_limit=>200)) x), 'ordine predefinito';
  assert (select bool_and(sessioni_attive>0) from admin_search_directory_users(p_stato=>'collegati',p_limit=>200)), 'collegati';
  assert (select bool_and(creato_il>now()-interval '30 days') from admin_search_directory_users(p_stato=>'nuovi',p_limit=>200)), 'nuovi';
  assert (select bool_and(ultimo_accesso<now()-interval '30 days') from admin_search_directory_users(p_stato=>'fermi',p_limit=>200)), 'fermi';
  assert (select count(*)>0 and bool_and(cardinality(motivi_controllo)>0) from admin_search_directory_users(p_stato=>'da_controllare',p_limit=>200)), 'da controllare senza motivo';
  assert (select max(totale) from admin_search_directory_users(p_stato=>'da_controllare',p_limit=>1)) = (select sum((cardinality(motivi_controllo)>0)::int) from (select * from admin_search_directory_users(p_limit=>200) union all select * from admin_search_directory_users(p_limit=>200,p_offset=>200)) t), 'vista e motivi diversi';
  assert (select 'senza_ruolo'=any(motivi_controllo) from admin_search_directory_users(p_search=>'persona\_12@',p_stato=>'da_controllare')), 'senza ruolo';
  assert (select 'senza_azienda'=any(motivi_controllo) from admin_search_directory_users(p_search=>'persona\_13@',p_stato=>'da_controllare')), 'senza azienda';
  assert (select motivi_controllo=array['bloccato_collegato'] from admin_search_directory_users(p_search=>'persona\_10@',p_stato=>'da_controllare')), 'bloccato ma collegato';
  assert not exists(select 1 from admin_search_directory_users(p_stato=>'da_controllare',p_limit=>200) where ('mai_entrato'=any(motivi_controllo) and (ultimo_accesso is not null or creato_il>now()-interval '14 days' or ruoli=array['customer'])) or (bloccato and motivi_controllo<>array['bloccato_collegato'])), 'motivo sbagliato';
  assert (select ultimo_accesso from admin_search_directory_users(p_verso=>'asc',p_limit=>1)) is not null, 'mai entrati in cima';
  assert (select array_agg(id order by n)=array_agg(id order by creato_il,id) from (select row_number() over () n,* from admin_search_directory_users(p_stato=>'mai_entrati',p_verso=>'asc',p_limit=>200)) x), 'attesa più lunga in cima';
  assert (select max(totale)=0 or max(totale) is null from admin_search_directory_users(p_search=>'zz\%zz')), 'jolly';
  assert (select count(*)=2 from admin_user_sessions('d3b00000-0000-4000-a000-000000000010') where not collegata), 'sessioni non collegate';
end $$;
set local request.jwt.claims='{"sub":"d3b00000-0000-4000-a000-000000000005","role":"authenticated"}';
do $$ declare ok int:=0; begin
  begin perform admin_search_directory_users(); exception when insufficient_privilege then ok:=ok+1; end;
  begin perform admin_user_sessions('d3b00000-0000-4000-a000-000000000008'); exception when insufficient_privilege then ok:=ok+1; end;
  begin perform admin_set_user_blocked('d3b00000-0000-4000-a000-000000000008',true); exception when insufficient_privilege then ok:=ok+1; end;
  assert ok=3,'permessi';
end $$;
reset role;
do $$ begin
  assert (select count(*)=2 from user_audit_log where action='account_unlocked' and target_user_id='d3b00000-0000-4000-a000-000000000008'), 'storico azienda per rete';
  assert (select count(*)=1 from login_attempts where email='persona_8@example.invalid' and failure_reason='invalid_credentials'), 'tentativo vecchio toccato';
  assert not (select bloccato from stato_blocco_accesso('persona_8@example.invalid','203.0.113.9')), 'ancora bloccato';
end $$;
set local role anon;
do $$ begin perform admin_user_sessions('d3b00000-0000-4000-a000-000000000008'); raise exception 'anon passa'; exception when insufficient_privilege then null; end $$;
rollback;
select 'PROVE SUPERATE';
