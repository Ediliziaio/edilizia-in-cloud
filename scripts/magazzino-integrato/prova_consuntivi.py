"""Verifiche su GoTrue/PostgREST e database effimero di portale_demo2."""
import json
import subprocess
import prova_concorrenza_clone as qa
from load_history import VIEWER, DENIED


def verifica(rpc):
    assert qa.must("select current_database()||'|'||current_setting('data_directory')")=='eic_lotto_erp|/tmp/pg'
    for nota in (True,False):
        storno(rpc,nota)
    costo(rpc)
    provenienze(rpc)
    inventario(rpc)
    residuo(rpc)
    materiale_extra(rpc)
    periodo_chiuso(rpc)


def storno(rpc,nota):
    x=qa.fixture('rettifica-'+str(nota))
    def documento(tipo,n):
        doc=qa.uid()
        righe=[dict(numero_linea=1,quantita=n,unita_misura='m',imponibile=n*20)]
        qa.must(f"""insert into fatture_ricevute(id,company_id,cedente_ragione_sociale,numero_fattura,data_fattura,
         fornitore_id,tipo_documento,righe) values('{doc}','{qa.AZ}','QA','QA-{doc}',current_date,
         '{x["supplier"]}','{tipo}',{qa.lit(righe)})""")
        return doc
    scans=[dict(stock_item_id=x['stock'],oda_item_id=x['poi'],quantity=4,expected_received=0,serial_numbers=[])]
    rpc('warehouse_receive_oda_autonoma',dict(p_oda_id=x['po'],p_warehouse_id=x['warehouse'],p_scans=scans,
        p_received_date=qa.must('select current_date'),p_request_id=qa.uid(),p_notes=None))
    rec=qa.must(f"select id from warehouse_oda_scan_receipts_v3 where purchase_order_id='{x['po']}'")
    def collega(doc):
        p=dict(p_fattura=doc,p_riga='1',p_ricezione=rec,p_quantita=4,p_request_id=qa.uid(),p_conferma_identita=True)
        for _ in range(2):
            rpc('fattura_collega_ricezione_autonoma',p)
        return qa.must(f"select id from fattura_ricezione_autonoma_quote where fattura_id='{doc}'")
    def riepilogo():
        return rpc('oda_fatture_ricezioni_riepilogo',dict(p_oda=x['po']))
    inv=documento('TD01',4)
    quota=collega(inv)
    assert len(quota)==36 and riepilogo()[0]['imponibile']==80
    n=1 if nota else 4
    doc=documento('TD04',1) if nota else None
    p=dict(p_quota=quota,p_quantita=n,p_motivo='Nota credito parziale' if nota else 'Correzione fattura',
        p_nota=doc,p_nota_riga='1' if nota else None,p_request_id=qa.uid(),p_conferma_identita=nota)
    for _ in range(2):
        rpc('fattura_rettifica_ricezione_autonoma',p)
    assert qa.must(f"""select count(*)=1 and sum(quantita)={n} from fattura_ricezione_autonoma_rettifiche
         where request_id='{p['p_request_id']}'""")=='t'
    if nota:
        rows=riepilogo()
        assert len(rows)==1 and rows[0]['imponibile']==60 and rows[0]['da_verificare'],rows
    else:
        nuovo=documento('TD01',4)
        assert len(collega(nuovo))==36
        rows=riepilogo()
        assert sum(r['imponibile'] for r in rows)==80 and any(r['fattura_id']==nuovo and r['imponibile']==80 for r in rows),rows
    assert qa.must(f"""select (select quantity=4 from warehouse_stock where id='{x['stock']}'),
      (select count(*)=1 from warehouse_movements where stock_item_id='{x['stock']}'),
      (select quantita=4 from fattura_ricezione_autonoma_quote where id='{quota}')""")=='t|t|t'
    print('PASS 17 nota ripetuta 80 a 60, prezzo sospeso, 4 m e un carico' if nota else
          'PASS 93 rettifica totale e nuova associazione, storico integro, 80 una volta e un carico')


def costo(rpc):
    from prova_http_lotto import valorizza_xml
    x=qa.fixture('costo-rettificato',True)
    order=x['order']
    qa.must(f"""update order_items set quantity=20 where id='{x['item']}';
        update purchase_order_items set quantity=20 where id='{x['poi']}';
        update ddt_righe set quantita=20 where id='{x['row']}'""")
    ticket=dict(p_id=qa.uid(),p_ddt=x['ddt'],p_righe=[dict(riga_id=x['row'],quantita=20,residuo_atteso=20,
                destinazione='cantiere',order_id=order,order_item_id=x['item'])])
    rpc('ddt_conferma_consegna',ticket)
    report=qa.uid()
    materiali=[dict(nome='QA-CONCORRENZA',quantita=20,unita='m',order_item_id=x['item'],provenienza='cantiere')]
    qa.must(f"""insert into campo_rapportini(id,company_id,order_id,role_type,data_lavoro,stato,materiali_usati)
        values('{report}','{qa.AZ}','{order}','employee',current_date,'approvato',{qa.lit(materiali)})""")
    def bozza():
        return rpc('rendiconto_giornaliero_del_giorno',dict(p_order_id=order,p_data=qa.must('select current_date')))['id']
    rid=bozza()
    def leggi():
        dati=json.loads(qa.must(f"""select json_build_object(
            'acquisti',(select json_agg(a) from (select id,order_item_id,quantity,line_total from purchase_order_items
                 where purchase_order_id='{x['po']}') a),
            'righe',(select json_agg(i) from (select id,quantity,purchase_price from order_items where order_id='{order}') i),
            'movimenti',(select coalesce(json_agg(m),'[]') from warehouse_movements m where order_id='{order}'),
            'usati',(select sum(quantita) from appalto_rendiconto_righe where da_rapportino_id='{report}' and categoria='materiale'))"""))
        dati['valori']=rpc('costi_fase_ddt_diretto',dict(p_order_id=order))
        return dati
    prima=leggi()
    fid,*_=valorizza_xml(x,rpc,20,11)
    assert bozza()==rid
    dopo=leggi()
    for actor in (VIEWER,DENIED):
        assert rpc('costi_fase_ddt_diretto',dict(p_order_id=order),actor)==[]
    rows=rpc('oda_fatture_ricezioni_riepilogo',dict(p_oda=x['po']))
    assert len(rows)==1 and rows[0]['fattura_id']==fid and rows[0]['imponibile']==220,rows
    assert rpc('saldi_materiali_cantiere',dict(p_order_id=order))[0]['disponibili']==0
    subprocess.run(['node','scripts/magazzino-integrato/prova_totale_fase.mjs'],input=json.dumps([prima,dopo]),text=True,check=True)


def provenienze(rpc):
    x=qa.fixture('fonti-rapportino')
    order,stock=x['order'],x['stock']
    day=qa.must('select current_date')
    qa.must(f"update warehouse_stock set quantity=100 where id='{stock}'")
    report=qa.uid()
    materiali=[dict(nome='Tubi PVC QA',quantita=15,unita='pz',provenienza='acquistato'),
               dict(nome='Articolo ignoto QA',quantita=3,unita='kg'),
               dict(nome='Fornitura QA',quantita=7,unita='m',provenienza='cliente'),
               dict(nome='Posizione QA',quantita=30,unita='m',provenienza='magazzino')]
    def contatori():
        return qa.must(f"""select (select count(*) from warehouse_stock),(select count(*) from purchase_orders),
            (select count(*) from company_costs),(select count(*) from warehouse_movements),
            (select count(*) from article_families)""")
    prima=contatori()
    qa.must(f"""insert into campo_rapportini(id,company_id,order_id,role_type,data_lavoro,stato,materiali_usati)
        values('{report}','{qa.AZ}','{order}','employee',current_date,'approvato',{qa.lit(materiali)})""")
    def bozza():
        return rpc('rendiconto_giornaliero_del_giorno',dict(p_order_id=order,p_data=day))['id']
    rid=bozza()
    assert bozza()==rid and contatori()==prima
    assert qa.must(f"""select materiali_usati={qa.lit(materiali)}::jsonb from campo_rapportini where id='{report}'""")=='t'
    def righe():
        return qa.must(f"""select array_agg(quantita::int order by quantita),count(distinct rendiconto_giornaliero_id),
              count(prelievo_stock_id),count(consumo_id) from appalto_rendiconto_righe
              where da_rapportino_id='{report}' and categoria='materiale'""")
    assert righe()=='{3,7,15,30}|1|0|0',righe()
    print('PASS 51/52 righe libere, cliente e acquisto da 15 distinti, disposizioni e costi invariati, una bozza')
    def scarica(key,n,status):
        return rpc('materiali_scarica_magazzino',dict(p_order_id=order,p_righe=[dict(rapportino_id=report,
                   chiave=key,stock_item_id=stock,order_item_id=x['item'],quantita=n)]),attesi=status)
    error=scarica('fornitura qa|m',7,(400,))
    assert 'origini' in error['message'] and contatori()==prima,error
    assert scarica('posizione qa|m',30,(200,))==1
    assert scarica('posizione qa|m',30,(200,))==0
    assert bozza()==rid and righe()=='{3,7,15,30}|1|0|0'
    assert qa.must(f"""select (select quantity=70 from warehouse_stock where id='{stock}'),
      (select count(*)=1 and sum(quantity)=30 from warehouse_movements where stock_item_id='{stock}'),
      (select count(*)=1 from rapportino_materiali_regolarizzati where rapportino_id='{report}')""")=='t|t|t'
    print('PASS 83 cliente respinto, prelievo ripetuto 1 poi 0, un movimento di 30 e saldo 70, bozza unica')
    # La scheda non deve riscrivere il costo del consumo o la descrizione originale.
    def storico():
        return qa.must(f"""select (select to_jsonb(m) from warehouse_movements m where stock_item_id='{stock}'),
          (select materiali_usati from campo_rapportini where id='{report}'),
          (select to_jsonb(i) from purchase_order_items i where id='{x['poi']}'),
          (select jsonb_agg(to_jsonb(r) order by r.id) from appalto_rendiconto_righe r where da_rapportino_id='{report}')""")
    vecchio=storico()
    vista=json.loads(qa.must(f"select json_build_object('quantity',quantity,'updated_at',updated_at) from warehouse_stock where id='{stock}'"))
    dati=dict(p_company_id=qa.AZ,p_id=stock,p_articolo=dict(name='Posizione aggiornata',quantity=70,
               vat_rate=22,min_stock_level=0,unit_cost=12),p_vista=vista)
    assert rpc('warehouse_salva_scheda_articolo',dati)==stock
    assert rpc('warehouse_salva_scheda_articolo',dati,attesi=(409,))['code']=='PT409'
    assert storico()==vecchio
    assert qa.must(f"select name='Posizione aggiornata' and unit_cost=12 and quantity=70 from warehouse_stock where id='{stock}'")=='t'
    print('PASS 94 rinomina e prezzo da 10 a 12, ordine, rapporto, rendiconto e movimento invariati, salvataggio obsoleto respinto')


def periodo_chiuso(rpc):
    x=qa.fixture('anno-chiuso')
    inv=qa.uid()
    righe=[dict(numero_linea=1,quantita=4,unita_misura='m',imponibile=80)]
    qa.must(f"""insert into fatture_ricevute(id,company_id,cedente_ragione_sociale,numero_fattura,data_fattura,fornitore_id,righe)
        values('{inv}','{qa.AZ}','QA','QA-{inv}',current_date,'{x['supplier']}',{qa.lit(righe)})""")
    scans=[dict(stock_item_id=x['stock'],oda_item_id=x['poi'],quantity=4,expected_received=0,serial_numbers=[])]
    rpc('warehouse_receive_oda_autonoma',dict(p_oda_id=x['po'],p_warehouse_id=x['warehouse'],p_scans=scans,
        p_received_date=qa.must('select current_date'),p_request_id=qa.uid(),p_notes=None))
    rec=qa.must(f"select id from warehouse_oda_scan_receipts_v3 where purchase_order_id='{x['po']}'")
    def registro():
        return qa.must(f"select id,quantity,unit_cost from warehouse_movements where stock_item_id='{x['stock']}'")
    prima=registro()
    assert prima and len(prima.splitlines())==1
    qa.must(f"insert into contabilita_esercizi(company_id,anno,chiuso_il) values('{qa.AZ}',extract(year from current_date)::integer,now())")
    payload=dict(p_fattura=inv,p_riga='1',p_ricezione=rec,p_quantita=4,p_request_id=qa.uid(),p_conferma_identita=True)
    for _ in range(2):
        rpc('fattura_collega_ricezione_autonoma',payload)
    assert registro()==prima
    assert qa.must(f"""select quantity=4 and unit_cost=10 and costo_ricalcolo_sospeso like '%periodo chiuso%'
        from warehouse_stock where id='{x['stock']}'""")=='t'
    print('PASS 87 periodo chiuso, fattura ripetuta a 20, movimento invariato, 4 m a 10, rivalutazione sospesa')


def inventario(rpc):
    x=qa.fixture('rettifiche-inventario')
    stock=x['stock']
    qa.must(f"update warehouse_stock set quantity=100 where id='{stock}'")
    for saldo,causale,delta in [(98,'Danneggiato e smaltito',-2),(96,'Smarrito',-2),(98,'Ritrovato',2)]:
        snapshot=rpc('warehouse_inventory_preview_v3',dict(p_stock_item_id=stock))
        audit=rpc('warehouse_inventory_count_v3',dict(p_stock_item_id=stock,p_counted=saldo,p_snapshot=snapshot,
                  p_serial_numbers=[],p_notes=causale,p_request_id=qa.uid()))['id']
        p=dict(p_audit_id=audit,p_request_id=qa.uid())
        for _ in range(2):
            rpc('warehouse_inventory_apply_v3',p)
        assert qa.must(f"""select (select quantity={saldo} from warehouse_stock where id='{stock}'),
            (select notes='{causale}' and performed_by='{qa.ADMIN}' and difference={delta} and adjustment_applied
              from warehouse_inventory_counts_v3 where id='{audit}')""")=='t|t'
    assert qa.must(f"""select count(*)=3 and sum(case when movement_type='scarico' then -quantity else quantity end)=-2
            from warehouse_movements where stock_item_id='{stock}'""")=='t'
    print('PASS 28/29 danno smaltito 100 a 98, smarrimento 96, recupero 98, tre causali e tre movimenti dopo replay')


def residuo(rpc):
    x=qa.fixture('residuo')
    stock,order=x['stock'],x['order']
    qa.must(f"""update warehouse_stock set quantity=100 where id='{stock}';
        update order_items set quantity=30 where id='{x['item']}'""")
    p=dict(p_warehouse_id=x['warehouse'],p_destinatario=dict(tipo='cantiere',order_id=order),
        p_scans=[dict(stock_item_id=stock,order_item_id=x['item'],quantity=30)],p_request_id=qa.uid())
    for _ in range(2):
        rpc('warehouse_register_uscita_v2',p)
    materiali=[dict(nome='Posizione QA',unita='m',quantita=15,order_item_id=x['item'],provenienza='cantiere')]
    qa.must(f"""insert into campo_rapportini(id,company_id,order_id,role_type,data_lavoro,stato,materiali_usati)
        values('{qa.uid()}','{qa.AZ}','{order}','employee',current_date,'approvato',{qa.lit(materiali)})""")
    def saldo():
        return rpc('saldi_materiali_cantiere',dict(p_order_id=order))[0]
    assert saldo()['disponibili']==15
    ticket=dict(p_order_id=order,p_stock_item_id=stock,p_order_item_id=x['item'],p_quantity=15,
        p_serial_numbers=[],p_expected_returned=0,p_request_id=qa.uid())
    for _ in range(2):
        rpc('warehouse_return_material_v2',ticket)
    assert saldo()==dict(riga=x['item'],consegnati=30,usati=15,rientrati=15,disponibili=0)
    assert qa.must(f"""select (select quantity=85 from warehouse_stock where id='{stock}'),
        (select count(*)=2 from warehouse_movements where stock_item_id='{stock}')""")=='t|t'
    print('PASS 47 saldo 15, rientro ripetuto una volta sola, deposito 85, cantiere 0, usati 15')


def materiale_extra(rpc):
    x=qa.fixture('consumo-fuori-contratto')
    stock=x['stock']
    order=qa.uid()
    qa.must(f"""insert into orders(id,company_id,description,order_code) values('{order}','{qa.AZ}','QA extra','QA-{order}');
        update warehouse_stock set quantity=10 where id='{stock}'""")
    consumo=qa.uid()
    r=dict(categoria='materiale',descrizione='Cavo',unita='m',quantita=2.75,prezzo_unitario=25,prezzo_a_mano=True,
        prelievo_stock_id=stock,consumo_id=consumo)
    doc=rpc('rendiconto_giornaliero_salva',dict(p=dict(order_id=order,data=qa.must('select current_date'),righe=[r])))
    for _ in range(2):
        rpc('rendiconto_giornaliero_conferma',dict(p_id=doc))
    assert qa.must(f"""select (select quantity=7.25 from warehouse_stock where id='{stock}'),
        (select count(*)=1 and sum(quantity)=2.75 from warehouse_movements where order_id='{order}' and consumo_id='{consumo}'),
        (select count(*)=1 and sum(costo_interno)=27.5 from appalto_rendiconto_righe where order_id='{order}' and consumo_id='{consumo}'),
        (select count(*)=0 from order_items where order_id='{order}')""")=='t|t|t|t'
    print('PASS 41 consumo fuori contratto, 2.75 m, un solo movimento e una voce di commessa, costo 27.50, contratto invariato')
