"""Verifica sul database effimero con le RPC eseguite dal ruolo applicativo."""
import json
import prova_concorrenza_clone as qa

def verifica():
    assert qa.must("select current_database()||'|'||current_setting('data_directory')") == 'eic_lotto_erp|/tmp/pg'
    qa.must("create schema eic_test_sequenza;create table eic_test_sequenza.scenari(po_id uuid primary key,nome text)")
    x = qa.fixture('rendiconto')
    stock = x['stock']
    qa.must(f"update warehouse_stock set quantity=100 where id='{stock}'")
    r = dict(categoria='materiale', descrizione='Tubo', unita='m', quantita=20, prezzo_unitario=25,
             prezzo_a_mano=True, prelievo_stock_id=stock, consumo_id=qa.uid())
    p = dict(order_id=x['order'], data='2026-10-14', righe=[r])

    def salva():
        return 'public.rendiconto_giornaliero_salva('+qa.lit(p)+')'

    def ok(expr):
        result = qa.actor_call(expr)
        assert not result.returncode, result.stderr

    def saldo(q,n):
        assert qa.must(f"""select (select quantity={q} from warehouse_stock where id='{stock}')
          and (select count(*)={n} and coalesce(sum(case when movement_type='scarico' then quantity else -quantity end),0)={100-q}
            and coalesce(sum(case when movement_type='scarico' then quantity else -quantity end * unit_cost),0)={10*(100-q)}
            from warehouse_movements where consumo_id='{r['consumo_id']}')""") == 't',(q,n)

    ok(salva())
    doc = qa.must(f"select id from rendiconti_giornalieri where order_id='{x['order']}'")
    p['id'] = doc
    def leggi():
        p['righe_viste']=[qa.must(f"select id from appalto_rendiconto_righe where rendiconto_giornaliero_id='{doc}'")]
    saldo(100,0)
    conferma=f"public.rendiconto_giornaliero_conferma('{doc}')"
    ok(conferma)
    ok(conferma)
    saldo(80,1)
    leggi()
    r['quantita']=15
    ok(salva())
    saldo(85,2)
    assert qa.must(f"select costo_interno=150 and prezzo_unitario=25 from appalto_rendiconto_righe where rendiconto_giornaliero_id='{doc}'")=='t'
    stato=json.loads(qa.must(f"select public.warehouse_return_state_v2('{x['order']}','{stock}',null)"))
    print("Resi",stato['issued'],stato['returned'],stato['used'],stato['remaining'])
    assert (stato['issued'],stato['returned'],stato['used'],stato['remaining'])==(20,5,15,0)
    assert 'PT409' in qa.actor_call(salva()).stderr
    leggi()
    for modifica,errore in [({'quantita':101},'insufficiente'),({'unita':'kg'},'misura'),({'da_rapportino_id':qa.uid()},'due volte')]:
        p['righe']=[{**r,**modifica}]
        failed=qa.actor_call(salva())
        assert failed.returncode and errore in failed.stderr,failed.stderr
        saldo(85,2)
    p['righe']=[r]
    primo,secondo=qa.parallel(lambda:qa.actor_call(salva(),0.6), lambda:qa.actor_call(salva()))
    assert sum(not a.returncode for a in (primo,secondo))==1 and 'PT409' in primo.stderr+secondo.stderr
    saldo(85,2)
    print("PASS costo interno 150, prezzo cliente 25, reso ulteriore zero, conflitto due salvataggi")
    ok(f"public.rendiconto_giornaliero_riapri('{doc}')")
    saldo(100,3)
    ok(f"public.rendiconto_giornaliero_annulla('{doc}')")
    saldo(100,3)
    qa.must("drop table eic_test_sequenza.scenari;drop schema eic_test_sequenza")
    print("PASS 64 bozza, conferma ripetuta, 20→15, conflitto, disponibilità e unità, riapertura, annullamento")
