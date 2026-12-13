import {describe,expect,it} from 'vitest';
import {chatQuoteItems,chatQuoteDraftItems,type ChatLine,type ChatDocument} from '@/lib/preventivi/quoteChatDocument';
import {computoChatDocument,reconcileComputoDraft} from '@/lib/preventivi/wizardAiDraft';
import {progressioneIniziale,type ProgressioneVoce} from '@/lib/preventivi/progressioneVoce';
const original:ChatLine['original']={id:'known',title:'Rasatura',description:'Dati sintetici',quantity:2,unit:'mq',quantityBasis:'Misura dichiarata',referenceId:null};
const line=(progressione_dati?:ProgressioneVoce):ChatLine=>({...original,original,reference:null,manual:true,included:true,draftIncluded:true,price:25,...(progressione_dati?{progressione_dati}:{})});
const doc=(row:ChatLine):ChatDocument=>({revision:0,title:'Bozza',lines:[row]});
const pending=['indicativo','attesa_fornitore','attesa_misura','da_definire'] as const;
describe('Dati numerici non equivalgono a conferma economica',()=>{
 for(const field of ['vendita','quantita'] as const){
  it.each(pending)(`${field} %s resta nella bozza ma non diventa fatturabile`,state=>{
   const progress=progressioneIniziale({quantita:2,vendita:25});progress[field]={stato:state,motivo:'Da verificare'};
   const current=doc(line(progress));
   expect(chatQuoteItems(current)).toEqual([]);
   expect(chatQuoteDraftItems(current)[0]).toMatchObject({quantity:2,unit_price:25,progressione_dati:{[field]:{stato:state,motivo:'Da verificare'}}});
   const rows=reconcileComputoDraft([], {revision:0,title:'',lines:[]},current,{companyId:'company',projectId:'project'},{},{allowIncomplete:true}).rows;
   const restored=computoChatDocument(rows,'Bozza');
   expect(restored.lines[0]).toMatchObject({quantity:2,price:25,included:false,draftIncluded:true});
   expect(chatQuoteItems(restored)).toEqual([]);
   expect(chatQuoteDraftItems(restored)).toHaveLength(1);
  });
 }
 it.each(['esclusa','alternativa'] as const)('partecipazione %s non autorizza fatturazione',partecipazione=>{
  const p=progressioneIniziale({quantita:2,vendita:25});p.partecipazione=partecipazione;p.alternativaSelezionata=false;
  const current=doc(line(p));expect(chatQuoteItems(current)).toEqual([]);
  expect(chatQuoteDraftItems(current)[0].progressione_dati).toMatchObject({partecipazione,alternativaSelezionata:false});
 });
 it('conserva il comportamento legacy e permette dati esplicitamente confermati',()=>{
  expect(chatQuoteItems(doc(line()))).toHaveLength(1);
  expect(chatQuoteItems(doc(line(progressioneIniziale({quantita:2,vendita:25}))))).toHaveLength(1);
  const p=progressioneIniziale({quantita:2,vendita:25});p.partecipazione='alternativa';p.alternativaSelezionata=true;
  expect(chatQuoteItems(doc(line(p)))).toHaveLength(1);
 });
});
