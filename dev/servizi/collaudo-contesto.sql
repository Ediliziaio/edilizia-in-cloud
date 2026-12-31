-- Dopo esempi-contesto.sql. Le modifiche di questo test sono temporanee.
begin;
do $$
declare c uuid:='10000000-0000-4000-8000-000000000001';u uuid:='c24de8c5-757f-48d4-88bb-d0cfc6cc5a98';r jsonb;
begin
 perform set_config('request.jwt.claim.sub',u::text,true);
 if public.servizi_contesto(gen_random_uuid(),'auto_credito',null) is not null then raise exception 'altra impresa';end if;
 if public.servizi_contesto(c,'auto_enea',gen_random_uuid()) is not null then raise exception 'cantiere errato';end if;
 if public.servizi_contesto(c,'auto_credito',null)->>'motivo' is distinct from 'Incasso scaduto da 74 giorni' then raise exception 'ritardo';end if;
 update eic_servizi.regole_pulsanti set soglia=75 where pagina='auto_credito';
 if public.servizi_contesto(c,'auto_credito',null) is not null then raise exception 'soglia';end if;
 if public.servizi_contesto(c,'auto_enea',null)->>'luogo' is distinct from 'Villa Olmi, Roma' then raise exception 'fine lavori';end if;
 if public.servizi_contesto(c,'auto_contratto',null)->>'nota' not like '%DEMO-042%' then raise exception 'preventivo';end if;
 if public.servizi_contesto(c,'auto_campagna',null) is not null then raise exception 'opportunità recenti';end if;
 update eic_servizi.regole_pulsanti set attiva=false where pagina='auto_enea';
 if public.servizi_contesto(c,'auto_enea',null) is not null then raise exception 'in pausa';end if;
 update public.suppliers set iban='IT60X0542811101000000123456' where id='c3410000-0000-4000-8000-000000000001';
 r:=public.servizi_contesto(c,'auto_iban',null);
 if r is null or r::text like '%IT60X%' then raise exception 'segnalazione IBAN';end if;
end $$;
rollback;
