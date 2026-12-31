begin;
do $$
declare p uuid; a jsonb; x jsonb; n int;
begin
 select pratica into strict p from eic_servizi.movimenti where id=md5('22a3cf62entrata')::uuid;
 perform set_config('request.jwt.claim.sub','c24de8c5-757f-48d4-88bb-d0cfc6cc5a98',true);
 begin perform public.servizi_margini(false);raise exception 'azienda autorizzata';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub','d3aa998b-b5a7-4223-9d6f-bfee04d9c747',true);
 n:=jsonb_array_length(public.servizi_margini(false)->'righe');
 a:=jsonb_build_object('id',gen_random_uuid(),'pratica',p,'tipo','Incasso','importo',100,'giorno',(now() at time zone 'Europe/Rome')::date);
 perform public.servizi_margini(false,a);
 x:=public.servizi_margini(false,a);
 assert jsonb_array_length(x->'righe')=n+1;
 assert not exists(select from jsonb_array_elements(public.servizi_margini(true)->'righe') where value->>'id'=a->>'id');
 begin perform public.servizi_margini(false,a||jsonb_build_object('id',gen_random_uuid(),'tipo','Rimborso','importo',99999999));raise exception 'rimborso ammesso';exception when raise_exception then if sqlerrm<>'Storno superiore al saldo' then raise;end if;end;
 perform public.servizi_margini(false,a||jsonb_build_object('id',gen_random_uuid(),'tipo','Rimborso'));
end $$;
rollback;
