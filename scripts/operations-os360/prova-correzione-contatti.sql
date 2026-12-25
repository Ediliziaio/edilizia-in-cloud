-- Prova annullata di admin_correggi_contatti (dati di seed-directory-utenti.mjs).
\set ON_ERROR_STOP 1
begin;
update public.profiles set phone='+39 000 1' where id='d3b00000-0000-4000-a000-000000000011';
insert into public.employees(company_id,first_name,last_name,user_id,phone) select company_id,'Elena','Conti',id,'+39 000 1' from public.profiles where id='d3b00000-0000-4000-a000-000000000011';
set local request.jwt.claims='{"sub":"d2000000-0000-4000-a000-000000001920","role":"authenticated"}'; set local role authenticated;
do $$
declare u uuid:='d3b00000-0000-4000-a000-000000000011'; v int; e jsonb; ko int:=0;
begin
  select version into v from profiles where id=u;
  -- numero vecchio troppo corto: si corregge comunque il nome
  e:=admin_correggi_contatti(u,'  Elena  Maria ','Conti','+39 000 1',v);
  assert (e->>'modificato')::boolean and (select first_name='Elena Maria' and phone='+39 000 1' from profiles where id=u), 'nome';
  begin perform admin_correggi_contatti(u,'X','Y',null,v); exception when sqlstate 'PT409' then ko:=ko+1; end;
  v:=(e->>'versione')::int;
  assert v=(select version from profiles where id=u), 'versione resa';
  e:=admin_correggi_contatti(u,'Elena Maria','Conti','+39 000 1',v);
  assert not (e->>'modificato')::boolean, 'nessuna modifica';
  begin perform admin_correggi_contatti(u,' ','',null,v); exception when invalid_parameter_value then ko:=ko+1; end;
  begin perform admin_correggi_contatti(u,'Elena','Conti','telefono 12',v); exception when invalid_parameter_value then ko:=ko+1; end;
  begin perform admin_correggi_contatti(u,'Elena','Conti','12',v); exception when invalid_parameter_value then ko:=ko+1; end;
  begin perform admin_correggi_contatti('00000000-0000-4000-a000-000000000999','A','B',null,1); exception when no_data_found then ko:=ko+1; end;
  assert ko=5, 'rifiuti '||ko;
  perform admin_correggi_contatti(u,'Elena Maria','Conti','+39 333 1234567',v);
end $$;
reset role;
do $$ begin
  assert (select phone='+39 333 1234567' from employees where user_id='d3b00000-0000-4000-a000-000000000011'), 'telefono dipendente non allineato';
  assert (select count(*)=2 from admin_audit_log where action='update_user_contacts' and target_id='d3b00000-0000-4000-a000-000000000011' and created_at=now()), 'registro';
end $$;
set local request.jwt.claims='{"sub":"d3b00000-0000-4000-a000-000000000005","role":"authenticated"}'; set local role authenticated;
do $$ begin perform admin_correggi_contatti('d3b00000-0000-4000-a000-000000000011','A','B',null,1); raise exception 'passa'; exception when insufficient_privilege then null; end $$;
reset role; set local role anon;
do $$ begin perform admin_correggi_contatti('d3b00000-0000-4000-a000-000000000011','A','B',null,1); raise exception 'anon passa'; exception when insufficient_privilege then null; end $$;
rollback;
select 'PROVE SUPERATE';
