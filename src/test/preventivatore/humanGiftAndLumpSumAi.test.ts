import {describe,expect,it,vi} from 'vitest';
import {readQuoteChatResult,readQuoteChatTurn,runQuoteChat,type QuoteChatProposal,type QuoteChatRequest,type QuoteChatTurn,type QuoteChatResult} from '../../../supabase/functions/_shared/quoteConversation';
import {applyChatResult,chatQuoteDraftItems,emptyChatDocument,selectChatDraftLines,type ChatDocument,type ChatLine} from '@/lib/preventivi/quoteChatDocument';
import {reconcileComputoDraft,computoChatDocument} from '@/lib/preventivi/wizardAiDraft';
import {aiEditorDraft,applyAiEditorDraft} from '@/lib/preventivi/quoteAiEditorBridge';
import {bozzaVuota,voceVuota,leggiBozzaComputo,calcolaVoce} from '@/lib/computo/editorNativo';
import {progressioneIniziale} from '@/lib/preventivi/progressioneVoce';
const uuid='d2000000-0000-4000-a000-000000000002';
const text='Massetto cementizio 64 mq spessore 6 cm, prezzo da definire; sola posa di gres 64 mq omaggio, prezzo intenzionale confermato zero.';
const proposals:QuoteChatProposal[]=[
 {id:'massetto',title:'Massetto cementizio',description:'Spessore 6 cm',unit:'mq',quantity:64,quantityBasis:'64 mq dichiarati dall’utente',referenceId:null},
 {id:'posa',title:'Sola posa di gres',description:'Materiale escluso',unit:'mq',quantity:64,quantityBasis:'64 mq dichiarati dall’utente',referenceId:null},
];
const request=(message=text):QuoteChatRequest=>({version:1,companyId:uuid,sessionId:uuid,turnId:uuid,revision:0,sourceId:null,messages:[{role:'user',text:message}],lines:[]});
const turn=(rows=proposals):QuoteChatTurn=>({version:1,title:'Massetto e posa',message:'Massetto da prezzare; sola posa omaggio a zero come richiesto.',questions:[],warnings:[],searches:[],proposals:rows});
const raw=(rows=proposals):QuoteChatResult=>({version:1,turnId:uuid,revision:0,model:'fixture',simulated:true,references:[],turn:turn(rows)});
const apply=(message=text,rows=proposals)=>applyChatResult(emptyChatDocument(),readQuoteChatResult(raw(rows)),uuid,null,{humanMessages:request(message).messages}).document;
describe('Mandato umano omaggio distinto dai prezzi del modello',()=>{
 it('decoder reale→bozza: solo la posa autorizzata è zero; massetto rimane null',async()=>{
  const r=request();const complete=vi.fn().mockResolvedValue({content:JSON.stringify(turn()),model:'offline'});const search=vi.fn();
  const decoded=await runQuoteChat(r,{complete,search,decode:JSON.parse});
  const doc=applyChatResult(emptyChatDocument(),decoded,uuid,null,{humanMessages:r.messages}).document;
  expect(doc.lines[0]).toMatchObject({price:null,included:false});
  expect(doc.lines[1]).toMatchObject({price:0,manual:true,included:false,progressione_dati:{trattamento:'omaggio',vendita:{stato:'confermato'}}});
  expect(doc.lines[1].pricing?.basis).toContain('sola posa di gres 64 mq omaggio');
  const selected=selectChatDraftLines(doc,doc.lines.map(l=>l.id));
  const rows=reconcileComputoDraft([],emptyChatDocument(),selected,{companyId:uuid,projectId:uuid},{},{allowIncomplete:true}).rows;
  expect(rows.map(row=>row.prezzo_unitario)).toEqual([null,0]);
  const reopened=computoChatDocument(JSON.parse(JSON.stringify(rows)),'Bozza');
  const classic=applyAiEditorDraft(emptyChatDocument(),JSON.parse(JSON.stringify(aiEditorDraft(reopened))));
  expect(classic.lines.map(line=>line.price)).toEqual([null,0]);
  expect(classic.lines[1].progressione_dati?.trattamento).toBe('omaggio');
  const bozza=leggiBozzaComputo(JSON.stringify({...bozzaVuota(),voci:rows.map(row=>({...voceVuota(),id:row.id,descrizione:row.descrizione,unita:row.unita_misura,quantita:String(row.quantita),prezzo:row.prezzo_unitario===null?'':String(row.prezzo_unitario),progressione_dati:row.progressione_dati,provenienza_prezzo:row.provenienza_prezzo}))}));
  expect(bozza.voci.map(v=>calcolaVoce(v).importo)).toEqual([null,0]);
  expect(complete).toHaveBeenCalledOnce();expect(search).not.toHaveBeenCalled();
 });
 it.each(['Forse la posa 64 mq sarà omaggio.','La posa 64 mq non è omaggio.','La posa 64 mq omaggio non è confermata.','Il fornitore offre posa 64 mq omaggio.','La posa 64 mq potrebbe essere gratuita?','Spiega perché la posa 64 mq è omaggio.','Hai detto posa 64 mq omaggio.','La posa 64 mq omaggio non è ancora confermata.','Il massetto 64 mq è omaggio, posa da prezzare.'])('non inventa gratuità su posa da ipotesi o altro ambito: %s',message=>{
  expect(apply(message).lines.find(l=>l.id==='posa')!.price).toBeNull();
 });
 it('nessuna autorizzazione da prose del modello, assistente o messaggio vecchio',()=>{
  expect(applyChatResult(emptyChatDocument(),raw(),uuid,null).document.lines.map(l=>l.price)).toEqual([null,null]);
  const messages=[{role:'user' as const,text},{role:'assistant' as const,text:'Confermo omaggio'}];
  expect(applyChatResult(emptyChatDocument(),raw(),uuid,null,{humanMessages:messages}).document.lines.map(l=>l.price)).toEqual([null,null]);
  expect(apply('Continua il preventivo.').lines.map(l=>l.price)).toEqual([null,null]);
 });
 it('rifiuta bundle fornitura+posa, quantità/unità incoerenti e associazioni ambigue',()=>{
  for(const rows of [[{...proposals[1],title:'Fornitura e posa gres'}],[{...proposals[1],quantity:32}],[{...proposals[1],unit:'ml'}],[proposals[1],{...proposals[1],id:'posa2',title:'Posa gres piano alto'}]])expect(apply(text,rows).lines.every(l=>l.price===null)).toBe(true);
 });
 it('non sovrascrive un prezzo manuale precedente',()=>{
  const line:ChatLine={...proposals[1],original:proposals[1],reference:null,manual:true,included:true,price:40};
  const doc:ChatDocument={revision:0,title:'Bozza',lines:[line]};
  expect(applyChatResult(doc,raw([proposals[1]]),uuid,null,{humanMessages:request().messages}).document.lines[0].price).toBe(40);
 });
 it('i decoder AI continuano a rifiutare quantità/userPrice/marketPrice zero',()=>{
  for(const patch of [{quantity:0},{userPrice:{amount:0,quote:'posa omaggio'}},{marketPrice:{low:0,high:0,basis:'omaggio'}}])expect(()=>readQuoteChatTurn(turn([{...proposals[1],...patch}]))).toThrow();
 });
});
describe('Base prezzo a corpo coerente nel roundtrip',()=>{
 it('proposta a corpo da decoder→draft→native mantiene importo complessivo',()=>{
  const body:QuoteChatProposal={id:'body',title:'Riscaldamento a pavimento a corpo',description:'Importo complessivo dichiarato',unit:'a corpo',quantity:1,quantityBasis:'Una voce a corpo dichiarata',referenceId:null,userPrice:{amount:9500,quote:'unica voce a corpo complessiva 9500 euro'}};
  const doc=apply('Una unica voce a corpo complessiva 9500 euro.',[body]);
  const selected=selectChatDraftLines(doc,['body']);
  expect(chatQuoteDraftItems(selected)[0].progressione_dati?.basePrezzo).toBe('corpo');
  const rows=reconcileComputoDraft([],emptyChatDocument(),selected,{companyId:uuid,projectId:uuid},{},{allowIncomplete:true}).rows;
  expect(rows[0].progressione_dati?.basePrezzo).toBe('corpo');
  expect(computoChatDocument(rows,'Bozza').lines[0].progressione_dati?.basePrezzo).toBe('corpo');
 });
 it('non riscrive il prezzo totale di una vecchia riga a più unità',()=>{
  const voce={...voceVuota(),descrizione:'Due pacchetti già valorizzati',unita:'a corpo',corpo:true,quantita:'2',prezzo:'9500',progressione_dati:progressioneIniziale({quantita:2,vendita:9500})};
  const reopened=leggiBozzaComputo(JSON.stringify({...bozzaVuota(),voci:[voce]}));
  expect(reopened.voci[0].progressione_dati?.basePrezzo).toBe('misura');expect(calcolaVoce(reopened.voci[0]).importo).toBe(19000);
 });
 it('repair storico non trasforma una detrazione a corpo in addebito',()=>{
  const voce={...voceVuota(),descrizione:'Detrazione concordata',unita:'a corpo',corpo:true,detrazione:true,quantita:'1',prezzo:'100',progressione_dati:progressioneIniziale({quantita:1,vendita:100})};
  const before=calcolaVoce(voce).importo;
  const reopened=leggiBozzaComputo(JSON.stringify({...bozzaVuota(),voci:[voce]}));
  expect(before).toBe(-100);expect(reopened.voci[0].progressione_dati?.basePrezzo).toBe('misura');expect(calcolaVoce(reopened.voci[0]).importo).toBe(before);
 });
 it('deserializza il dato storico del caso38 senza lasciare corpo true e base misura',()=>{
  const v={...voceVuota(),descrizione:'Riscaldamento a pavimento',unita:'a corpo',corpo:true,quantita:'1',prezzo:'9500',progressione_dati:progressioneIniziale({quantita:1,vendita:9500})};
  const reopened=leggiBozzaComputo(JSON.stringify({...bozzaVuota(),voci:[v]}));
  expect(reopened.voci[0]).toMatchObject({corpo:true,progressione_dati:{basePrezzo:'corpo'}});
  expect(calcolaVoce(reopened.voci[0]).importo).toBe(9500);
 });
});


describe('Autorizzazione omaggio vincolata a oggetto, locale e turno intero',()=>{
 const floor=(title='Posa pavimento',description='Sola posa'):QuoteChatProposal=>({...proposals[1],title,description});
 const gift=(message:string,title?:string,description?:string)=>apply(message,[floor(title,description)]).lines[0].price;
 it.each([
  ['La posa del pavimento 64 mq è omaggio.','Posa rivestimento pareti','Rivestimento verticale'],
  ['La posa del rivestimento pareti 64 mq è omaggio.','Posa pavimento','Pavimento orizzontale'],
  ['La posa del pavimento 64 mq è omaggio.','Posa pavimento e rivestimento pareti','Due lavorazioni'],
  ['La posa del gres 64 mq è omaggio.','Posa rivestimento pareti in gres','Rivestimento verticale'],
  ['La posa del pavimento della cucina 64 mq è omaggio.','Posa pavimento bagno','Sola posa'],
  ['La posa del pavimento della cucina 64 mq è omaggio.','Posa pavimento','Locale non indicato'],
  ['La posa del pavimento 64 mq è omaggio.','Posa pavimento bagno','Sola posa'],
  ['La posa del pavimento del bagno 1 64 mq è omaggio.','Posa pavimento bagno 2','Sola posa'],
  ['La posa del pavimento della cucina 64 mq è omaggio.','Posa pavimento cucina','Intervento nel bagno'],
 ])('non trasferisce l’omaggio a oggetto o locale diverso: %s → %s',(message,title,description)=>{
  expect(gift(message,title,description)).toBeNull();
 });
 it.each([
  'La posa del pavimento 64 mq è gratuita ma non autorizzo ancora.',
  'La posa del pavimento 64 mq è gratuita ma non ho ancora autorizzato.',
  'La posa del pavimento 64 mq è gratuita ma non è stata autorizzata.',
  'La posa del pavimento 64 mq è gratuita ma non risulta ancora approvata.',
  'La posa del pavimento 64 mq è omaggio; non autorizzo ancora la gratuità.',
  'La posa del pavimento 64 mq è omaggio.\nNon\nautorizzo ancora.',
  'La posa del pavimento 64 mq è omaggio. È solo un esempio, non confermare questo prezzo.',
  'La posa del pavimento 64 mq è omaggio; non approvo questa gratuità.',
  'Nel preventivo precedente la posa del pavimento 64 mq era omaggio, qui lasciala da definire.',
  'La posa del pavimento 64 mq è gratuita ma la vendita resta da definire.',
  'La posa del pavimento 64 mq è omaggio; il prezzo resta da definire.',
  'La posa del pavimento 64 mq è omaggio. Parlo del preventivo precedente.',
  'La posa del pavimento 64 mq è omaggio ma è da autorizzare.',
 ])('non tratta un diniego o rinvio come conferma nemmeno dopo separazione: %s',message=>{
  expect(gift(message)).toBeNull();
 });
 it('mantiene il caso42: sola posa pavimento omaggio, massetto aperto e conferma applicazione separata',()=>{
  const message='Superficie 64 mq, massetto spesso 6 cm. Due sole voci: massetto misurato in mq, prezzo da definire; posa pavimento sugli stessi 64 mq offerta in omaggio con prezzo intenzionale confermato zero. Non inventare costo o materiale e non scambiare zero con prezzo mancante. Non applicare modifiche senza conferma.';
  const rows=[proposals[0],floor('Posa pavimento in omaggio','Posa del pavimento sulla stessa superficie del massetto, offerta in omaggio.')];
  const document=apply(message,rows);
  expect(document.lines.map(line=>line.price)).toEqual([null,0]);
  expect(document.lines[1].included).toBe(false);
 });
 it('accetta un locale esplicito solo quando lo stesso locale è documentato nella riga',()=>{
  expect(gift('La posa del pavimento della cucina 64 mq è omaggio.','Posa pavimento cucina','Sola posa, bagno escluso.')).toBe(0);
 });
});
