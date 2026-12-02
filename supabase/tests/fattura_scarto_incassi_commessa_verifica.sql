-- Regressione su PostgreSQL locale con Demo Azienda 2 e migrazioni sulle quote applicate.
\set ON_ERROR_STOP on
begin;

do $test$
declare
  c constant uuid := 'd2000000-0000-4000-a000-000000000002';
  u uuid;
  o uuid := gen_random_uuid();
  valida uuid := gen_random_uuid();
  ns uuid := gen_random_uuid();
  non_ns uuid := gen_random_uuid();
  quadro jsonb;
  quota jsonb;
  credito numeric;
  pagato numeric;
  residui numeric;
  incassi numeric;
begin
  if inet_server_addr() is not null and not (inet_server_addr() <<= inet '127.0.0.0/8' or inet_server_addr() = inet '::1') then
    raise exception 'Eseguire questa prova sul database locale';
  end if;
  select p.id into strict u from public.profiles p join public.user_roles r on r.user_id=p.id
  where p.company_id=c and r.role::text='company_admin' and not coalesce(p.is_blocked,false) limit 1;
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  insert into public.orders(id,company_id,description,order_type,valorizzazione,total_amount,vat_rate)
  values(o,c,'QA incasso su fattura rifiutata','appaltatore_lavoro','a_misura',1000,0);
  insert into public.documenti_fiscali(id,company_id,ordine_id,tipo,stato,numero,numero_progressivo,totale_documento,totale_da_pagare,importo_pagato,data_emissione,data_scadenza)
  values(valida,c,o,'fattura','emessa','QA ACCETTATA',2410900,120,120,0,current_date-30,current_date-10),
        (ns,c,o,'fattura','emessa','QA RIFIUTATA NS',2410901,100,100,0,current_date-30,current_date-10),
        (non_ns,c,o,'fattura','emessa','QA RIFIUTATA NON NS',2410902,70,70,0,current_date-30,current_date-10);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
  set local role authenticated;
  perform public.registra_incasso_singolo_idempotente(c,valida,gen_random_uuid(),10,'bonifico',current_date,null,null);
  perform public.registra_incasso_singolo_idempotente(c,ns,gen_random_uuid(),30,'bonifico',current_date,null,null);
  perform public.registra_incasso_singolo_idempotente(c,non_ns,gen_random_uuid(),5,'bonifico',current_date,null,null);
  reset role;
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  update public.documenti_fiscali set stato='rifiutata',sdi_stato=case when id=ns then ' NS ' else 'RC' end where id in (ns,non_ns);

  perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
  set local role authenticated;
  select x.crediti_misura into strict quadro from public.commesse_importi_finanziari(c,array[o]) x;
  select jsonb_agg(to_jsonb(x) order by x.fattura_id) into quota
  from public.fattura_quote_incassi_commessa(c,o) x where x.fattura_id in (ns,non_ns);
  reset role;
  select cdc.credito_lordo,cdc.pagato_lordo into credito,pagato from public.commessa_documenti_credito(c) cdc where cdc.documento_id=ns;
  select sum(r.residuo) into residui from public.rate_da_incassare(c) r where r.order_id=o;
  select sum(r.importo) into incassi from public.rate_incassi(c) r where r.order_id=o;
  raise notice 'Quadro %, quote %, credito %, pagato %, residui rate %, incassi rate %',quadro,quota,credito,pagato,residui,incassi;
  if (quadro->>'fatturato')::numeric is distinct from 120::numeric
    or (quadro->>'incassato')::numeric is distinct from 40::numeric
    or (quadro->>'residuo')::numeric is distinct from 110::numeric
    or (quadro->>'scaduto')::numeric is distinct from 110::numeric
    or not exists(select 1 from jsonb_array_elements(quadro->'documenti') v where v->>'id'=ns::text
      and (v->>'totale')::numeric=0 and (v->>'incassato')::numeric=30 and (v->>'residuo')::numeric=0)
    or exists(select 1 from jsonb_array_elements(quadro->'documenti') v where v->>'id'=non_ns::text)
    or quota is distinct from jsonb_build_array(jsonb_build_object('fattura_id',ns,'credito_quota',30,'incassato_quota',30))
    or credito is distinct from 30::numeric or pagato is distinct from 30::numeric
    or residui is distinct from 110::numeric or incassi is distinct from 40::numeric then
    raise exception 'La fattura rifiutata con NS deve conservare solo l’incasso';
  end if;
end $test$;
rollback;
