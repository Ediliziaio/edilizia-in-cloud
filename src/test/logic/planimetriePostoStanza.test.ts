/**
 * Una stanza scritta a misure nasce dal lato scelto e con la luce interna dichiarata.
 * Prima andava sempre a destra della pianta e, accanto a un muro da 30 cm, 3,00 m diventavano 2,90.
 */
import { describe, expect, it } from "vitest";
import { aPlanimetria, contornoInterno, daPlanimetria, piantaVuota, type Pianta, type Punto } from "@/components/planimetrie/editor/adattatore";
import { aggiungiStanza, aggiungiStanzaDaMisure, provaPosto, rettangolo, stanzaGuidataDaLati, type LatoStanza } from "@/components/planimetrie/editor/comandi";
import { comandiDaChatDisegno } from "@/components/planimetrie/editor/comandiChat";
import { piantaCollaudo } from "../fixtures/piantaCollaudo";
import { interniSovrapposti } from "../../../shared/planimetrie/geometria";
import { verificaPianta } from "../../../shared/planimetrie/verifiche";

const LATI: LatoStanza[] = ["destra", "sinistra", "sopra", "sotto"];
const luce = (c: Punto[]) => {
  const x = c.map(p => p.x), y = c.map(p => p.y);
  return [Math.max(...x) - Math.min(...x), Math.max(...y) - Math.min(...y)].map(n => Math.round(n * 10) / 10);
};
const nuova = (p: Pianta) => p.locali.at(-1)!;

/** Una casa di una stanza sola, con i muri dello spessore richiesto. */
const casa = (spessore: number) => aggiungiStanzaDaMisure(piantaVuota(), 500, 400, { nome: "Sala", spessore }).pianta;

describe("la luce interna è quella scritta", () => {
  for (const spessore of [8, 10, 30, 45]) for (const lato of LATI) {
    it(`accanto a un muro da ${spessore} cm, ${lato}`, () => {
      const prima = casa(spessore);
      const { pianta } = aggiungiStanzaDaMisure(prima, 300, 250, { posto: { lato } });
      expect(luce(contornoInterno(pianta, nuova(pianta)))).toEqual([300, 250]);
      // la parete in comune resta una sola, e la stanza di prima non cambia
      expect(pianta.muri).toHaveLength(7);
      expect(contornoInterno(pianta, pianta.locali[0])).toEqual(contornoInterno(prima, prima.locali[0]));
    });
  }
  it("anche dopo il salvataggio, nel documento", () => {
    const doc = piantaCollaudo();
    const { pianta } = stanzaGuidataDaLati(daPlanimetria(doc, "pt"), 300, 400, { nome: "Nuova", destinazione: "camera", stato: "esistente", posto: { lato: "destra" } });
    const l = aPlanimetria(pianta, doc, "pt").livelli[0].fatto.locali.find(x => x.nome === "Nuova")!;
    expect(luce(l.contorno)).toEqual([300, 400]);
  });
});

describe("da che parte va", () => {
  it("finisce dal lato chiesto e non si sovrappone a niente", () => {
    const base = daPlanimetria(piantaCollaudo(), "pt");
    const xs = base.locali.flatMap(l => l.contorno.map(p => p.x)), ys = base.locali.flatMap(l => l.contorno.map(p => p.y));
    for (const lato of LATI) {
      const { contorno, libero } = provaPosto(base, "fatto", 300, 300, { lato });
      expect(libero).toBe(true);
      expect(base.locali.some(l => interniSovrapposti(contorno, l.contorno))).toBe(false);
      const cx = contorno.map(p => p.x), cy = contorno.map(p => p.y);
      if (lato === "destra") expect(Math.min(...cx)).toBeGreaterThanOrEqual(Math.max(...xs) - 1);
      if (lato === "sinistra") expect(Math.max(...cx)).toBeLessThanOrEqual(Math.min(...xs) + 1);
      if (lato === "sotto") expect(Math.min(...cy)).toBeGreaterThanOrEqual(Math.max(...ys) - 1);
      if (lato === "sopra") expect(Math.max(...cy)).toBeLessThanOrEqual(Math.min(...ys) + 1);
    }
  });
  it("accanto a una stanza, il lato già occupato si riconosce", () => {
    const due = aggiungiStanzaDaMisure(casa(10), 300, 400, { nome: "Camera", posto: { lato: "destra" } }).pianta;
    const [sala, camera] = due.locali;
    expect(provaPosto(due, "fatto", 200, 200, { lato: "destra", accanto: sala.id }).libero).toBe(false);
    expect(provaPosto(due, "fatto", 200, 200, { lato: "sotto", accanto: sala.id }).libero).toBe(true);
    // sotto la sala una stanza più larga della sala arriva sotto la camera: è libero, sotto non c'è nessuno
    expect(provaPosto(due, "fatto", 700, 200, { lato: "sotto", accanto: sala.id }).libero).toBe(true);
    expect(provaPosto(due, "fatto", 200, 200, { lato: "sinistra", accanto: camera.id }).libero).toBe(false);
  });
  it("nel progetto una stanza da demolire lascia il posto, oggi no", () => {
    const due = aggiungiStanzaDaMisure(casa(10), 300, 400, { nome: "Ripostiglio", posto: { lato: "destra" } }).pianta;
    const demolita = { ...due, locali: due.locali.map((l, i) => i ? { ...l, stato: "da_demolire" as const } : l) };
    const posto = { lato: "destra" as const, accanto: due.locali[0].id };
    expect(provaPosto(demolita, "progetto", 200, 200, posto).libero).toBe(true);
    expect(provaPosto(demolita, "fatto", 200, 200, posto).libero).toBe(false);
  });
  it("in una casa a L parte dalla parete vera, non dallo spigolo in mezzo al giardino", () => {
    const L = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 400 }, { x: 700, y: 400 }, { x: 700, y: 800 }, { x: 0, y: 800 }];
    const p = aggiungiStanza(piantaVuota(), L).pianta;
    const { contorno } = provaPosto(p, "fatto", 300, 300, { lato: "destra" });
    expect(Math.min(...contorno.map(q => q.y))).toBe(400);
    const { pianta } = aggiungiStanzaDaMisure(p, 300, 300, { posto: { lato: "destra" } });
    expect(pianta.muri).toHaveLength(9);
  });
  it("accanto a una stanza col contorno sul filo interno usa la parete, non ne aggiunge un'altra addosso", () => {
    const p = casa(30);
    const interno = { ...p, locali: p.locali.map(l => ({ ...l, contorno: contornoInterno(p, l), alFiloInterno: true })) };
    for (const lato of LATI) {
      const { pianta } = aggiungiStanzaDaMisure(interno, 300, 250, { posto: { lato, accanto: p.locali[0].id } });
      expect(pianta.muri, lato).toHaveLength(7);
      expect(luce(contornoInterno(pianta, nuova(pianta))), lato).toEqual([300, 250]);
    }
  });
  it("sulla pianta vuota la prima stanza parte da zero", () => {
    const { pianta } = aggiungiStanzaDaMisure(piantaVuota(), 350, 400);
    expect(nuova(pianta).contorno).toEqual(rettangolo({ x: 0, y: 0 }, { x: 360, y: 410 }));
  });
});

describe("aggiungere una stanza non tocca le altre", () => {
  // Il progetto tiene soggiorno e camera separati anche se il tramezzo fra loro è segnato da demolire.
  const progetto = () => {
    const doc = piantaCollaudo(), { fatto } = doc.livelli[0];
    doc.livelli[0].proposte = [{ ...structuredClone(fatto), id: "A", nome: "Variante A",
      muri: fatto.muri.map(m => m.id === "t1" ? { ...m, stato: "da_demolire" as const } : m),
      aperture: fatto.aperture.map(a => a.id === "p1" ? { ...a, stato: "da_demolire" as const } : a) }];
    return doc;
  };
  for (const lato of LATI) it(`restano tutte, com'erano (${lato})`, () => {
    const doc = progetto(), prima = daPlanimetria(doc, "pt", "A");
    // accanto allo studio, lontano dal tramezzo che si demolisce
    const { pianta } = stanzaGuidataDaLati(prima, 300, 200, { nome: "Lavanderia", stato: "nuovo", posto: { lato, accanto: lato === "destra" ? "l5" : undefined } });
    const dopo = aPlanimetria(pianta, doc, "pt", "A", prima).livelli[0].proposte[0].locali;
    expect(dopo.map(l => l.nome).sort()).toEqual(["Bagno", "Camera", "Disimpegno", "Lavanderia", "Soggiorno", "Studio"]);
    for (const l of doc.livelli[0].proposte[0].locali) expect(dopo.find(x => x.id === l.id)?.contorno, l.nome).toEqual(l.contorno);
  });
  it("chi demolisce il tramezzo nell'editor ottiene invece un ambiente solo", () => {
    const doc = progetto();
    const { proposte: [a] } = doc.livelli[0];
    a.muri = a.muri.map(m => m.id === "t1" ? { ...m, stato: "esistente" as const } : m);
    a.aperture = a.aperture.map(x => x.id === "p1" ? { ...x, stato: "esistente" as const } : x);
    const prima = daPlanimetria(doc, "pt", "A");
    const dopo = { ...prima, muri: prima.muri.map(m => m.id === "t1" ? { ...m, stato: "da_demolire" as const } : m) };
    expect(aPlanimetria(dopo, doc, "pt", "A", prima).livelli[0].proposte[0].locali.map(l => l.nome).sort())
      .toEqual(["Bagno", "Disimpegno", "Soggiorno", "Studio"]);
  });
});

it("la chat affianca una stanza anche a un muro da 30, che prima rifiutava", () => {
  const base = { ...casa(30) };
  const { passi, avvisi } = comandiDaChatDisegno(base, "fatto", "Studio 3,00 x 2,50 m a sinistra della sala");
  expect(avvisi).toEqual([]);
  expect(luce(contornoInterno(passi[0].pianta, nuova(passi[0].pianta)))).toEqual([300, 250]);
  const doc = aPlanimetria(passi[0].pianta);
  expect(verificaPianta(doc, "fatto").filter(v => v.esito === "errore")).toEqual([]);
});
