-- Regressioni su PostgreSQL locale con Demo Azienda 2 e le migrazioni sulle quote applicate.
-- I documenti e i movimenti restano nella transazione di prova.
\set ON_ERROR_STOP on
begin;

do $test$
declare
  azienda constant uuid := 'd2000000-0000-4000-a000-000000000002';
  utente uuid;
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  fattura uuid := gen_random_uuid();
  nota_scartata uuid := gen_random_uuid();
  nota_valida uuid := gen_random_uuid();
  fattura_singola uuid := gen_random_uuid();
  movimento uuid;
  movimento_rimasto uuid;
  quote jsonb;
  scadenza numeric;
begin
  if inet_server_addr() is not null and not (inet_server_addr() <<= inet '127.0.0.0/8' or inet_server_addr() = inet '::1') then
    raise exception 'Eseguire questa prova sul database locale';
  end if;
  select p.id into strict utente
  from public.profiles p join public.user_roles r on r.user_id=p.id
  where p.company_id=azienda and r.role::text='company_admin' and not coalesce(p.is_blocked,false)
  limit 1;

  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  insert into public.orders(id,company_id,description,order_type,valorizzazione,total_amount,vat_rate)
  values(a,azienda,'QA scarti nota di credito A','appaltatore_lavoro','a_misura',100,0),
        (b,azienda,'QA scarti nota di credito B','appaltatore_lavoro','a_misura',100,0);
  insert into public.documenti_fiscali(id,company_id,ordine_id,tipo,stato,numero,numero_progressivo,totale_documento,totale_da_pagare,importo_pagato,data_emissione,data_scadenza)
  values(fattura,azienda,a,'fattura','emessa','QA NC A',2410150,100,100,0,current_date-30,current_date-10),
        (fattura_singola,azienda,a,'fattura','emessa','QA NC SINGOLA',2410151,100,100,0,current_date-30,current_date-10);
  insert into private.fattura_commessa_ripartizioni(company_id,fattura_id,confermata_da)
  values(azienda,fattura,utente);
  insert into private.fattura_commessa_quote(company_id,fattura_id,ordine_id,importo)
  values(azienda,fattura,a,60),(azienda,fattura,b,40);
  insert into public.documenti_fiscali(id,company_id,ordine_id,tipo,stato,numero,numero_progressivo,totale_documento,totale_da_pagare,importo_pagato,data_emissione,documento_correlato_id,sdi_stato)
  values(nota_scartata,azienda,a,'nota_credito','emessa','QA NC SCARTATA',2410152,20,20,0,current_date-25,fattura,' ns '),
        (nota_valida,azienda,b,'nota_credito','emessa','QA NC EMESSA',2410153,10,10,0,current_date-25,fattura,'RC');
  select jsonb_object_agg(q.ordine_id,q.credito_quota) into quote
  from private.fattura_quote_finanziarie(azienda,fattura) q where q.ordine_id is not null;
  select sum(amount) into scadenza from public.scadenze
  where company_id=azienda and notes like '%[DOC:'||fattura||']%' and status<>'annullata';
  if public.documento_stornato_totale(fattura) is distinct from 10::numeric
    or quote is distinct from jsonb_build_object(a::text,60,b::text,30)
    or scadenza is distinct from 90::numeric then
    raise exception 'Scarto SdI incluso nello storno: quote %, scadenza %',quote,scadenza;
  end if;

  update public.documenti_fiscali set sdi_stato='NS' where id=nota_valida;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',utente,'role','authenticated')::text,true);
  set local role authenticated;
  movimento:=public.registra_incasso_quote_commesse(azienda,fattura,gen_random_uuid(),25,'bonifico',current_date,null,null,
    jsonb_build_array(jsonb_build_object('ordine_id',a,'centesimi',2500)));
  reset role;
  if (select importo_pagato from public.documenti_fiscali where id=fattura) is distinct from 25::numeric
    or not exists(select 1 from private.fattura_ledger_eventi where fattura_id=fattura and sorgente='movimento:'||movimento::text) then
    raise exception 'Incasso dopo scarto SdI non registrato';
  end if;

  set local role authenticated;
  movimento:=public.registra_incasso_singolo_idempotente(azienda,fattura_singola,gen_random_uuid(),30,'bonifico',current_date-1,null,null);
  movimento_rimasto:=public.registra_incasso_singolo_idempotente(azienda,fattura_singola,gen_random_uuid(),50,'bonifico',current_date,null,null);
  reset role;
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  insert into public.documenti_fiscali(company_id,tipo,stato,numero,numero_progressivo,totale_documento,totale_da_pagare,importo_pagato,data_emissione,documento_correlato_id,sdi_stato)
  values(azienda,'nota_credito','emessa','QA NC DOPO INCASSO',2410154,50,50,0,current_date-5,fattura_singola,'RC');
  perform set_config('request.jwt.claims',jsonb_build_object('sub',utente,'role','authenticated')::text,true);
  set local role authenticated;
  perform public.storna_incasso_atomico(azienda,movimento);
  reset role;
  if not exists(select 1 from public.documenti_fiscali where id=fattura_singola and importo_pagato=50 and stato='pagata')
    or not exists(select 1 from public.scadenze where company_id=azienda and notes like '%[DOC:'||fattura_singola||']%'
      and amount=50 and paid_amount=50 and status='pagata') then
    raise exception 'Il pagamento rimasto copre tutto il credito netto';
  end if;

  set local role authenticated;
  perform public.storna_incasso_atomico(azienda,movimento_rimasto);
  reset role;
  if (select importo_pagato from public.documenti_fiscali where id=fattura_singola) is distinct from 0::numeric
    or (select sum(amount) from public.scadenze where company_id=azienda and notes like '%[DOC:'||fattura_singola||']%' and status<>'annullata') is distinct from 50::numeric
    or exists(select 1 from public.scadenze where company_id=azienda and notes like '%[DOC:'||fattura_singola||']%' and paid_amount<>0) then
    raise exception 'Lo storno dell’ultimo incasso non ha riaperto il credito netto';
  end if;
end $test$;

rollback;
