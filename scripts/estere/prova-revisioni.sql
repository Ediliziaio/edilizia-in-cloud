begin;
set local role authenticated;
do $$
declare c uuid:='d3000000-0000-4000-a000-000000000001'; h text:=repeat('1',64);
begin
 perform set_config('request.jwt.claim.sub','d3000000-0000-4000-a000-000000000010',true);
 insert into estere_revisioni(company_id,lotto,versione,decisioni) values(c,h,1,'["chiarire"]');
 perform set_config('request.jwt.claim.sub','d3000000-0000-4000-a000-000000000011',true);
 if not exists(select from estere_revisioni where lotto=h and decisioni='["chiarire"]') then raise exception 'lettura mancante';end if;
 begin
  insert into estere_revisioni(company_id,lotto,versione,decisioni) values(c,h,1,'["escluso"]');
  raise exception 'conflitto non rilevato';
 exception when unique_violation then null;end;
 begin
  insert into estere_revisioni(company_id,lotto,versione,decisioni) values(c,h,2,'["approvata"]');
  raise exception 'approvazione condivisa';
 exception when check_violation then null;end;
 perform set_config('request.jwt.claim.sub','d3000000-0000-4000-a000-000000000099',true);
 if exists(select from estere_revisioni where lotto=h) then raise exception 'accesso estraneo';end if;
 begin
  insert into estere_revisioni(company_id,lotto,versione,decisioni) values(c,h,2,'["allegato"]');
  raise exception 'scrittura estranea';
 exception when insufficient_privilege then null;end;
end $$;
rollback;
