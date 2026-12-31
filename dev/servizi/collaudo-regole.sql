begin;
set local role authenticated;
do $$
declare u uuid; c uuid:='10000000-0000-4000-8000-000000000001';r jsonb;x jsonb;
begin
 perform set_config('request.jwt.claim.sub','c24de8c5-757f-48d4-88bb-d0cfc6cc5a98',true);
 if servizi_pulsante(c,'preventivi')->>'voce' is distinct from 'Serramenti e infissi' then raise exception 'selezione settore';end if;
 if servizi_pulsante(gen_random_uuid(),'preventivi') is not null then raise exception 'accesso estraneo';end if;
 begin perform servizi_regole('lista','{}');raise exception 'elenco accessibile';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub','d3aa998b-b5a7-4223-9d6f-bfee04d9c747',true);
 select value into strict r from jsonb_array_elements(servizi_regole('lista','{}')) where value->>'pagina'='opportunita' and value->>'settore'='*';
 perform servizi_regole('elimina',value) from jsonb_array_elements(servizi_regole('lista','{}')) where value->>'pagina'='opportunita' and value->>'settore'='serramenti';
 x:=(r-'id')||'{"settore":"serramenti","titolo":"Personalizzato"}';
 select value into strict x from jsonb_array_elements(servizi_regole('salva',x)) where value->>'titolo'='Personalizzato';
 if servizi_pulsante(c,'opportunita')->>'titolo' is distinct from 'Personalizzato' then raise exception 'precedenza';end if;
 begin perform servizi_regole('salva',x-'id');raise exception 'duplicato';exception when unique_violation then null;end;
 begin perform servizi_regole('salva',x||'{"voce":"inesistente"}');raise exception 'prestazione';exception when invalid_parameter_value then null;end;
 perform servizi_regole('salva',x||'{"attiva":false}');
 if servizi_pulsante(c,'opportunita')->>'titolo' is distinct from r->>'titolo' then raise exception 'generale';end if;
 begin perform servizi_regole('elimina',x);raise exception 'versione';exception when serialization_failure then null;end;
 perform servizi_regole('elimina',x||'{"versione":2}');
end $$;
rollback;
