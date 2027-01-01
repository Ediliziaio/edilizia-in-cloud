update public.companies set contabilita_generale_attiva=true;
update public.bank_accounts set created_at='2025-01-01',currency='EUR',current_balance=12000,balance_updated_at='2025-04-02',is_manual=false;
set local session_replication_role=origin;
set local request.headers='{"x-azienda-scheda":"af310000-0000-4000-a000-000000000001"}';
set local request.jwt.claim.role='authenticated';
set local request.jwt.claim.sub='af310000-0000-4000-a000-000000000011';
set local request.jwt.claims='{"sub":"af310000-0000-4000-a000-000000000011","role":"authenticated"}';
set local role authenticated;
do $$begin
 if has_function_privilege('anon','public.eic_controllo_mese(uuid,date,jsonb,integer,text)','execute') or has_table_privilege('authenticated','private.prove_mese','select') then raise exception 'Permessi';end if;
 begin
 perform public.eic_controllo_mese('af310000-0000-4000-a000-000000000001','2025-03-01');
 raise exception 'Lettura staff';
 exception when insufficient_privilege then null;end;
end $$;
set local request.jwt.claim.sub='af310000-0000-4000-a000-000000000010';
set local request.jwt.claims='{"sub":"af310000-0000-4000-a000-000000000010","role":"authenticated"}';
do $$declare c uuid:='af310000-0000-4000-a000-000000000001'; q jsonb; f jsonb; d date:='2025-03-01';
begin
 begin
 perform public.eic_controllo_mese('af310000-0000-4000-a000-000000000002',d);
 raise exception 'Altra azienda';
 exception when insufficient_privilege then null;end;
 q:=public.eic_controllo_mese(c,d);
 if q#>>'{banca,banca}' is not null then raise exception 'Saldo corrente nel passato';end if;
 f:='{"fonte":"Laboratorio","versione":"1","regole":[],"paghe":[],"eventi":[],"tributi":[],"ricevute":[],"cantieri":[],"ore":[],"debiti":[],"denunce":[],"cassa":0}'::jsonb||jsonb_build_object('azienda',c,'periodo','2025-03','conti',jsonb_build_array(jsonb_build_object('id',q#>>'{banca,conti,0,id}','estratto',1000000,'valuta','EUR','fonte','Estratto prova')));
 q:=public.eic_controllo_mese(c,d,f,0,'Prova versione');
 if (q#>>'{banca,banca}')::numeric is distinct from 10000 then raise exception 'Saldo errato';end if;
 q:=public.eic_controllo_mese(c,d,f,1,'Ripetizione');
 if q->>'versione' is distinct from '1' then raise exception 'Versione duplicata';end if;
 begin
 perform public.eic_controllo_mese(c,d,f,0,'Richiesta superata');
 raise exception 'Versione superata accettata';
 exception when raise_exception then if sqlerrm not like 'Periodo protetto%' then raise;end if;end;
end $$;
reset role;
select 'OK controllo titolare, azienda, saldo, ripetizione e conflitto';
-- Origine strutturata e storno reale nello schema completo.
do $$declare c uuid:='af310000-0000-4000-a000-000000000001'; k uuid:=gen_random_uuid(); m uuid:=gen_random_uuid();
begin
 insert into public.f24_entries(id,company_id,anno,mese,tributo_code,tributo_descrizione,importo,stato,data_scadenza,note)
 values(k,c,2025,3,'1001','Laboratorio',100,'da_pagare','2025-04-16','Modello di laboratorio');
 insert into public.prima_nota_entries(id,company_id,entry_date,direction,description,amount,f24_id)
 values(m,c,'2025-04-14','uscita','Laboratorio F24',100,k);
 if not exists(select from public.f24_entries where id=k and stato='pagato' and origine_prima_nota=m) then raise exception 'Collegamento F24';end if;
 begin
 update public.f24_entries set note='Nota modificata' where id=k;
 raise exception 'Modifica consentita';
 exception when raise_exception then if sqlerrm not like 'Versamento registrato immutabile%' then raise;end if;end;
 update public.prima_nota_entries set entry_date='2025-04-13' where id=m;
 if not exists(select from public.f24_entries where id=k and data_pagamento='2025-04-13') then raise exception 'Data F24';end if;
 insert into public.prima_nota_entries(company_id,entry_date,direction,description,amount,reversal_of)
 values(c,'2025-04-15','entrata','Storno laboratorio',100,m);
 if not exists(select from public.f24_entries where id=k and stato='da_pagare' and origine_prima_nota is null) then raise exception 'Storno F24';end if;
 if (select count(*) from private.f24_eventi where modello=k)<>3 then raise exception 'Storico F24';end if;
end $$;
select 'OK storno F24 con nota protetta e data corretta';
set local session_replication_role=replica;
insert into public.contabilita_esercizi(company_id,anno,chiuso_il,chiuso_da)
 values('af310000-0000-4000-a000-000000000001',2025,now(),'af310000-0000-4000-a000-000000000010')
 on conflict(company_id,anno) do update set chiuso_il=now(),chiuso_da=excluded.chiuso_da;
set local session_replication_role=origin;
set local role authenticated;
do $$declare c uuid:='af310000-0000-4000-a000-000000000001'; q jsonb;
begin
 q:=public.eic_controllo_mese(c,'2025-03-01');
 if (q->>'chiuso')::boolean is distinct from true then raise exception 'Esercizio non protetto';end if;
 begin
 perform public.eic_controllo_mese(c,'2025-03-01',q->'dati',1,'Prova periodo protetto');
 raise exception 'Scrittura oltre la chiusura';
 exception when raise_exception then if sqlerrm not like 'Periodo protetto%' then raise;end if;end;
end $$;
reset role;
select 'OK periodo chiuso';
