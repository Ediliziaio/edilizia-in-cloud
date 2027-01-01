do $$
declare u uuid:=auth.uid(); a uuid:=gen_random_uuid(); doc uuid; r uuid:=gen_random_uuid();
begin
insert into accountant_firms values(u,'active');
insert into companies values(a);
insert into accountant_company_access values(u,a,'active');
insert into accountant_firm_members values(u,u,'admin','active');
perform portale_fascicolo(u,a,false,'crea',null,null,'Estratto',current_date+1,0);
doc:=(portale_fascicolo(u,a,false)->0->>'id')::uuid;
assert doc is not null;
update private.portale_richieste set prossimo=current_date,ripeti=3;
perform private.portale_solleciti();perform private.portale_solleciti();
assert (select count(*)=1 from studio_messaggi);
begin perform portale_fascicolo(u,a,true,'approva',doc,1);raise exception 'errore permessi'; exception when insufficient_privilege then null;end;
begin perform portale_fascicolo(u,a,true,'carica',doc,1,p_pdf=>'YQ==');raise exception 'formato';exception when invalid_parameter_value then null;end;
perform portale_fascicolo(u,a,true,'carica',doc,1,p_pdf=>'JVBERi0=');
assert portale_fascicolo(u,a,false,'scarica',doc,2) = '"JVBERi0="'::jsonb;
begin perform portale_fascicolo(u,a,false,'approva',doc,1);raise exception 'concorrenza';exception when no_data_found then null;end;
perform portale_fascicolo(u,a,false,'approva',doc,2);
assert portale_fascicolo(u,a,false)->0->>'stato'='approvata';
insert into agenzie values(u,'Esempio');
insert into agenzia_deleghe values(a,u,null,now());
insert into agenzia_report values(r,u,a,now(),'commento',current_date-15,current_date,'{"cliente":{"lead":28,"vendite":3}}');
perform portale_consegna(r,'approva',current_date+3,now(),'commento');
assert not exists(select from portale_report_ricevuti(a));
perform portale_consegna(r,'approva',current_date,now(),'commento');
assert (select lead=28 from portale_report_ricevuti(a));
update agenzia_deleghe set revocata_il=now();
assert not exists(select from portale_report_ricevuti(a));
update agenzia_report set commento='modificato';
assert portale_consegna(r) is null;
assert not has_table_privilege('authenticated','private.portale_richieste','SELECT');
end$$;
do $$
declare a uuid:=gen_random_uuid();d date:=date_trunc('month',now() at time zone 'Europe/Rome')::date-1;v jsonb;
begin
insert into private.cg_fatture_vendite_iva_fonti values(a,null,d,'fattura','inviata',500),(a,null,d,'nota_credito','inviata',55),(a,null,d,'fattura','bozza',200);
insert into fatture_ricevute values(a,d,'TD01','letta',350),(a,d,'TD04','letta',40),(a,d,'TD18','letta',9);
v:=portale_mese(a,auth.uid());
assert v->>'ricavi'='445' and v->>'acquisti'='310';
end $$;
