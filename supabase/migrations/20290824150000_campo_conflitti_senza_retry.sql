-- Fine giornata materiali e note vocali (20290824110000): i due conflitti applicativi
-- («Risposta modificata da un altro dispositivo», «Esito incerto») usavano il codice di
-- errore serializzabile, che il gateway ritenta da solo. Diventano PT409 (HTTP 409, nessun
-- nuovo tentativo), come vuole src/test/logic/conflittiSenzaRetrySql.test.ts.
-- Idempotente: su un database ricostruito da zero le funzioni hanno già PT409 e qui non cambia niente.
set local lock_timeout = '3s';
do $patch$
declare
 f regprocedure;
 definizione text;
 vecchio text := 'errcode=' || quote_literal('4' || '0001');
 nuovo text := 'errcode=' || quote_literal('PT409');
begin
 foreach f in array array[
  'private.campo_fine_giornata_materiali_salva(uuid,uuid,date,text,bigint,uuid,uuid)'::regprocedure,
  'private.campo_voce_concludi(uuid,uuid,uuid,jsonb)'::regprocedure
 ] loop
  definizione := pg_get_functiondef(f);
  if strpos(definizione, vecchio) > 0 then
   execute replace(definizione, vecchio, nuovo);
  end if;
 end loop;
end $patch$;
