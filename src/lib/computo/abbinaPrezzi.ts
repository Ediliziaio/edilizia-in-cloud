import type { VoceEditor } from './editorNativo';
import type { QuoteChatReference } from '../../../supabase/functions/_shared/quoteConversation';
import { assessCatalogueMatch } from '../../../supabase/functions/_shared/quoteCatalogue';
import { aggiornaProgressioneDaValore, progressioneIniziale } from '@/lib/preventivi/progressioneVoce';
export const propostaAbbinamento = (v:VoceEditor) => ({id:v.id,title:v.descrizione.split('\n')[0].replace(/\((?:cadauno|cad\.?|mt|ml|mq|mc|ml\/cm)\)/gi,'').replace(/gorrugato/gi,'corrugato').trim().slice(0,200),description:v.descrizione,unit:v.unita,quantity:null as number|null,quantityBasis:'Quantità originale conservata',referenceId:null as string|null});
export function problemiAbbinamento(v:VoceEditor,r:QuoteChatReference) {
 const issues=assessCatalogueMatch(propostaAbbinamento(v),r);
 return issues;
}

/** Prossimo dato da chiarire, senza assegnare unità o modificare la voce importata. */
export function guidaAbbinamento(v:VoceEditor,refs:QuoteChatReference[]) {
 const issues=refs.flatMap(r=>problemiAbbinamento(v,r));
 if(!v.unita.trim())return {titolo:'Conferma l’unità di misura',testo:'La voce importata non indica l’unità. Verifica se il prezzo è per pezzo, metro o altra base prima di scegliere una tariffa.'};
 if(issues.some(s=>/esclude la chiusura/.test(s)))return {titolo:'La tariffa comprende anche la chiusura',testo:'Il documento richiede tracce con chiusura esclusa. Le alternative regionali comprendono la chiusura: serve una lavorazione con lo stesso perimetro o un prezzo aziendale distinto.'};
 if(/\//.test(v.unita))return {titolo:'Chiarisci la base del prezzo',testo:`L’unità «${v.unita}» è composta. Verifica come è misurata la lavorazione: non converto automaticamente quantità o prezzo.`};
 if(issues.some(s=>/fornitura|posa/.test(s)))return {titolo:'Verifica cosa comprende la lavorazione',testo:'La descrizione richiede la posa, mentre le tariffe trovate comprendono anche la fornitura. Chiarisci il perimetro prima di sostituire il prezzo.'};
 if(/tapparell|avvolgibil/i.test(v.descrizione))return {titolo:'Quale intervento sulla tapparella?',testo:'Distingui il solo comando elettrico dalla motorizzazione completa. Indica anche posa a vista o sottotraccia e dotazioni comprese.'};
 if(/citofon/i.test(v.descrizione))return {titolo:'Punto citofono o apparecchio completo?',testo:'Il listino distingue il terminale, il kit e i collegamenti. Indica quali parti comprende questa voce, per confrontare prezzi riferiti allo stesso intervento.'};
 if(issues.some(s=>/quadro|moduli/.test(s)))return {titolo:'Verifica dimensioni e moduli del quadro',testo:'Le alternative trovate non documentano tutte le caratteristiche richieste. Stesso numero di moduli e stesse dimensioni vanno verificati separatamente.'};
 return {titolo:refs.length?'Le proposte richiedono un chiarimento':'Nessuna corrispondenza trovata',testo:refs.length?'Controlla i motivi indicati nelle schede. Puoi chiarire la lavorazione con Silvio oppure cercare una tariffa nel listino.':'Prova una descrizione più precisa oppure cerca nel listino. Il prezzo attuale resta invariato.'};
}
export function applicaAbbinamentiPrezzi(current:VoceEditor[],snapshot:VoceEditor[],selected:Map<string,QuoteChatReference>,company=false):VoceEditor[] {
 if(JSON.stringify(current)!==JSON.stringify(snapshot)) throw new Error('Il computo è cambiato: ripeti gli abbinamenti.');
 return current.map(v=>{
  const r=selected.get(v.id);if(!r)return v;
  if(problemiAbbinamento(v,r).length || r.price==null || !Number.isFinite(r.price) || r.price<=0) throw new Error('Abbinamento incompatibile: controlla unità e caratteristiche.');
  const acquiredAt=new Date().toISOString();
  return {...v,prezzo:String(r.price),tariffa:r.code,fonte:`${r.sourceName} · ${r.edition??''} · ${r.code}`.slice(0,500),
   progressione_dati:aggiornaProgressioneDaValore(v.progressione_dati??progressioneIniziale({quantita:v.quantita,vendita:v.prezzo}),'vendita',String(r.price)),
   provenienza_prezzo:{version:1 as const,origin:company?'company' as const:'catalogue' as const,reference:{id:r.id,sourceId:r.sourceId,sourceName:r.sourceName,code:r.code,description:r.description,unit:r.unit,price:r.price,edition:r.edition??null},acquiredAt,manualOverride:false,basis:'Abbinamento scelto e confermato nel computo.'}};
 });
}

/** Prepara soltanto corrispondenze univoche per codice; l’applicazione resta esplicita. */
export function codiciEsattiPrezzi(voci:VoceEditor[],results:{id:string;refs:QuoteChatReference[]}[]):Record<string,string> {
 const selected:Record<string,string>={};
 for(const row of voci){
  if(!row.tariffa.trim()||row.provenienza_prezzo?.manualOverride)continue;
  const refs=results.find(r=>r.id===row.id)?.refs.filter(r=>r.code===row.tariffa.trim()&&!problemiAbbinamento(row,r).length)??[];
  if(refs.length===1 && Number(row.prezzo.replace(',','.'))!==refs[0].price)selected[row.id]=refs[0].id;
 }
 return selected;
}
