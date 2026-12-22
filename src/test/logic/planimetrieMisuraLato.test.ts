/**
 * «Clic su una misura per correggerla» (22/12/2026). Nelle piante lette da una foto i muri si incontrano a T o si fermano
 * sul filo: su un trilocale 24 correzioni su 74 non arrivavano alla misura scritta e lasciavano la parete dov'era, e nel
 * progetto si spostava un muro di oggi. Qui si provano ogni stanza, ogni lato e ogni parete di cinque piante.
 */
import { describe, expect, it } from "vitest";
import { aPlanimetria, daPlanimetria, datiVista, type Muro, type Pianta, type Punto } from "@/components/planimetrie/editor/adattatore";
import { aggiungiParete, aggiungiStanza, correggiLato, impostaLatoStanza, impostaLunghezzaParete, latoSiCambia, spostaAngolo, spostaParete } from "@/components/planimetrie/editor/comandi";
import { direzione, dist } from "@/components/planimetrie/editor/geometria";
import type { Planimetria } from "../../../shared/planimetrie/modello";
import bilocale from "../../../shared/planimetrie/esempi/bilocale.json";
import trilocale from "../../../shared/planimetrie/esempi/trilocale.json";
import { piantaAiPorteSbagliate } from "@/test/fixtures/piantaAiPorteSbagliate";
import { piantaAiTrilocaleIsolato } from "@/test/fixtures/piantaAiTrilocaleIsolato";
import { piantaCollaudo } from "@/test/fixtures/piantaCollaudo";
import { paretiBloccateToccate } from "../../../shared/planimetrie/vincoli";

const PIANTE: [string, () => Planimetria][] = [
  ["muri accostati e una facciata di sbieco", piantaCollaudo],
  ["letta dalla foto, sette stanze", piantaAiPorteSbagliate],
  ["letta dalla foto, trilocale isolato", piantaAiTrilocaleIsolato],
  ["bilocale d'esempio", () => structuredClone(bilocale) as unknown as Planimetria],
  ["trilocale d'esempio", () => structuredClone(trilocale) as unknown as Planimetria],
];
const soloOggi = (doc: Planimetria): Planimetria => ({ ...doc, livelli: [{ ...doc.livelli[0], proposte: [] }] });
type Stanza = { id: string; nome: string; contorno: Punto[]; lati: number[]; aperto?: boolean; mq: number };

/** I lati di stanza che corrono sul filo di un muro. */
const appoggiati = (stanze: Stanza[], muri: Muro[]) => stanze.reduce((n, l) => n + l.contorno.filter((a, i) => {
  const b = l.contorno[(i + 1) % l.contorno.length], u = direzione({ p1: a, p2: b });
  return muri.some((m) => {
    const v = direzione(m), d = Math.abs((a.x - m.p1.x) * v.y - (a.y - m.p1.y) * v.x);
    return Math.abs(u.x * v.y - u.y * v.x) < 0.02 && Math.abs(d - m.spessore / 2) < 1.6;
  });
}).length, 0);
/** Le punte che non toccano nessun altro muro. */
const libere = (muri: Muro[]) => muri.flatMap((m) => [m.p1, m.p2].filter((p) => !muri.some((n) => {
  const u = direzione(n), t = (p.x - n.p1.x) * u.x + (p.y - n.p1.y) * u.y, oltre = m.spessore / 2 + 1;
  return n !== m && Math.abs((p.x - n.p1.x) * u.y - (p.y - n.p1.y) * u.x) <= n.spessore / 2 + 1 && t >= -oltre && t <= dist(n.p1, n.p2) + oltre;
}))).length;
const oggi = (p: Pianta) => ({ muri: p.muri.filter((m) => m.stato !== "nuovo"), locali: p.locali.filter((l) => l.stato !== "nuovo") });

describe.each(PIANTE)("com'è oggi · %s", (_, crea) => {
  const doc = soloOggi(crea()), id = doc.livelli[0].id, pianta = daPlanimetria(doc, id);
  const vista = (p: Pianta) => datiVista(p, aPlanimetria(p, doc, id, undefined, pianta), "fatto", id).locali as Stanza[];
  const prima = vista(pianta);

  it("ogni lato arriva alla misura scritta, e la parete lo segue", () => {
    const guai: string[] = [];
    for (const l of prima.filter((x) => !x.aperto)) l.lati.forEach((lungo, i) => {
      for (const cm of [Math.round(lungo) + 30, Math.round(lungo) - 30].filter((x) => x >= 60)) {
        const nuova = impostaLatoStanza(pianta, l.id, i, cm), dopo = vista(nuova), chi = `${l.nome} lato ${i} ${Math.round(lungo)}→${cm}`;
        const misura = dopo.find((x) => x.id === l.id)?.lati[i] ?? NaN;
        if (Math.abs(misura - cm) > 0.1) guai.push(`${chi}: ${misura}`);
        if (dopo.length !== prima.length) guai.push(`${chi}: stanze ${dopo.length}`);
        if (appoggiati(dopo, nuova.muri) < appoggiati(prima, pianta.muri)) guai.push(`${chi}: pavimento staccato dal muro`);
        if (libere(nuova.muri) > libere(pianta.muri)) guai.push(`${chi}: muro staccato`);
      }
    });
    expect(guai).toEqual([]);
  });

  it("trascinando ogni parete, stanze e muri vicini restano attaccati", () => {
    const guai: string[] = [];
    for (const m of pianta.muri) for (const passo of [30, -30]) {
      const u = direzione(m), nuova = spostaParete(pianta, m.id, { x: -u.y * passo, y: u.x * passo }), dopo = vista(nuova);
      if (dopo.length !== prima.length || appoggiati(dopo, nuova.muri) < appoggiati(prima, pianta.muri)) guai.push(`${m.id} di ${passo}: pavimento staccato`);
      if (libere(nuova.muri) > libere(pianta.muri)) guai.push(`${m.id} di ${passo}: muro staccato`);
    }
    expect(guai).toEqual([]);
  });

  it("nel progetto si corregge solo dove c'è una parete nuova, e oggi resta fermo", () => {
    let provati = 0;
    for (const l of prima.filter((x) => !x.aperto && x.lati.length === 4 && Math.min(...x.lati) > 180)) {
      // Un tramezzo nuovo da filo a filo, a metà della stanza.
      const [a, b, c, d] = l.contorno, mezzo = (p: Punto, q: Punto) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
      const conTramezzo = aggiungiParete(pianta, mezzo(a, b), mezzo(d, c), { stato: "nuovo" }).pianta;
      const progetto = aPlanimetria(conTramezzo, doc, id, "A", pianta);
      for (const s of datiVista(conTramezzo, progetto, "progetto", id, "A").locali) s.lati.forEach((lungo, i) => {
        const cm = Math.round(lungo) - 20, nuova = correggiLato(conTramezzo, s, i, cm, "progetto");
        expect(!!nuova).toBe(latoSiCambia(conTramezzo, { ...s, alFiloInterno: true }, i, "progetto"));
        if (!nuova) return;
        provati++;
        expect(oggi(nuova)).toEqual(oggi(conTramezzo));
        const dopo = datiVista(nuova, aPlanimetria(nuova, progetto, id, "A", conTramezzo), "progetto", id, "A").locali.find((x) => x.id === s.id);
        expect(Math.abs((dopo?.lati[i] ?? NaN) - cm)).toBeLessThan(0.6);
      });
    }
    expect(provati).toBeGreaterThan(3);
  });
});

describe("quale parete si muove", () => {
  /** Due stanze affiancate con una facciata unica sopra e il muro del corridoio, lungo, sotto. */
  const casa = () => {
    let p: Pianta = { muri: [], aperture: [], locali: [], elementi: [], quote: [], testi: [] } as unknown as Pianta;
    const r = (x0: number, y0: number, x1: number, y1: number) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
    p = aggiungiStanza(p, r(0, 0, 400, 400), { nome: "Camera" }).pianta;
    p = aggiungiStanza(p, r(400, 0, 700, 400), { nome: "Bagno" }).pianta;
    return aggiungiStanza(p, r(0, 400, 700, 520), { nome: "Corridoio" }).pianta;
  };
  const lati = (p: Pianta, nome: string) => datiVista(p, aPlanimetria(p), "fatto").locali.find((l) => l.nome === nome)!.lati.map(Math.round);

  it("la facciata, non il corridoio: la stanza accanto cresce con lei e il corridoio resta uguale", () => {
    const p = casa(), camera = p.locali.find((l) => l.nome === "Camera")!, profonda = lati(p, "Camera").findIndex((x, i) => i % 2 === 1 && x > 0);
    const dopo = impostaLatoStanza(p, camera.id, profonda, 430);
    expect(lati(dopo, "Camera")[profonda]).toBe(430);
    expect(Math.max(...lati(dopo, "Bagno"))).toBe(430);
    expect(lati(dopo, "Corridoio")).toEqual(lati(p, "Corridoio"));
  });

  it("una parete bloccata non si muove: si sposta l'altra, e se sono bloccate tutte e due si rifiuta", () => {
    const p = casa(), camera = p.locali.find((l) => l.nome === "Camera")!;
    const blocca = (ids: (m: Muro) => boolean): Pianta => ({ ...p, muri: p.muri.map((m) => ids(m) ? { ...m, bloccato: true } : m) });
    const sinistra = (m: Muro) => m.p1.x === 0 && m.p2.x === 0, inMezzo = (m: Muro) => m.p1.x === 400 && m.p2.x === 400;
    const conUna = blocca(sinistra), dopo = correggiLato(conUna, camera, 0, 420, "fatto")!;
    expect(dopo.muri.filter(sinistra)).toEqual(conUna.muri.filter(sinistra));
    expect(lati(dopo, "Camera")[0]).toBe(420);
    expect(correggiLato(blocca((m) => sinistra(m) || inMezzo(m)), camera, 0, 420, "fatto")).toBeNull();
    expect(spostaParete(conUna, conUna.muri.find(sinistra)!.id, { x: 30, y: 0 })).toBe(conUna);
    expect(impostaLunghezzaParete(conUna, conUna.muri.find(sinistra)!.id, 450)).toBe(conUna);
    // La facciata sopra è una parete sola: è appesa a tutte e due, bloccata quella di mezzo non può accorciarsi.
    const sopra = p.muri.find((m) => m.p1.y === 0 && m.p2.y === 0)!, conMezzo = blocca(inMezzo);
    expect(spostaParete(conMezzo, sopra.id, { x: 0, y: -30 })).toBe(conMezzo);
    expect(paretiBloccateToccate(conUna.muri, dopo.muri)).toEqual([]);
  });
});

describe("una parete nuova non trascina i muri di oggi", () => {
  const doc = soloOggi(structuredClone(bilocale) as unknown as Planimetria), id = doc.livelli[0].id, base = daPlanimetria(doc, id);
  // Nasce nell'angolo di due muri di oggi: la sua punta è la loro.
  const angolo = base.muri[0].p1, altra = { x: angolo.x + 120, y: angolo.y + 140 };
  const { pianta, id: nuova } = aggiungiParete(base, angolo, altra, { stato: "nuovo" });

  it("né trascinandola, né tirando la punta, né scrivendo la lunghezza", () => {
    expect(oggi(spostaParete(pianta, nuova!, { x: 20, y: -20 }))).toEqual(oggi(pianta));
    const tirata = spostaAngolo(pianta, angolo, { x: angolo.x + 25, y: angolo.y }, "progetto");
    expect(oggi(tirata)).toEqual(oggi(pianta));
    expect(tirata.muri.find((m) => m.id === nuova)!.p1).toEqual({ x: angolo.x + 25, y: angolo.y });
    const girata = aggiungiParete(base, altra, angolo, { stato: "nuovo" });
    const lunga = impostaLunghezzaParete(girata.pianta, girata.id!, 250), m = lunga.muri.find((x) => x.id === girata.id)!;
    expect(oggi(lunga)).toEqual(oggi(girata.pianta));
    expect(Math.round(dist(m.p1, m.p2))).toBe(250);
  });
});
