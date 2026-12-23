/**
 * Stanze del progetto (22/12/2026): riaprendo la pianta una stanza aggiunta aveva i lati bloccati, non si arredava,
 * non si eliminava e la chat non la trovava; e il lato chiuso da un tramezzo nuovo non si correggeva mai.
 */
import { describe, expect, it } from "vitest";
import { aPlanimetria, daPlanimetria, datiVista, type Pianta } from "@/components/planimetrie/editor/adattatore";
import { aggiungiParete, aggiungiStanza, correggiLato, eliminaLocale, impostaLatoStanza, latoSiCambia, provaPosto, rinominaStanza, stanzaGuidataDaLati } from "@/components/planimetrie/editor/comandi";
import { comandiDaChatDisegno } from "@/components/planimetrie/editor/comandiChat";
import { validaPlanimetria, type Planimetria } from "../../../shared/planimetrie/modello";
import { piantaCollaudo } from "@/test/fixtures/piantaCollaudo";

const conVariante = () => {
  const doc = piantaCollaudo();
  doc.livelli[0].proposte = [{ ...structuredClone(doc.livelli[0].fatto), id: "A", nome: "Variante A" }];
  return doc;
};
const apri = (doc: Planimetria) => daPlanimetria(doc, "pt", "A");
const salva = (pianta: Pianta, doc: Planimetria, prima: Pianta) => aPlanimetria(pianta, doc, "pt", "A", prima);
const stanze = (pianta: Pianta, doc: Planimetria) => datiVista(pianta, doc, "progetto", "pt", "A").locali;
const stanza = (pianta: Pianta, doc: Planimetria, nome: string) => stanze(pianta, doc).find(l => l.nome === nome)!;
const lati = (l: { lati: number[] }) => l.lati.map(x => Math.round(x * 10) / 10);

describe("una stanza aggiunta nel progetto resta una stanza anche riaprendo", () => {
  const aggiunta = () => {
    const doc = conVariante(), prima = apri(doc);
    const { pianta, id } = stanzaGuidataDaLati(prima, 300, 200, { nome: "Lavanderia", destinazione: "lavanderia", stato: "nuovo", posto: { lato: "destra", accanto: "l5" } });
    const salvato = salva(pianta, doc, prima);
    return { id, pianta, salvato, riaperta: apri(salvato) };
  };

  it("si riapre uguale: stesse misure, e salvando senza toccare niente non cambia niente", () => {
    const { id, pianta, salvato, riaperta } = aggiunta();
    expect(riaperta.locali.find(l => l.id === id)).toMatchObject({ nome: "Lavanderia", stato: "nuovo" });
    expect(lati(stanza(riaperta, salvato, "Lavanderia")).sort()).toEqual(lati(stanza(pianta, salvato, "Lavanderia")).sort());
    expect(salva(riaperta, salvato, riaperta)).toEqual(salvato);
    expect(riaperta.locali.filter(l => l.stato !== "nuovo").map(l => l.id)).toEqual(salvato.livelli[0].fatto.locali.map(l => l.id));
  });

  it("si allarga, si rinomina e si elimina", () => {
    const { id, salvato, riaperta } = aggiunta();
    const lato = lati(stanza(riaperta, salvato, "Lavanderia")).indexOf(300);
    const larga = impostaLatoStanza(riaperta, id, lato, 360);
    const conLarga = salva(larga, salvato, riaperta);
    expect(lati(stanza(larga, conLarga, "Lavanderia")).sort()).toEqual([200, 200, 360, 360]);
    expect(conLarga.livelli[0].fatto).toEqual(salvato.livelli[0].fatto);

    const rinominata = rinominaStanza(riaperta, id, riaperta.locali.find(l => l.id === id)!, { nome: "Dispensa" }, "progetto");
    expect(stanze(rinominata, salva(rinominata, salvato, riaperta)).map(l => l.nome)).toContain("Dispensa");

    const senza = eliminaLocale(riaperta, id, "progetto"), dopo = salva(senza, salvato, riaperta);
    expect(stanze(senza, dopo).map(l => l.nome)).not.toContain("Lavanderia");
    expect(dopo.livelli[0].proposte[0].muri).toHaveLength(salvato.livelli[0].fatto.muri.length);
  });

  it("occupa il suo posto e la chat la trova", () => {
    const { salvato, riaperta } = aggiunta();
    expect(provaPosto(riaperta, "progetto", 300, 200, { lato: "destra", accanto: "l5" }).libero).toBe(false);
    const { passi, avvisi } = comandiDaChatDisegno(riaperta, "progetto", "Ridimensiona lavanderia a 3,60 x 2 m", { documento: salvato, livelloId: "pt", propostaId: "A" });
    expect(avvisi).toEqual([]);
    expect(passi).toHaveLength(1);
  });

  it("una stanza disegnata solo col contorno non sparisce alla prima modifica dopo la riapertura", () => {
    const doc = conVariante(), prima = apri(doc);
    const { pianta } = aggiungiStanza(prima, [{ x: 2000, y: 0 }, { x: 2300, y: 0 }, { x: 2300, y: 200 }, { x: 2000, y: 200 }], { nome: "Tettoia", stato: "nuovo", senzaMuri: true });
    const salvato = salva(pianta, doc, prima), riaperta = apri(salvato);
    const altrove = aggiungiParete(riaperta, { x: 100, y: 200 }, { x: 200, y: 200 }, { stato: "nuovo" }).pianta;
    expect(stanze(altrove, salva(altrove, salvato, riaperta)).map(l => l.nome)).toContain("Tettoia");
  });

  it("nel progetto non è una misura da controllare sul posto; nel rilievo sì", () => {
    const nuova = stanzaGuidataDaLati(apri(conVariante()), 300, 200, { stato: "nuovo", posto: { lato: "destra", accanto: "l5" } });
    const muri = nuova.pianta.muri.filter(m => m.stato === "nuovo");
    expect(muri.length).toBeGreaterThan(2);
    expect(muri.every(m => m.origine === "rilevata" && !m.funzioneDaVerificare)).toBe(true);
    const oggi = stanzaGuidataDaLati(apri(conVariante()), 300, 200, { stato: "esistente", posto: { lato: "destra" } });
    expect(oggi.pianta.muri.at(-1)).toMatchObject({ origine: "stimata", funzioneDaVerificare: true });
  });
});

describe("il lato che finisce contro una parete nuova si corregge spostando la parete", () => {
  /** Il soggiorno (5,00 × 4,00) diviso da un tramezzo nuovo: 2,80 e 2,10. */
  const diviso = () => {
    const doc = conVariante(), prima = apri(doc);
    const { pianta, id } = aggiungiParete(prima, { x: 285, y: 15 }, { x: 285, y: -405 }, { stato: "nuovo" });
    return { doc: salva(pianta, doc, prima), pianta, id: id! };
  };
  type Vista = ReturnType<typeof stanza>;
  const libero = (pianta: Pianta, l: Vista) => l.contorno.flatMap((_, i) => latoSiCambia(pianta, { ...l, alFiloInterno: true }, i, "progetto") ? [i] : []);
  const impostaLatoConParete = (pianta: Pianta, l: Vista, lato: number, cm: number) => correggiLato(pianta, l, lato, cm, "progetto");

  it("si scrivono solo i lati che toccano la parete nuova", () => {
    const { doc, pianta } = diviso();
    const [sala, nuova, camera] = ["Soggiorno", "Stanza", "Camera"].map(n => stanza(pianta, doc, n));
    expect(lati(sala)).toEqual([280, 400, 280, 400]);
    expect(libero(pianta, sala).map(i => lati(sala)[i])).toEqual([280, 280]);
    expect(libero(pianta, nuova).map(i => lati(nuova)[i])).toEqual([210, 210]);
    expect(libero(pianta, camera)).toEqual([]);
  });

  for (const [nome, cm, altra] of [["Stanza", 180, 310], ["Stanza", 247, 243], ["Soggiorno", 330, 160]] as const) {
    it(`${nome} a ${cm} cm: l'altra diventa ${altra} e i muri di oggi stanno fermi`, () => {
      const { doc, pianta } = diviso(), l = stanza(pianta, doc, nome);
      const nuova = impostaLatoConParete(pianta, l, libero(pianta, l)[0], cm)!;
      const dopo = salva(nuova, doc, pianta);
      expect(lati(stanza(nuova, dopo, nome)).filter(x => x !== 400)).toEqual([cm, cm]);
      expect(lati(stanza(nuova, dopo, nome === "Stanza" ? "Soggiorno" : "Stanza")).filter(x => x !== 400)).toEqual([altra, altra]);
      expect(dopo.livelli[0].fatto).toEqual(doc.livelli[0].fatto);
      expect(validaPlanimetria(dopo)).toMatchObject({ ok: true });
    });
  }

  it("non scavalca un altro muro, né uno di oggi né uno nuovo", () => {
    const { doc, pianta } = diviso(), l = stanza(pianta, doc, "Soggiorno"), [i] = libero(pianta, l);
    expect(impostaLatoConParete(pianta, l, i, 900)).toBeNull();
    const conAltra = aggiungiParete(pianta, { x: 400, y: 15 }, { x: 400, y: -405 }, { stato: "nuovo" }).pianta;
    expect(impostaLatoConParete(conAltra, l, i, 420)).toBeNull();
    expect(impostaLatoConParete(conAltra, l, i, 350)).not.toBeNull();
  });

  it("una parete nuova attaccata alla punta di un muro di oggi non lo trascina", () => {
    const doc = conVariante();
    const spuntone = { ...doc.livelli[0].fatto.muri.find(m => m.id === "t1")!, id: "spuntone", p1: { x: 0, y: 200 }, p2: { x: 200, y: 200 } };
    doc.livelli[0].fatto.muri.push(spuntone);
    doc.livelli[0].proposte[0].muri.push(structuredClone(spuntone));
    const prima = apri(doc);
    const { pianta } = aggiungiParete(prima, { x: 200, y: -200 }, { x: 200, y: -405 }, { stato: "nuovo" });
    const dopo = salva(pianta, doc, prima);
    for (const l of stanze(pianta, dopo)) for (const i of libero(pianta, l)) {
      const nuova = impostaLatoConParete(pianta, l, i, l.lati[i] + 20);
      if (nuova) expect(nuova.muri.filter(m => m.stato !== "nuovo")).toEqual(pianta.muri.filter(m => m.stato !== "nuovo"));
    }
  });
});
