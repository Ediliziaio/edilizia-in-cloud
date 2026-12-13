-- Regressione su PostgreSQL locale con Demo Azienda 2 e registro collisioni applicato.
\set ON_ERROR_STOP on
begin;

do $test$
declare
 azienda constant uuid := 'd2000000-0000-4000-a000-000000000002';
 attore uuid;
 cliente uuid;
 commessa uuid;
 importata uuid:=gen_random_uuid();
 nativa uuid:=gen_random_uuid();
 anno constant integer:=2097;
 giorno constant date:=make_date(anno,2,1);
 segnalazione record;
 prova text;
 righe bigint;
 totale numeric;
 scritture bigint;
 proposte bigint;
 generazione jsonb;
begin
 if inet_server_addr() is not null and not (inet_server_addr() <<= inet '127.0.0.0/8' or inet_server_addr()=inet '::1') then
  raise exception 'Eseguire questa prova sul database locale';
 end if;
 select p.id into strict attore from public.profiles p join public.user_roles u on u.user_id=p.id
 where p.company_id=azienda and u.role='company_admin' and not coalesce(p.is_blocked,false) limit 1;
 commessa:=gen_random_uuid();
 cliente:=gen_random_uuid();
 set local session_replication_role=replica;
 insert into auth.users(id,email) values(cliente,'qa-collisioni-'||cliente||'@example.invalid');
 insert into public.profiles(id,company_id,first_name,last_name,email)
 values(cliente,azienda,'Cliente','QA','qa-collisioni-'||cliente||'@example.invalid');
 insert into public.user_roles(user_id,role) values(cliente,'customer');
 set local session_replication_role=origin;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',attore,'role','authenticated')::text,true);
 insert into public.orders(id,company_id,description,order_type,valorizzazione)
 values(commessa,azienda,'QA collisioni','appaltatore_lavoro','a_misura');
 insert into public.company_feature_overrides(company_id,feature_key,is_enabled) values(azienda,'controllo_gestione_v1',true)
 on conflict(company_id,feature_key) do update set is_enabled=excluded.is_enabled;
 insert into public.invoices(id,company_id,invoice_number,issue_date,external_provider,external_id,status,document_type,total,subtotal,tax_amount,paid_amount,client_company_name,order_id)
 values(importata,azienda,'QA COLLISIONI',giorno,'xml_import','collisione-'||importata,'issued','invoice',122,100,22,0,'Cliente QA',commessa);
 insert into public.documenti_fiscali(id,company_id,tipo,stato,numero,numero_progressivo,anno,data_emissione,totale_documento,totale_da_pagare,imponibile_totale,iva_totale,importo_pagato,ordine_id)
 values(nativa,azienda,'fattura','emessa','QA COLLISIONI',20970201,anno,giorno,122,122,100,22,0,commessa);
 select count(*) into scritture from public.contabilita_scritture where company_id=azienda;

 set local role authenticated;
 select * into strict segnalazione from public.fattura_collisioni_da_verificare(azienda)
 where id_a=nativa and id_b=importata;
 foreach prova in array array[
  format('select count(*) from public.fatture_vendite_iva where company_id=%L and id=%L',azienda,importata),
  format('select sum(imponibile) from public.v_cg_fatture_emesse where company_id=%L and id=%L',azienda,nativa),
  format('select sum(importo_imponibile) from public.v_cg_ricavi_classificati where company_id=%L and anno=%s',azienda,anno),
  format('select public.fattura_registro_vendite_snapshot(%L)',azienda),
  format('select public.cg_ricavi_provenienza(%L,%s,1,12)',azienda,anno),
  format('select public.cg_get_bep(%L,%s)',azienda,anno),
  format('select public.cg_get_ce_mensile(%L,%s)',azienda,anno),
  format('select public.cg_get_indici_avanzati(%L,%s)',azienda,anno),
  format('select public.cg_get_health_check_safe(%s)',anno),
  format('select public.cg_lavori_in_corso(%L,%s)',azienda,anno),
  format('select public.commessa_iva(%L)',commessa),
  format('select public.fattura_documenti_commessa_protetti(%L,%L)',azienda,commessa),
  format('select * from public.commesse_importi_finanziari(%L,array[%L]::uuid[])',azienda,commessa),
  format('select public.contabilita_genera_da_documenti(%L,%s,null)',azienda,anno),
  format('select public.contabilita_rimanenze(%L,%s,false,100,0)',azienda,anno)
 ] loop
  begin
   execute prova;
   raise exception 'La lettura o scrittura ha ignorato la collisione: %',prova;
  exception when raise_exception then
   if sqlerrm not in ('Documenti potenzialmente sovrapposti: riepilogo da verificare',
    'Documenti potenzialmente sovrapposti nella commessa: riepilogo da verificare') then raise;end if;
  end;
 end loop;

 perform public.fattura_collisioni_proponi_stesso(azienda,segnalazione.archivio_a,segnalazione.id_a,segnalazione.archivio_b,
  segnalazione.id_b,segnalazione.versione_a,segnalazione.versione_b,'documenti_fiscali',nativa,'Confronto sintetico dei due documenti');
 if not exists(select from public.fattura_collisioni_da_verificare(azienda) where id_a=nativa and id_b=importata) then
  raise exception 'Una proposta ha rimosso la verifica';
 end if;
 reset role;
 foreach prova in array array[
  format('select * from public.generale_fatture_nette(%L,array[%L]::uuid[])',azienda,commessa),
  format('select * from public.generale_fatture_righe(%L,array[%L]::uuid[])',azienda,commessa),
  format('select * from public.generale_piano_righe_reali(%L,false,true)',commessa),
  format('select * from private.fattura_crediti_per_commessa(%L,%L)',azienda,commessa)
 ] loop
  begin
   execute prova;
   raise exception 'La proiezione ha ignorato la collisione: %',prova;
  exception when raise_exception then
   if sqlerrm<>'Documenti potenzialmente sovrapposti: riepilogo da verificare' then raise;end if;
  end;
 end loop;
 alter table public.invoices enable row level security;
 execute format('create policy qa_collisioni_fattura_riservata on public.invoices as restrictive for select to authenticated using (auth.uid() is distinct from %L::uuid or id<>%L::uuid)',cliente,importata);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',cliente,'role','authenticated')::text,true);
 set local role authenticated;
 if exists(select from public.invoices where id=importata) then raise exception 'La fixture RLS non ha nascosto la fattura';end if;
 if private.fattura_collisioni_riga_leggibile(azienda,'invoices',importata) is not true then
  raise exception 'Un utente esterno ha ricevuto informazioni su una fattura non visibile';
 end if;
 begin
  perform public.fattura_collisioni_da_verificare(azienda);
  raise exception 'Un utente esterno ha letto le collisioni aziendali';
 exception when insufficient_privilege then null;
 end;
 reset role;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',attore,'role','authenticated')::text,true);
 select count(*) into proposte from private.fattura_collisioni_proposte_stesso where id_a=nativa and id_b=importata;
 if proposte<>1 or (select count(*) from public.contabilita_scritture where company_id=azienda)<>scritture
  or exists(select from public.cg_rimanenze_lavori where company_id=azienda and esercizio=anno) then
  raise exception 'La verifica ha modificato scritture o rimanenze';
 end if;

 set local role authenticated;
 perform public.fattura_collisioni_conferma_distinti(azienda,segnalazione.archivio_a,segnalazione.id_a,segnalazione.archivio_b,
  segnalazione.id_b,segnalazione.versione_a,segnalazione.versione_b);
 select count(*),sum(imponibile_totale) into righe,totale from public.fatture_vendite_iva
 where company_id=azienda and id in (importata,nativa);
 if righe<>2 or totale<>200 then raise exception 'Dopo Distinti il registro IVA ha restituito %, %',righe,totale;end if;
 select count(*),sum(importo_imponibile) into righe,totale from public.v_cg_ricavi_classificati
 where company_id=azienda and data=giorno;
 if righe<>2 or totale<>200 then raise exception 'Dopo Distinti i ricavi hanno restituito %, %',righe,totale;end if;
 select count(*) into righe from jsonb_array_elements(public.fattura_registro_vendite_snapshot(azienda)) v
 where (v->'dati'->>'id')::uuid in (importata,nativa);
 if righe<>2 then raise exception 'Dopo Distinti lo snapshot ha restituito % documenti',righe;end if;
 perform public.contabilita_piano_standard(azienda);
 generazione:=public.contabilita_genera_da_documenti(azienda,anno,null);
 if (generazione->>'fatture_emesse')::integer is distinct from 2 or generazione->'errori' is distinct from '[]'::jsonb then
  raise exception 'La generazione dopo Distinti non ha registrato entrambe le fatture: %',generazione;
 end if;
 reset role;
 if (select count(*) from public.contabilita_scritture where company_id=azienda and origine='fattura_emessa' and origine_id in (nativa,importata))<>2 then
  raise exception 'Mancano le due scritture delle fatture distinte';
 end if;

 update public.invoices set invoice_number=' qa collisioni ' where id=importata;
 set local role authenticated;
 begin
  perform public.fattura_collisioni_conferma_distinti(azienda,segnalazione.archivio_a,segnalazione.id_a,segnalazione.archivio_b,
   segnalazione.id_b,segnalazione.versione_a,segnalazione.versione_b);
  raise exception 'Una decisione obsoleta è stata accettata';
 exception when sqlstate 'PT409' then null;
 end;
 if not exists(select from public.fattura_collisioni_da_verificare(azienda) where id_a=nativa and id_b=importata) then
  raise exception 'Una modifica non ha riaperto la verifica';
 end if;
 reset role;
 raise notice 'Viste, report, scritture e revisioni delle collisioni verificate';
end $test$;

rollback;
