"""Consegne senza ordine e fatture parziali su laboratorio effimero."""
from concurrent.futures import ThreadPoolExecutor
import prova_concorrenza_clone as qa

def verifica(rpc):
    assert qa.must("select current_database()||'|'||current_setting('data_directory')")=='eic_lotto_erp|/tmp/pg'
    az=qa.AZ
    supplier,order,doc,row,f1,f2,report=[qa.uid() for _ in range(7)]
    qa.must(f"""begin;
        insert into suppliers(id,company_id,name,vat_number) values('{supplier}','{az}','QA Malta','33333333330');
        insert into orders(id,company_id,description,order_code) values('{order}','{az}','QA Malta','QA-{order}');
        insert into ddt_ricezione(id,company_id,order_id,numero_ddt,supplier_id,destinazione,data_ricezione)
            values('{doc}','{az}','{order}','QA-{doc}','{supplier}','cantiere',current_date);
        insert into ddt_righe(id,company_id,ddt_ricezione_id,descrizione,unita_misura,quantita)
            values('{row}','{az}','{doc}','Malta prova','sacco',50);
        commit;""")
    def physical():
        return qa.must(f"""select (select count(*) from order_items where order_id='{order}'),
            (select count(*) from ddt_consegne where ddt_id='{doc}'),
            (select count(*) from warehouse_movements where order_id='{order}'),
            (select count(*) from purchase_orders where order_id='{order}')""")
    assert physical()=='0|0|0|0'
    ticket=dict(p_ddt=doc,p_id=qa.uid(),p_righe=[dict(riga_id=row,quantita=50,residuo_atteso=50,
        destinazione='cantiere',order_id=order,crea_articolo=True)])
    with ThreadPoolExecutor(2) as pool:
        list(pool.map(lambda _:rpc('ddt_conferma_consegna',ticket),range(2)))
    assert physical()=='1|1|0|0'
    item=qa.must(f"select id from order_items where order_id='{order}' and ddt_riga_origine_id='{row}'")
    assert item
    def saldo():
        return rpc('saldi_materiali_cantiere',dict(p_order_id=order))
    assert saldo()==[dict(riga=item,consegnati=50,usati=0,rientrati=0,disponibili=50)]
    print('PASS 8 DDT senza ODA, doppia conferma simultanea, una sola voce operativa da 50')
    delivery=qa.must(f"select id from ddt_consegne where ddt_id='{doc}'")
    request=dict(p_company=az,p_tipo='ddt',p_documento=doc,p_fonte=delivery)
    preview=rpc('listino_da_ricezione',request)
    assert preview['azione']=='crea' and preview['supplier_id']==supplier
    save=dict(request,p_impronta=preview['impronta'])
    with ThreadPoolExecutor(2) as pool:
        saved=list(pool.map(lambda _:rpc('listino_da_ricezione',save),range(2)))
    assert saved[0]['id']==saved[1]['id'] and {x['azione'] for x in saved}=={'salvato','presente'}
    assert qa.must(f"select count(*) from article_families where supplier_id='{supplier}'")=='1'
    print('PASS 11 conferma contemporanea listino, una famiglia con fornitore')
    materials=[dict(nome='Malta prova',quantita=20,unita='sacco',order_item_id=item,provenienza='cantiere')]
    qa.must(f"""insert into campo_rapportini(id,company_id,order_id,role_type,data_lavoro,stato,materiali_usati)
        values('{report}','{az}','{order}','employee',current_date,'approvato',{qa.lit(materials)})""")
    rpc('ddt_conferma_consegna',ticket)
    expected=[dict(riga=item,consegnati=50,usati=20,rientrati=0,disponibili=30)]
    assert saldo()==expected and physical()=='1|1|0|0'
    print('PASS 38 rapportino sulla stessa voce e replay DDT, consumati 20, residui 30')
    qa.must(f"""begin;set local request.jwt.claims='{{"role":"service_role"}}';
        insert into fatture_ricevute(id,company_id,cedente_ragione_sociale,cedente_piva,numero_fattura,data_fattura,fornitore_id)
        values {','.join(f"('{fid}','{az}','QA Malta','33333333330','QA-{fid}',current_date,'{supplier}')" for fid in [f1,f2])};
        commit;""")
    def price(fid,q,p,status=(200,)):
        return rpc('ddt_valorizza_da_fattura',dict(p_ddt=doc,p_fattura=fid,
            p_righe=[dict(riga_id=row,quantita=q,prezzo_unitario=p)]),attesi=status)
    assert price(f1,20,10)['righe']==1
    assert price(f1,20,10)['righe']==0
    assert qa.must(f"""select purchase_price is null and prezzo_da_definire,
        (select sum(quantita)=20 from ddt_valorizzazioni where riga_id='{row}')
        from order_items where id='{item}'""")=='t|t'
    refusal=price(f2,31,20,(400,))
    assert refusal['code']=='23514' and 'residuo del DDT' in refusal['message'],refusal
    assert saldo()==expected
    print('PASS 6 copertura 20 su 50, prezzo sospeso, eccesso respinto e stock invariato')
    assert price(f2,30,20)['righe']==1
    assert price(f2,30,20)['righe']==0
    assert qa.must(f"""select purchase_price=16 and not prezzo_da_definire,
        (select count(*)=2 and sum(quantita)=50 and sum(prezzo_unitario*quantita)=800 from ddt_valorizzazioni where riga_id='{row}'),
        (select count(*)=2 from fattura_ddt where ddt_ricezione_id='{doc}')
        from order_items where id='{item}'""")=='t|t|t'
    assert saldo()==expected and physical()=='1|1|0|0'
    print('PASS 4 due fatture con replay, 20 a 10 e 30 a 20, media 16 totale 800, residui 30')
    def carica(number,date):
        return rpc('ddt_ricezione',dict(id=qa.uid(),company_id=az,supplier_id=supplier,numero_ddt=number,
            data_ricezione=date,destinazione='magazzino'),attesi=(201,409))
    base='QA-'+qa.uid()[:8]
    with ThreadPoolExecutor(2) as pool:
        results=list(pool.map(lambda suffix:carica(base+suffix,'2026-10-07'),['/A','A']))
    assert sum(x is None for x in results)==1 and any(x and x.get('code')=='23505' for x in results),results
    assert carica(base+'A','2025-10-07') is None
    assert qa.must(f"select count(*)=2 and count(distinct extract(year from data_ricezione))=2 from ddt_ricezione where supplier_id='{supplier}' and numero_ddt like '{base}%'")=='t'
    print('PASS 13 doppio inserimento autenticato, numero normalizzato unico per fornitore e anno')
    concorrenza(rpc)
    anticipato(rpc)

def concorrenza(rpc):
    x=qa.fixture('quote-concorrenti')
    scans=[dict(stock_item_id=x['stock'],oda_item_id=x['poi'],quantity=4,expected_received=0,serial_numbers=[])]
    ticket=dict(p_oda_id=x['po'],p_warehouse_id=x['warehouse'],p_scans=scans,
                p_received_date=qa.must('select current_date'),p_request_id=qa.uid(),p_notes=None)
    # Riproduce il caso di una bolla priva di fornitore già consegnata nello stesso deposito.
    old=qa.must(f"""select c.stock_item_id from ddt_consegne c join ddt_ricezione d
        on d.id=c.ddt_id and d.company_id=c.company_id where c.company_id='{qa.AZ}'
        and c.warehouse_id='{x['warehouse']}' and d.supplier_id is null and c.tipo='ingresso'
        and c.purchase_order_item_id is null and c.stock_item_id is not null order by c.id limit 1""")
    assert old
    for target in [old,x['stock']]:
        qa.must(f"""update purchase_order_items set stock_item_id='{target}' where id='{x['poi']}';
            update order_items set stock_item_id='{target}' where id='{x['item']}';
            update warehouse_stock set name=(select name from warehouse_stock where id='{old}') where id='{x['stock']}';""")
        test=dict(ticket,p_request_id=qa.uid(),p_scans=[dict(scans[0],stock_item_id=target)])
        error=rpc('warehouse_receive_oda_autonoma',test,attesi=(409,))
        assert error['code']=='PT409' and 'consegne DDT non riconciliate' in error['message'],error
        assert qa.must(f"select count(*) from warehouse_oda_scan_receipts_v3 where purchase_order_id='{x['po']}'")=='0'
    print('PASS 155000 stesso articolo o nome identico, bloccati entrambi senza movimenti')
    qa.must(f"update warehouse_stock set name='QA-CONCORRENZA quote-concorrenti' where id='{x['stock']}'")
    rpc('warehouse_receive_oda_autonoma',ticket)
    rec=qa.must(f"select id from warehouse_oda_scan_receipts_v3 where purchase_order_id='{x['po']}'")
    assert rec
    lines=[dict(numero_linea=1,quantita=3,unita_misura='m',imponibile=60)]
    invoices=[qa.uid(),qa.uid()]
    for fid in invoices:
        qa.must(f"""insert into fatture_ricevute(id,company_id,cedente_ragione_sociale,numero_fattura,data_fattura,fornitore_id,righe)
        values('{fid}','{qa.AZ}','QA','QA-{fid}',current_date,'{x['supplier']}',{qa.lit(lines)})""")
    def link(fid,qty,key):
        return rpc('fattura_collega_ricezione_autonoma',
            dict(p_fattura=fid,p_riga='1',p_ricezione=rec,p_quantita=qty,p_request_id=key,p_conferma_identita=True),
            attesi=(200,409))
    def check(n,q):
        assert qa.must(f"""select count(*)={n} and sum(quantita)={q},
         (select quantity=4 from warehouse_stock where id='{x['stock']}'),
         (select count(*)=1 from warehouse_movements where stock_item_id='{x['stock']}')
         from fattura_ricezione_autonoma_quote where ricezione_id='{rec}'""")=='t|t|t'
    with ThreadPoolExecutor(2) as pool:
        results=list(pool.map(lambda f:link(f,3,qa.uid()),invoices))
    blocked=[i for i,r in enumerate(results) if r.get('code')=='PT409']
    assert len(blocked)==1,results
    check(1,3)
    key=qa.uid()
    for _ in range(2):
        assert link(invoices[blocked[0]],1,key).get('code')!='PT409'
        check(2,4)
    print('PASS 16 due fatture concorrenti da 3 su 4, una respinta, recupero di 1 ripetuto e un solo carico')

def anticipato(rpc):
    x=qa.fixture('rapporto-prima-del-documento')
    order,item,doc,row,report=x['order'],x['item'],x['ddt'],x['row'],qa.uid()
    materials=[dict(nome='QA-CONCORRENZA',quantita=30,unita='m',order_item_id=item,provenienza='cantiere')]
    qa.must(f"""begin;update order_items set quantity=100 where id='{item}';
        update purchase_order_items set quantity=100 where id='{x['poi']}';
        insert into campo_rapportini(id,company_id,order_id,role_type,data_lavoro,stato,materiali_usati)
        values('{report}','{qa.AZ}','{order}','employee',current_date-1,'approvato',{qa.lit(materials)});commit;""")
    giorno=dict(p_order_id=order,p_data=qa.must('select current_date-1'))
    def check(q):
        assert rpc('saldi_materiali_cantiere',dict(p_order_id=order))==[
            dict(riga=item,consegnati=q,usati=30,rientrati=0,disponibili=q-30)]
        return rpc('rendiconto_giornaliero_del_giorno',giorno)['id']
    draft=check(0)
    qa.must(f"""begin;
        insert into ddt_ricezione(id,company_id,purchase_order_id,order_id,numero_ddt,supplier_id,destinazione,data_ricezione)
        values('{doc}','{qa.AZ}','{x['po']}','{order}','QA-{doc}','{x['supplier']}','cantiere',current_date);
        insert into ddt_righe(id,company_id,ddt_ricezione_id,descrizione,unita_misura,quantita,purchase_order_item_id)
        values('{row}','{qa.AZ}','{doc}','QA-CONCORRENZA','m',100,'{x['poi']}');commit;""")
    assert check(0)==draft
    ticket=dict(p_ddt=doc,p_id=qa.uid(),p_righe=[dict(riga_id=row,quantita=100,residuo_atteso=100,
        destinazione='cantiere',order_id=order,order_item_id=item)])
    for _ in range(2):
        rpc('ddt_conferma_consegna',ticket)
        assert check(100)==draft
    assert qa.must(f"""select count(*)=1 and sum(quantita)=30,
      (select count(*)=1 from ddt_consegne where ddt_id='{doc}'),
      (select count(*)=0 from warehouse_movements where order_id='{order}'),
      (select count(*)=1 from order_items where order_id='{order}')
      from appalto_rendiconto_righe where da_rapportino_id='{report}' and categoria='materiale'""")=='t|t|t|t'
    print('PASS 53 uso 30 prima della creazione DDT, saldo -30 anche dopo acquisizione, poi 70 con una sola bozza')


def da_fattura(rpc):
    """Fatture sintetiche senza ordine, con trasporto, su entrambi i percorsi di consegna."""
    assert qa.must("select current_database()||'|'||current_setting('data_directory')")=='eic_lotto_erp|/tmp/pg'
    az=qa.AZ
    depot=qa.must(f"select id from warehouses where company_id='{az}' and is_active and linked_order_id is null order by id limit 1")
    assert depot
    for target in ('magazzino','cantiere'):
        supplier,invoice,order=[qa.uid() for _ in range(3)]
        rows=[dict(numero_linea=1,descrizione='Malta QA '+target,codice_articolo='QA-'+target,quantita=50,unita_misura='pz',imponibile=500),
              dict(numero_linea=2,descrizione='Trasporto',quantita=1,imponibile=20)]
        before=qa.must("select count(*) from warehouse_movements")
        qa.must(f"""begin;
            insert into suppliers(id,company_id,name) values('{supplier}','{az}','QA fornitore {target}');
            insert into orders(id,company_id,description,order_code) values('{order}','{az}','QA {target}','QA-{order}');
            insert into fatture_ricevute(id,company_id,cedente_ragione_sociale,numero_fattura,data_fattura,fornitore_id,righe)
              values('{invoice}','{az}','QA fornitore {target}','QA-{invoice}',current_date,'{supplier}',{qa.lit(rows)});
            commit;""")
        assert qa.must("select count(*) from warehouse_movements")==before
        crea=lambda:rpc('fattura_crea_bolle',dict(p_fattura=invoice))
        first=crea()
        assert len(first['creati'])==1,first
        doc=first['creati'][0]['id']
        again=crea()
        assert not again['creati'] and again['collegati'][0]['id']==doc
        row=qa.must(f"select id from ddt_righe where ddt_ricezione_id='{doc}'")
        assert len(row)==36
        assert qa.must(f"""select (select count(*) from ddt_consegne where ddt_id='{doc}'),
            (select count(*) from warehouse_stock where supplier_id='{supplier}'),
            (select count(*) from order_items where order_id='{order}'),(select count(*) from warehouse_movements)""")=='0|0|0|'+before
        dest=dict(warehouse_id=depot) if target=='magazzino' else dict(order_id=order)
        ticket=dict(p_ddt=doc,p_id=qa.uid(),p_righe=[dict(riga_id=row,quantita=50,residuo_atteso=50,
                    tipo='ingresso',destinazione=target,crea_articolo=True,**dest)])
        with ThreadPoolExecutor(2) as pool:
            list(pool.map(lambda _:rpc('ddt_conferma_consegna',ticket),range(2)))
        delivery=qa.must(f"select id from ddt_consegne where ddt_id='{doc}'")
        assert len(delivery)==36
        stocks=qa.must(f"select count(*),sum(quantity)=50,min(unit_cost)=10 from warehouse_stock where supplier_id='{supplier}'")
        if target=='magazzino':
            assert stocks=='1|t|t',stocks
            assert int(qa.must("select count(*) from warehouse_movements"))==int(before)+1
            base=dict(p_company=az,p_tipo='ddt',p_documento=doc,p_fonte=delivery)
            preview=rpc('listino_da_ricezione',base)
            assert preview['azione']=='crea' and preview['supplier_id']==supplier and preview['prezzo']==10 and preview['origine']['fatturato']
            saved=dict(base,p_impronta=preview['impronta'])
            a,b=[rpc('listino_da_ricezione',saved) for _ in range(2)]
            assert a['azione']=='salvato' and b['azione']=='presente' and a['id']==b['id']
            assert qa.must(f"select count(*) from article_families where supplier_id='{supplier}'")=='1'
            print('PASS 7/10/12 fattura con trasporto, doppia conferma, un carico di 50, listino unico con fornitore e prezzo 10')
        else:
            assert stocks=='0||' and qa.must("select count(*) from warehouse_movements")==before
            assert qa.must(f"""select count(*),min(quantity_received)=50,min(purchase_price)=10 from order_items
                where order_id='{order}' and ddt_riga_origine_id='{row}' and stock_item_id is null""")=='1|t|t'
            print('PASS 39 fattura in cantiere, una voce operativa da 50 a 10, nessun transito in deposito')
    fattura_anticipata(rpc)


def fattura_anticipata(rpc):
    """Fattura già acquisita, merce ricevuta in seguito, DDT separato ancora più tardi."""
    x=qa.fixture('anticipo-fattura')
    inv,doc,row=[qa.uid() for _ in range(3)]
    lines=[dict(numero_linea=1,descrizione="QA-CONCORRENZA",quantita=4,unita_misura='m',imponibile=40)]
    qa.must(f"""insert into fatture_ricevute(id,company_id,cedente_ragione_sociale,numero_fattura,data_fattura,fornitore_id,righe)
        values('{inv}','{qa.AZ}','QA','QA-{inv}',current_date-2,'{x['supplier']}',{qa.lit(lines)})""")
    def saldo(n,m):
        assert qa.must(f"""select (select quantity={n} from warehouse_stock where id='{x['stock']}'),
            (select coalesce(quantity_received,0)={n} from purchase_order_items where id='{x['poi']}'),
            (select count(*)={m} from warehouse_movements where stock_item_id='{x['stock']}')""")=='t|t|t'
    saldo(0,0)
    ticket=dict(p_oda_id=x['po'],p_warehouse_id=x['warehouse'],p_received_date=qa.must('select current_date'),
                p_request_id=qa.uid(),p_notes=None,p_scans=[dict(stock_item_id=x['stock'],oda_item_id=x['poi'],
                quantity=4,expected_received=0,serial_numbers=[])])
    rpc('warehouse_receive_oda_autonoma',ticket)
    saldo(4,1)
    rec=qa.must(f"select id from warehouse_oda_scan_receipts_v3 where purchase_order_id='{x['po']}'")
    factura=dict(p_fattura=inv,p_riga='1',p_ricezione=rec,p_quantita=4,p_request_id=qa.uid(),p_conferma_identita=True)
    for _ in range(2):
        rpc('fattura_collega_ricezione_autonoma',factura)
    qa.must(f"""insert into ddt_ricezione(id,company_id,purchase_order_id,order_id,warehouse_id,numero_ddt,supplier_id,destinazione,data_ricezione)
      values('{doc}','{qa.AZ}','{x['po']}','{x['order']}','{x['warehouse']}','QA-{doc}','{x['supplier']}','magazzino',current_date);
      insert into ddt_righe(id,company_id,ddt_ricezione_id,descrizione,unita_misura,quantita,purchase_order_item_id)
      values('{row}','{qa.AZ}','{doc}','QA-CONCORRENZA','m',4,'{x['poi']}');""")
    link=dict(p_ddt=doc,p_ddt_riga=row,p_ricezione=rec,p_quantita=4,p_residuo_ddt=4,p_residuo_ricezione=4,p_request_id=qa.uid())
    for _ in range(2):
        rpc('ricezione_autonoma_collega_ddt',link)
    saldo(4,1)
    for table in ('ricezione_autonoma_ddt_quote','fattura_ricezione_autonoma_quote'):
        assert qa.must(f"select count(*)=1 and sum(quantita)=4 from {table} where ricezione_id='{rec}'")=='t'
    print('PASS 9 fattura anticipata, zero prima della ricezione, DDT tardivo e doppio collegamento, 4 m e un solo carico')
