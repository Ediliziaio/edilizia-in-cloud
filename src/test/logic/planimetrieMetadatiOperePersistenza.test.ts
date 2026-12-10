import { modificaElemento } from '@/components/planimetrie/editor/comandi';
import { firmaVerifica } from '../../../shared/planimetrie/verificaDocumento';
import { describe, expect, it } from 'vitest';
import bilocale from '../../../shared/planimetrie/esempi/bilocale.json';
import { aPlanimetria, daPlanimetria, elementoAModello, elementoDaModello, type Pianta } from '@/components/planimetrie/editor/adattatore';
import { annulla, esegui, nuovaStoria, ripeti } from '@/components/planimetrie/editor/storia';
import { creaInterventoEdilizio } from '../../../shared/planimetrie/interventiEdilizi';
import type { Elemento, Planimetria, StatoPianta } from '../../../shared/planimetrie/modello';
import type { SuperficieFinituraProgetto } from '../../../shared/planimetrie/superficiFiniture';
import type { TaglioNominato } from '../../../shared/planimetrie/proiezioni';
const superficie=(id='fin-A'):SuperficieFinituraProgetto=>({id,nome:'Parete cucina',tipo:'parete',muroId:'m1',faccia:'sinistra',daCm:45.1234,aCm:365.9876,quotaInferioreCm:81.25,quotaSuperioreCm:219.75,origine:'da_documento',campioneId:'metro_salvia',formatoCm:[7.5,15],fugaMm:2,posaGradi:12.5,sfridoPercento:7,strati:[{id:'adesivo',nome:'Adesivo',materiale:'C2TE',funzione:'adesivo',spessoreCm:.4,origine:'da_documento'},{id:'gres',nome:'Gres',funzione:'finitura',spessoreCm:.8,origine:'rilevata'}],fonteProdotto:{url:'https://example.com/prodotto',marca:'Marca inserita',codice:'M1'}});
const taglio=(id='AA'):TaglioNominato=>({id,nome:'Sezione A–A',taglio:{p1:{x:35.125,y:72.875},p2:{x:734.4567,y:590.1234},inverti:true}});
function documento():Planimetria {
 const d=structuredClone(bilocale) as unknown as Planimetria,l=d.livelli[0];l.id='cad-1';
 // Un contorno letto da CAD può avere vertici non ricostruibili dal reticolo muri.
 l.fatto.locali[0].contorno[0]={x:15.123456789,y:15.987654321};
 l.fatto.superficiFiniture=[superficie('fin-fatto')];l.fatto.sezioniProgetto=[taglio('fatto-AA')];
 l.fatto.elementi.push({id:'presa-misurata',tipo:'presa',posizione:{x:125.5,y:318.75},rotazione:17.5,larghezza:8,profondita:4,altezza:8,quotaDaPavimento:115,origine:'rilevata',origineMisure:{altezza:'da_documento'}});
 const a={...structuredClone(l.fatto),id:'A',nome:'Ristrutturazione A',superficiFiniture:[superficie()],sezioniProgetto:[taglio()],interventiEdilizi:[creaInterventoEdilizio('risanamento','int-A')]};
 a.interventiEdilizi[0].geometrie=[{tipo:'area',punti:[{x:52.123,y:103.765},{x:135.5,y:90.25},{x:160.125,y:235.675}],quotaCm:80,origine:'da_documento',fonte:'Tavola rilievo 02'}];
 const b={...structuredClone(l.fatto),id:'B',nome:'Alternativa B',superficiFiniture:[superficie('fin-B')],sezioniProgetto:[taglio('BB')],interventiEdilizi:[creaInterventoEdilizio('acustica','int-B')]};l.proposte=[a,b];
 const altro=structuredClone(l);altro.id='piano-2';altro.nome='Piano superiore';altro.quota=310;d.livelli.push(altro);return d;
}
const geometria=(s:StatoPianta)=>({muri:s.muri,aperture:s.aperture,locali:s.locali,elementi:s.elementi,quote:s.quote,testi:s.testi,aree:s.aree,tracciatiImpianti:s.tracciatiImpianti});
function verificaSeparazione(dopo:Planimetria,prima:Planimetria) {
 expect(geometria(dopo.livelli[0].fatto)).toEqual(geometria(prima.livelli[0].fatto));
 expect(geometria(dopo.livelli[0].proposte[0])).toEqual(geometria(prima.livelli[0].proposte[0]));
 expect(dopo.livelli[0].proposte[1]).toEqual(prima.livelli[0].proposte[1]);expect(dopo.livelli[1]).toEqual(prima.livelli[1]);
}
describe('persistenza opere, superfici e sezioni dell’editor',()=>{
 it('carica metadati nelle coordinate canoniche senza cambiare segno a y o quote',()=>{
  const d=documento(),p=daPlanimetria(d,'cad-1','A'),a=d.livelli[0].proposte[0];
  expect(p.superficiFiniture).toEqual({fatto:d.livelli[0].fatto.superficiFiniture,progetto:a.superficiFiniture});expect(p.interventiEdilizi).toEqual(a.interventiEdilizi);expect(p.sezioniProgetto).toEqual({fatto:d.livelli[0].fatto.sezioniProgetto,progetto:a.sezioniProgetto});
  expect(p.interventiEdilizi?.[0].geometrie[0].punti[0].y).toBe(103.765);expect(p.elementi?.find(e=>e.id==='presa-misurata')).toMatchObject({centro:{x:125.5,y:-318.75},quotaDaPavimento:115});
 });
 it.each(['superficiFiniture','interventiEdilizi','sezioniProgetto'] as const)('salva solo %s preservando esattamente il CAD, gli altri piani e B',campo=>{
  const d=documento(),primo=structuredClone(d),prima=daPlanimetria(d,'cad-1','A');let dopo:Pianta;
  if(campo==='superficiFiniture')dopo={...prima,superficiFiniture:{...prima.superficiFiniture,progetto:[superficie('fin-A-nuova')]}};
  else if(campo==='interventiEdilizi')dopo={...prima,interventiEdilizi:[creaInterventoEdilizio('acustica','int-A-nuovo')]};
  else dopo={...prima,sezioniProgetto:{...prima.sezioniProgetto,progetto:[taglio('CC')]}};
  const salvato=aPlanimetria(dopo,d,'cad-1','A',prima);verificaSeparazione(salvato,d);expect(d).toEqual(primo);
  expect(salvato.livelli[0].proposte[0][campo]).toEqual(campo==='superficiFiniture'?dopo.superficiFiniture?.progetto:campo==='sezioniProgetto'?dopo.sezioniProgetto?.progetto:dopo.interventiEdilizi);
  expect(salvato.livelli[0].proposte[0].locali).toBe(d.livelli[0].proposte[0].locali);expect(salvato.livelli[0].fatto.muri).toBe(d.livelli[0].fatto.muri);
 });
 it('una modifica alle finiture di fatto non modifica quelle della proposta',()=>{
  const d=documento(),prima=daPlanimetria(d,'cad-1','A'),dopo:Pianta={...prima,superficiFiniture:{...prima.superficiFiniture,fatto:[superficie('fin-fatto-nuova')]}};const salvato=aPlanimetria(dopo,d,'cad-1','A',prima);
  expect(salvato.livelli[0].fatto.superficiFiniture?.[0].id).toBe('fin-fatto-nuova');expect(salvato.livelli[0].proposte[0].superficiFiniture).toEqual(d.livelli[0].proposte[0].superficiFiniture);verificaSeparazione(salvato,d);
 });
 it('array vuoti rimuovono superfici, interventi e sezioni della sola variante attiva',()=>{
  const d=documento(),prima=daPlanimetria(d,'cad-1','A'),dopo:Pianta={...prima,superficiFiniture:{...prima.superficiFiniture,progetto:[]},interventiEdilizi:[],sezioniProgetto:{...prima.sezioniProgetto,progetto:[]}};const salvato=aPlanimetria(dopo,d,'cad-1','A',prima),a=salvato.livelli[0].proposte[0];expect(a.superficiFiniture).toEqual([]);expect(a.interventiEdilizi).toEqual([]);expect(a.sezioniProgetto).toEqual([]);expect(salvato.livelli[0].fatto.superficiFiniture).toEqual(d.livelli[0].fatto.superficiFiniture);verificaSeparazione(salvato,d);
  const riaperto=daPlanimetria(salvato,'cad-1','A');expect(riaperto.interventiEdilizi).toEqual([]);expect(riaperto.superficiFiniture?.progetto).toEqual([]);expect(riaperto.sezioniProgetto?.progetto).toEqual([]);
 });
 it('annulla e ripeti ripristinano metadati esatti senza ripassare il CAD nel solver',()=>{
  const d=documento(),p=daPlanimetria(d,'cad-1','A'),nuova:Pianta={...p,superficiFiniture:{...p.superficiFiniture,progetto:[superficie('nuova')]},interventiEdilizi:[],sezioniProgetto:{...p.sezioniProgetto,progetto:[]}};
  const storia=esegui(nuovaStoria(p),nuova),salvato=aPlanimetria(storia.presente,d,'cad-1','A',p),undo=annulla(storia),annullato=aPlanimetria(undo.presente,salvato,'cad-1','A',nuova);expect(annullato.livelli).toEqual(d.livelli);const redo=ripeti(undo),ripetuto=aPlanimetria(redo.presente,annullato,'cad-1','A',p);expect(ripetuto).toEqual(salvato);verificaSeparazione(ripetuto,d);
 });
 it('roundtrip senza precedente conserva tutti i metadati, compresi [] e quote zero',()=>{
  const d=documento();d.livelli[0].fatto.elementi.at(-1)!.quotaDaPavimento=0;d.livelli[0].proposte[0].elementi.at(-1)!.quotaDaPavimento=0;
  const p=daPlanimetria(d,'cad-1','A'),salvato=aPlanimetria(p,d,'cad-1','A'),riaperto=daPlanimetria(salvato,'cad-1','A');expect(riaperto.superficiFiniture).toEqual(p.superficiFiniture);expect(riaperto.interventiEdilizi).toEqual(p.interventiEdilizi);expect(riaperto.sezioniProgetto).toEqual(p.sezioniProgetto);expect(riaperto.elementi?.find(e=>e.id==='presa-misurata')?.quotaDaPavimento).toBe(0);expect(salvato.livelli[1]).toEqual(d.livelli[1]);expect(salvato.livelli[0].proposte[1]).toEqual(d.livelli[0].proposte[1]);
  const rimossa:Pianta={...riaperto,superficiFiniture:{fatto:[],progetto:[]},interventiEdilizi:[],sezioniProgetto:{fatto:[],progetto:[]}},vuoto=aPlanimetria(rimossa,salvato,'cad-1','A');expect(vuoto.livelli[0].proposte[0].superficiFiniture).toEqual([]);expect(vuoto.livelli[0].proposte[0].interventiEdilizi).toEqual([]);expect(vuoto.livelli[0].fatto.sezioniProgetto).toEqual([]);
 });
 it('crea una proposta da soli metadati anche senza nuove pareti o arredi',()=>{
  const d=documento();d.livelli[0].proposte=[];const p=daPlanimetria(d,'cad-1'),nuova:Pianta={...p,superficiFiniture:{...p.superficiFiniture,progetto:[superficie()]},interventiEdilizi:[creaInterventoEdilizio('risanamento','int-nuovo')],sezioniProgetto:{...p.sezioniProgetto,progetto:[taglio()]}};const salvato=aPlanimetria(nuova,d,'cad-1','A',p);expect(salvato.livelli[0].proposte).toHaveLength(1);expect(salvato.livelli[0].proposte[0]).toMatchObject({id:'A',superficiFiniture:[superficie()],sezioniProgetto:[taglio()]});expect(salvato.livelli[0].proposte[0].interventiEdilizi?.[0].id).toBe('int-nuovo');expect(salvato.livelli[1]).toEqual(d.livelli[1]);
 });
 it.each([0,115,227.5])('roundtrip elemento quota base %s senza arrotondamenti o default sostitutivi',quota=>{
  const e:Elemento={id:'presa',tipo:'presa',posizione:{x:115.25,y:135.75},rotazione:25,larghezza:8,profondita:4,altezza:8,quotaDaPavimento:quota,origine:'rilevata'},p=elementoDaModello(e,'esistente'),dopo=elementoAModello(p,'esistente',e);expect(dopo).toEqual(e);
 });
 it('quota base non documentata resta assente anziché ricevere una quota standard',()=>{
  const e:Elemento={id:'presa',tipo:'presa',posizione:{x:115.25,y:135.75},rotazione:25,larghezza:8,profondita:4,altezza:8,origine:'rilevata'};expect(elementoAModello(elementoDaModello(e,'esistente'),'esistente',e)).not.toHaveProperty('quotaDaPavimento');
 });
});

describe('quota della base nel comando reale dell’editor', () => {
 it('imposta zero, annulla/ripete e rimuove senza cambiare ingombro e orientamento', () => {
  const doc=documento(),p=daPlanimetria(doc,'cad-1','A'),id='presa-misurata';
  const prima=p.elementi!.find(e=>e.id===id)!;
  let h=esegui(nuovaStoria(p),modificaElemento(p,id,{quotaDaPavimento:0}));
  expect(h.presente.elementi!.find(e=>e.id===id)).toMatchObject({...prima,quotaDaPavimento:0});
  h=annulla(h); expect(h.presente).toEqual(p);h=ripeti(h);
  const tolta=modificaElemento(h.presente,id,{quotaDaPavimento:undefined});
  expect(elementoAModello(tolta.elementi!.find(e=>e.id===id)!,'esistente')).not.toHaveProperty('quotaDaPavimento');
 });
 it('cambiare la quota esplicita invalida il riscontro degli elementi', () => {
  const doc=documento(),v={id:'oggetti',tipo:'elementi' as const,descrizione:'Posizione e quote degli oggetti'};
  const prima=firmaVerifica(doc,v);doc.livelli[0].proposte[0].elementi.find(e=>e.id==='presa-misurata')!.quotaDaPavimento=0;
  expect(firmaVerifica(doc,v)).not.toBe(prima);
 });
});

describe('opere su un documento importato privo di varianti', () => {
 it('una finitura nello stato di fatto mantiene il CAD esatto e non crea una variante vuota', () => {
  const doc=documento();doc.livelli[0].proposte=[];
  const prima=daPlanimetria(doc,'cad-1','A');
  const dopo={...prima,superficiFiniture:{...prima.superficiFiniture,fatto:[superficie('solo-fatto')]}};
  const salvo=aPlanimetria(dopo,doc,'cad-1','A',prima);
  expect(salvo.livelli[0].fatto.locali).toBe(doc.livelli[0].fatto.locali);
  expect(salvo.livelli[0].fatto.muri).toBe(doc.livelli[0].fatto.muri);
  expect(salvo.livelli[0].proposte).toEqual([]);
  expect(salvo.livelli[0].fatto.superficiFiniture).toEqual([superficie('solo-fatto')]);
 });
 it('una nuova scheda di progetto crea la variante conservando i contorni importati', () => {
  const doc=documento();doc.livelli[0].proposte=[];
  const prima=daPlanimetria(doc,'cad-1','A'),opera=creaInterventoEdilizio('acustica','nuova-opera');
  const salvo=aPlanimetria({...prima,interventiEdilizi:[opera]},doc,'cad-1','A',prima);
  expect(salvo.livelli[0].proposte[0].locali).toBe(doc.livelli[0].fatto.locali);
  expect(salvo.livelli[0].proposte[0].interventiEdilizi).toEqual([opera]);
  expect(salvo.livelli[0].proposte[0].id).toBe('A');
  expect(salvo.livelli[0].fatto).toEqual(doc.livelli[0].fatto);
 });
});
