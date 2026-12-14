/**
 * Il computo aperto dal preventivo e lo studio della variante leggono la stessa pianta:
 * per lo spostamento del tramezzo del progetto di collaudo devono dare le stesse voci,
 * con le stesse quantità e gli stessi importi (24/11/2026).
 */
import { describe, expect, it } from "vitest";
import { calcolaVoce } from "@/lib/computo/editorNativo";
import {
  confrontaComputoConPianta, misureDalProgetto, tipiDaQuotare, vociDallaPianta, type OrigineComputoPianta,
} from "@/lib/computo/computoDallaPianta";
import { importiLavorazioni, studioVariante } from "@/lib/planimetrie/studioImmobiliare";
import { conPrezziProposti, FONTE_INDICATIVA, FONTI_VUOTE, type FontiPrezzi } from "@/lib/planimetrie/prezziProposti";
import { piantaCollaudoConVariante } from "../fixtures/piantaCollaudo";

const origine: OrigineComputoPianta = { id: "00000000-0000-4000-8000-000000000001", livelloId: "pt", propostaId: "A", titolo: "Collaudo", versione: 1 };
const doc = piantaCollaudoConVariante();
const UNITA = { "m²": "mq", "m³": "mc", m: "ml", cad: "pz", "a corpo": "a corpo", kg: "kg", l: "l" } as const;

/** Le voci del computo come lo studio le conta: descrizione, unità, quantità, prezzo, importo. */
function dalComputo(fonti: FontiPrezzi) {
  const opere = misureDalProgetto(doc, origine, fonti).filter(m => m.chiave.startsWith("opera:"));
  return vociDallaPianta(opere, 1).map(v => {
    const c = calcolaVoce(v);
    return [v.descrizione.split(" — ")[0], v.unita, c.quantita, c.prezzo, c.importo, v.fonte];
  });
}
function dalloStudio(fonti: FontiPrezzi) {
  return conPrezziProposti(studioVariante(doc, "A").righe, fonti).map(r =>
    [r.descrizione, UNITA[r.unita], r.quantita, r.prezzo!.importo, Math.round(r.quantita! * r.prezzo!.importo * 100) / 100, r.prezzo!.fonte]);
}
const ordina = <T,>(righe: T[]) => [...righe].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));

describe("computo dalla pianta = studio della variante (tramezzo spostato di 40 cm)", () => {
  it("stesse voci, quantità, prezzi indicativi e importi, lavorazioni indotte comprese", () => {
    const computo = dalComputo(FONTI_VUOTE);
    expect(ordina(computo)).toEqual(ordina(dalloStudio(FONTI_VUOTE)));
    expect(computo.map(r => r[0])).toEqual(expect.arrayContaining([
      "Carico, trasporto e smaltimento delle macerie", "Ripristino del pavimento nella traccia della parete demolita",
      "Intonaco sulle due facce della nuova parete", "Tinteggiatura delle due facce della nuova parete", "Battiscopa ai piedi della nuova parete",
    ]));
    expect(computo.every(r => r[5] === FONTE_INDICATIVA)).toBe(true);
    const totale = Math.round(computo.reduce((t, r) => t + (r[4] as number), 0) * 100) / 100;
    expect(totale).toBe(importiLavorazioni(conPrezziProposti(studioVariante(doc, "A").righe)).importo);
    expect(totale).toBe(2642.4);
  });

  it("col listino dell'azienda prende gli stessi prezzi dello studio, e il resto indicativo con la fonte", () => {
    const fonti: FontiPrezzi = { ...FONTI_VUOTE, listino: [
      { codice: "DEM.01", descrizione: "Demolizione di tramezzi interni", unita: "mq", prezzo: 32.2 },
      { codice: "DEM.09", descrizione: "Trasporto e smaltimento macerie in discarica autorizzata", unita: "corpo", prezzo: 550 },
    ] };
    const computo = dalComputo(fonti);
    expect(ordina(computo)).toEqual(ordina(dalloStudio(fonti)));
    const voci = vociDallaPianta(misureDalProgetto(doc, origine, fonti).filter(m => m.chiave.startsWith("opera:")), 1);
    expect(voci.find(v => v.descrizione.startsWith("Demolizione tramezzo"))).toMatchObject({ prezzo: "32.2", fonte: "Listino aziendale", tariffa: "DEM.01" });
    expect(voci.find(v => v.descrizione.startsWith("Carico"))).toMatchObject({ prezzo: "550", unita: "a corpo", corpo: true });
    expect(voci.find(v => v.descrizione.startsWith("Intonaco"))).toMatchObject({ prezzo: "24", fonte: FONTE_INDICATIVA });
    expect(tipiDaQuotare(doc, origine)).toContain("intonaco");
  });

  it("senza fonti (chi non vede gli importi) le voci nascono senza prezzo", () => {
    expect(misureDalProgetto(doc, origine).every(m => !m.prezzo)).toBe(true);
  });

  it("ripetere la stessa modifica non crea righe doppie", () => {
    const proposte = misureDalProgetto(doc, origine, FONTI_VUOTE);
    expect(new Set(proposte.map(p => p.chiave)).size).toBe(proposte.length);
    expect(proposte.find(p => p.nome.startsWith("Intonaco"))?.chiave).toBe("opera:muro:n1:nuovo:tramezzo:intonaco");
    const importate = vociDallaPianta(proposte.filter(p => p.chiave.startsWith("opera:")), 1);
    const dopo = confrontaComputoConPianta(importate, misureDalProgetto(doc, origine, FONTI_VUOTE), 1);
    expect(dopo.disponibili.filter(p => p.chiave.startsWith("opera:"))).toEqual([]);
    expect(dopo.variazioni).toEqual([]);
    expect(dopo.daVerificare).toEqual([]);
  });

  it("le bozze salvate con le chiavi di prima si ricollegano", () => {
    const proposte = misureDalProgetto(doc, origine, FONTI_VUOTE);
    expect(proposte.find(p => p.chiave === "opera:muro:t1:da_demolire:tramezzo")?.chiavePrecedente).toBe("Soggiorno|Demolizione di tramezzo|mq");
    // Una bozza di prima del raggruppamento: la misura è legata a «stanza|descrizione|unità».
    const vecchia = vociDallaPianta(proposte.filter(p => p.chiave === "opera:muro:t1:da_demolire:tramezzo"), 1)
      .map(v => ({ ...v, misure: v.misure.map(m => ({ ...m, dallaPianta: { ...m.dallaPianta!, chiave: "Soggiorno|Demolizione di tramezzo|mq" } })) }));
    const r = confrontaComputoConPianta(vecchia, proposte, 1);
    expect(r.daVerificare).toEqual([]);
    expect(r.disponibili.some(p => p.chiave === "opera:muro:t1:da_demolire:tramezzo")).toBe(false);
  });
});

it("riporta battiscopa, posa e rivestimento della stanza senza duplicare la faccia della parete",()=>{
  const d=piantaCollaudoConVariante();
  const [sx,dx]=d.livelli[0].proposte[0].locali;
  sx.finiture={pavimento:"Parquet"};
  const prima=misureDalProgetto(d,origine,FONTI_VUOTE);
  expect(prima.find(x=>x.nome.startsWith("Battiscopa ai piedi"))?.quantita).toBe(3.1);
  dx.finiture={rivestimento:{materiale:"Gres",altezza:120}};
  const m=misureDalProgetto(d,origine,FONTI_VUOTE);
  const locali=m.filter(x=>x.oggetto?.id===sx.id);
  expect(locali.find(x=>x.nome.startsWith("Battiscopa"))).toMatchObject({quantita:16.2,riferimento:sx.nome});
  expect(locali.filter(x=>x.unita==="mq")).toHaveLength(1);
  expect(m.find(x=>x.nome.startsWith("Battiscopa ai piedi"))).toBeUndefined();
  expect(m.find(x=>x.nome.startsWith("Rivestimento"))?.oggetto?.id).toBe(dx.id);
  const v=vociDallaPianta(m,1);
  expect(confrontaComputoConPianta(v,m,1).disponibili).toEqual([]);
});

it("mantiene distinti prezzi diversi e misure sospese, anche con la stessa chiave storica",()=>{
  const base=misureDalProgetto(doc,origine,FONTI_VUOTE).find(m=>m.prezzo && m.chiavePrecedente)!;
  const altre=[base,{...base,chiave:"seconda",prezzo:{...base.prezzo!,importo:base.prezzo!.importo+3}},
    {...base,chiave:"terza",quantita:null,quantificazioneSospesa:true}];
  const v=vociDallaPianta(altre,1);
  expect(v).toHaveLength(3);
  expect(calcolaVoce(v[1]).prezzo).toBe(base.prezzo!.importo+3);
  expect(calcolaVoce(v[2]).importo).toBeNull();
  expect(confrontaComputoConPianta(v,altre,1).haMisureDaAggiornare).toBe(false);
});

it("la prima apertura importa posa e fornitura con prezzi distinti senza aggiungere le superfici di rilievo",async()=>{
  const {vociInizialiDaPianta,righeOpere}=await import("@/lib/computo/computoDallaPianta");
  const {configuraPavimento}=await import("@/lib/planimetrie/fornituraPavimento");
  const d=piantaCollaudoConVariante();
  const locale=d.livelli[0].proposte[0].locali[0];
  locale.finiture={pavimento:"Parquet"};
  const r=righeOpere(d,"pt","A").find(v=>v.pavimento)!;
  const iniziali=misureDalProgetto(d,origine,FONTI_VUOTE);
  const originali=vociInizialiDaPianta(iniziali,1);
  const posa=originali.find(v=>v.descrizione.startsWith("Posa pavimento"))!;
  posa.prezzo="18";
  const progetto=configuraPavimento(d,"A",r,{sfrido:10,materiale:35,posa:15});
  const opere=righeOpere(progetto,"pt","A");
  const misure=misureDalProgetto(progetto,origine,FONTI_VUOTE,opere);
  expect(misure).toEqual(misureDalProgetto(progetto,origine,FONTI_VUOTE));
  const revisione=confrontaComputoConPianta(originali,misure,2,iniziali);
  expect(revisione.daVerificare).toHaveLength(0);
  expect(revisione.disponibili.filter(m=>!m.soloRilievo).map(m=>m.nome)).toEqual([expect.stringContaining("Fornitura pavimento")]);
  expect(revisione.voci.find(v=>v.id===posa.id)?.prezzo).toBe("18");
  const ritorno=confrontaComputoConPianta(revisione.voci,iniziali,3,misure);
  expect(ritorno.disponibili.filter(m=>!m.soloRilievo)).toHaveLength(0);
  expect(ritorno.daVerificare).toHaveLength(0);
  const voci=vociInizialiDaPianta(misure,1);
  expect(voci.find(v=>v.descrizione.startsWith("Posa pavimento"))?.prezzo).toBe("15");
  expect(voci.find(v=>v.descrizione.startsWith("Fornitura pavimento"))?.prezzo).toBe("35");
  expect(voci.some(v=>v.capitolo==="Superfici")).toBe(false);
  expect(confrontaComputoConPianta(voci,misure,1).disponibili.every(m=>m.soloRilievo)).toBe(true);
});
