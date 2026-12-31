-- Importi inventati per le sole pratiche demo locali.
begin;
select set_config('request.jwt.claim.sub','d3aa998b-b5a7-4223-9d6f-bfee04d9c747',true);
do $$
declare x record;
begin
 for x in select q.id,v.* from (values ('22a3cf62',6000,6000),('43678748',990,420),('401768cd',1990,1100),('e9e1d429',190,60),('88ee4052',990,420)) v(prefisso,incasso,costo)
 join public.eic_servizi_richieste q on left(q.id::text,8)=v.prefisso loop
 perform public.servizi_margini(true,jsonb_build_object('id',md5(x.prefisso||'entrata')::uuid,'pratica',x.id,'tipo','Incasso','giorno',(now() at time zone 'Europe/Rome')::date,'importo',x.incasso)) where not exists(select from eic_servizi.movimenti where id=md5(x.prefisso||'entrata')::uuid);
 perform public.servizi_margini(true,jsonb_build_object('id',md5(x.prefisso||'uscita')::uuid,'pratica',x.id,'tipo','Costo','giorno',(now() at time zone 'Europe/Rome')::date,'importo',x.costo)) where not exists(select from eic_servizi.movimenti where id=md5(x.prefisso||'uscita')::uuid);
 end loop;
end $$;
commit;
