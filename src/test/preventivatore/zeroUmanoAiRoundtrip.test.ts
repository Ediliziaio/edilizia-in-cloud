import {describe,expect,it} from 'vitest';
import {progressioneIniziale} from '@/lib/preventivi/progressioneVoce';
import {computoChatDocument,reconcileComputoDraft,type NativeComputoRow} from '@/lib/preventivi/wizardAiDraft';
import {classicChatDocument,reconcileClassicWizardDraft} from '@/lib/preventivi/classicWizardAiDraft';
import {aiEditorDraft} from '@/lib/preventivi/quoteAiEditorBridge';
import {emptyChatDocument,patchChatLine,type ChatDocument,type ChatLine} from '@/lib/preventivi/quoteChatDocument';
import {readLocalQuoteSnapshot} from '@/lib/preventivi/localQuoteMemory';
import {localSnapshot} from './localPlanFixtures';
import {quoteChatResponseFormat,readQuoteChatRequest,readQuoteChatTurn,type QuoteChatRequest,type QuoteChatTurn} from '../../../supabase/functions/_shared/quoteConversation';
const uuid='d2000000-0000-4000-a000-000000000002';
const identity={companyId:uuid,projectId:uuid};
function human(quantity:number,price:number):ChatLine{
 const original:ChatLine['original']={id:'human-zero',title:'Accessori offerti',description:'Voce dichiarata dall’impresa',unit:'cad',quantity,quantityBasis:'Valore esplicito inserito dall’utente',referenceId:null};
 const progress=progressioneIniziale({quantita:quantity,vendita:price});
 if(price===0)progress.trattamento='omaggio';
 return {...original,original,reference:null,manual:true,included:true,draftIncluded:true,price,progressione_dati:progress};
}
const document=(line:ChatLine):ChatDocument=>({revision:0,title:'Bozza omaggio',lines:[line]});
function request(line:ChatLine):QuoteChatRequest{return {version:1,companyId:uuid,sessionId:uuid,turnId:uuid,revision:0,sourceId:null,messages:[{role:'user',text:'Mantieni l’omaggio, nessuna nuova stima.'}],lines:[line]};}
function snapshot(line:ChatLine){const saved=localSnapshot();saved.document=document(line);saved.plan=null;saved.rectangle=null;saved.rooms=[];saved.selectedRoom=null;return saved;}
const cases=[{label:'prezzo omaggio zero',quantity:2,price:0},{label:'quantità zero confermata',quantity:0,price:25},{label:'quantità e omaggio zero',quantity:0,price:0}];
describe('Zero umano nei documenti, senza allargare le proposte del modello',()=>{
 it.each(cases)('native salva, riapre e modifica $label',({quantity,price})=>{
  const line=human(quantity,price);
  const rows=reconcileComputoDraft([],emptyChatDocument(),document(line),identity,{}, {allowIncomplete:true}).rows;
  const restored=computoChatDocument(JSON.parse(JSON.stringify(rows)),'Bozza');
  expect(restored.lines[0]).toMatchObject({quantity,price,manual:true,draftIncluded:true});
  const edited={...restored,lines:restored.lines.map(r=>({...r,description:'Descrizione aggiornata dall’impresa'}))};
  const resaved=reconcileComputoDraft(rows,restored,edited,identity,{}, {allowIncomplete:true}).rows[0];
  expect(resaved).toMatchObject({quantita:quantity,prezzo_unitario:price,progressione_dati:{quantita:{stato:'confermato'},vendita:{stato:'confermato'}}});
  expect(rows[0].descrizione_estesa).not.toBe(resaved.descrizione_estesa);
 });
 it.each(cases)('classico salva, riapre e modifica $label',({quantity,price})=>{
  const base=aiEditorDraft(document(human(quantity,price)));
  const restored=classicChatDocument(JSON.parse(JSON.stringify(base)));
  expect(restored.lines[0]).toMatchObject({quantity,price,draftIncluded:true});
  const edited={...restored,lines:restored.lines.map(r=>({...r,description:'Descrizione commerciale aggiornata'}))};
  const result=reconcileClassicWizardDraft(base,restored,edited,22,{allowIncomplete:true});
  expect(result.items[0]).toMatchObject({quantity,unit_price:price,progressione_dati:{quantita:{stato:'confermato'},vendita:{stato:'confermato'}}});
  expect(base.items![0].description).not.toBe(result.items[0].description);
 });
 it.each(cases)('Salva e chiudi conserva $label e il suo significato',({quantity,price})=>{
  const restored=readLocalQuoteSnapshot(JSON.parse(JSON.stringify(snapshot(human(quantity,price)))));
  expect(restored.document.lines[0]).toMatchObject({quantity,price,original:{quantity},progressione_dati:{trattamento:price===0?'omaggio':'normale'}});
 });
 it('cancellare la quantità zero conserva lo storico umano senza confermare il valore attuale',()=>{
  const changed=patchChatLine(document(human(0,0)),'human-zero',{quantity:null});
  const restored=readLocalQuoteSnapshot(JSON.parse(JSON.stringify({...snapshot(human(0,0)),document:changed})));
  expect(restored.document.lines[0]).toMatchObject({quantity:null,original:{quantity:0},price:0,included:false,progressione_dati:{quantita:{stato:'da_definire'}}});
 });
 it('non promuove gli zeri legacy privi di stato a quantità o prezzi confermati',()=>{
  const rows=reconcileComputoDraft([],emptyChatDocument(),document(human(0,0)),identity,{}, {allowIncomplete:true}).rows;
  const restored=computoChatDocument(rows.map(({progressione_dati:_ignored,...r})=>r) as NativeComputoRow[],'Legacy');
  expect(restored.lines[0]).toMatchObject({quantity:null,price:null,included:false});
  const raw=snapshot(human(0,0));delete raw.document.lines[0].progressione_dati;
  expect(()=>readLocalQuoteSnapshot(raw)).toThrow();
 });
 it('request reader accetta zero umano esistente ma continua a respingere negativi e valori non finiti',()=>{
  expect(readQuoteChatRequest(request(human(0,0))).lines[0].quantity).toBe(0);
  for(const quantity of [-1,NaN,Infinity,0.001])expect(()=>readQuoteChatRequest({...request(human(0,0)),lines:[{...human(0,0),quantity}]})).toThrow();
 });
 it('response reader e schema AI continuano a vietare zero e prezzi gratuiti inventati',()=>{
  const turn:QuoteChatTurn={version:1,message:'Proposta',title:'',questions:[],warnings:[],searches:[],proposals:[human(0,0)]};
  expect(()=>readQuoteChatTurn(turn)).toThrow();
  for(const pricePatch of [{userPrice:{amount:0,quote:'Accessorio offerto'}},{marketPrice:{low:0,high:0,basis:'Offerta ipotetica'}}]){
   expect(()=>readQuoteChatTurn({...turn,proposals:[{...human(2,0),...pricePatch}]})).toThrow();
   expect(()=>readQuoteChatRequest({...request(human(2,0)),lines:[{...human(2,0),...pricePatch}]})).toThrow();
  }
  const schema=quoteChatResponseFormat(request(human(0,0))).json_schema.schema.properties.proposals.items.properties;
  expect(schema.quantity.anyOf[0]).toMatchObject({minimum:0.01});
  expect(schema.userPrice.anyOf[0].properties.amount.minimum).toBe(0.01);
  expect(schema.marketPrice.anyOf[0].properties.low.minimum).toBe(0.01);
 });
});
