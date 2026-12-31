begin;
do $$
declare c uuid:='10000000-0000-4000-8000-000000000001'; u uuid:='c24de8c5-757f-48d4-88bb-d0cfc6cc5a98'; k uuid:=gen_random_uuid(); v uuid:=gen_random_uuid(); f uuid; x jsonb;
begin
 perform set_config('request.jwt.claim.sub',u::text,true);
 assert public.servizi_per_te(gen_random_uuid())='[]'::jsonb;
 begin perform public.servizi_risultati(30);raise exception 'accesso azienda';exception when insufficient_privilege then null;end;
 x:=public.servizi_per_te(c);
 raise notice 'Suggerimenti %',jsonb_array_length(x);
 select (value->>'fonte')::uuid into strict f from jsonb_array_elements(x) where value->>'evento'='auto_contratto';
 perform public.servizi_apertura(c,'auto_contratto',f,v);
 perform public.servizi_apertura(c,'auto_contratto',f,v);
 begin perform public.servizi_apertura(c,'auto_contratto',f,v,k);raise exception 'pratica inesistente';exception when insufficient_privilege then null;end;
 insert into public.eic_servizi_richieste(id,impresa_id,autore,dettagli,gestione) values(k,c,u,'{"servizio":"legale"}','{}');
 perform public.servizi_apertura(c,'auto_contratto',f,v,k);
 perform public.servizi_apertura(c,'auto_contratto',f,v);
 assert public.servizi_per_te(c) @> jsonb_build_array(jsonb_build_object('pratica',k));
 assert (select count(*)=1 from eic_servizi.aperture where id=v and richiesta=k);
 perform set_config('request.jwt.claim.sub','d3aa998b-b5a7-4223-9d6f-bfee04d9c747',true);
 x:=public.servizi_risultati(30);
 assert exists(select from jsonb_array_elements(x) where value->>'origine'='auto_contratto' and (value->>'inviate')::int>0);
end $$;
rollback;
