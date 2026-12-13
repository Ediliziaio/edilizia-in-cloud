"""PostgREST nel namespace di rete isolato del laboratorio. Nessuna porta pubblicata."""
import base64
import hashlib
import hmac
import json
import secrets
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
import prova_concorrenza_clone as qa
from load_history import DENIED, VIEWER


def firma(secret, actor):
    def enc(raw):
        return base64.urlsafe_b64encode(raw).decode().rstrip('=')
    token = enc(b'{"alg":"HS256","typ":"JWT"}') + '.' + enc(json.dumps(
        dict(sub=actor, role='authenticated', exp=int(time.time())+180)).encode())
    return token + '.' + enc(hmac.new(secret.encode(), token.encode(), hashlib.sha256).digest())


def verifica(container):
    assert qa.must("select current_database()||'|'||current_setting('data_directory')") == 'eic_lotto_erp|/tmp/pg'
    secret = secrets.token_hex(32)
    qa.must("""create role api_lotto login noinherit;
        grant authenticated,anon to api_lotto;
        create schema if not exists eic_test_sequenza;
        create table if not exists eic_test_sequenza.scenari(po_id uuid primary key,nome text);""")
    # Ripristina il solo indice storico della produzione, senza la bonifica dei dati.
    import laboratorio_ciclo as lab
    indice = lab.estratto(20270616160000).split("CREATE UNIQUE INDEX IF NOT EXISTS ux_fatture_ricevute_natural")[-1]
    qa.must("CREATE UNIQUE INDEX IF NOT EXISTS ux_fatture_ricevute_natural"+indice)
    server = container+'-api'
    subprocess.run(['docker','run','--rm','--pull=never','-d','--name',server,
        '--network','container:'+container,'-e','PGRST_SERVER_HOST=127.0.0.1',
        '-e','PGRST_DB_URI=postgres://api_lotto@127.0.0.1:55439/eic_lotto_erp',
        '-e','PGRST_DB_ANON_ROLE=anon','-e','PGRST_JWT_SECRET='+secret,
        'postgrest/postgrest:v14.5'],check=True,stdout=subprocess.DEVNULL)

    def rpc(name, payload, actor=qa.ADMIN, attesi=(200,)):
        result = subprocess.run(['docker','exec','-i',container,'curl','-sS','--max-time','12',
            '-w','\n%{http_code}',
            '-H','Content-Type: application/json','-H','X-Azienda-Scheda: '+qa.AZ,
            '-H','Authorization: Bearer '+firma(secret,actor),'--data-binary','@-',
            'http://127.0.0.1:3000/rpc/'+name],input=json.dumps(payload),capture_output=True,text=True)
        assert not result.returncode, result.stderr
        body, status = result.stdout.rsplit('\n',1)
        assert int(status) in attesi, (name,status,body[:300])
        return json.loads(body or 'null')

    try:
        for _ in range(25):
            ready=subprocess.run(['docker','exec',container,'curl','-s','-o','/dev/null','-w','%{http_code}',
                                  'http://127.0.0.1:3000/'],text=True,capture_output=True)
            if ready.stdout=='200':
                break
            time.sleep(.4)
        else:
            raise RuntimeError('PostgREST non pronto '+ready.stdout)
        ciclo(rpc)
    finally:
        subprocess.run(['docker','stop','-t','2',server],check=True,capture_output=True)


def ciclo(rpc):
    x = qa.fixture('http', True)
    order, stock, doc = x['order'],x['stock'],x['ddt']
    qa.must(f"update warehouse_stock set quantity=100 where id='{stock}'")
    r = dict(categoria='materiale', descrizione='Tubo', unita='m', quantita=20, prezzo_unitario=25,
             prezzo_a_mano=True, prelievo_stock_id=stock, consumo_id=qa.uid())
    data = dict(order_id=order,data='2026-10-10',righe=[r])
    salva='rendiconto_giornaliero_salva'
    for actor in [DENIED,VIEWER]:
        rpc(salva,dict(p=data),actor,(403,))
    rid=rpc(salva,dict(p=data))
    assert qa.must(f"select count(*) from rendiconti_giornalieri where order_id='{order}'")=='1'
    def conferma():
        return rpc('rendiconto_giornaliero_conferma',dict(p_id=rid))
    with ThreadPoolExecutor(2) as pool:
        futures=[pool.submit(conferma) for _ in range(2)]
        assert all(f.result()['stato']=='confermato' for f in futures)
    assert qa.must(f"select quantity=80 from warehouse_stock where id='{stock}'")=='t'
    assert qa.must(f"select count(*) from warehouse_movements where rendiconto_id='{rid}'")=='1'
    print('PASS HTTP doppia conferma simultanea, permessi, consumo 20 e saldo 80')
    qa.must(f"""update ddt_ricezione set destinazione='cantiere',warehouse_id=null where id='{doc}';
        update order_items set quantity=100 where id='{x['item']}';
        update purchase_order_items set quantity=100 where id='{x['poi']}';
        update ddt_righe set quantita=100 where id='{x['row']}'""")
    righe=[dict(riga_id=x['row'],quantita=100,residuo_atteso=100,destinazione='cantiere',
                order_id=order,order_item_id=x['item'])]
    payload=dict(p_id=qa.uid(),p_ddt=doc,p_righe=righe)
    with ThreadPoolExecutor(2) as pool:
        invii=[pool.submit(rpc,'ddt_conferma_consegna',payload) for _ in range(2)]
        for invio in invii:
            invio.result()
    print("PASS 80 due conferme DDT HTTP simultanee")
    assert qa.must(f"select count(*) from ddt_consegne where ddt_id='{doc}'")=='1'
    materiali=[dict(nome='QA-CONCORRENZA',quantita=30,unita='m',order_item_id=x['item'],provenienza='cantiere')]
    rapporto=qa.uid()
    qa.must(f"""insert into campo_rapportini(id,company_id,order_id,role_type,data_lavoro,stato,materiali_usati)
        values('{rapporto}','{qa.AZ}','{order}','employee','2026-10-11','approvato',{qa.lit(materiali)})""")
    bozze=[rpc('rendiconto_giornaliero_del_giorno',dict(p_order_id=order,p_data='2026-10-11'))['id'] for _ in range(2)]
    assert bozze[0]==bozze[1]
    assert qa.must(f"select count(*)=1 and sum(quantita)=30 from appalto_rendiconto_righe where da_rapportino_id='{rapporto}' and categoria='materiale'")=='t'
    saldo=rpc('saldi_materiali_cantiere',dict(p_order_id=order))
    assert saldo==[dict(riga=x['item'],consegnati=100,usati=30,rientrati=0,disponibili=70)],saldo
    assert qa.must(f"select quantity=80 from warehouse_stock where id='{stock}'")=='t'
    print('PASS HTTP consegna diretta 100, uso 30, residuo 70, deposito invariato e una bozza da rapportino')
    fatture(x, rpc)


def valorizza_xml(x, rpc, quantita, prezzo):
    """Importazione nel DB del lotto. Le associazioni al DDT sono predisposte come in bimestre.py."""
    assert qa.must("select current_database()||'|'||current_setting('data_directory')") == 'eic_lotto_erp|/tmp/pg'
    doc, ordine, iva = x['ddt'], x['order'], '22222222220'
    fid = qa.uid()
    data = qa.must("select current_date::text")
    xml=f"""<FatturaElettronica><FatturaElettronicaBody><DatiGenerali>
    <DatiGeneraliDocumento><TipoDocumento>TD01</TipoDocumento><Divisa>EUR</Divisa></DatiGeneraliDocumento>
    <DatiDDT><NumeroDDT>QA-{doc}</NumeroDDT><DataDDT>{data}</DataDDT><RiferimentoNumeroLinea>1</RiferimentoNumeroLinea></DatiDDT>
    </DatiGenerali><DatiBeniServizi><DettaglioLinee><NumeroLinea>1</NumeroLinea><Descrizione>QA-CONCORRENZA</Descrizione>
    <Quantita>{quantita}</Quantita><UnitaMisura>m</UnitaMisura><PrezzoUnitario>{prezzo}</PrezzoUnitario><PrezzoTotale>{quantita*prezzo}</PrezzoTotale>
    <AliquotaIVA>22</AliquotaIVA></DettaglioLinee></DatiBeniServizi></FatturaElettronicaBody></FatturaElettronica>"""
    servizio = """begin;set local request.jwt.claims='{"role":"service_role"}';"""
    colonne="company_id,cedente_ragione_sociale,cedente_piva,numero_fattura,data_fattura,fornitore_id,xml_raw"
    qa.must(f"""update suppliers set vat_number='{iva}' where id='{x['supplier']}';
        {servizio}
        insert into fatture_ricevute(id,{colonne}) values('{fid}','{qa.AZ}','QA','{iva}','QA-{fid}',current_date,'{x['supplier']}',{qa.lit(xml)});
        insert into fattura_ddt(company_id,fattura_ricevuta_id,numero_ddt,data_ddt,ddt_ricezione_id,origine)
        values('{qa.AZ}','{fid}','QA-{doc}',current_date,'{doc}','manuale');
        commit;""")
    for i in range(2):
        esito=rpc('ddt_prezzi_dal_collegamento',dict(p_fattura=fid,p_ddt=doc))
        if i:
            assert esito['righe_prezzate']==0
        else:
            assert esito['stato'] in ('aggiornata','confermata')
    return fid, servizio, colonne, iva


def fatture(x, rpc):
    ordine=x['order']
    fid, servizio, colonne, iva=valorizza_xml(x,rpc,100,10)
    assert qa.must(f"select count(*)=1 and sum(prezzo_unitario*quantita)=1000 from ddt_valorizzazioni where fattura_id='{fid}'")=='t'
    assert rpc('saldi_materiali_cantiere',dict(p_order_id=ordine))[0]['disponibili']==70
    print("PASS HTTP fattura successiva al consumo, costo 1000 una volta, saldo 70")
    replica=qa.execute(f"""{servizio} insert into fatture_ricevute(id,{colonne})
        select gen_random_uuid(),{colonne} from fatture_ricevute where id='{fid}';commit;""")
    assert replica.returncode and '23505' in replica.stderr,replica.stderr
    lotto=f"""{servizio} with aggiunte as (
      insert into fatture_ricevute(id,{colonne})
      select gen_random_uuid(),'{qa.AZ}','QA','{iva}','QA-BULK-'||n,current_date,'{x['supplier']}',
        '<FatturaElettronica><FatturaElettronicaBody><DatiGenerali><DatiGeneraliDocumento><TipoDocumento>TD01</TipoDocumento><Numero>'||n||
        '</Numero></DatiGeneraliDocumento></DatiGenerali></FatturaElettronicaBody></FatturaElettronica>'
        from (select generate_series(1,1000) n union all select generate_series(1,100)) invii on conflict do nothing returning id)
      select count(*) from aggiunte;commit;"""
    assert qa.must(lotto.replace('commit;', 'rollback;'))=='1000'
    assert qa.must(lotto)=='1000'
    assert qa.must(lotto)=='0'
    assert qa.must(f"""select count(*)=1000 from fatture_ricevute where fornitore_id='{x['supplier']}' and numero_fattura like 'QA-BULK-%'""")=='t'
    assert qa.must(f"select quantity=80 from warehouse_stock where id='{x['stock']}'")=='t'
    print('PASS 14/84/91 duplicato con nuovo UUID respinto, interruzione e ripresa del lotto 1100 invii, 1000 poi 0')
