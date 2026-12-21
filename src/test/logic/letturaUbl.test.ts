import {expect,it} from "vitest";
import {leggi,confronta} from "@/lib/fatturazione/verificaEstere";

const xml=(paese="DE",tipo="Invoice")=>`<${tipo} xmlns="urn:oasis:names:specification:ubl:schema:xsd:${tipo}-2"
 xmlns:a="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
 xmlns:b="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
 <b:ID>DEMO-41</b:ID><b:DocumentCurrencyCode>EUR</b:DocumentCurrencyCode><b:DueDate>2026-03-10</b:DueDate>
 <a:AccountingCustomerParty><a:Party><a:PartyLegalEntity><b:RegistrationName>Cliente</b:RegistrationName></a:PartyLegalEntity></a:Party></a:AccountingCustomerParty>
 <a:AccountingSupplierParty><a:Party>
 <a:PartyLegalEntity><b:RegistrationName>Impresa demo</b:RegistrationName></a:PartyLegalEntity>
 <a:PartyTaxScheme><b:CompanyID>${paese}12345</b:CompanyID></a:PartyTaxScheme>
 <a:PostalAddress><a:Country><b:IdentificationCode>${paese}</b:IdentificationCode></a:Country></a:PostalAddress>
 </a:Party></a:AccountingSupplierParty>
 <a:LegalMonetaryTotal><b:TaxInclusiveAmount currencyID="EUR">150.20</b:TaxInclusiveAmount>
 <b:PayableAmount currencyID="EUR">100.20</b:PayableAmount></a:LegalMonetaryTotal></${tipo}>`;
const leggiXml=(s:string)=>leggi("demo.xml","abc",s);
it("distingue cedente, totale e residuo",()=>{
 expect(leggiXml(xml())).toMatchObject({cedente:{fornitore:"Impresa demo",paese:"DE"},scadenza:"2026-03-10",importo:"150.20",saldoIndicato:"100.20"});
});
it("separa numerazioni di fornitori diversi e rettifiche",()=>{
 const righe=confronta([leggiXml(xml()),{...leggiXml(xml("FR")),hash:"bbb"},{...leggiXml(xml("DE","CreditNote")),hash:"ccc"}]);
 expect(righe.every(x=>!x.collegati.length)).toBe(true);
 expect(righe[2].stato).toMatch(/Rettifica/);
});
it("non deduce la valuta e non usa intestazioni ambigue",()=>{
 const r=leggiXml(xml().replace('currencyID="EUR"','currencyID="USD"').replace('<a:PartyTaxScheme>','<a:PartyTaxScheme/><a:PartyTaxScheme>'));
 expect(r.importo).toBe("");expect(r.cedente).toBeUndefined();
});

import {abbinamentiUbl} from "@/lib/fatturazione/letturaUbl";
it("propone solo una coppia univoca, senza confondere imponibile e saldo",()=>{
 const pdf=leggi("a.pdf","a","Invoice number: DEMO-41 Supplier VAT ID: DE12345 Invoice date: 2026-03-01 Invoice total: EUR 150.20");
 const u=leggiXml(xml().replace("100.20","150.20").replace("<b:ID>","<b:IssueDate>2026-03-01</b:IssueDate><b:ID>"));
 const x={...u,iva:"0.00",netto:"150.20"};
 expect(abbinamentiUbl([pdf,x]).get(pdf)).toBe(x);
 expect(abbinamentiUbl([pdf,x,{...x,hash:"c"}]).size).toBe(0);
 expect(abbinamentiUbl([pdf,x,{...pdf,hash:"b"}]).size).toBe(0);
 expect(abbinamentiUbl([pdf,{...x,saldoIndicato:"100.20"}]).size).toBe(0);
 expect(abbinamentiUbl([pdf,{...x,iva:"22"}]).size).toBe(0);
});
