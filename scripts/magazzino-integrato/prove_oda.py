"""Verifica degli ordini sul solo database locale temporaneo."""
from concurrent.futures import ThreadPoolExecutor
import prova_concorrenza_clone as qa
from laboratorio_ciclo import estratto

def prerequisiti():
    return '\n'.join(['begin;', estratto(20280921153700,133,136), estratto(20290528113100,1,4).replace('ADD COLUMN ', 'ADD COLUMN IF NOT EXISTS '),
        estratto(20281107090000,1123,1198), estratto(20281222210000), estratto(20290420110000,69,91),
        estratto(20290528113100,122,140),'END $migrazione$;', 'commit;'])

def verifica(rpc):
    x=qa.fixture('oda')
    qa.must(f"""begin;
        update warehouse_stock set quantity=70, quantity_reserved=70 where id='{x["stock"]}';
        update order_items set quantity=100, supplier_id='{x["supplier"]}',warehouse_supply_quantity=70,
          status='da_ordinare', prezzo_da_definire=false where id='{x["item"]}';
        update purchase_order_items set quantity=20 where id='{x["poi"]}';
        commit;""")
    def crea(n):
        return rpc('crea_oda_materiali_atomica',dict(p_company_id=qa.AZ,p_order_id=x['order'],p_supplier_id=x['supplier'],
            p_righe=[dict(order_item_id=x['item'],description='QA-CONCORRENZA',quantity=n,unit_of_measure='m',
            unit_price=10,vat_rate=22,discount_percent=0,price_pending=False)]),attesi=(200,400))
    def respinto(r):
        assert r.get('code')=='P0001' and 'coperture' in r['message'],r
    respinto(crea(11))
    with ThreadPoolExecutor(2) as pool:
        risultati=list(pool.map(crea,[10,10]))
    assert sum('poId' in r for r in risultati)==1,risultati
    respinto(next(r for r in risultati if 'poId' not in r))
    respinto(crea(10))
    assert qa.must(f"""select count(*)=2 and sum(quantity)=30 from purchase_order_items
        where order_item_id='{x["item"]}'""")=='t'
    assert qa.must(f"select count(*) from warehouse_movements where stock_item_id='{x['stock']}'")=='0'
    print('PASS 79 due richieste concorrenti sul residuo di 10, una sola bozza, nessun movimento')
    def bozza(po,n):
        assert qa.must(f"""select count(*)=1 and bool_and(p.status='bozza' and p.company_id='{qa.AZ}'
            and p.order_id='{x["order"]}' and p.supplier_id='{x["supplier"]}' and i.order_item_id='{x["item"]}'
            and i.quantity={n} and i.unit_price=10 and i.unit_of_measure='m')
            from purchase_orders p join purchase_order_items i on p.id=i.purchase_order_id
            where p.id='{po}'""")=='t'
    bozza(next(r['poId'] for r in risultati if 'poId' in r),10)
    print('PASS 68/72/78 100 meno 70 riservati e 20 ordinati, 11 respinti, bozza da 10 a 10 euro')
    qa.must(f"update purchase_orders set status='annullato' where id='{x['po']}'")
    respinto(crea(21))
    bozza(crea(20)['poId'],20)
    respinto(crea(1))
    print('PASS 76 annullato ordine da 20, accettati di nuovo esattamente 20')
    for scorta,annulla,residuo in [(20,True,80),(30,False,50),(100,True,0)]:
        x=qa.fixture('scorta'+str(scorta))
        stato='annullato' if annulla else 'confermato'
        qa.must(f"""begin;
            update warehouse_stock set quantity={scorta}, quantity_reserved={scorta} where id='{x["stock"]}';
            update order_items set quantity=100, supplier_id='{x["supplier"]}',warehouse_supply_quantity={scorta},
              status='da_ordinare', prezzo_da_definire=false where id='{x["item"]}';
            update purchase_order_items set quantity=20 where id='{x["poi"]}';
            update purchase_orders set status='{stato}' where id='{x["po"]}';
            commit;""")
        respinto(crea(residuo+1))
        if residuo:
            bozza(crea(residuo)['poId'],residuo)
            respinto(crea(1))
        assert qa.must(f"""select quantity={scorta} and quantity_reserved={scorta} from warehouse_stock
             where id='{x["stock"]}'""")=='t'
        print('PASS scorta',scorta,'ordine da 20',stato,'residuo',residuo,'giacenza e riserva invariate')
