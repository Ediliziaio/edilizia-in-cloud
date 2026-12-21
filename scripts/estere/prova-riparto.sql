begin;
do $$
declare
 c uuid:='d3000000-0000-4000-a000-000000000001';
 a uuid[]; costo uuid; ricevuta uuid; r jsonb; prima jsonb; cnt int;
begin
 if not exists(select from companies where id=c and name='Demo Azienda 2 · Locale') then raise exception 'Demo assente'; end if;
 select array(select id from orders where company_id=c order by id limit 2) into a;
 if cardinality(a)<>2 then raise exception 'Mancano due commesse demo'; end if;
 update companies set billing_mode='native',billing_mode_set_at=now() where id=c;
 insert into company_costs(company_id,name,due_date,amount,is_paid,paid_date,allocations)
 values(c,'TEST RIPARTO ESTERE','2025-03-16',1000,true,'2025-03-16',jsonb_build_array(
 jsonb_build_object('order_id',a[1],'pct',60,'importo',600),jsonb_build_object('order_id',a[2],'pct',40,'importo',400))) returning id into costo;
 insert into fatture_ricevute(company_id,company_cost_id,cedente_ragione_sociale,cedente_piva,cedente_paese,numero_fattura,data_fattura,imponibile_totale,iva_totale,totale_documento,pagata_il)
 values(c,costo,'Demo test','1234567890','PL','TEST-RIPARTO','2025-03-12',1000,0,1000,'2025-03-16') returning id into ricevuta;
 select to_jsonb(x) into prima from company_costs x where x.id=costo;
 select count(*) into cnt from company_costs where company_id=c;
 perform set_config('request.jwt.claim.sub','d3000000-0000-4000-a000-000000000010',true);
 set local role authenticated;
 select estere_prepara(c,f.id,f.updated_at,'{"operazione":"spediti","aliquota":"22","ordinaria":true,"ricezione":"2025-03-12","data":"2025-03-12"}') into strict r from fatture_ricevute f where f.id=ricevuta;
 reset role;
 if not exists(select from documenti_fiscali where id=(r->>'id')::uuid and totale_da_pagare=0 and iva_totale=220 and totale_documento=1220)
 or exists(select from scadenze where invoice_id=(r->>'id')::uuid)
 or cnt<>(select count(*) from company_costs where company_id=c)
 or (select to_jsonb(x) from company_costs x where x.id=costo) is distinct from prima
 or not exists(select from fatture_ricevute where id=ricevuta and company_cost_id=costo and pagata_il='2025-03-16')
 then raise exception 'Controllo riparto fallito'; end if;
 raise notice 'Costo pagato 1000, quote 600/400 invariate, IVA 220, da pagare 0';
end $$;
rollback;
