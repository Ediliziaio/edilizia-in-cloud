begin;
do $$
declare
 k uuid:=gen_random_uuid(); u uuid; b uuid; d jsonb; e bigint; fid uuid; x jsonb;
 f jsonb:='{"nome":"prova.pdf","base64":"JVBERi0xLjQKJSVFT0YK"}';
begin
 select utente into strict u from eic_servizi.accessi_partner where partner_id='p0';
 select utente into strict b from eic_servizi.accessi_partner where partner_id='p1';
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 insert into public.eic_servizi_richieste(id,impresa_id,autore,dettagli,gestione)
 values(k,gen_random_uuid(),gen_random_uuid(),'{"titolo":"Test","prezzo":"riservato"}','{"partnerId":"p0","costo":100}');
 assert not (public.servizi_partner(null)->'pratiche' @> jsonb_build_array(jsonb_build_object('id',k)));
 update public.eic_servizi_richieste set gestione=gestione||'{"condivisa":true}' where id=k;
 insert into eic_servizi.eventi(richiesta,autore,tipo,testo,interno,mittente)
 values(k,u,'messaggio','segreto',true,'Admin') returning id into e;
 perform eic_servizi.allega(e,f);
 select id into fid from eic_servizi.documenti where evento=e;
 d:=public.servizi_partner(null);
 assert d->'pratiche' @> jsonb_build_array(jsonb_build_object('id',k));
 assert d::text not like '%segreto%' and d::text not like '%riservato%' and d::text not like '%"costo"%';
 assert public.servizi_partner(jsonb_build_object('id',k,'tipo','scarica','documento',fid)) is null;
 x:=jsonb_build_object('tipo','prendi','id',k,'versione',1,'op',gen_random_uuid());
 perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'role','authenticated')::text,true);
 begin perform public.servizi_partner(x);raise exception 'intrusione';exception when no_data_found then null;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 perform public.servizi_partner(x);
 perform public.servizi_partner(jsonb_build_object('id',k,'tipo','integra','versione',2,'testo','Allega documento','op',gen_random_uuid()));
 perform public.servizi_partner(jsonb_build_object('id',k,'tipo','prendi','versione',3,'op',gen_random_uuid()));
 perform public.servizi_partner(jsonb_build_object('id',k,'tipo','consegna','versione',4,'file',f,'op',gen_random_uuid()));
 assert (select stato='Consegnata' from public.eic_servizi_richieste where id=k);
 update public.eic_servizi_richieste set gestione='{}' where id=k;
 begin perform public.servizi_partner(x);raise exception 'revoca ignorata';exception when no_data_found then null;end;
 raise notice 'OK condivisione, isolamento, integrazione, consegna e revoca';
end $$;
rollback;
