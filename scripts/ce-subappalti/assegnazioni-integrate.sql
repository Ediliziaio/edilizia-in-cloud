-- Riproduzione minima, esclusivamente nel clone di collaudo CE22.
-- Identificativi deterministici del generatore demo-integrated.mjs.
\set ON_ERROR_STOP on
begin;
set local statement_timeout='60s';
do $test$
declare
  a uuid := 'd2000000-0000-4000-a000-000000000002';
  o uuid := '15b8cc36-54bc-b928-bde7-d95779e5c7b1';
  utente uuid;
  d uuid; x uuid; r record; k uuid;
  riconosciuto numeric;
begin
  if current_database() !~ '^ce22_[0-9a-f]{10}$'
    or not exists(select from companies where id=a and email='ce22@example.invalid')
  then raise exception 'Richiesto clone isolato CE22'; end if;
  select id into strict utente from auth.users where email='ce22-admin@example.invalid';
  perform set_config('request.jwt.claim.sub',utente::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',utente,'role','authenticated')::text,true);
  insert into orders(id,company_id,description,total_amount,vat_rate) values(o,a,'Prova integrazione',85000,10);
  for r in select * from (values
    ('e5a56bd5-c4fd-b7b8-fc9a-c2df648f2b08'::uuid,'6060baaf-0272-43be-a690-7599a8ad1493'::uuid,'c50a9cfc-f601-41b7-a25f-b94e5bfeb4ee'::uuid,14000),
    ('350aefc4-a376-fcba-9484-b54a92755699'::uuid,'85b27cd0-23d6-4b7b-a701-3ef3df9f0e58'::uuid,'a80f29b5-0c65-4fbe-a7ca-ba5bc4f372ae'::uuid,6500)
  ) t(team,contratto,sal,totale) loop
    insert into subappaltatori(company_id,ragione_sociale) values(a,'Test '||r.totale) returning id into d;
    insert into subappaltatori_sicurezza(company_id,order_id,ragione_sociale,campo_subappaltatore_id)
      values(a,o,'Test '||r.totale,d) returning id into x;
    insert into external_teams(id,company_id,name,subappaltatore_id,vat_rate)
      values(r.team,a,'Test '||r.totale,d,0);
    insert into order_external_teams(order_id,external_team_id,total_cost,vat_rate,is_paid)
      select o,r.team,v,0,true from unnest(case when r.totale=14000 then array[4800,9200] else array[6500] end) v;
    insert into contratti_subappalto(id,company_id,order_id,subappaltatore_id,numero_contratto,descrizione_lavori,importo_contrattuale,stato,note)
      values(r.contratto,a,o,x,'Test '||r.totale,'Lavorazione',r.totale,'attivo',
        '[DEMO INTEGRATA 2026-10 v1] Quota economica già nelle assegnazioni; non duplicare il costo.');
    insert into sal_subappaltatori(id,company_id,order_id,contratto_id,subappaltatore_id,numero_sal,data_emissione,importo_lordo,ritenuta_pct,stato,data_pagamento,note)
      values(r.sal,a,o,r.contratto,x,1,current_date,r.totale,0,'pagato',current_date,
        '[DEMO INTEGRATA 2026-10 v1] SAL di liquidazione, non secondo costo.');
  end loop;
  insert into contratti_subappalto(company_id,order_id,subappaltatore_id,numero_contratto,descrizione_lavori,importo_contrattuale,stato)
    values(a,o,x,'Controllo','Prestazione distinta',0.01,'attivo') returning id into k;
  insert into sal_subappaltatori(company_id,order_id,contratto_id,subappaltatore_id,numero_sal,data_emissione,importo_lordo,ritenuta_pct,stato)
    values(a,o,k,x,1,current_date,0.01,0,'verificato');
  if (select count(*) from private.ce_incarichi_sal(o))<>3 or private.sal_sub_da_fatturare(o) is distinct from 0.01
    or (select consuntivo from private.office_order_economics_base where id=o) is distinct from 20500.01
    then raise exception 'Incidenza dei SAL sui costi errata'; end if;
  select sum((u->>'pagato')::numeric) into riconosciuto from jsonb_array_elements(private.office_quadro_pagamenti_raw(o)->'uscite') u;
  if riconosciuto is distinct from 20500 then raise exception 'Pagato %',riconosciuto; end if;
  update sal_subappaltatori set note=null where order_id=o and importo_lordo=6500;
  if private.sal_sub_da_fatturare(o) is distinct from 6500.01 then raise exception 'SAL senza provenienza assorbito'; end if;
  update order_external_teams set total_cost=4799.99 where order_id=o and total_cost=4800;
  if private.sal_sub_da_fatturare(o) is distinct from 20500.01 then raise exception 'Gruppo non quadrato assorbito'; end if;
  raise notice 'CE52 OK. Tre incarichi, due SAL, costo autonomo, pagato, origine assente e scarto di un centesimo';
end
$test$;
rollback;
