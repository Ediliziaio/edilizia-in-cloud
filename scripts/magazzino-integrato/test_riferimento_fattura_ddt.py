"""Verifica il riferimento documentale solo nel clone QA locale contrassegnato."""
import prova_concorrenza_clone as qa

def verifica():
 qa.check_target(); x=qa.fixture('riferimento-fattura-ddt',True)
 key=qa.uid(); r=qa.actor_call(qa.receive(x,4,0,key)); assert r.returncode==0,r.stderr
 rec=qa.must('select id from warehouse_oda_scan_receipts_v3 where request_id='+qa.lit(key))
 invoices=[qa.uid(),qa.uid()]
 for inv in invoices:
  lines=[{'numero_linea':1,'quantita':4,'unita_misura':'m','imponibile':80}]
  qa.must('insert into fatture_ricevute(id,company_id,cedente_ragione_sociale,numero_fattura,data_fattura,fornitore_id,righe) values('+','.join([qa.lit(inv),qa.lit(qa.AZ),qa.lit('Fornitore QA'),qa.lit('QA-'+inv),'current_date',qa.lit(x['supplier']),qa.lit(lines)])+')')
 expr='public.fattura_collega_ricezione_autonoma('+','.join([qa.lit(invoices[0]),qa.lit('1'),qa.lit(rec),'4',qa.lit(qa.uid()),'true'])+')'
 r=qa.actor_call(expr);assert r.returncode==0,r.stderr
 link='public.ricezione_autonoma_collega_ddt('+','.join([qa.lit(x['ddt']),qa.lit(x['row']),qa.lit(rec),'4','4','4',qa.lit(qa.uid())])+')'
 r=qa.actor_call(link);assert r.returncode==0,r.stderr
 def documento(invoice):
  return 'insert into fattura_ddt(company_id,fattura_ricevuta_id,numero_ddt,data_ddt,ddt_ricezione_id,origine) values('+','.join([qa.lit(qa.AZ),qa.lit(invoice),qa.lit('QA-'+x['ddt']),'current_date',qa.lit(x['ddt']),qa.lit('manuale')])+')'
 r=qa.execute(documento(invoices[1]));assert r.returncode!=0 and 'PT409' in r.stderr,r.stderr
 qa.must(documento(invoices[0]))
 doppia='insert into ddt_valorizzazioni(company_id,ddt_id,riga_id,fattura_id,quantita,prezzo_unitario,origine) values('+','.join([qa.lit(qa.AZ),qa.lit(x['ddt']),qa.lit(x['row']),qa.lit(invoices[0]),'4','20',qa.lit('manuale')])+')'
 r=qa.execute(doppia);assert r.returncode!=0 and 'PT409' in r.stderr,r.stderr
 stato=qa.must('select quantity::text||\',\'||unit_cost::text||\',\'||(select count(*) from warehouse_movements where stock_item_id='+qa.lit(x['stock'])+')::text from warehouse_stock where id='+qa.lit(x['stock']))
 assert stato=='4,20.0000,1',stato
 print('PASS riferimento documentale: stessa fattura ammessa; altra fattura e seconda valorizzazione respinte; un solo movimento')

if __name__=='__main__':verifica()
