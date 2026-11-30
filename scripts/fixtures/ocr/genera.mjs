// Documenti sintetici annotati: mai dati di clienti, mai documenti fiscali validi.
import {PDFDocument,StandardFonts,rgb} from 'pdf-lib';
import {writeFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const dir=fileURLToPath(new URL('.',import.meta.url));await mkdir(dir,{recursive:true});
const testata=['FORNITORE OCR TEST - documento sintetico, non fiscale','Mittente: Fornitore OCR Test SRL - P.IVA DE123456789','Destinatario: Demo Azienda 2 S.r.l.','Destinazione: Magazzino - Via di Prova 10, Milano'];
const casi=[
 {file:'ddt-quantita-italiane.pdf',tipo:'ddt',numero:'OCR-TEST-3011-A',data:'2026-11-30',righe:[['C01','Cemento in sacchi da 25 kg','1.000','pz'],['R02','Rete elettrosaldata','12,5','mq'],['T03','Tubo PVC diametro 100 mm','0,75','ml'],['S04','Sigillante - scatola da 12 pezzi','2','conf']],pagine:2},
 {file:'cmr-senza-prezzi.pdf',tipo:'ddt',numero:'CMR-OCR-3011',data:'2026-11-30',righe:[['A1','Steel profiles','1.250,50','kg'],['B2','Packing crates with 24 pieces','3','colli']],pagine:1},
 {file:'ordine-con-sconto.pdf',tipo:'ordine_acquisto',numero:'ODA-OCR-3011',data:'2026-11-30',righe:[['P01','Pannello isolante','12,5','mq','20,00','10','225,00'],['T02','Trasporto','1','corpo','25,00','0','25,00']],totali:['Imponibile 250,00 EUR','IVA 22% 55,00 EUR','Totale 305,00 EUR'],pagine:1},
 {file:'fattura-con-sconto.pdf',tipo:'fattura',numero:'FT-OCR-3011',data:'2026-11-30',righe:[['P01','Pannello isolante','12,5','mq','18,00','0','225,00'],['T02','Trasporto','1','corpo','25,00','0','25,00']],totali:['Imponibile 250,00 EUR','IVA 22% 55,00 EUR','Totale 305,00 EUR','Scadenza 30/12/2026 - Bonifico'],pagine:1},
];
for(const c of casi){const d=await PDFDocument.create();d.setTitle(`TEST OCR - ${c.numero}`);const f=await d.embedFont(StandardFonts.Helvetica),bold=await d.embedFont(StandardFonts.HelveticaBold);
 for(let i=0;i<c.pagine;i++){const p=d.addPage([595,842]);const lines=['TEST OCR - NON REGISTRARE',...testata,`${c.tipo==='ddt'?(c.numero.startsWith('CMR')?'CMR / LETTERA DI VETTURA':'DOCUMENTO DI TRASPORTO'):c.tipo==='fattura'?'FATTURA':'ORDINE DI ACQUISTO'} n. ${c.numero}`,`Data 30/11/2026 - Pagina ${i+1} di ${c.pagine}`,'','CODICE | DESCRIZIONE | QUANTITA | UM'+(c.totali?' | PREZZO | SCONTO % | IMPORTO':'')];
  const rows=c.pagine===2?c.righe.slice(i*2,i*2+2):c.righe;
  for(const r of rows)lines.push(r.join(' | '));if(i===c.pagine-1)lines.push('',...(c.totali??['Documento senza prezzi. Nessun totale economico.']),'Totale righe merce documento: '+c.righe.length,'Firma per ricezione: TEST');else lines.push('Continua nella pagina successiva');
  let y=790;for(let j=0;j<lines.length;j++){p.drawText(lines[j],{x:32,y,size:j===0?15:9,font:j===0?bold:f,color:j===0?rgb(.6,0,0):rgb(0,0,0)});y-=j===0?34:24;}
 }await writeFile(dir+c.file,await d.save());}
await writeFile(dir+'manifest.json',JSON.stringify(casi.map(c=>({...c,quantita:c.righe.map(r=>Number(r[2].replaceAll('.','').replace(',','.'))),unita:c.righe.map(r=>r[3])})),null,2)+'\n');
