begin;
do $$
declare
 u uuid; sa uuid; k text:=gen_random_uuid()::text; rev int; d jsonb; info jsonb;
begin
 select utente into strict u from eic_servizi.accessi_partner where partner_id='p0';
 select user_id into strict sa from public.user_roles where role='super_admin';
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 begin
   perform public.accesso_servizi_partner('p0');
   raise exception 'Accesso inatteso';
 exception when raise_exception then assert sqlerrm='Accesso negato';end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',sa,'role','authenticated')::text,true);
 select revisione into rev from public.eic_servizi_config where unico;
 info:=jsonb_build_object('id',k,'nome','Partner '||k,'email',k||'@local.invalid','servizi',jsonb_build_array('durc','visure'));
 d:=public.servizi_v2(null,jsonb_build_object('op',gen_random_uuid(),'tipo','partner','dati',info),rev);
 assert (select count(*)=2 from eic_servizi.schede where partner_id=k and dati->>'partnerId'=k);
 assert public.accesso_servizi_partner(k)->>'id' is null;
 begin
   perform public.accesso_servizi_partner(k,u);
   raise exception 'Collegamento inatteso';
 exception when raise_exception then assert sqlerrm='Account non corrispondente';end;
 info:=info||jsonb_build_object('servizi',jsonb_build_array('durc'),'email',(select email from auth.users where id=sa));
 d:=public.servizi_v2(null,jsonb_build_object('op',gen_random_uuid(),'tipo','partner','dati',info),rev+1);
 assert (select count(*)=1 from eic_servizi.schede where partner_id=k);
 begin
   perform public.accesso_servizi_partner(k);
   raise exception 'Email occupata accettata';
 exception when raise_exception then assert sqlerrm='Email occupata';end;
 update eic_servizi.accessi_partner set attivo=false where utente=u;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 begin perform public.servizi_partner(null); raise exception 'Accesso sospeso ignorato'; exception when no_data_found then null;end;
 raise notice 'OK autorizzazione, servizi, email occupata e sospensione';
end $$;
rollback;
