"""Arrivo, fattura e DDT tardivo nella copia locale integrata; rollback finale.

Richiede le proposte di ricezione autonoma, riconciliazione e valorizzazione.
Il database e la connessione sono vincolati da db.py alla sola copia locale.
"""
import unittest,uuid
from db import lit
import test_integrated
from load_history import ADMIN,VIEWER,DENIED

def uid(): return str(uuid.uuid4())
class FatturaDemo(unittest.TestCase):
 def test_ricezione_fattura_retry_senza_duplicati(self):
  f=test_integrated.Integrated();f.setUp();inv=uid();receive_key=uid();invoice_key=uid(); ddt=uid(); riga=uid(); ddt_key=uid()
  row=[{'stock_item_id':f.s,'oda_item_id':f.pi,'quantity':4,'expected_received':0,'serial_numbers':[]}]
  receive='public.warehouse_receive_oda_autonoma('+','.join([lit(f.po),lit(f.w),lit(row),'CURRENT_DATE',lit(receive_key),'NULL'])+')'
  lines=[{'numero_linea':1,'quantita':4,'unita_misura':'m','imponibile':80}]
  invsql=f"INSERT INTO fatture_ricevute(id,company_id,cedente_ragione_sociale,numero_fattura,data_fattura,fornitore_id,righe) VALUES({lit(inv)},{lit(test_integrated.COMPANY)},'Fornitore test',{lit('QA-'+inv)},'2026-11-30',{lit(f.v)},{lit(lines)});"
  f.setup+=invsql
  f.setup+=f"INSERT INTO ddt_ricezione(id,company_id,purchase_order_id,warehouse_id,numero_ddt,supplier_id) VALUES({lit(ddt)},{lit(test_integrated.COMPANY)},{lit(f.po)},{lit(f.w)},'DDT-TEST',{lit(f.v)});INSERT INTO ddt_righe(id,company_id,ddt_ricezione_id,descrizione,unita_misura,quantita,purchase_order_item_id) VALUES({lit(riga)},{lit(test_integrated.COMPANY)},{lit(ddt)},'Posizione test','m',4,{lit(f.pi)});"
  call='public.fattura_collega_ricezione_autonoma('+','.join([lit(inv),lit('1'),'(SELECT id FROM qa_rec)','4',lit(invoice_key),'true'])+')'
  duplicate='public.fattura_collega_ricezione_autonoma('+','.join([lit(inv),lit('1'),'(SELECT id FROM qa_rec)','4',lit(uid()),'true'])+')'
  guard="DO $$BEGIN BEGIN PERFORM "+duplicate+";RAISE EXCEPTION 'Doppia imputazione consentita';EXCEPTION WHEN SQLSTATE 'PT409' THEN NULL;END;END $$"
  link='public.ricezione_autonoma_collega_ddt('+','.join([lit(ddt),lit(riga),'(SELECT id FROM qa_rec)','4','4','4',lit(ddt_key)])+')'
  retrieve=';RESET ROLE;CREATE TEMP TABLE qa_rec AS SELECT id FROM warehouse_oda_scan_receipts_v3 WHERE request_id='+lit(receive_key)+';GRANT SELECT ON qa_rec TO authenticated;'+f.context(ADMIN)
  result=f.case('SELECT '+receive+retrieve+'SELECT '+call+';SELECT '+call+';'+guard+';SELECT '+link+';SELECT '+link+f";RESET ROLE;SELECT jsonb_build_object('stock',(SELECT quantity FROM warehouse_stock WHERE id={lit(f.s)}),'prezzo',(SELECT unit_cost FROM warehouse_stock WHERE id={lit(f.s)}),'movimenti',(SELECT count(*) FROM warehouse_movements WHERE stock_item_id={lit(f.s)}),'quote',(SELECT count(*) FROM fattura_ricezione_autonoma_quote WHERE fattura_id={lit(inv)}),'quantita',(SELECT sum(quantita) FROM fattura_ricezione_autonoma_quote WHERE fattura_id={lit(inv)}),'quote_ddt',(SELECT count(*) FROM ricezione_autonoma_ddt_quote WHERE ddt_riga_id={lit(riga)}))", ADMIN)
  self.assertEqual(result,{'stock':4,'prezzo':20,'movimenti':1,'quote':1,'quantita':4,'quote_ddt':1})

 def test_fattura_parziale_non_valorizza_il_residuo(self):
  f=test_integrated.Integrated();f.setUp();inv=uid();receive_key=uid();invoice_key=uid()
  row=[{'stock_item_id':f.s,'oda_item_id':f.pi,'quantity':4,'expected_received':0,'serial_numbers':[]}]
  receive='public.warehouse_receive_oda_autonoma('+','.join([lit(f.po),lit(f.w),lit(row),'CURRENT_DATE',lit(receive_key),'NULL'])+')'
  lines=[{'numero_linea':1,'quantita':2,'unita_misura':'m','imponibile':40}]
  f.setup+=f"INSERT INTO fatture_ricevute(id,company_id,cedente_ragione_sociale,numero_fattura,data_fattura,fornitore_id,righe) VALUES({lit(inv)},{lit(test_integrated.COMPANY)},'Fornitore test',{lit('QA-'+inv)},CURRENT_DATE,{lit(f.v)},{lit(lines)});"
  retrieve=';RESET ROLE;CREATE TEMP TABLE qa_rec AS SELECT id FROM warehouse_oda_scan_receipts_v3 WHERE request_id='+lit(receive_key)+';GRANT SELECT ON qa_rec TO authenticated;'+f.context(ADMIN)
  call='public.fattura_collega_ricezione_autonoma('+','.join([lit(inv),lit('1'),'(SELECT id FROM qa_rec)','2',lit(invoice_key),'true'])+')'
  result=f.case('SELECT '+receive+retrieve+'SELECT '+call+f";RESET ROLE;SELECT jsonb_build_object('stock',(SELECT quantity FROM warehouse_stock WHERE id={lit(f.s)}),'prezzo',(SELECT unit_cost FROM warehouse_stock WHERE id={lit(f.s)}),'prezzo_da_definire',(SELECT prezzo_da_definire FROM warehouse_stock WHERE id={lit(f.s)}),'movimenti',(SELECT count(*) FROM warehouse_movements WHERE stock_item_id={lit(f.s)}),'fatturato',(SELECT sum(quantita) FROM fattura_ricezione_autonoma_quote WHERE fattura_id={lit(inv)}))", ADMIN)
  self.assertEqual(result,{'stock':4,'prezzo':10,'prezzo_da_definire':True,'movimenti':1,'fatturato':2})

 def test_periodo_chiuso_non_rivaluta_movimento(self):
  f=test_integrated.Integrated();f.setUp();inv=uid();receive_key=uid();invoice_key=uid()
  row=[{'stock_item_id':f.s,'oda_item_id':f.pi,'quantity':4,'expected_received':0,'serial_numbers':[]}]
  receive='public.warehouse_receive_oda_autonoma('+','.join([lit(f.po),lit(f.w),lit(row),'CURRENT_DATE',lit(receive_key),'NULL'])+')'
  lines=[{'numero_linea':1,'quantita':4,'unita_misura':'m','imponibile':80}]
  f.setup+=f"INSERT INTO fatture_ricevute(id,company_id,cedente_ragione_sociale,numero_fattura,data_fattura,fornitore_id,righe) VALUES({lit(inv)},{lit(test_integrated.COMPANY)},'Fornitore test',{lit('QA-'+inv)},CURRENT_DATE,{lit(f.v)},{lit(lines)});INSERT INTO contabilita_esercizi(company_id,anno,chiuso_il) VALUES({lit(test_integrated.COMPANY)},EXTRACT(YEAR FROM CURRENT_DATE)::integer,now());"
  retrieve=';RESET ROLE;CREATE TEMP TABLE qa_rec AS SELECT id FROM warehouse_oda_scan_receipts_v3 WHERE request_id='+lit(receive_key)+';GRANT SELECT ON qa_rec TO authenticated;'+f.context(ADMIN)
  call='public.fattura_collega_ricezione_autonoma('+','.join([lit(inv),lit('1'),'(SELECT id FROM qa_rec)','4',lit(invoice_key),'true'])+')'
  result=f.case('SELECT '+receive+retrieve+'SELECT '+call+f";RESET ROLE;SELECT jsonb_build_object('stock',(SELECT quantity FROM warehouse_stock WHERE id={lit(f.s)}),'prezzo',(SELECT unit_cost FROM warehouse_stock WHERE id={lit(f.s)}),'sospeso',(SELECT costo_ricalcolo_sospeso FROM warehouse_stock WHERE id={lit(f.s)}),'movimenti',(SELECT count(*) FROM warehouse_movements WHERE stock_item_id={lit(f.s)}))", ADMIN)
  self.assertEqual(result['stock'],4);self.assertEqual(result['prezzo'],10);self.assertEqual(result['movimenti'],1)
  self.assertIn('periodo chiuso',result['sospeso'])

 def test_lettore_e_azienda_esterna_non_possono_collegare_fattura(self):
  f=test_integrated.Integrated();f.setUp();inv=uid();receive_key=uid()
  row=[{'stock_item_id':f.s,'oda_item_id':f.pi,'quantity':4,'expected_received':0,'serial_numbers':[]}]
  receive='public.warehouse_receive_oda_autonoma('+','.join([lit(f.po),lit(f.w),lit(row),'CURRENT_DATE',lit(receive_key),'NULL'])+')'
  lines=[{'numero_linea':1,'quantita':4,'unita_misura':'m','imponibile':80}]
  f.setup+=f"INSERT INTO fatture_ricevute(id,company_id,cedente_ragione_sociale,numero_fattura,data_fattura,fornitore_id,righe) VALUES({lit(inv)},{lit(test_integrated.COMPANY)},'Fornitore test',{lit('QA-'+inv)},CURRENT_DATE,{lit(f.v)},{lit(lines)});"
  call='public.fattura_collega_ricezione_autonoma('+','.join([lit(inv),lit('1'),'(SELECT id FROM qa_rec)','4',lit(uid()),'true'])+')'
  check="DO $$BEGIN BEGIN PERFORM "+call+";RAISE EXCEPTION 'Lettore non autorizzato ammesso';EXCEPTION WHEN insufficient_privilege THEN NULL;END;END $$"
  for actor in (VIEWER,DENIED):
   with self.subTest(actor=actor):
    retrieve=';RESET ROLE;CREATE TEMP TABLE qa_rec AS SELECT id FROM warehouse_oda_scan_receipts_v3 WHERE request_id='+lit(receive_key)+';GRANT SELECT ON qa_rec TO authenticated;'+f.context(actor)
    result=f.case('SELECT '+receive+retrieve+check+f";RESET ROLE;SELECT count(*) FROM fattura_ricezione_autonoma_quote WHERE fattura_id={lit(inv)}",ADMIN)
    self.assertEqual(result,0)

 def test_nota_credito_parziale_non_crea_movimenti(self):
  f=test_integrated.Integrated();f.setUp();inv=uid();nota=uid();receive_key=uid();invoice_key=uid();credit_key=uid()
  row=[{'stock_item_id':f.s,'oda_item_id':f.pi,'quantity':4,'expected_received':0,'serial_numbers':[]}]
  receive='public.warehouse_receive_oda_autonoma('+','.join([lit(f.po),lit(f.w),lit(row),'CURRENT_DATE',lit(receive_key),'NULL'])+')'
  invoice_lines=[{'numero_linea':1,'quantita':4,'unita_misura':'m','imponibile':80}]
  credit_lines=[{'numero_linea':1,'quantita':1,'unita_misura':'m','imponibile':20}]
  for doc,kind,lines in ((inv,'TD01',invoice_lines),(nota,'TD04',credit_lines)):
   f.setup+=f"INSERT INTO fatture_ricevute(id,company_id,cedente_ragione_sociale,numero_fattura,data_fattura,fornitore_id,tipo_documento,righe) VALUES({lit(doc)},{lit(test_integrated.COMPANY)},'Fornitore test',{lit('QA-'+doc)},CURRENT_DATE,{lit(f.v)},{lit(kind)},{lit(lines)});"
  retrieve=';RESET ROLE;CREATE TEMP TABLE qa_rec AS SELECT id FROM warehouse_oda_scan_receipts_v3 WHERE request_id='+lit(receive_key)+';GRANT SELECT ON qa_rec TO authenticated;'+f.context(ADMIN)
  associate='public.fattura_collega_ricezione_autonoma('+','.join([lit(inv),lit('1'),'(SELECT id FROM qa_rec)','4',lit(invoice_key),'true'])+')'
  getquota=';RESET ROLE;CREATE TEMP TABLE qa_quota AS SELECT id FROM fattura_ricezione_autonoma_quote WHERE fattura_id='+lit(inv)+';GRANT SELECT ON qa_quota TO authenticated;'+f.context(ADMIN)
  credit='public.fattura_rettifica_ricezione_autonoma('+','.join(['(SELECT id FROM qa_quota)','1',lit('Nota credito parziale'),lit(nota),lit('1'),lit(credit_key),'true'])+')'
  result=f.case('SELECT '+receive+retrieve+'SELECT '+associate+getquota+'SELECT '+credit+';SELECT '+credit+f";RESET ROLE;SELECT jsonb_build_object('stock',(SELECT quantity FROM warehouse_stock WHERE id={lit(f.s)}),'movimenti',(SELECT count(*) FROM warehouse_movements WHERE stock_item_id={lit(f.s)}),'quantita_originale',(SELECT sum(quantita) FROM fattura_ricezione_autonoma_quote WHERE fattura_id={lit(inv)}),'rettifiche',(SELECT count(*) FROM fattura_ricezione_autonoma_rettifiche WHERE nota_credito_id={lit(nota)}),'storno',(SELECT sum(quantita) FROM fattura_ricezione_autonoma_rettifiche WHERE nota_credito_id={lit(nota)}),'da_verificare',(SELECT prezzo_da_definire FROM warehouse_stock WHERE id={lit(f.s)}))",ADMIN)
  self.assertEqual(result,{'stock':4,'movimenti':1,'quantita_originale':4,'rettifiche':1,'storno':1,'da_verificare':True})

if __name__ == '__main__':
 unittest.main(verbosity=2)
