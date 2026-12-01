"""Concorrenza fra fatture su un'unica ricezione nella sola copia locale."""
import unittest
from db import DbError,lit,sql
from load_history import COMPANY
import test_concurrency
from test_integrated import uid

class FatturaConcorrenza(test_concurrency.Concurrency):
 def test_due_fatture_non_superano_ricezione(self):
  f=self.f; receive_key=uid(); invoices=[uid(),uid()]; keys=[uid(),uid()]
  row=[{'stock_item_id':f.s,'oda_item_id':f.pi,'quantity':4,'expected_received':0,'serial_numbers':[]}]
  receive='public.warehouse_receive_oda_autonoma('+','.join([lit(f.po),lit(f.w),lit(row),'CURRENT_DATE',lit(receive_key),'NULL'])+')'
  try:
   self.call(receive)
   rec=sql('SELECT id::text FROM warehouse_oda_scan_receipts_v3 WHERE request_id='+lit(receive_key))
   lines=[{'numero_linea':1,'quantita':3,'unita_misura':'m','imponibile':60}]
   for inv in invoices:
    sql(f"INSERT INTO fatture_ricevute(id,company_id,cedente_ragione_sociale,numero_fattura,data_fattura,fornitore_id,righe) VALUES({lit(inv)},{lit(COMPANY)},'Fornitore test',{lit('QA-'+inv)},CURRENT_DATE,{lit(f.v)},{lit(lines)})")
   def expr(i):
    return 'public.fattura_collega_ricezione_autonoma('+','.join([lit(invoices[i]),lit('1'),lit(rec),'3',lit(keys[i]),'true'])+')'
   results=self.parallel(lambda:self.call(expr(0),.3),lambda:self.call(expr(1)))
   self.assertEqual(sum(isinstance(x,DbError) for x in results),1,str(results))
   self.assertTrue(any('PT409' in str(x) for x in results if isinstance(x,DbError)),str(results))
   state=sql(f"SELECT jsonb_build_object('fatturato',coalesce(sum(quantita),0),'quote',count(*)) FROM fattura_ricezione_autonoma_quote WHERE ricezione_id={lit(rec)}")
   self.assertEqual(state,{'fatturato':3,'quote':1})
   self.assertEqual(sql('SELECT quantity FROM warehouse_stock WHERE id='+lit(f.s)),4)
  finally:
   sql('DELETE FROM fattura_ricezione_autonoma_quote WHERE fattura_id IN ('+','.join(lit(x) for x in invoices)+')')
   sql('DELETE FROM warehouse_operation_requests WHERE company_id='+lit(COMPANY)+' AND request_id IN ('+','.join(lit(x) for x in keys)+')')
   sql('DELETE FROM fatture_ricevute WHERE id IN ('+','.join(lit(x) for x in invoices)+')')

if __name__ == '__main__':
 unittest.main(verbosity=2)
