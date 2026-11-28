import { calcolaDimensionamentoCasa, verificaDatiDimensionamentoCasa, type DatiDimensionamentoCasa } from "../../../shared/planimetrie/dimensionamentoCasa";
import { areaPoligono } from "../../../shared/planimetrie/geometria";
import { campoSulTetto, faldeDelLivello } from "../../../shared/planimetrie/energiaVilla";
import { eAmbienteInterno, type Planimetria } from "../../../shared/planimetrie/modello";
import { firmaGeometriaComputo } from "./completaVoceStudio";

export function contestoCalcoliCasa(doc: Planimetria, livelloId: string, propostaId: string) {
  const piano=doc.livelli.find(l=>l.id===livelloId), proposta=piano?.proposte.find(p=>p.id===propostaId);
  if (!piano || !proposta) throw Error("Scegli la variante del piano per i calcoli.");
  const locali=proposta.locali.filter(eAmbienteInterno);
  return {piano,proposta,firma:firmaGeometriaComputo(piano,proposta),geometria:{
    superficieMq:locali.reduce((s,l)=>s+areaPoligono(l.contorno)/10000,0),
    volumeM3:locali.reduce((s,l)=>s+areaPoligono(l.contorno)/10000*l.altezza/100,0),
    pannelli:piano.tetto?.fotovoltaico?campoSulTetto(faldeDelLivello(proposta,piano.tetto),piano.tetto).length:undefined,
  }};
}

export function salvaCalcoliCasa(doc: Planimetria, livelloId: string, propostaId: string, dati: DatiDimensionamentoCasa) {
  const problemi=verificaDatiDimensionamentoCasa(dati);
  if(problemi.length)throw Error(problemi[0]);
  const {firma}=contestoCalcoliCasa(doc,livelloId,propostaId);
  return {...doc,livelli:doc.livelli.map(l=>l.id===livelloId?{...l,proposte:l.proposte.map(p=>p.id===propostaId?
    {...p,dimensionamentoCasa:{...structuredClone(dati),firmaModello:firma}}:p)}:l)};
}

export function risultatiCalcoliCasa(doc: Planimetria, livelloId: string, propostaId: string) {
  const {proposta,firma}=contestoCalcoliCasa(doc,livelloId,propostaId), dati=proposta.dimensionamentoCasa;
  const scaduti=!!dati && dati.firmaModello!==firma;
  return {dati,scaduti,sezioni:calcolaDimensionamentoCasa(dati)};
}
