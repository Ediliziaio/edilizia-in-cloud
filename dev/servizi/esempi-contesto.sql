-- Solo Cantieri Verdi del laboratorio. Nessun recapito o documento reale.
begin;
do $$
declare c uuid:='10000000-0000-4000-8000-000000000001';u uuid:='c24de8c5-757f-48d4-88bb-d0cfc6cc5a98';
begin
 if not exists(select from companies where id=c and name='Cantieri Verdi') then raise exception 'Demo assente';end if;
 insert into platform_feature_flags(key,name) values('fatturazione','Fatturazione'),('tesoreria','Tesoreria') on conflict do nothing;
 insert into company_feature_overrides(company_id,feature_key,is_enabled,access_level,override_reason) select c,k,true,'enabled','Collaudo locale servizi' from unnest(array['fatturazione','tesoreria']) k on conflict do nothing;
 insert into suppliers(id,company_id,name,vat_number,city,tipo,is_active) values('c3410000-0000-4000-8000-000000000001',c,'Vetreria Aurora Demo','00000000000','Roma','materiali',true) on conflict do nothing;
 insert into scadenze(id,company_id,tipo,description,amount,paid_amount,due_date,status) values('c3410000-0000-4000-8000-000000000002',c,'incasso_cliente','Saldo infissi · Villa Olmi · Demo',8450,0,current_date-74,'da_pagare') on conflict do nothing;
 perform set_config('request.jwt.claim.sub',u::text,true);
 insert into orders(id,company_id,description,work_address,work_end_date,fulfillment_status,total_amount) values('c3410000-0000-4000-8000-000000000003',c,'Villa Olmi · Sostituzione infissi','Villa Olmi, Roma',current_date-3,'completed',14500) on conflict do nothing;
 insert into quotes(id,company_id,quote_number,status,created_by,client_name,total) values('c3410000-0000-4000-8000-000000000004',c,'DEMO-042','accettata',u,'Casa Lecci Demo',12800) on conflict do nothing;
end $$;
commit;
