import type {Riga} from "./verificaEstere";

// Lettura locale. Le sole informazioni del venditore possono alimentare la proposta.
export function leggiUbl(doc:Document,r:Riga){
 const root=doc.documentElement;
 const tipo=root.localName;
 if(!["Invoice","CreditNote"].includes(tipo)||root.namespaceURI!=="urn:oasis:names:specification:ubl:schema:xsd:"+tipo+"-2")return false;
 function unico(e:Element|undefined,n:string){
   const ns="urn:oasis:names:specification:ubl:schema:xsd:Common"+(["AccountingSupplierParty","Party","PartyTaxScheme","PostalAddress","Country","LegalMonetaryTotal","PartyLegalEntity","TaxTotal"].includes(n)?"Aggregate":"Basic")+"Components-2";
   const a=Array.from(e?.children??[]).filter(x=>x.localName===n&&x.namespaceURI===ns);
   return a.length===1?a[0]:undefined;
 }
 const valore=(e:Element|undefined,n:string)=>unico(e,n)?.textContent?.trim()??"";
 const venditore=unico(unico(root,"AccountingSupplierParty"),"Party");
 const indirizzo=unico(venditore,"PostalAddress");
 const paese=valore(unico(indirizzo,"Country"),"IdentificationCode");
 const fornitore=valore(unico(venditore,"PartyLegalEntity"),"RegistrationName");
 const partitaIva=valore(unico(venditore,"PartyTaxScheme"),"CompanyID");
 if(fornitore&&partitaIva&&/^[A-Z]{2}$/.test(paese)&&paese!=="IT"){
   r.cedente={fornitore,partitaIva,paese,indirizzo:valore(indirizzo,"StreetName"),cap:valore(indirizzo,"PostalZone"),comune:valore(indirizzo,"CityName")};
 }
 r.gruppo="UBL";
 r.numero=valore(root,"ID");
 r.data=valore(root,"IssueDate");
 r.scadenza=valore(root,"DueDate")||undefined;
 r.valuta=valore(root,"DocumentCurrencyCode");
 const totale=unico(root,"LegalMonetaryTotal");
 const importo=(e:Element|undefined,k:string)=>{
   const a=unico(e,k);
   return a&&a.getAttribute("currencyID")===r.valuta&&/^-?\d+(\.\d+)?$/.test(valore(e,k))?valore(e,k):"";
 };
 r.importo=importo(totale,"TaxInclusiveAmount");
 r.netto=importo(totale,"TaxExclusiveAmount");
 r.iva=importo(unico(root,"TaxTotal"),"TaxAmount");
 r.saldoIndicato=importo(totale,"PayableAmount")||undefined;
 r.stato=tipo==="CreditNote"?"Rettifica UBL da collegare":"Fattura UBL da verificare";
 return true;
}

// Proposte limitate a campi esplicitamente etichettati. Niente abbinamenti per nome file.
export function riferimentiPdf(testo:string){
 const trova=(re:RegExp)=>{
   const valori=new Set([...testo.matchAll(re)].map(m=>m[1]));
   return valori.size===1?[...valori][0]:"";
 };
 const numero=trova(/\b(?:Invoice number|Rechnungsnummer|Numéro de facture|Número de factura)\s*[:#]\s*([\w./-]+)/gi);
 const id=trova(/\b(?:Supplier VAT ID|USt-IdNr\.?|TVA fournisseur|NIF proveedor)\s*:\s*([A-Z]{2}[A-Z0-9]{4,24})\b/gi);
 const data=trova(/\b(?:Invoice date|Rechnungsdatum|Date de facture|Fecha de factura)\s*:\s*(\d{4}-\d{2}-\d{2})\b/gi);
 const totale=trova(/\b(?:Invoice total|Rechnungsbetrag|Total facture|Total factura)\s*:\s*EUR\s+(\d{1,9}[.,]\d{2})(?![\d.,])/gi);
 if(numero&&id&&data&&totale)return {numero,id,data,totale:totale.replace(",",".")};
}

export function abbinamentiUbl(righe:Riga[]){
 const esiti=new Map<Riga,Riga>();
 const xml=righe.filter(x=>x.tipo==="xml"&&x.stato==="Fattura UBL da verificare"&&x.valuta==="EUR"&&x.iva&&Number(x.iva)===0&&
   Number(x.netto)>0&&Number(x.netto)===Number(x.importo)&&Number(x.saldoIndicato)===Number(x.importo)&&x.cedente);
 const usati=new Set<Riga>();
 for(const pdf of righe){
   const f=pdf.riferimenti;
   if(!f||pdf.tipo!=="pdf"||pdf.stato!=="Revisione manuale"||pdf.riscontro)continue;
   const candidati=xml.filter(x=>x.numero===f.numero&&x.cedente?.partitaIva===f.id&&x.cedente.paese===f.id.slice(0,2)&&x.data===f.data&&Number(f.totale)===Number(x.importo));
   if(candidati.length!==1)continue;
   const x=candidati[0];
   if(usati.has(x)){
     for(const [k,v] of esiti)if(v===x)esiti.delete(k);
   }else{esiti.set(pdf,x);usati.add(x)}
 }
 return esiti;
}
