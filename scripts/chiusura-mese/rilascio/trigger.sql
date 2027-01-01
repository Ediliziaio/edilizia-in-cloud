-- Inserimenti sulle tre forme effettive di NEW con una sola funzione trigger.
-- Le copie temporanee riproducono nome e tipi senza richiedere documenti fiscali validi.
savepoint prova_riesame;
create temp table fatture_ricevute as select * from public.fatture_ricevute with no data;
create temp table invoices as select * from public.invoices with no data;
create temp table documenti_fiscali as select * from public.documenti_fiscali with no data;
do $$
declare tab text; az uuid:='af310000-0000-4000-a000-000000000001'; rif text;
begin
 foreach tab in array array['fatture_ricevute','invoices','documenti_fiscali'] loop
  execute format('create trigger prova after insert on pg_temp.%I for each row execute function private.tes_rivedi_v3()',tab);
  update public.tesoreria_esiti set calcolato_at=now() where company_id=az;
  rif:=case when tab='fatture_ricevute' then 'LAB-600' else 'LAB-100' end;
  case tab
   when 'fatture_ricevute' then insert into pg_temp.fatture_ricevute(company_id,netto_a_pagare,totale_documento) values(az,100,120);
   when 'invoices' then insert into pg_temp.invoices(company_id,total,paid_amount) values(az,110,10);
   when 'documenti_fiscali' then insert into pg_temp.documenti_fiscali(company_id,totale_da_pagare,importo_pagato) values(az,110,10);
  end case;
  if not exists(select from public.tesoreria_esiti e join public.bank_transactions t on e.transaction_id=t.id
     where e.company_id=az and t.reference=rif and e.calcolato_at='1970-01-01 00:00:00+00')
    or exists(select from public.tesoreria_esiti e join public.bank_transactions t on e.transaction_id=t.id
     where e.calcolato_at='1970-01-01 00:00:00+00' and (e.company_id<>az or t.reference='LAB-300')) then
    raise exception 'Riesame incoerente su %',tab;
  end if;
 end loop;
end$$;
rollback to prova_riesame;
select 'OK trigger su tre tipi di documento, azienda e riconciliazione preesistente';
