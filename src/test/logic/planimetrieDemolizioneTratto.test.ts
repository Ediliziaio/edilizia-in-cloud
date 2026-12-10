import { describe, expect, it } from "vitest";
import { piantaVuota, aPlanimetria, daPlanimetria, quoteNellaVista } from "@/components/planimetrie/editor/adattatore";
import { aggiungiApertura, aggiungiParete, eliminaMuro } from "@/components/planimetrie/editor/comandi";
import { conservaPareteRicalcata, modificaTrattoEsistente, trattiAgliIncroci } from "@/components/planimetrie/editor/trattiParete";
import { studioVariante } from "@/lib/planimetrie/studioImmobiliare";
import { calcolaQuantita } from "../../../shared/planimetrie/quantita";
import { validaPlanimetria } from "../../../shared/planimetrie/modello";

function scenario() {
  let p = aggiungiParete(piantaVuota(), { x: 0, y: 0 }, { x: 600, y: 0 }).pianta;
  const muro = p.muri[0];
  p = aggiungiParete(p, { x: 310, y: 5 }, { x: 310, y: 250 }).pianta;
  p = aggiungiParete(p, { x: 470, y: 0 }, { x: 470, y: 250 }).pianta;
  const porta = aggiungiApertura(p, muro.id, "porta", 530);
  return { p: porta.pianta, muro, portaId: porta.id! };
}

describe("demolizione parziale su una parete di sei metri", () => {
  it("conserva la porta sul tratto adiacente, il rilievo e le altre proposte dopo il salvataggio", () => {
    const { p, muro, portaId } = scenario();
    const base = aPlanimetria(p);
    const livello = base.livelli[0];
    livello.proposte = [{ ...livello.fatto, id: "B", nome: "B" }];
    const tratti = trattiAgliIncroci(p, muro);
    expect(tratti).toEqual([{ da: 0, a: 310 }, { da: 310, a: 470 }, { da: 470, a: 600 }]);
    const proposta = modificaTrattoEsistente(p, muro, tratti[0], "da_demolire");
    const doc = aPlanimetria(proposta, base);
    expect(validaPlanimetria(doc)).toMatchObject({ok: true});
    expect(doc.livelli[0].fatto.muri.find(m => m.id === muro.id)).toEqual(livello.fatto.muri[0]);
    expect(doc.livelli[0].fatto.aperture).toEqual(livello.fatto.aperture);
    expect(doc.livelli[0].proposte.find(p => p.id === "B")).toEqual(livello.proposte[0]);
    const riaperta = daPlanimetria(doc, livello.id, "A");
    expect(riaperta.muri.filter(m => m.muroDiFattoId === muro.id)).toHaveLength(2);
    expect(riaperta.aperture.find(a => a.id === portaId)).toMatchObject({ stato: "esistente", posizione: 220 });
    for (const salvata of [doc, aPlanimetria(riaperta, doc)]) {
      const q = calcolaQuantita(salvata);
      expect(Object.values(q).find(v => v.chiave.endsWith(":demolizioni.muri_mq"))?.valore).toBe(8.37);
      const righe = studioVariante(salvata, "A").righe;
      expect(righe.find(r => r.descrizione === "Demolizione tramezzo")?.quantita).toBe(8.37);
      expect(righe.some(r => /nuovo tramezzo|intonaco sulle due facce|nuova porta/i.test(r.descrizione))).toBe(false);
      expect(Object.keys(q).filter(k => k.includes(":costruzioni.") || k.includes(":aperture:nuovo:porta"))).toEqual([]);
    }
  });


  it("conserva gli agganci delle quote a un estremo e un incrocio, anche alla riapertura", () => {
    const { p, muro } = scenario();
    const trasversale = p.muri[2];
    p.quote = [{ id: "quota", p1: muro.p2, p2: trasversale.p1, scostamento: 10,
      riferimenti: { p1: { tipo: "estremo", estremo: "p2", muroId: muro.id },
        p2: { tipo: "intersezione", muroId: trasversale.id, altroMuroId: muro.id } } }];
    const base = aPlanimetria(p);
    const modificata = modificaTrattoEsistente(p, muro, { da: 0, a: 310 }, "da_demolire");
    const doc = aPlanimetria(modificata, base);
    expect(doc.livelli[0].fatto.quote).toEqual(base.livelli[0].fatto.quote);
    for (const pianta of [modificata, daPlanimetria(doc)]) {
      const [stato] = quoteNellaVista(pianta, "progetto");
      expect(stato.daRivedere).toBe(false);
      expect(stato.quota.riferimenti?.p1?.muroId).not.toBe(muro.id);
      expect(stato.quota.p1).toEqual(muro.p2);
      expect(quoteNellaVista(pianta,"fatto")[0].daRivedere).toBe(false);
    }
  });

  it("preserva il contorno importato al filo interno cambiando solo la proposta", () => {
    const { p } = scenario();
    const base = aPlanimetria(p);
    const piano = base.livelli[0];
    piano.fatto.locali = [{ id: "lav", nome: "Lavanderia", destinazione: "lavanderia", altezza: 270, origine: "da_documento",
      contorno: [{ x: 310, y: -5.4 }, { x: 470, y: -5.35 }, { x: 470, y: -240 }, { x: 310, y: -240 }] }];
    const lavorazione = daPlanimetria(base);
    const modificata = modificaTrattoEsistente(lavorazione,lavorazione.muri[0],{da:0,a:310},"da_demolire");
    expect(aPlanimetria(modificata,base).livelli[0].fatto.locali[0].contorno).toEqual(piano.fatto.locali[0].contorno);
  });

  it("protegge tutti i tratti di una parete bloccata", () => {
    const { p, muro } = scenario();
    const protetto = { ...muro, bloccato: true };
    const bloccata = { ...p, muri: [protetto, ...p.muri.slice(1)] };
    expect(modificaTrattoEsistente(bloccata, protetto, { da: 0, a: 310 }, "da_demolire")).toBe(bloccata);
  });

  it("blocca il taglio in mezzo a una porta", () => {
    const { p, muro } = scenario();
    const sulGiunto = aggiungiApertura(p, muro.id, "porta", 310).pianta;
    expect(modificaTrattoEsistente(sulGiunto, muro, { da: 0, a: 310 }, "da_demolire")).toBe(sulGiunto);
  });

  it("risolve il ricalco in senso inverso con la porta duplicata", () => {
    const { p, muro, portaId } = scenario();
    const demolita = eliminaMuro(p, muro.id, "progetto");
    const nuova = aggiungiParete(demolita, { x: 600, y: 0 }, { x: 310, y: 0 }, { stato: "nuovo" });
    const duplicata = aggiungiApertura(nuova.pianta, nuova.id!, "porta", 70, { stato: "nuovo" }).pianta;
    const corretta = conservaPareteRicalcata(duplicata, duplicata.muri.at(-1)!);
    expect(corretta.aperture).toHaveLength(1);
    expect(corretta.aperture[0]).toMatchObject({ id: portaId, stato: "esistente" });
    expect(corretta.muri.some(m => m.stato === "nuovo")).toBe(false);
    expect(Object.values(calcolaQuantita(aPlanimetria(corretta))).find(v => v.chiave.endsWith(":demolizioni.muri_mq"))?.valore).toBe(8.37);
  });
});
