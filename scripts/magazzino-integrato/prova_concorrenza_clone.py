"""Concorrenza reale solo nel clone locale contrassegnato; usa dati QA sintetici.

I record generati restano nel clone, etichettati QA-CONCORRENZA e censiti nello
schema eic_test_sequenza, per eventuale analisi. Nessun altro DB è configurabile.
"""
import concurrent.futures
from decimal import Decimal
import json
import subprocess
import time
import uuid

PSQL = "/opt/homebrew/opt/postgresql@17/bin/psql"
ARGS = [PSQL, "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose", "-h", "127.0.0.1", "-p", "55439", "-U", "eic_test", "-d", "eic_materiali_sequenza_test"]
AZ = "d2000000-0000-4000-a000-000000000002"
ADMIN = "80000000-0000-4000-a000-000000000001"
def uid(): return str(uuid.uuid4())
def lit(x):
    if x is None: return "NULL"
    if isinstance(x, (list, dict)): return "'" + json.dumps(x, ensure_ascii=False).replace("'", "''") + "'::jsonb"
    return "'" + str(x).replace("'", "''") + "'"
def execute(s): return subprocess.run(ARGS, input=s, text=True, capture_output=True)
def must(s):
    r=execute(s)
    if r.returncode: raise RuntimeError(r.stderr)
    return r.stdout.strip()
def check_target():
    value=must("select current_database()||'|'||inet_server_addr()::text||'|'||inet_server_port()::text||'|'||(select count(*) from eic_test_sequenza.marker where id='ciclo-materiali-isolato-20261201')::text;")
    if value != "eic_materiali_sequenza_test|127.0.0.1/32|55439|1":
        raise RuntimeError("Database di laboratorio inatteso: " + value)
    must("create table if not exists eic_test_sequenza.scenari(po_id uuid primary key,nome text not null,created_at timestamptz not null default now());")
def fixture(nome, with_ddt=False):
    x={k:uid() for k in ('supplier','order','stock','item','po','poi','ddt','row')}
    w=must("select id from public.warehouses where company_id="+lit(AZ)+" order by is_default desc,id limit 1;")
    if not w: raise RuntimeError("Magazzino demo sintetica mancante")
    x['warehouse']=w
    q=f"""begin;
    insert into suppliers(id,company_id,name) values({lit(x['supplier'])},{lit(AZ)},{lit('QA-CONCORRENZA '+nome+' '+x['supplier'])});
    insert into orders(id,company_id,description,order_code) values({lit(x['order'])},{lit(AZ)},'QA-CONCORRENZA {nome}',{lit('QA-'+x['order'])});
    insert into warehouse_stock(id,company_id,warehouse_id,name,quantity,unit_cost,unita_misura,tracking_mode) values({lit(x['stock'])},{lit(AZ)},{lit(w)},'QA-CONCORRENZA {nome}',0,10,'m','fungible');
    insert into order_items(id,order_id,name,quantity,stock_item_id,unita_misura,purchase_price) values({lit(x['item'])},{lit(x['order'])},'QA-CONCORRENZA',10,{lit(x['stock'])},'m',10);
    insert into purchase_orders(id,company_id,supplier_id,oda_number,status,order_id,delivery_warehouse_id) values({lit(x['po'])},{lit(AZ)},{lit(x['supplier'])},{lit('QA-'+x['po'])},'confermato',{lit(x['order'])},{lit(w)});
    insert into purchase_order_items(id,company_id,purchase_order_id,order_item_id,stock_item_id,description,quantity,unit_of_measure,unit_price) values({lit(x['poi'])},{lit(AZ)},{lit(x['po'])},{lit(x['item'])},{lit(x['stock'])},'QA-CONCORRENZA',10,'m',10);
    insert into eic_test_sequenza.scenari(po_id,nome) values({lit(x['po'])},{lit(nome)});
    """
    if with_ddt:
        q+=f"""insert into ddt_ricezione(id,company_id,purchase_order_id,order_id,warehouse_id,numero_ddt,supplier_id,destinazione,data_ricezione) values({lit(x['ddt'])},{lit(AZ)},{lit(x['po'])},{lit(x['order'])},{lit(w)},{lit('QA-'+x['ddt'])},{lit(x['supplier'])},'magazzino',current_date);
        insert into ddt_righe(id,company_id,ddt_ricezione_id,descrizione,unita_misura,quantita,purchase_order_item_id) values({lit(x['row'])},{lit(AZ)},{lit(x['ddt'])},'QA-CONCORRENZA','m',4,{lit(x['poi'])});"""
    must(q+"commit;")
    return x
def actor_call(expr,hold=0):
    claims=json.dumps({'sub':ADMIN,'role':'authenticated'},separators=(',',':'))
    headers=json.dumps({'x-azienda-scheda':AZ},separators=(',',':'))
    return execute("begin; set local statement_timeout='10s'; set local role authenticated; set local request.jwt.claim.sub="+lit(ADMIN)+"; set local request.jwt.claims="+lit(claims)+"; set local request.headers="+lit(headers)+"; select "+expr+"; select pg_sleep("+str(hold)+"); commit;")
def parallel(a,b):
    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        first=pool.submit(a);time.sleep(.2);second=pool.submit(b);return first.result(),second.result()
def receive(x,q,seen,key):
    rows=[{'stock_item_id':x['stock'],'oda_item_id':x['poi'],'quantity':q,'expected_received':seen,'serial_numbers':[]}]
    return 'public.warehouse_receive_oda_autonoma('+','.join([lit(x['po']),lit(x['warehouse']),lit(rows),'current_date',lit(key),'null'])+')'
def ddt_confirm(x,q,seen,key):
    rows=[{'riga_id':x['row'],'quantita':q,'residuo_atteso':seen,'destinazione':'magazzino','warehouse_id':x['warehouse'],'order_id':x['order'],'stock_item_id':x['stock']}]
    return 'public.ddt_conferma_consegna('+','.join([lit(key),lit(x['ddt']),lit(rows)])+')'
def receipt_test():
    x=fixture('ricezione'); key=uid(); expr=receive(x,2,0,key)
    a,b=parallel(lambda:actor_call(expr,1),lambda:actor_call(expr))
    assert a.returncode==b.returncode==0,(a.stderr,b.stderr)
    expr1,expr2=receive(x,2,2,uid()),receive(x,2,2,uid())
    a,b=parallel(lambda:actor_call(expr1,1),lambda:actor_call(expr2))
    assert sum(r.returncode != 0 for r in (a,b))==1 and 'cambiata' in a.stderr+b.stderr,(a.stderr,b.stderr)
    state=must("select count(*)||','||coalesce(sum(quantity_received),0)||','||count(distinct movimento_id) from warehouse_oda_scan_receipts_v3 where purchase_order_id="+lit(x['po']))
    assert state=='2,4,2',state
    print('PASS ricezione: retry condiviso e proposta obsoleta; 2 ricezioni, 4 m, 2 movimenti')
def invoice_test():
    x=fixture('fatture');r=actor_call(receive(x,4,0,uid()))
    assert r.returncode==0,r.stderr
    rec=must("select id from warehouse_oda_scan_receipts_v3 where purchase_order_id="+lit(x['po']))
    invoices=[uid(),uid()]
    for inv in invoices:
        must("insert into fatture_ricevute(id,company_id,cedente_ragione_sociale,numero_fattura,data_fattura,fornitore_id,righe) values("+','.join([lit(inv),lit(AZ),lit('Fornitore QA'),lit('QA-'+inv),'current_date',lit(x['supplier']),lit([{'numero_linea':1,'quantita':3,'unita_misura':'m','imponibile':60}])])+")")
    def expr(i): return 'public.fattura_collega_ricezione_autonoma('+','.join([lit(invoices[i]),lit('1'),lit(rec),'3',lit(uid()),'true'])+')'
    ex1,ex2=expr(0),expr(1);a,b=parallel(lambda:actor_call(ex1,1),lambda:actor_call(ex2))
    assert sum(r.returncode != 0 for r in (a,b))==1 and 'PT409' in a.stderr+b.stderr,(a.stderr,b.stderr)
    state=must('select count(*)||\',\'||coalesce(sum(quantita),0) from fattura_ricezione_autonoma_quote where ricezione_id='+lit(rec))
    assert state=='1,3',state
    print('PASS fatture: due imputazioni concorrenti, una quota di 3 m sulla ricezione da 4 m')
def ddt_test():
    x=fixture('ddt',True); key=uid();expr=ddt_confirm(x,1,4,key)
    a,b=parallel(lambda:actor_call(expr,1),lambda:actor_call(expr))
    assert a.returncode==b.returncode==0,(a.stderr,b.stderr)
    first,second=ddt_confirm(x,1,3,uid()),ddt_confirm(x,1,3,uid())
    a,b=parallel(lambda:actor_call(first,1),lambda:actor_call(second))
    assert sum(r.returncode != 0 for r in (a,b))==1 and 'PT409' in a.stderr+b.stderr,(a.stderr,b.stderr)
    state=must('select count(*)||\',\'||coalesce(sum(quantita),0)||\',\'||count(distinct movimento_id) from ddt_consegne where ddt_id='+lit(x['ddt']))
    assert state=='2,2,2',state
    print('PASS DDT reale: retry condiviso e residuo obsoleto; 2 consegne, 2 m, 2 movimenti')
def cross_test(autonoma_prima):
    nome='autonoma-prima' if autonoma_prima else 'ddt-prima'
    x=fixture(nome,True)
    autonomous=receive(x,1,0,uid()); ddt=ddt_confirm(x,1,4,uid())
    first,second=(autonomous,ddt) if autonoma_prima else (ddt,autonomous)
    a,b=parallel(lambda:actor_call(first,1),lambda:actor_call(second))
    assert a.returncode==0 and b.returncode!=0,(a.stderr,b.stderr)
    expected='ricezioni precedenti' if autonoma_prima else 'cambiata'
    assert expected in b.stderr,b.stderr
    state=must('select quantity::text||\',\'||(select count(*) from warehouse_movements where stock_item_id='+lit(x['stock'])+')::text from warehouse_stock where id='+lit(x['stock']))
    assert state=='1,1',state
    print('PASS '+nome+': il secondo ingresso è stato respinto, 1 m e 1 movimento')
def registro_test():
    x=fixture('ddt-reso-ricezione',True)
    a=actor_call(ddt_confirm(x,2,4,uid()));assert a.returncode==0,a.stderr
    origin=must("select id from ddt_consegne where ddt_id="+lit(x['ddt'])+" and tipo='ingresso'")
    ddt, row=uid(),uid()
    must("insert into ddt_ricezione(id,company_id,purchase_order_id,order_id,warehouse_id,numero_ddt,supplier_id,destinazione,data_ricezione) values("+','.join([lit(ddt),lit(AZ),lit(x['po']),lit(x['order']),lit(x['warehouse']),lit('QA-RESO-'+ddt),lit(x['supplier']),lit('magazzino'),'current_date'])+"); insert into ddt_righe(id,company_id,ddt_ricezione_id,descrizione,unita_misura,quantita,purchase_order_item_id) values("+','.join([lit(row),lit(AZ),lit(ddt),lit('QA-RESO'),lit('m'),'1',lit(x['poi'])])+");")
    rows=[{'riga_id':row,'quantita':1,'residuo_atteso':1,'tipo':'reso','destinazione':'magazzino','warehouse_id':x['warehouse'],'order_id':x['order'],'consegna_origine_id':origin}]
    expr='public.ddt_conferma_consegna('+','.join([lit(uid()),lit(ddt),lit(rows)])+')'
    a=actor_call(expr);assert a.returncode==0,a.stderr
    reso=must("select id from ddt_consegne where ddt_id="+lit(ddt)+" and tipo='reso'")
    for aggiornamento in ("consegna_origine_id=gen_random_uuid()", "quantita=3"):
        must("begin; set local session_replication_role=replica; update ddt_consegne set "+aggiornamento+" where id="+lit(reso)+"; do $$ begin begin perform * from warehouse_receipt_totals_v4("+lit(x['po'])+"); raise exception 'Reso anomalo ammesso'; exception when sqlstate 'PT409' then null; end; end $$; rollback;")
    must('select public.ricalcola_ricezione_oda('+lit(x['po'])+');')
    stato=must('select quantity_received from purchase_order_items where id='+lit(x['poi']))
    assert Decimal(stato)==1,stato
    a=actor_call(receive(x,1,1,uid()));assert a.returncode==0,a.stderr
    must('select public.ricalcola_ricezione_oda('+lit(x['po'])+');')
    stato=must('select i.quantity_received::text||\',\'||s.quantity::text from purchase_order_items i join warehouse_stock s on s.id=i.stock_item_id where i.id='+lit(x['poi']))
    assert [Decimal(v) for v in stato.split(',')]==[2,2],stato
    print('PASS registri: DDT 2 m, reso 1 m, ricezione 1 m; ricalcolo conserva 2 m e rifiuta resi anomali')
def legacy_test():
    x=fixture('ddt-legacy-ambiguo',True)
    a=actor_call(ddt_confirm(x,2,4,uid()));assert a.returncode==0,a.stderr
    gid=uid()
    must("begin; set local session_replication_role=replica; insert into goods_receipts(id,order_item_id,company_id,warehouse_id,quantity_received,ddt_ricezione_id) values("+','.join([lit(gid),lit(x['item']),lit(AZ),lit(x['warehouse']),'2',lit(x['ddt'])])+"); commit;")
    try:
        a=execute('select public.ricalcola_ricezione_oda('+lit(x['po'])+');')
        assert a.returncode!=0 and 'potenzialmente sovrapposti' in a.stderr,a.stderr
        a=actor_call(receive(x,1,2,uid()))
        assert a.returncode!=0 and 'potenzialmente sovrapposti' in a.stderr,a.stderr
        state=must('select i.quantity_received::text||\',\'||s.quantity::text||\',\'||(select count(*) from warehouse_movements where stock_item_id=s.id)::text from purchase_order_items i join warehouse_stock s on s.id=i.stock_item_id where i.id='+lit(x['poi']))
        assert [Decimal(v) for v in state.split(',')]==[2,2,1],state
    finally:
        must('begin; set local session_replication_role=replica; delete from goods_receipts where id='+lit(gid)+'; commit;')
    print('PASS legacy: possibile duplicato blocca ricalcolo e ricezione senza cambiare quantità o movimenti')
def documentale_test():
    x=fixture('ddt-documentale',True); key=uid()
    a=actor_call(receive(x,2,0,key));assert a.returncode==0,a.stderr
    rec=must('select id from warehouse_oda_scan_receipts_v3 where request_id='+lit(key))
    expr='public.ricezione_autonoma_collega_ddt('+','.join([lit(x['ddt']),lit(x['row']),lit(rec),'2','4','2',lit(uid())])+')'
    a=actor_call(expr);assert a.returncode==0,a.stderr
    must('select public.ricalcola_ricezione_oda('+lit(x['po'])+');')
    state=must('select i.quantity_received::text||\',\'||s.quantity::text||\',\'||(select count(*) from warehouse_movements where stock_item_id=s.id)::text from purchase_order_items i join warehouse_stock s on s.id=i.stock_item_id where i.id='+lit(x['poi']))
    assert [Decimal(v) for v in state.split(',')]==[2,2,1],state
    print('PASS quota documentale: il collegamento DDT non incrementa contatore o giacenza')
def saldo_storico_test():
    x=fixture('ddt-saldo-ambiguo',True)
    a=actor_call(ddt_confirm(x,2,4,uid()));assert a.returncode==0,a.stderr
    bid,recid=uid(),uid()
    must("begin; set local session_replication_role=replica; insert into warehouse_receipt_opening_balances_v4(id,company_id,purchase_order_item_id,quantity,recorded_quantity,documented_quantity,source_snapshot,source_hash,reconciliation_id) values("+','.join([lit(bid),lit(AZ),lit(x['poi']),'1','2','0',lit({}),lit('qa'),lit(recid)])+"); commit;")
    try:
        a=execute('select public.ricalcola_ricezione_oda('+lit(x['po'])+');')
        assert a.returncode!=0 and 'potenzialmente sovrapposti' in a.stderr,a.stderr
        a=actor_call(receive(x,1,2,uid()))
        assert a.returncode!=0 and 'potenzialmente sovrapposti' in a.stderr,a.stderr
        state=must('select i.quantity_received::text||\',\'||s.quantity::text from purchase_order_items i join warehouse_stock s on s.id=i.stock_item_id where i.id='+lit(x['poi']))
        assert [Decimal(v) for v in state.split(',')]==[2,2],state
    finally:
        must('begin; set local session_replication_role=replica; delete from warehouse_receipt_opening_balances_v4 where id='+lit(bid)+'; commit;')
    print('PASS saldo storico ambiguo: ricalcolo e ricezione bloccati, dati preservati')
def fingerprint_test():
    x=fixture('ddt-fingerprint',True)
    a=actor_call(ddt_confirm(x,2,4,uid()));assert a.returncode==0,a.stderr
    origin=must("select id from ddt_consegne where ddt_id="+lit(x['ddt'])+" and tipo='ingresso'")
    test=f"""begin; set local session_replication_role=replica;
    do $$ declare iniziale text; nuovo text; originale public.ddt_consegne%rowtype; begin
      select * into originale from public.ddt_consegne where id={lit(origin)};
      select public.warehouse_receipt_reconciliation_preview_v4({lit(AZ)})->>'source_hash' into iniziale;
      update public.ddt_consegne set unita_misura='cm' where id=originale.id;
      select public.warehouse_receipt_reconciliation_preview_v4({lit(AZ)})->>'source_hash' into nuovo;
      if nuovo=iniziale then raise exception 'Unità non inclusa nel fingerprint'; end if;
      update public.ddt_consegne set unita_misura=originale.unita_misura,movimento_id=gen_random_uuid() where id=originale.id;
      select public.warehouse_receipt_reconciliation_preview_v4({lit(AZ)})->>'source_hash' into nuovo;
      if nuovo=iniziale then raise exception 'Movimento non incluso nel fingerprint'; end if;
      update public.ddt_consegne set movimento_id=originale.movimento_id,stock_item_id=gen_random_uuid() where id=originale.id;
      select public.warehouse_receipt_reconciliation_preview_v4({lit(AZ)})->>'source_hash' into nuovo;
      if nuovo=iniziale then raise exception 'Articolo non incluso nel fingerprint'; end if;
      update public.ddt_consegne set destinazione='cantiere',warehouse_id=null,stock_item_id=null,movimento_id=null,order_id={lit(x['order'])} where id=originale.id;
      select public.warehouse_receipt_reconciliation_preview_v4({lit(AZ)})->>'source_hash' into nuovo;
      if nuovo=iniziale then raise exception 'Destinazione non inclusa nel fingerprint'; end if;
    end $$; rollback;"""
    must(test)
    print('PASS fingerprint: unità, movimento, stock e destinazione invalidano anteprima a quantità invariata')
def fingerprint_scans_saldi_test():
    x=fixture('fingerprint-scans-saldi')
    a=actor_call(receive(x,2,0,uid()));assert a.returncode==0,a.stderr
    a=actor_call(receive(x,1,2,uid()));assert a.returncode==0,a.stderr
    scans=must('select string_agg(id::text,\',\' order by id) from warehouse_oda_scan_receipts_v3 where purchase_order_id='+lit(x['po'])).split(',')
    assert len(scans)==2,scans
    # Cambia la provenienza delle scansioni senza cambiare il totale; la prova
    # usa rollback e non lascia alterazioni ai record, neppure nel clone.
    test=f"""begin; set local session_replication_role=replica;
    do $$ declare a text; b text; begin
      select warehouse_receipt_reconciliation_preview_v4({lit(AZ)})->>'source_hash' into a;
      update warehouse_oda_scan_receipts_v3 set quantity_received=quantity_received + case when id={lit(scans[0])} then 0.25 else -0.25 end where id in ({lit(scans[0])},{lit(scans[1])});
      select warehouse_receipt_reconciliation_preview_v4({lit(AZ)})->>'source_hash' into b;
      if a=b then raise exception 'Scansioni compensate non incluse nel fingerprint'; end if;
    end $$; rollback;"""
    must(test)
    bid1,bid2,recid1,recid2=uid(),uid(),uid(),uid()
    test=f"""begin; set local session_replication_role=replica;
    insert into warehouse_receipt_opening_balances_v4(id,company_id,purchase_order_item_id,quantity,recorded_quantity,documented_quantity,source_snapshot,source_hash,reconciliation_id)
      values({lit(bid1)},{lit(AZ)},{lit(x['poi'])},1,1,0,'{{}}'::jsonb,'qa',{lit(recid1)}),({lit(bid2)},{lit(AZ)},{lit(x['poi'])},2,2,0,'{{}}'::jsonb,'qa',{lit(recid2)});
    do $$ declare a text; b text; begin
      select warehouse_receipt_reconciliation_preview_v4({lit(AZ)})->>'source_hash' into a;
      update warehouse_receipt_opening_balances_v4 set quantity=case when id={lit(bid1)} then 1.5 else 1.5 end where id in ({lit(bid1)},{lit(bid2)});
      select warehouse_receipt_reconciliation_preview_v4({lit(AZ)})->>'source_hash' into b;
      if a=b then raise exception 'Saldi compensati non inclusi nel fingerprint'; end if;
    end $$; rollback;"""
    must(test)
    print('PASS fingerprint: scansioni e saldi compensati invalidano anteprima')
def fingerprint_origine_reso_test():
    x=fixture('fingerprint-origine-reso',True)
    a=actor_call(ddt_confirm(x,2,4,uid()));assert a.returncode==0,a.stderr
    origin=must("select id from ddt_consegne where ddt_id="+lit(x['ddt'])+" and tipo='ingresso'")
    a=actor_call(ddt_confirm(x,1,2,uid()));assert a.returncode==0,a.stderr
    origin2=must("select id from ddt_consegne where ddt_id="+lit(x['ddt'])+" and tipo='ingresso' and id<>"+lit(origin))
    ddt,row=uid(),uid()
    must("insert into ddt_ricezione(id,company_id,purchase_order_id,order_id,warehouse_id,numero_ddt,supplier_id,destinazione,data_ricezione) values("+','.join([lit(ddt),lit(AZ),lit(x['po']),lit(x['order']),lit(x['warehouse']),lit('QA-RESO-'+ddt),lit(x['supplier']),lit('magazzino'),'current_date'])+"); insert into ddt_righe(id,company_id,ddt_ricezione_id,descrizione,unita_misura,quantita,purchase_order_item_id) values("+','.join([lit(row),lit(AZ),lit(ddt),lit('QA-RESO'),lit('m'),'1',lit(x['poi'])])+");")
    rows=[{'riga_id':row,'quantita':1,'residuo_atteso':1,'tipo':'reso','destinazione':'magazzino','warehouse_id':x['warehouse'],'order_id':x['order'],'consegna_origine_id':origin}]
    a=actor_call('public.ddt_conferma_consegna('+','.join([lit(uid()),lit(ddt),lit(rows)])+')');assert a.returncode==0,a.stderr
    reso=must("select id from ddt_consegne where ddt_id="+lit(ddt)+" and tipo='reso'")
    must(f"""begin; set local session_replication_role=replica;
      do $$ declare a text; b text; begin
        select warehouse_receipt_reconciliation_preview_v4({lit(AZ)})->>'source_hash' into a;
        update ddt_consegne set consegna_origine_id={lit(origin2)} where id={lit(reso)};
        select warehouse_receipt_reconciliation_preview_v4({lit(AZ)})->>'source_hash' into b;
        if a=b then raise exception 'Origine del reso non inclusa nel fingerprint'; end if;
      end $$; rollback;""")
    print('PASS fingerprint: cambio fra due origini reso valide invalida anteprima')
def preview_race_test(kind):
    x=fixture('preview-'+kind,kind=='ddt')
    request=uid()
    def apply_old():
        return execute("begin; set local statement_timeout='10s'; create temp table qa_preview as select warehouse_receipt_reconciliation_preview_v4("+lit(AZ)+") p; select pg_sleep(1); select warehouse_receipt_reconciliation_apply_v4("+lit(AZ)+",(select p->>'source_hash' from qa_preview),"+lit(request)+"); commit;")
    if kind=='ddt':
        expr=ddt_confirm(x,1,4,uid())
    else:
        expr='public.warehouse_goods_receipt_v3('+','.join([lit(x['item']),lit(x['warehouse']),'1',lit('ok'),'null','null','null','null','null','null',lit(uid())])+')'
    a,b=parallel(apply_old,lambda:actor_call(expr))
    assert a.returncode!=0 and 'I dati sono cambiati' in a.stderr and b.returncode==0,(a.stderr,b.stderr)
    stato=must('select quantity::text||\',\'||(select count(*) from warehouse_movements where stock_item_id='+lit(x['stock'])+')::text from warehouse_stock where id='+lit(x['stock']))
    assert [Decimal(v) for v in stato.split(',')]==[1,1],stato
    print('PASS preview/'+kind+': nuova ricezione invalida il piano precedente; 1 m e 1 movimento')
def main():
    check_target()
    for test in (receipt_test,invoice_test,ddt_test): test()
    cross_test(True);cross_test(False)
    registro_test();legacy_test();documentale_test();saldo_storico_test();fingerprint_test();fingerprint_scans_saldi_test();fingerprint_origine_reso_test()
    preview_race_test('ddt');preview_race_test('goods')
if __name__=='__main__': main()
