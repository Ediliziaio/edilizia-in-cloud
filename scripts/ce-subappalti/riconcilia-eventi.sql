-- Solo contro il fixture sintetico CE22 + CE33, su DB locale isolato.
\set ON_ERROR_STOP on
begin;
set local statement_timeout='90s';
do $test$
declare
  a uuid := 'd2000000-0000-4000-a000-000000000002';
  m uuid := 'd2330000-0000-4000-a000-000000000033';
  o uuid;
  estraneo uuid;
  n integer;
  pagato numeric;
begin
  if current_database() !~ '^ce22_[0-9a-f]{10}$' then raise exception 'Richiesto clone CE22'; end if;
  select id into strict o from orders where company_id=a and description='Ristrutturazione completa · CE22';
  select id into strict estraneo from auth.users where email='ce22-admin@example.invalid';
  perform set_config('request.jwt.claim.sub',estraneo::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',estraneo,'role','authenticated')::text,true);
  -- Le dodici fatture restano sui sei incarichi. Simula l'import senza chiave SAL.
  update fatture_ricevute f set contratto_subappalto_id=null, sal_subappaltatore_id=null
   where company_id=a and contratto_subappalto_id in (select id from contratti_subappalto where order_id=o);
  get diagnostics n = row_count;
  if n<>12 or private.sal_sub_da_fatturare(o)<>50000 then raise exception 'Abbinamento implicito per importo o ditta'; end if;
  begin
    update order_external_teams set ce_contratto_id=(select id from contratti_subappalto where order_id=m limit 1) where order_id=o;
    raise exception 'Accettato riferimento ad altra commessa';
  exception when check_violation then null; end;
  update order_external_teams t set ce_contratto_id=k.id
   from external_teams e join subappaltatori_sicurezza x on x.campo_subappaltatore_id=e.subappaltatore_id
   join contratti_subappalto k on k.subappaltatore_id=x.id and k.order_id=x.order_id
   where t.order_id=o and x.order_id=o and t.external_team_id=e.id;
  get diagnostics n = row_count;
  if n<>6 or (select count(*) from private.ce_incarichi_sal(o))<>6 or private.sal_sub_da_fatturare(o)<>0 then
    raise exception 'Sei incarichi non coperti';
  end if;
  if (select consuntivo from private.office_order_economics_base where id=o) is distinct from 50000 then
    raise exception 'Consuntivo diverso dal maturato';
  end if;
  select sum((u->>'pagato')::numeric) into pagato from jsonb_array_elements(private.office_quadro_pagamenti_raw(o)->'uscite') u;
  if pagato is distinct from 50000 then raise exception 'Uscite duplicate %',pagato; end if;
  if exists (select from private.commessa_importi_lettori_scoperti) then
    raise exception 'Lettori non conformi alla protezione degli importi';
  end if;
  -- Anche il ramo di sola lettura dei costi deve avere una sola uscita
  -- per prestazione e non restituire rate o SAL del committente.
  if not coalesce((
    select (select jsonb_agg(u order by u) from jsonb_array_elements(q->'uscite') u)
         = (select jsonb_agg(u order by u) from jsonb_array_elements(private.office_quadro_pagamenti_raw(o)->'uscite') u)
       and q->'rate'='[]'::jsonb and q->'sal_cliente'='[]'::jsonb
    from (select private.office_quadro_uscite_raw(o) q) lettura
  ),false) then raise exception 'Il quadro dei soli costi non coincide'; end if;
  update order_external_teams set total_cost=total_cost/2 where order_id=o;
  if private.sal_sub_da_fatturare(o)<>25000 then raise exception 'Quota scoperta'; end if;
  if (select max(importo_totale) from private.ce_sal_cliente(m)) is distinct from 80000 then raise exception 'Cumulativi'; end if;
  update sal_records set ce_base_importo='periodo' where order_id=m and numero_sal=1;
  if exists(select from private.ce_sal_cliente(m) where stato in ('approvato','firmato') and importo_totale is not null)
    then raise exception 'Base mista non sospesa'; end if;
  update sal_records set ce_base_importo='periodo' where order_id=m;
  if (select importo_totale from private.ce_sal_cliente(m) where numero_sal=3) is distinct from 160000 then
    raise exception 'Quote periodo'; end if;
  raise notice 'CE39 sei incarichi, import, pagamenti, quote parziali, contratto estraneo e SAL cliente OK';
end
$test$;
rollback;
