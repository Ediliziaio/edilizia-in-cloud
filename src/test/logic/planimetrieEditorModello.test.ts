import { describe, expect, it } from "vitest";
import bilocale from "../../../shared/planimetrie/esempi/bilocale.json";
import trilocale from "../../../shared/planimetrie/esempi/trilocale.json";
import { validaPlanimetria, type Planimetria } from "../../../shared/planimetrie/modello.ts";
import { calcolaQuantita } from "../../../shared/planimetrie/quantita.ts";
import { controllaPlanimetria, haErrori } from "../../../shared/planimetrie/controllo.ts";
import { aPlanimetria, daPlanimetria, datiVista, piantaVuota } from "@/components/planimetrie/editor/adattatore";
import { segniSerramento } from "@/components/planimetrie/editor/disegno";
import {
  aggiungiApertura,
  aggiungiParete,
  aggiungiStanza,
  chiudiStanze,
  eliminaMuro,
  rinominaStanza,
  giraApertura,
  rettangolo,
} from "@/components/planimetrie/editor/comandi";

const esempi: Array<[string, Planimetria]> = [
  ["bilocale", bilocale as unknown as Planimetria],
  ["trilocale", trilocale as unknown as Planimetria],
];

describe("dal documento all'editor e ritorno", () => {
  it.each(esempi)("%s: le quantità non cambiano", (_nome, doc) => {
    const dopo = aPlanimetria(daPlanimetria(doc), doc);
    expect(validaPlanimetria(dopo).ok).toBe(true);
    const prima = calcolaQuantita(doc);
    const ora = calcolaQuantita(dopo);
    expect(Object.keys(ora).sort()).toEqual(Object.keys(prima).sort());
    for (const [chiave, q] of Object.entries(prima)) {
      expect(ora[chiave].valore, chiave).toBeCloseTo(q.valore, 2);
      expect(ora[chiave].origine, chiave).toBe(q.origine);
    }
  });

  it.each(esempi)("%s: niente errori nuovi dal controllo", (_nome, doc) => {
    const prima = controllaPlanimetria(doc).filter((p) => p.gravita === "errore").length;
    const dopo = controllaPlanimetria(aPlanimetria(daPlanimetria(doc), doc)).filter((p) => p.gravita === "errore").length;
    expect(dopo).toBe(prima);
  });

  it("le porte tengono cardine e lato anche capovolgendo y", () => {
    const doc = bilocale as unknown as Planimetria;
    const dopo = aPlanimetria(daPlanimetria(doc), doc);
    expect(dopo.livelli[0].fatto.aperture.map((a) => [a.id, a.offset, a.verso])).toEqual(
      doc.livelli[0].fatto.aperture.map((a) => [a.id, a.offset, a.verso]),
    );
  });

  it("conserva un verso implicito assente se si modificano solo le dotazioni, e registra una rotazione esplicita", () => {
    const doc=structuredClone(bilocale) as unknown as Planimetria;
    for(const a of doc.livelli[0].fatto.aperture)delete a.verso;
    const p=daPlanimetria(doc),dopo=aPlanimetria({...p,elementi:[...p.elementi]},doc);
    expect(dopo.livelli[0].fatto.aperture.every(a=>a.verso===undefined)).toBe(true);
    const porta=p.aperture.find(a=>a.tipo==="porta"&&a.manovra==="battente")!;
    const cambiata=aPlanimetria(giraApertura(p,porta.id),doc);
    expect(cambiata.livelli[0].fatto.aperture.find(a=>a.id===porta.id)!.verso).toBeDefined();
  });

  it("un verso non letto resta nullo dopo apertura e salvataggio, senza disegnare un arco inventato", () => {
    const doc = structuredClone(bilocale) as unknown as Planimetria;
    const originale = doc.livelli[0].fatto.aperture.find((a) => a.tipo === "porta")!;
    originale.verso = null;
    const p = daPlanimetria(doc);
    const apertura = p.aperture.find((a) => a.id === originale.id)!;
    expect(apertura.versoDaVerificare).toBe(true);
    const muro = p.muri.find((m) => m.id === apertura.muroId)!;
    expect(segniSerramento(apertura, muro).some((s) => s.tipo === "arco")).toBe(false);
    expect(aPlanimetria(p, doc).livelli[0].fatto.aperture.find((a) => a.id === originale.id)!.verso).toBeNull();
    const confermata = giraApertura(p, apertura.id);
    expect(confermata.aperture.find((a) => a.id === apertura.id)!.versoDaVerificare).toBe(false);
    expect(aPlanimetria(confermata, doc).livelli[0].fatto.aperture.find((a) => a.id === originale.id)!.verso).not.toBeNull();
  });

  it("trilocale: la proposta tiene la zona giorno con il suo nome", () => {
    const doc = trilocale as unknown as Planimetria;
    const pianta = daPlanimetria(doc);
    expect(pianta.muri.some((m) => m.stato === "da_demolire")).toBe(true);
    expect(pianta.muri.some((m) => m.stato === "nuovo")).toBe(true);
    const vista = datiVista(pianta, aPlanimetria(pianta, doc), "progetto");
    expect(vista.locali.map((l) => l.nome)).toContain("Soggiorno con cucina");
    expect(vista.locali.map((l) => l.nome)).not.toContain("Cucina");
  });
});

describe("una pianta disegnata nell'editor", () => {
  function bilocaleDisegnato() {
    let p = piantaVuota();
    p = aggiungiStanza(p, rettangolo({ x: 0, y: 0 }, { x: 410, y: 510 }), { nome: "Soggiorno", destinazione: "soggiorno" }).pianta;
    p = aggiungiStanza(p, rettangolo({ x: 410, y: 0 }, { x: 720, y: 510 }), { nome: "Camera", destinazione: "camera" }).pianta;
    const comune = p.muri.find((m) => m.p1.x === 410 && m.p2.x === 410)!;
    const fondo = p.muri.find((m) => m.p1.y === 510 && m.p2.y === 510 && Math.min(m.p1.x, m.p2.x) === 0)!;
    const sopra = p.muri.find((m) => m.p1.y === 0 && m.p2.y === 0 && Math.min(m.p1.x, m.p2.x) === 410)!;
    p = aggiungiApertura(p, comune.id, "porta", 250).pianta;
    p = aggiungiApertura(p, fondo.id, "porta", 200).pianta;
    p = aggiungiApertura(p, sopra.id, "finestra", 150).pianta;
    return { p, comune };
  }

  it("diventa un documento valido, senza errori, con i mq giusti", () => {
    const { p } = bilocaleDisegnato();
    const doc = aPlanimetria(p);
    expect(validaPlanimetria(doc).ok).toBe(true);
    expect(haErrori(controllaPlanimetria(doc))).toBe(false);
    expect(doc.livelli[0].proposte).toHaveLength(0);
    const v = datiVista(p, doc, "fatto");
    expect(v.locali.map((l) => [l.nome, l.mq])).toEqual([
      ["Soggiorno", 20],
      ["Camera", 15],
    ]);
    expect(v.locali[0].perimetro).toBeCloseTo(18, 4);
  });

  it("nel progetto, abbattendo la parete in comune, nasce un locale solo", () => {
    const { p, comune } = bilocaleDisegnato();
    const progetto = eliminaMuro(p, comune.id, "progetto");
    const doc = aPlanimetria(progetto);
    expect(doc.livelli[0].proposte).toHaveLength(1);
    expect(doc.livelli[0].fatto.muri.every((m) => m.stato === "esistente")).toBe(true);
    const oggi = datiVista(progetto, doc, "fatto");
    const dopo = datiVista(progetto, doc, "progetto");
    expect(oggi.locali).toHaveLength(2);
    expect(dopo.locali).toHaveLength(1);
    // 20 + 15 mq + la striscia del tramezzo tolto (10 cm × 5 m)
    expect(dopo.locali[0].mq).toBeCloseTo(35.5, 4);
    expect(dopo.locali[0].nome).toBe("Soggiorno");
    expect(doc.livelli[0].proposte[0].muri.find((m) => m.id === comune.id)?.stato).toBe("da_demolire");
  });

  it("conta le aperture nello stato selezionato e soltanto sui muri attivi", () => {
    const { p, comune } = bilocaleDisegnato();
    const progetto = eliminaMuro(p, comune.id, "progetto");
    const doc = aPlanimetria(progetto);
    const proposta = doc.livelli[0].proposte[0];
    const portaSuMuroDemolito = doc.livelli[0].fatto.aperture.find((a) => a.muroId === comune.id)!;
    proposta.aperture.push({ ...portaSuMuroDemolito, id: "residua", stato: "esistente" });
    const finestra = proposta.aperture.find((a) => a.tipo === "finestra")!;
    finestra.stato = "da_demolire";
    proposta.aperture.push({ ...finestra, id: "sostituzione", tipo: "portafinestra", stato: "nuovo" });
    expect(datiVista(progetto, doc, "fatto").aperturePerTipo).toEqual({ porta: 2, finestra: 1, portafinestra: 0, varco: 0 });
    expect(datiVista(progetto, doc, "progetto").aperturePerTipo).toEqual({ porta: 1, finestra: 0, portafinestra: 1, varco: 0 });
  });

  it("un tramezzo nuovo nel progetto divide la stanza in due", () => {
    const { p } = bilocaleDisegnato();
    const r = aggiungiParete(p, { x: 410, y: 300 }, { x: 720, y: 300 }, { stato: "nuovo" });
    const doc = aPlanimetria(r.pianta);
    const dopo = datiVista(r.pianta, doc, "progetto");
    expect(dopo.locali).toHaveLength(3);
    expect(doc.livelli[0].fatto.muri.some((m) => m.id === r.id)).toBe(false);
  });

  it("gli id dei locali del progetto restano gli stessi da una modifica all'altra", () => {
    const { p, comune } = bilocaleDisegnato();
    const progetto = eliminaMuro(p, comune.id, "progetto");
    const doc1 = aPlanimetria(progetto);
    const r = aggiungiParete(progetto, { x: 0, y: 300 }, { x: 200, y: 300 }, { stato: "nuovo" });
    const doc2 = aPlanimetria(r.pianta, doc1);
    const id1 = doc1.livelli[0].proposte[0].locali.map((l) => l.id);
    expect(doc2.livelli[0].proposte[0].locali.map((l) => l.id)).toEqual(expect.arrayContaining(id1));
  });

  it("il verso della porta fa il giro completo e torna uguale", () => {
    const { p } = bilocaleDisegnato();
    const porta = p.aperture[0];
    let q = p;
    for (let i = 0; i < 4; i++) q = giraApertura(q, porta.id);
    const ritorno = daPlanimetria(aPlanimetria(q));
    expect(ritorno.aperture.find((a) => a.id === porta.id)?.verso).toEqual(porta.verso);
  });
});

describe("stanze che si chiudono da sole", () => {
  it("quattro pareti disegnate a mano fanno una stanza, e non due volte", () => {
    let p = piantaVuota();
    const giro = [
      [0, 0, 400, 0],
      [400, 0, 400, 300],
      [400, 300, 0, 300],
      [0, 300, 0, 0],
    ];
    for (const [x1, y1, x2, y2] of giro) p = aggiungiParete(p, { x: x1, y: y1 }, { x: x2, y: y2 }).pianta;
    expect(chiudiStanze(aggiungiParete(piantaVuota(), { x: 0, y: 0 }, { x: 400, y: 0 }).pianta).locali).toHaveLength(0);
    const chiusa = chiudiStanze(p);
    expect(chiusa.locali).toHaveLength(1);
    expect(chiudiStanze(chiusa).locali).toHaveLength(1);
    const v = datiVista(chiusa, aPlanimetria(chiusa), "fatto");
    expect(v.locali[0].mq).toBeCloseTo(3.9 * 2.9, 4);
  });

  it("nel progetto un tramezzo nuovo che divide una stanza ne fa nascere una nuova", () => {
    let p = aggiungiStanza(piantaVuota(), rettangolo({ x: 0, y: 0 }, { x: 410, y: 510 })).pianta;
    p = aggiungiParete(p, { x: 0, y: 200 }, { x: 410, y: 200 }, { stato: "nuovo" }).pianta;
    const chiusa = chiudiStanze(p, "progetto");
    expect(chiusa.locali.filter((l) => l.stato === "nuovo")).toHaveLength(1);
    expect(chiudiStanze(p, "fatto").locali).toHaveLength(1);
  });

  it("nello stato di fatto una parete che taglia la stanza la divide in due", () => {
    let p = aggiungiStanza(piantaVuota(), rettangolo({ x: 0, y: 0 }, { x: 410, y: 510 })).pianta;
    p = aggiungiParete(p, { x: 0, y: 200 }, { x: 410, y: 200 }).pianta;
    const chiusa = chiudiStanze(p, "fatto");
    expect(chiusa.locali).toHaveLength(2);
    const v = datiVista(chiusa, aPlanimetria(chiusa), "fatto");
    expect(v.locali.reduce((t, l) => t + l.mq, 0)).toBeCloseTo(4 * 5 - 4 * 0.1, 4);
  });
});

describe("nomi delle stanze nel progetto", () => {
  it("nel progetto il nome cambia solo nel progetto", () => {
    const p = aggiungiStanza(piantaVuota(), rettangolo({ x: 0, y: 0 }, { x: 410, y: 510 }), { nome: "Cucina", destinazione: "cucina" });
    const id = p.id;
    const q = rinominaStanza(p.pianta, id, { nome: "Cucina", destinazione: "cucina" }, { nome: "Studio", destinazione: "studio" }, "progetto");
    expect(q.locali[0].nome).toBe("Cucina");
    // con una demolizione nasce la proposta: lì la stanza si chiama Studio
    const muro = q.muri[0];
    const doc = aPlanimetria(eliminaMuro(q, muro.id, "progetto"));
    expect(doc.livelli[0].fatto.locali[0].nome).toBe("Cucina");
    const oggi = rinominaStanza(p.pianta, id, { nome: "Cucina", destinazione: "cucina" }, { nome: "Cucinotto" }, "fatto");
    expect(oggi.locali[0].nome).toBe("Cucinotto");
  });
});

it("un tratto isolato non crea locali nei circuiti preesistenti che non ha modificato", () => {
  let p = piantaVuota();
  const punti = rettangolo({x: 0, y: 0}, {x: 400, y: 400});
  for (let i = 0; i < punti.length; i++) p = aggiungiParete(p, punti[i], punti[(i + 1) % punti.length]).pianta;
  const isolato = aggiungiParete(p, {x: 600, y: 300}, {x: 800, y: 300}, { stato: "nuovo" });
  const chiusa = chiudiStanze(isolato.pianta, "progetto", isolato.id!);
  expect(chiusa.locali).toHaveLength(0);
  const base = aPlanimetria(p);
  expect(aPlanimetria(chiusa, base, "pt", "A", p).livelli[0].proposte[0].locali).toEqual(base.livelli[0].fatto.locali);
});


it("conserva il rilievo della stanza estranea mentre ricostruisce le due facce effettivamente cambiate", () => {
  let p = piantaVuota();
  for (const [nome, x] of [["Camera", 0], ["Ripostiglio", 390], ["Cucina", 900], ["Soggiorno", 1450]] as const) {
    p = aggiungiStanza(p, rettangolo({ x, y: 0 }, { x: x + 390, y: 400 }), { nome }).pianta;
  }
  const base = aPlanimetria(p);
  const [piano] = base.livelli;
  const soggiorno = piano.fatto.locali.find(l => l.nome === "Soggiorno")!;
  // Contorno rilevato in foto, leggermente diverso da quello ricostruito dagli assi.
  soggiorno.contorno = soggiorno.contorno.map(a => ({ ...a, y: a.y > -80 ? a.y - 2.3 : a.y }));
  soggiorno.superficieDichiarataMq = 14.25;
  soggiorno.origineMisure = { contorno: "da_documento" };
  const pianta = daPlanimetria(base, piano.id);
  const daDemolire = pianta.muri.find(m => m.p1.x === 390 && m.p2.x === 390)!;
  const demolita = eliminaMuro(pianta, daDemolire.id, "progetto");
  const doppiaModifica = aggiungiParete(demolita, { x: 1095, y: 0 }, { x: 1095, y: 400 }, { stato: "nuovo" }).pianta;
  const salvata = aPlanimetria(doppiaModifica, base, piano.id, "A", pianta);
  const [proposta] = salvata.livelli[0].proposte;
  expect(proposta.locali.find(l => l.id === soggiorno.id)).toStrictEqual(soggiorno);
  expect(proposta.locali.filter(l => l.nome === "Camera" || l.nome === "Ripostiglio")).toHaveLength(1);
  const localiCucina = proposta.locali.filter(l => l.contorno.every(a => a.x >= 900 && a.x <= 1290));
  expect(localiCucina).toHaveLength(2);

  const riaperta = daPlanimetria(salvata, piano.id, proposta.id);
  expect(aPlanimetria(riaperta, salvata, piano.id, proposta.id).livelli[0].proposte[0].locali).toStrictEqual(proposta.locali);
  const rinominata = { ...riaperta, nomiProgetto: { ...riaperta.nomiProgetto, [soggiorno.id]: {
    nome: "Soggiorno rinnovato", destinazione: soggiorno.destinazione, finiture: { pavimento: "Gres" },
  } } };
  const modificata = aPlanimetria(rinominata, salvata, piano.id, proposta.id, riaperta);
  expect(modificata.livelli[0].proposte[0].locali.find(l => l.id === soggiorno.id)).toStrictEqual({
    ...soggiorno, nome: "Soggiorno rinnovato", finiture: { pavimento: "Gres" },
  });
  const annullata = aPlanimetria(pianta, base, piano.id, "A", doppiaModifica);
  expect(annullata.livelli[0].fatto.locali).toStrictEqual(piano.fatto.locali);
  expect(annullata.livelli[0].proposte).toHaveLength(0);
});
