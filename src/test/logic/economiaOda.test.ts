import {describe,expect,it} from 'vitest';
import {economiaOda,percentualeConsecutiva} from '@/lib/orders/economiaOda';
import {documentoDaOrdineAcquisto} from '@/lib/documentiOperativi/daOrdineAcquisto';
import {creaPdfOperativo} from '@/lib/documentiOperativi/pdf';
import {corpoDocumento,totaliDocumento} from '@/lib/documentiOperativi/modello';
import type {PurchaseOrder,PurchaseOrderItem} from '@/hooks/usePurchaseOrders';
const righe=[{quantity:1,unit_price:5000,discount_percent:10,vat_rate:22},{quantity:1,unit_price:3000,vat_rate:22},{quantity:1,unit_price:2000,vat_rate:22}];
describe('economia unica ODA',()=>{
 it('esempio master10000 meno500 meno10% produce10431 IVA inclusa',()=>{
  const r=economiaOda(righe,{tipo:'percent',valore:10});
  expect(r).toMatchObject({lordo:10000,scontiRiga:500,subtotale:9500,scontoFinale:950,imponibile:8550,iva:1881,totale:10431,risparmio:1450});
 });
 it('arrotonda i decimali come NUMERIC PostgreSQL',()=>{
  const r=economiaOda([{quantity:1,unit_price:10.075,vat_rate:22}]);
  expect(r.imponibile).toBe(10.08);expect(r.iva).toBe(2.22);
 });
 it('sconti10+5 sono14,5 e non15',()=>{
  expect(percentualeConsecutiva('10 + 5')).toBe(14.5);expect(percentualeConsecutiva('10+101')).toBeNull();
  expect(percentualeConsecutiva('')).toBeNull();expect(percentualeConsecutiva('1,5+2')).toBe(3.47);
 });
 it('ripartisce sconto fisso e IVA miste conservando il centesimo',()=>{
  const r=economiaOda([{quantity:1,unit_price:10,vat_rate:22},{quantity:1,unit_price:20,vat_rate:10}],{tipo:'amount',valore:1.01});
  expect(r.righe.map(x=>x.global_discount_amount)).toEqual([0.34,0.67]);expect(r.imponibile).toBe(28.99);expect(r.iva).toBe(4.06);
 });
 it('combina sconto riga percentuale, fisso e sconto finale',()=>{
  const r=economiaOda([{quantity:2,unit_price:100,vat_rate:22,discount_percent:10,discount_fixed:30}],{tipo:'percent',valore:10});
  expect(r).toMatchObject({subtotale:150,scontoFinale:15,imponibile:135,iva:29.7,totale:164.7});
 });
 it('trasporto escluso resta intero e con la propria IVA',()=>{
  const r=economiaOda([{quantity:1,unit_price:100,vat_rate:22},{quantity:1,unit_price:10,vat_rate:10,discount_excluded:true}],{tipo:'percent',valore:10});
  expect(r.righe.map(x=>x.global_discount_amount)).toEqual([10,0]);expect(r.totale).toBe(120.8);
 });
 it('i prezzi sconosciuti non diventano costi certi',()=>{
  expect(economiaOda([{quantity:1,unit_price:0,vat_rate:22,price_pending:true}],{tipo:'percent',valore:10})).toMatchObject({totale:0,daConfermare:1});
 });
 it('respinge sconti maggiori della base, valori negativi o non finiti',()=>{
  for(const s of [{tipo:'percent',valore:101},{tipo:'amount',valore:9501},{tipo:'amount',valore:-1},{tipo:'amount',valore:NaN}]as const)expect(()=>economiaOda(righe,s)).toThrow();
  expect(()=>economiaOda([{quantity:1,unit_price:1,vat_rate:22,discount_fixed:2}])).toThrow();
 });
 it('senza nuove opzioni mantiene gli arrotondamenti storici frazionari',()=>{
  expect(economiaOda([{quantity:3,unit_price:0.0084,vat_rate:22},{quantity:3,unit_price:0.0084,vat_rate:10}])).toMatchObject({imponibile:0.06,iva:0.01,totale:0.07});
 });
 it('documento PDF/email e riepilogo usano gli stessi netti canonici',()=>{
  const calcolate=economiaOda(righe,{tipo:'percent',valore:10});
  const items=calcolate.righe.map((r,i)=>({...r,id:String(i),description:'Materiale',unit_of_measure:'pz',quantity_received:0})) as PurchaseOrderItem[];
  const order={oda_number:'TEST',issue_date:'2026-12-04',supplier_id:'f',suppliers:{name:'Fornitore sintetico'}} as PurchaseOrder;
  const d=documentoDaOrdineAcquisto(order,items);
  expect(totaliDocumento(d)).toEqual({imponibile:8550,iva:1881,totale:10431});
  expect(d.riepilogoSconti?.scontoFinale).toBe(950);
  expect(corpoDocumento(d,{name:'Azienda sintetica'}as never)).toContain('Sconto complessivo ordine');
  const pdf=creaPdfOperativo(d,{id:'sintetica',name:'Azienda sintetica'});
  expect(pdf.output()).toContain('SCONTO COMPLESSIVO');expect(pdf.output()).toContain('10.431,00');
  const richiesta={...d,tipo:'richiesta' as const};
  expect(creaPdfOperativo(richiesta,{id:'sintetica',name:'Azienda sintetica'}).output()).not.toContain('10.431,00');
 });
});
