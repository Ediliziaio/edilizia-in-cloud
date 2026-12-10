"""Una fattura XML e due DDT, esclusivamente nel clone QA locale marcato."""
import json
import prova_concorrenza_clone as qa

qa.ARGS[-1] = 'eic_materiali_ui_test'
assert qa.must("select current_database()||'|'||inet_server_addr()::text||'|'||inet_server_port()") == 'eic_materiali_ui_test|127.0.0.1/32|55439'
assert qa.must("select count(*) from eic_test_sequenza.marker where id='ciclo-materiali-isolato-20261201'") == '1'
x = qa.fixture('xml-multi-ddt', True)
ddt2, row2, invoice = qa.uid(), qa.uid(), qa.uid()
qa.must('update suppliers set vat_number=\'00000000000\' where id='+qa.lit(x['supplier']))
qa.must('update ddt_righe set quantita=2 where id='+qa.lit(x['row']))
qa.must('insert into ddt_ricezione(id,company_id,purchase_order_id,order_id,warehouse_id,numero_ddt,supplier_id,destinazione,data_ricezione) values('+','.join(map(qa.lit,[ddt2,qa.AZ,x['po'],x['order'],x['warehouse'],'QA-'+ddt2,x['supplier'],'magazzino']))+',current_date)')
qa.must('insert into ddt_righe(id,company_id,ddt_ricezione_id,descrizione,unita_misura,quantita,purchase_order_item_id) values('+','.join(map(qa.lit,[row2,qa.AZ,ddt2,'QA-CONCORRENZA','m']))+',2,'+qa.lit(x['poi'])+')')
for i, (ddt, row) in enumerate(((x['ddt'],x['row']),(ddt2,row2))):
 key=qa.uid(); r=qa.actor_call(qa.receive(x,2,i*2,key)); assert r.returncode==0,r.stderr
 rec=qa.must('select id from warehouse_oda_scan_receipts_v3 where request_id='+qa.lit(key))
 expr='public.ricezione_autonoma_collega_ddt('+','.join([qa.lit(ddt),qa.lit(row),qa.lit(rec),'2','2','2',qa.lit(qa.uid())])+')'
 r=qa.actor_call(expr); assert r.returncode==0,r.stderr
refs=''.join('<DatiDDT><NumeroDDT>QA-'+d+'</NumeroDDT><DataDDT>'+qa.must('select current_date::text')+'</DataDDT><RiferimentoNumeroLinea>'+str(i+1)+'</RiferimentoNumeroLinea></DatiDDT>' for i,d in enumerate((x['ddt'],ddt2)))
lines=''.join('<DettaglioLinee><NumeroLinea>'+str(i+1)+'</NumeroLinea><Descrizione>QA-CONCORRENZA</Descrizione><Quantita>2</Quantita><UnitaMisura>m</UnitaMisura><PrezzoUnitario>'+str(price)+'</PrezzoUnitario><PrezzoTotale>'+str(price*2)+'</PrezzoTotale><AliquotaIVA>22</AliquotaIVA></DettaglioLinee>' for i,price in enumerate((20,30)))
xml='<FatturaElettronica><FatturaElettronicaBody><DatiGenerali><DatiGeneraliDocumento><TipoDocumento>TD01</TipoDocumento><Divisa>EUR</Divisa></DatiGeneraliDocumento>'+refs+'</DatiGenerali><DatiBeniServizi>'+lines+'</DatiBeniServizi></FatturaElettronicaBody></FatturaElettronica>'
qa.must('begin; set local request.jwt.claims='+qa.lit(json.dumps({'role':'service_role'}))+'; insert into fatture_ricevute(id,company_id,cedente_ragione_sociale,cedente_piva,numero_fattura,data_fattura,fornitore_id,xml_raw) values('+','.join([qa.lit(invoice),qa.lit(qa.AZ),qa.lit('Fornitore QA'),qa.lit('00000000000'),qa.lit('QA-'+invoice),'current_date',qa.lit(x['supplier']),qa.lit(xml)])+'); commit;')
for ddt in (x['ddt'],ddt2):
 qa.must('insert into fattura_ddt(company_id,fattura_ricevuta_id,numero_ddt,data_ddt,ddt_ricezione_id,origine) values('+','.join([qa.lit(qa.AZ),qa.lit(invoice),qa.lit('QA-'+ddt),'current_date',qa.lit(ddt),qa.lit('manuale')])+')')
def prezzo(ddt, hold=0):
 return qa.actor_call('public.ddt_prezzi_dal_collegamento('+qa.lit(invoice)+','+qa.lit(ddt)+')',hold)
a,b=qa.parallel(lambda:prezzo(x['ddt'],1),lambda:prezzo(x['ddt']))
assert a.returncode==b.returncode==0,(a.stderr,b.stderr)
counts=sorted(json.loads(r.stdout.splitlines()[0])['righe_prezzate'] for r in (a,b))
assert counts==[0,1],counts
for i, ddt in enumerate((ddt2, x['ddt'], ddt2)):
 r=prezzo(ddt); assert r.returncode==0,r.stderr
 result=json.loads(r.stdout.splitlines()[0]); assert result['stato'] in ('aggiornata','confermata'),result
 assert result['righe_prezzate']==(1 if i==0 else 0),result
state=qa.must('select quantity::text||\',\'||unit_cost::text||\',\'||prezzo_da_definire::text||\',\'||(select count(*) from warehouse_movements where stock_item_id='+qa.lit(x['stock'])+')::text||\',\'||(select count(*) from ddt_valorizzazioni where fattura_id='+qa.lit(invoice)+')::text from warehouse_stock where id='+qa.lit(x['stock']))
assert state=='4,25.0000,false,2,2',state
res=qa.actor_call('(select json_agg(x) from public.oda_fatture_ricezioni_riepilogo('+qa.lit(x['po'])+') x)')
assert res.returncode==0,res.stderr
riepilogo=json.loads(res.stdout.splitlines()[0]); assert len(riepilogo)==1 and riepilogo[0]['fattura_id']==invoice and float(riepilogo[0]['imponibile'])==100 and not riepilogo[0]['da_verificare'],riepilogo
print('PASS una fattura XML, due DDT e retry: 4 m, due movimenti, costo medio 25, due valorizzazioni')
