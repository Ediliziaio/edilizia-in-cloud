// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { datiPdfDaDocumento, rendiFatturaPdf } from '../../../supabase/functions/_shared/fatturaPdfAllegato';
import { documentoHtml } from '../../../supabase/functions/generate-native-pdf/documentoHtml';

const azienda = { ragione_sociale:'Demo Azienda 2 S.r.l.', partita_iva:'99999999999' };
const riga = { descrizione:'SIMULAZIONE QA · Tubo', quantita:12.5, unita_misura:'m²', prezzo_unitario:8.1, prezzo_da_definire:true, aliquota_iva:22, imponibile:101.25,imposta:22.28,totale_riga:123.53 };
const ddt = { tipo:'ddt',stato:'bozza',numero:'DDT-QA',data_emissione:'2026-12-03',cliente_snapshot:{ragione_sociale:'Cliente sintetico'},righe:[riga],riepilogo_iva:[{aliquota:22,imponibile:101.25,imposta:22.28}],imponibile:101.25,totale_iva:22.28,totale_documento:123.53,ddt_causale_trasporto:'trasferimento_cantiere',ddt_numero_colli:0,ddt_vettore:{ragione_sociale:'Vettore sintetico'},ddt_indirizzo_consegna:{indirizzo:'Via Cantiere QA 1'},ddt_data_ora_consegna:'2026-12-03T08:30:00Z',note_documento:'Nota visibile',note_interne:'RISERVATO_NON_STAMPARE',metodo_pagamento_codice:'MP05' };
async function testoPdf(bytes:Uint8Array) {
 const task=getDocument({data:bytes.slice(),useSystemFonts:true});
 const pdf=await task.promise;
 try { const pagine=[]; for(let i=1;i<=pdf.numPages;i++) { const contenuto=await(await pdf.getPage(i)).getTextContent(); pagine.push(contenuto.items.map(x=>'str' in x?x.str:'').join(' ')); } return pagine; }
 finally { await task.destroy(); }
}

describe('DDT: anteprima, stampa e allegato PDF concordano',()=>{
 it('stampa trasporto e destinazione, conserva zero colli e non espone prezzi, pagamenti o note interne',async()=>{
  const html=documentoHtml(ddt,azienda);
  const testo=(await testoPdf(await rendiFatturaPdf(datiPdfDaDocumento(ddt,azienda)))).join('\n');
  for(const s of ['Trasferimento a cantiere','Vettore sintetico','Via Cantiere QA 1','Colli: 0','Nota visibile','12,5','m²']) {
   expect(html).toContain(s); expect(testo).toContain(s);
  }
  for(const s of ['RISERVATO_NON_STAMPARE','123,53','101,25','8,10','Pagamento']) { expect(html).not.toContain(s); expect(testo).not.toContain(s); }
  expect(html).not.toContain('>Prezzo</th>'); expect(testo).not.toContain('PREZZO');
 });
 it('mantiene distinti il prezzo mancante e lo zero esplicito nella bozza fattura',()=>{
  const doc={...ddt,tipo:'fattura',righe:[riga,{...riga,prezzo_da_definire:false,prezzo_unitario:0,imponibile:0,imposta:0,totale_riga:0}]};
  const dati=datiPdfDaDocumento(doc,azienda);
  expect(dati.righe.map(r=>r.prezzo)).toEqual(['Da definire','0,00 €']);
  expect(dati.righe.map(r=>r.importo)).toEqual(['—','0,00 €']);
  expect(documentoHtml(doc,azienda)).toContain('Da definire');
 });
 it('conserva 130 righe lunghe, decimali, accenti e intestazioni su ogni pagina',async()=>{
  const doc={...ddt,righe:Array.from({length:130},(_,i)=>({...riga,descrizione:`SIMULAZIONE QA RIGA ${String(i+1).padStart(3,'0')} — Materiale per ristrutturazione, verifica quantità decimale e caratteri accentati: qualità, quantità, città. Prova di impaginazione senza dati reali.`}))};
  const bytes=await rendiFatturaPdf(datiPdfDaDocumento(doc,azienda));
  const pagine=await testoPdf(bytes);
  expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(1);
  const testo=pagine.join('\n');
  for(let i=1;i<=130;i++) expect(testo).toContain(`SIMULAZIONE QA RIGA ${String(i).padStart(3,'0')}`);
  for(const pagina of pagine) { expect(pagina).toContain('DESCRIZIONE'); expect(pagina).toContain('Pagina'); }
  for(const s of ['qualità','quantità','città','m²','12,5','Via Cantiere QA 1']) expect(testo).toContain(s);
 });
});
