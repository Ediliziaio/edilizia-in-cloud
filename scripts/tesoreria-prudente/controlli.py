def verifica(run,fn,race,rows,old,C,T,I,J,B,U,here):
    for role in ['anon','authenticated','service_role']:
        run(f"do $$ begin if not exists(select from pg_roles where rolname='{role}') then create role {role}; end if; end $$;")
    run((here/'scenario.sql').read_text()+fn('20290404310000','private.tes_norm','$$;')+fn('20290404310000','private.tes_iban','$$;')+fn('20290419130000','private.tes_nome_norm'))
    run(fn('20290419140000','private.tes_classifica')+
        fn('20290316140000','public.bank_conferma_ripartizione','$$;')+
        fn('20290419100000','private.bank_record_imported')+
        fn('20290404324000','public.tesoreria_conferma_alternativa','$$;'))
    run(fn('20290701400100','public.bank_proposte_movimento')+fn('20290317090000','public.bank_conferma_lotto','$$;'))
    # Stesso innesto del ramo fornitori della migrazione 20290504093000.
    split=fn('20290419140000','public.riconcilia_movimento_su_documenti')
    start=split.index("    ELSIF r.tipo = 'rata_fornitore' THEN")
    end=split.index("    ELSE\n      SELECT * INTO s FROM public.scadenze",start)
    run(fn('20290628140000','private.fornitore_registra_quota_banca')+
        split[:start]+"""    ELSIF r.tipo IN ('rata_fornitore','ricevuta') THEN
        PERFORM private.fornitore_registra_quota_banca(v_company,t.id,r.tipo,r.id,r.importo,v_data,v_nota);
    """+split[end:])
    for _ in range(2):
        run((here/'verifica.sql').read_text())
    def refused(sql,reason):
        code,_,err=run(sql,False)
        assert code and reason in err,err
    def check(sql,want):
        got=run(sql)[1]
        assert got==want,(got,want)
    def manual(ref='12345',amount=732,rest=732,source='distinta'):
        return f"select public.tes_conferma_verificata('{C}','{T}',{rows(I,amount)},null,'{source}','{ref}','Riga 3 documento 12/A',{rest});"
    def decision(want):
        check(f"select private.tes_decidi_v3('{C}','{T}','{I}',732)",want)
    def reset():
        run('truncate invoice_payments,bank_reconciliations; update invoices set paid_amount=0,status=\'issued\',payment_date=null;')
    refused(old(),'Apri il movimento')
    refused(manual('12346'),'numero distinta')
    run('''update bank_transactions set metadata='{"remittance_information":["distinta 12346"]}' ''')
    refused(manual(),'numero distinta')
    run("update bank_transactions set metadata=null")
    refused(manual().replace('12/A','112/A'),'numero completo')
    refused(manual().replace('12/A','12/B'),'numero completo')
    refused(manual(source='contabile'),'dettaglio della distinta')
    refused(manual(rest=10),'Residuo cambiato')
    refused(manual().replace(C,B),'Accesso negato')
    refused(manual().replace(I,J),'incompatibile')
    check('select count(*) from invoice_payments','0')
    run('begin;'+manual()+'rollback;')
    check('select count(*) from private.tes_verifiche','0')
    race(manual())
    check('select count(*) from private.tes_verifiche where collegamento is not null','1')
    check('select sum(amount) from private.bank_imported_allocations','732')
    check(f"select paid_amount from invoices where id='{I}'",'732')
    reset()
    run(manual(amount=400))
    refused(manual(amount=332,rest=332),'già su questo movimento')
    second='00000000-0000-4000-8000-000000000099'
    run(f"""insert into bank_transactions(id,company_id,amount,booking_date,status,transaction_type,currency,description,account_id) values('{second}','{C}',332,current_date,'booked','credit','EUR','Bonifico SEPA','{U}')""")
    run(manual(amount=332,rest=332).replace(T,second))
    check(f"select paid_amount from invoices where id='{I}'",'732')
    reset()
    run("update bank_transactions set description='Bonifico SEPA'")
    decision('da_identificare')
    refused(old(),'Apri il movimento')
    run("update bank_transactions set debtor_name='Alfabetica'")
    decision('conflitto')
    run("update bank_transactions set debtor_name='Alfa'")
    decision('da_verificare')
    run(f"""insert into tesoreria_iban_verificati values('{C}','12345678901','IT00X0000000000000000000000',now(),null);
    update bank_transactions set debtor_name=null,debtor_iban='IT00X0000000000000000000000',reference='END-2026-001';
    select public.tes_registra_riscontro('{C}','{I}','END-2026-001','Mandato 42',current_date,'Alfa Costruzioni');""")
    decision('da_verificare')
    run(f"delete from bank_transactions where id='{second}'")
    decision('verificato')
    certo=f'''select private.tes_esito_v3('{C}','{T}','{{"esito":"automatico","natura":"documento","conflitti":[],"candidati":[{{"forza":"forte","righe":[{{"id":"{I}","quota":732,"tipo":"invoice"}}]}}]}}')'''
    check(certo+"->>'verificato'",'true')
    run("update bank_transactions set debtor_name='Beta'")
    check(certo+"->>'esito'",'conflitto')
    decision('conflitto')
    run("update bank_transactions set debtor_name='Alfa Costruzioni'")
    decision('verificato')
    run(f"insert into tesoreria_iban_verificati values('{C}','99999999999','IT00X0000000000000000000000',now(),null)")
    decision('ambiguo')
    run("delete from tesoreria_iban_verificati where chiave_fiscale='99999999999';update bank_transactions set description='Giroconto'")
    decision('escluso')
    run("update bank_transactions set description='Bonifico SEPA',reference='END-2026-0011'")
    decision('da_verificare')
    run(f"update bank_transactions set reference='END-2026-001'; insert into tesoreria_esiti values('{T}','{C}',now(),null,now());insert into invoices(id,company_id,total) values(gen_random_uuid(),'{C}',732)")
    decision('da_verificare')
    check("select isfinite(calcolato_at) from tesoreria_esiti",'t')
    run(f"update tesoreria_esiti set scartato_at=null;insert into invoices(id,company_id,total) values(gen_random_uuid(),'{C}',732)")
    check("select calcolato_at::date=date '1970-01-01' from tesoreria_esiti",'t')
    race(old())
    reset()
    run(f"select public.tes_registra_riscontro('{C}','{I}','END-2026-001','Mandato 42',current_date,null,true)")
    decision('conflitto')
    print('OK: isolamento, distinta, rollback, concorrenza, parziali, riferimenti, alias, IBAN, giroconto, rifiuto e rivalutazione')
    refused(f"""select public.bank_conferma_lotto('{C}', gen_random_uuid(),
    '[{{"id":"{T}","expected_remaining":732,"revision":0,"mode":"documents","rows":{rows()[1:-1]}}}]')""",'Lotto non registrato')
    check(f"""select private.tes_proposte_v3('{C}','{T}','[{{"tipo":"invoice","id":"{I}","forte":true,"residuo":732}}]')#>>'{{0,forte}}'""",'false')
    print('OK: una proposta incerta non passa per il lotto nemmeno senza proposal_key')
    run(f"""update bank_transactions set description='Bonifico SEPA',transaction_type='debit',amount=-732,reference=null;
    insert into fatture_ricevute(id,company_id,fornitore_id,numero_fattura,cedente_ragione_sociale,data_fattura,totale_documento)
    values('{J}','{C}','{U}','42/B','Alfa',current_date,732)""")
    def uscita(want):
        check(f"select private.tes_decidi_v3('{C}','{T}','{J}',732)",want)
    uscita('da_identificare')
    run("update bank_transactions set creditor_name='Alfabetica'")
    uscita('conflitto')
    run("update bank_transactions set creditor_name='Alfa'")
    uscita('da_verificare')
    run(f"""insert into fornitori_iban_storico values('{C}','{U}','IT00X1111111111111111111111',true,now());
    select public.tes_registra_riscontro('{C}','{J}','BON-2026-099','Contabile 42',current_date);
    update bank_transactions set creditor_iban='IT00X1111111111111111111111',reference='BON-2026-099'""")
    uscita('verificato')
    run("update bank_transactions set metadata='{\"end_to_end_id\":\"DIVERSO\"}'")
    uscita('da_verificare')
    run("update bank_transactions set metadata=null, status='pending'")
    uscita('escluso')
    run("update bank_transactions set status='booked',currency='USD'")
    uscita('escluso')
    run("update bank_transactions set currency='EUR'; create or replace function public.azienda_collegamento_automatico(uuid) returns boolean language sql as 'select false'")
    uscita('da_verificare')
    print('OK: uscite, controparte discordante, numeri e serie, dati strutturati discordanti, pendente, valuta e interruttore')
    pagamento=manual(source='contabile').replace('"invoice"','"ricevuta"').replace(I,J).replace('12/A','42/B')
    run('begin;'+pagamento+'rollback;')
    check('select count(*) from fatture_ricevute where pagata_il is not null','0')
    run(pagamento)
    check('select count(*) from fatture_ricevute where pagata_il is not null','1')
    check("select count(*) from bank_reconciliations where prove->>'fonte'='contabile'",'1')
    reset()
    run(f"""update fatture_ricevute set pagata_il=null;
    insert into rate_fornitori(id,company_id,fattura_ricevuta_id,stato,importo,numero) values('{U}','{C}','{J}','da_pagare',732,1);""")
    rata=pagamento.replace('"ricevuta"','"rata_fornitore"').replace(J,U)
    run("update bank_transactions set creditor_name='Altra azienda'")
    refused(rata,'incompatibile')
    run("update bank_transactions set creditor_name='Alfa',description='Ri.Ba. distinta 12345'")
    refused(rata,'dettaglio della distinta')
    rata=rata.replace('contabile','distinta')
    refused(rata.replace('42/B','42/C'),'numero completo')
    run(rata)
    check("select count(*) from rate_fornitori where stato='pagata'",'1')
    check('select count(*) from fatture_ricevute where pagata_il is not null','1')
    check('select sum(matched_amount) from bank_reconciliations','732')
    print('OK: scrittura fornitore, rollback, rata e fattura senza doppia imputazione')
