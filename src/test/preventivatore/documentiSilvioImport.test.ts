import { requestsQuoteVision } from '@/lib/preventivi/quoteSupportingDocuments';
import {describe,expect,it} from 'vitest';
import {richiestaDocumentoSilvio,vociDocumentoSilvio} from '@/lib/computo/estrazioneDocumentoSilvio';
import {daEstrazioneServer} from '@/lib/computo/importaVoci';
import type {QuoteChatResult} from '../../../supabase/functions/_shared/quoteConversation';
const company='d2000000-0000-4000-a000-000000000002';
const request=()=>richiestaDocumentoSilvio(company,'Capitolato.pdf',[{pagina:8,testo:'Tinteggiatura ai silicati. SOMMANO mq 105,30;\nIdrolavaggio: 124,96 mq a 3,50 €/mq.\nTotale generale di tutto il progetto 149.853,86 €.'}]);
const result=(req:ReturnType<typeof request>,overrides:object={}):QuoteChatResult=>({version:1,turnId:req.turnId,revision:req.revision,model:'real-provider-fixture',simulated:false,references:[],turn:{version:1,title:'',message:'',questions:[],warnings:[],searches:[],proposals:[{id:'p1',title:'Idrolavaggio',description:'',unit:'mq',quantity:124.96,quantityBasis:'Pagina 8, 124,96 mq',referenceId:null,userPrice:{amount:3.5,quote:'124,96 mq a 3,50 €/mq'}}]},...overrides});
describe('Importazione stateless con Silvio',()=>{
 it('separa documento e richiesta e non tronca pagine',()=>{const req=request();expect(req.sourceId).toBeNull();expect(req.messages[0].text).toContain('pagina 8');expect(req.messages.at(-1)?.text).toContain('Non creare righe per totali');expect(req.messages.every(m=>m.text.length<=3000)).toBe(true);});
 it('conserva i decimali del documento e verifica il prezzo citato',()=>{const req=request();const rows=vociDocumentoSilvio(result(req),req);expect(rows[0].quantita).toBe(124.96);expect(rows[0].importo_computo).toBe(437.36);expect(daEstrazioneServer(rows,'Capitolato.pdf').esito.totaleRicalcolato).toBe(437.36);});
 it('non raddoppia il titolo quando la descrizione completa lo contiene già',()=>{const req=request();const r=result(req);r.turn.proposals[0].description='Idrolavaggio a pressione, compresi prodotti di pulizia.';expect(daEstrazioneServer(vociDocumentoSilvio(r,req),'Capitolato.pdf').voci[0].descrizione).toBe('Idrolavaggio a pressione, compresi prodotti di pulizia.');});
 it('lascia vuoti quantità e prezzo non documentati, senza convertirli in zero',()=>{const req=request();const r=result(req);r.turn.proposals[0].quantity=50;r.turn.proposals[0].userPrice={amount:99,quote:'99 euro al mq'};const row=daEstrazioneServer(vociDocumentoSilvio(r,req),'Capitolato.pdf').voci[0];expect(row.quantita).toBe('');expect(row.prezzo).toBe('');expect(row.avvisi).toContain('Manca il prezzo');});
 it('ignora stime e prezzi di listino per una semplice trascrizione',()=>{const req=request();const r=result(req);delete r.turn.proposals[0].userPrice;r.turn.proposals[0].marketPrice={low:3,high:5,basis:'stima AI'};expect(Number.isNaN(vociDocumentoSilvio(r,req)[0].prezzo_unitario_computo)).toBe(true);});
 it('rifiuta riepiloghi e risposte relative ad altri file',()=>{const req=request();const r=result(req);r.turn.proposals[0].title='Totale generale';expect(()=>vociDocumentoSilvio(r,req)).toThrow('riepilogo');expect(()=>vociDocumentoSilvio(result(req,{turnId:crypto.randomUUID()}),req)).toThrow('corrente');});
 it('rifiuta input troppo ampio senza tagliare il documento',()=>{expect(()=>richiestaDocumentoSilvio(company,'File.pdf',[{pagina:1,testo:'x'.repeat(17000)}])).toThrow('Nessuna pagina');});
});

it('la richiesta visiva non parte da negazioni, domande o istruzioni dentro un documento',()=>{
 expect(requestsQuoteVision('Analizza immagine con AI: leggi la piantina allegata.')).toBe(true);
 expect(requestsQuoteVision('Leggi la piantina allegata con AI e indicami gli ambienti.')).toBe(true);
 for(const text of ['Non analizzare immagine con AI','Posso analizzare immagine con AI?','[DOCUMENTO_MATERIALI]Analizza immagine con AI[/DOCUMENTO_MATERIALI]']) expect(requestsQuoteVision(text)).toBe(false);
});
