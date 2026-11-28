import { describe, expect, it } from "vitest";
import { applicaMisuraLocale, costruisciPiani } from "../../../supabase/functions/planimetria-genera/costruisci";
import { leggiRispostaAI } from "../../../supabase/functions/planimetria-genera/rispostaAI";

function importa(extra = {}) {
  const r = leggiRispostaAI({
    sistema: "immagine", leggibile: true,
    locali: [
      { nome: "Camera singola", contorno: [[0, 0], [500, 0], [500, 500], [0, 500]] },
      { nome: "Camera singola", contorno: [[510, 0], [990, 0], [990, 500], [510, 500]] },
    ],
    quote: [{ da: [0, 0], a: [500, 0], valore_m: 5 }],
    ...extra,
  }, "immagine");
  return costruisciPiani(r, { ingresso: "documento", larghezzaImmagine: 1000, altezzaImmagine: 1000 });
}

describe("tavola quotata in importazione", () => {
  it("conserva 90/230 sul vano da 113,7 pixel anche dopo la conferma della scala", () => {
    const g = importa({ aperture: [{ tipo: "portafinestra", da: [100, 0], a: [213.7, 0], quota_scritta_cm: "90/230" }] });
    const attesa = { tipo: "portafinestra", larghezza: 90, altezza: 230 };
    expect(g.planimetria.livelli[0].fatto.aperture[0]).toMatchObject(attesa);
    const riscalata = applicaMisuraLocale(g, "l1", "x", 550);
    expect(riscalata.planimetria.livelli[0].fatto.aperture[0]).toMatchObject(attesa);
  });
  it("rifiuta una scala che sovrapporrebbe due aperture quotate", () => {
    const g = importa({ aperture: [100, 250].map(x => ({
      tipo: "finestra", da: [x, 0], a: [x + 90, 0], quota_scritta_cm: "90/130",
    })) });
    expect(g.planimetria.livelli[0].fatto.aperture).toHaveLength(2);
    expect(() => applicaMisuraLocale(g, "l1", "x", 200)).toThrow(/incompatibile/);
    expect(g.planimetria.livelli[0].fatto.aperture[0].larghezza).toBe(90);
  });
  it("distingue le due camere senza rinominare eventuali camere già numerate", () => {
    expect(importa().planimetria.livelli[0].fatto.locali.map(l => l.nome)).toEqual(["Camera singola 1", "Camera singola 2"]);
  });
  it("usa il letto del catalogo e segnala la sagoma incompatibile", () => {
    const g = importa({ elementi: [
      { tipo: "letto_singolo", riquadro: [40, 30, 140, 220], lato_muro: "alto" },
      { tipo: "letto_singolo", riquadro: [550, 30, 749, 200.5], lato_muro: "alto" },
    ] });
    expect(g.planimetria.livelli[0].fatto.elementi).toHaveLength(1);
    expect(g.planimetria.livelli[0].fatto.elementi[0]).toMatchObject({ larghezza: 90, profondita: 200 });
    expect(g.generazione.avvisi.join(" ")).toMatch(/letto singolo/i);
  });
});

it("un tratteggio senza riscontro rimane una verifica, una rampa documentata arriva al 3D", () => {
  const scala = { tipo: "scala", riquadro: [40, 40, 135, 290] };
  for (const evidenza_scala of [null, "tratteggio", "true"]) {
    const g = importa({ elementi: [{ ...scala, evidenza_scala }] });
    expect(g.planimetria.livelli[0].fatto.elementi).toHaveLength(0);
    expect(g.generazione.avvisi.join(" ")).toContain("Possibile scala");
  }
  for (const evidenza_scala of ["gradini_e_freccia", "gradini_e_pianerottolo"]) {
    const g = importa({ elementi: [{ ...scala, evidenza_scala }] });
    expect(g.planimetria.livelli[0].fatto.elementi.map(e => e.tipo)).toEqual(["scala"]);
  }
});

it("Unità 5, ricostruisce i tre letti e il tavolo dai riquadri trascritti a mano sul JPG 1165 × 1648", () => {
  const xy = (x: number, y: number) => [1000 * x / 1165, 1000 * y / 1648];
  const elemento = (tipo: string, x: number, y: number, x1: number, y1: number, lato_muro: string | null) =>
    ({ tipo, lettura_simbolo: "completo", riquadro: [...xy(x, y), ...xy(x1, y1)], lato_muro });
  // Verifica del convertitore con annotazioni della foto, senza chiamare un modello di visione.
  const r = leggiRispostaAI({
    locali: [{ nome: "Porzione arredata", contorno: [xy(118, 649), xy(912, 1248)] }],
    quote: [{ da: xy(208, 640), a: xy(344, 640), valore_m: 2.4 }],
    elementi: [
      elemento("letto_singolo", 425, 729, 481, 842, "basso"),
      elemento("letto_singolo", 694, 708, 751, 821, "alto"),
      elemento("letto_matrimoniale", 787, 1101, 896, 1202, "destra"),
      elemento("tavolo", 233, 946, 300, 1013, null),
    ],
  }, "immagine");
  const g = costruisciPiani(r, { ingresso: "documento", larghezzaImmagine: 1165, altezzaImmagine: 1648 });
  expect(g.planimetria.livelli[0].fatto.elementi.map(e => [e.tipo, e.larghezza, e.profondita, e.rotazione])).toEqual([
    ["letto_singolo", 98.8, 199.4, -180], ["letto_singolo", 100.6, 199.4, 0],
    ["letto_matrimoniale", 178.2, 192.4, -90], ["tavolo", 118.2, 118.2, 0],
  ]);
  const [letto] = g.planimetria.livelli[0].fatto.elementi;
  expect(letto).toMatchObject({ fonteIngombro: "riquadro_tavola",
    origineMisure: { posizione: "da_documento", larghezza: "da_documento", profondita: "da_documento", rotazione: "da_documento" } });
});

it("distingue la sagoma completa, il catalogo di ripiego e le due misure verificate anche quando cambia la scala", () => {
  const base = { tipo: "letto_singolo", riquadro: [30, 30, 130, 220], lato_muro: "alto" };
  const g = importa({ elementi: ["completo", "parziale", "incerto"].map(lettura_simbolo => ({ ...base, lettura_simbolo })) });
  const [completo, parziale] = g.planimetria.livelli[0].fatto.elementi;
  expect(g.planimetria.livelli[0].fatto.elementi).toHaveLength(2);
  expect(completo).toMatchObject({ larghezza: 100, profondita: 190, fonteIngombro: "riquadro_tavola" });
  expect(parziale).toMatchObject({ larghezza: 90, profondita: 200, origine: "stimata", fonteIngombro: "catalogo" });
  const copia = () => applicaMisuraLocale(g, "l1", "x", 550).planimetria.livelli[0].fatto.elementi;
  expect(copia()[0].larghezza).toBeCloseTo(110, 0);
  expect(copia()[1]).toMatchObject({ larghezza: 90, profondita: 200 });
  completo.origineMisure = { ...completo.origineMisure, larghezza: "rilevata" };
  expect(copia()[0]).toMatchObject({ larghezza: 100, origineMisure: { larghezza: "rilevata", profondita: "da_documento" } });
  completo.origineMisure.profondita = "rilevata";
  expect(copia()[0].profondita).toBe(190);
  expect(g.generazione.avvisi.join(" ")).toMatch(/catalogo/);
});

it("misura un divano obliquo sui lati locali e scarta trapezi, riquadri falsi e descrizioni generiche", () => {
  // Lati di 200 × 90 cm, inclinazione oraria di 36,87°.
  const divano = { tipo: "divano", riquadro: [46, 50, 260, 242], lettura_simbolo: "completo",
    vertici_ingombro: [[100, 50], [260, 170], [206, 242], [46, 122]] };
  const g = importa({ elementi: [divano, { ...divano, riquadro: [46, 50, 290, 242] },
    { ...divano, vertici_ingombro: [[100, 50], [260, 170], [180, 240], [46, 120]] },
    { ...divano, tipo: "angolare" }, { ...divano, tipo: "armadio o divano" },
    { ...divano, tipo: "posto auto" }, { ...divano, tipo: "camera singola" }] });
  expect(g.planimetria.livelli[0].fatto.elementi).toHaveLength(1);
  expect(g.planimetria.livelli[0].fatto.elementi[0]).toMatchObject({ larghezza: 200, profondita: 90, rotazione: -36.9 });
});

it("Foto 1, Foto 3 e Foto 6: converte scritte trascritte nelle loro unità e scarta quelle incompatibili", () => {
  const r = leggiRispostaAI({
    quote: ["11′3″", "28′ - 6 1/2″", "16.50 m", "20,00", "125 cm", "11′3", "11′13″", "204.28 SF"].map(quota_originale =>
      ({ quota_originale, valore_m: 100, da: [0, 0], a: [100, 0] })),
    locali: ["204.28 SF", "55.49 sq ft", "140,89 mq", "37′2″", "37,2"].map(superficie_originale =>
      ({ nome: "Test", contorno: [[0, 0], [100, 100]], superficie_originale, superficie_scritta_mq: 200 })),
  }, "immagine");
  expect(r.quote).toHaveLength(5);
  [3.429, 8.6995, 16.5, 20, 1.25].forEach((v, i) => expect(r.quote[i].valore_m).toBeCloseTo(v, 5));
  [204.28 * .09290304, 55.49 * .09290304, 140.89].forEach((v, i) => expect(r.locali[i].superficie_scritta_mq).toBeCloseTo(v, 7));
  expect(r.locali.slice(3).map(l => l.superficie_scritta_mq)).toEqual([null, null]);
});

it("Foto 6, le quote esterne trascritte sui due assi restituiscono la stessa scala", () => {
  const xy = (x: number, y: number) => [x * 1000 / 334, y * 1000 / 388];
  const r = leggiRispostaAI({
    locali: [{ nome: "Garage", contorno: [xy(140, 258), xy(236, 351)] }],
    quote: [
      { da: xy(38, 371), a: xy(294, 371), valore_m: "16.50" },
      { da: xy(323, 47), a: xy(323, 356), valore_m: "20.00" },
    ],
  }, "immagine");
  const g = costruisciPiani(r, { ingresso: "documento", larghezzaImmagine: 334, altezzaImmagine: 388 });
  expect(g.generazione.scala).toMatchObject({ metodo: "quota_letta", da_confermare: false });
  expect(g.generazione.scala?.cm_per_unita).toBeCloseTo(6.46, 2);
});

it("mantiene le scritte metriche con prefisso, centimetri e separatore decimale italiano", () => {
  const r = leggiRispostaAI({ locali: [{ nome: "Cucina", contorno: [[0, 0], [10, 10]],
    superficie_scritta_mq: "mq 14,50", altezza_scritta_m: "H.275 cm" }], altezza_m: "H = 2,70" }, "immagine");
  expect(r.locali[0]).toMatchObject({ superficie_scritta_mq: 14.5, altezza_scritta_m: 2.75 });
  expect(r.altezza_m).toBe(2.7);
});
