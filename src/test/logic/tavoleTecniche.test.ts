import { describe, expect, it } from "vitest";
import {
  leggiLocali, leggiPannelli, leggiScala, leggiTavola, leggiTipi, naturaTipo, readTavolaTecnica, servePagina,
  type FormaTavola, type RasterTavola, type TestoTavola,
} from "@/lib/preventivi/tavoleTecniche";

const t = (testo: string, x: number, y: number, w = testo.length * 3, h = 6): TestoTavola => ({ t: testo, x, y, w, h });
const rett = (colore: string, x0: number, y0: number, x1: number, y1: number): FormaTavola => ({ colore, x0, y0, x1, y1, area: (x1 - x0) * (y1 - y0) });

/** Tabella dei locali come la scrivono i progetti: codice, nome sotto, poi area a sinistra e altezza a destra. */
const locale = (codice: string, nome: string, area: string, altezza: string, x: number, y: number): TestoTavola[] => [
  t(codice, x, y, 28, 11), t(nome, x + 14 - nome.length * 1.5, y + 12, nome.length * 3, 8), t(area, x - 17, y + 25, 22, 9), t(altezza, x + 27, y + 25, 17, 9)];
const TABELLA = [
  ...locale("III 030", "Sala TC PET", "39.72", "2.70", 1208, 79),
  ...locale("III 031", "Sala comandi", "16.43", "2.70", 1208, 128),
  ...locale("III 034", "Vano scala", "18.10", "-", 1208, 177),
];
const TARGHETTE = [t("III 030", 300, 300, 13, 6), t("III 031", 700, 300, 13, 6), t("III 034", 500, 700, 13, 6)];
/** 1:100 = 28,35 punti per metro. */
const BARRA_100 = [t("m", 966, 56, 4), t("0", 972, 57, 3), t("0,5", 985, 56, 6), t("1", 1000, 57, 2), t("1,5", 1013, 56, 6), t("2", 1029, 57, 2), t("2,5", 1041, 56, 6)];
const LEGENDA = [
  t("PAR 01 - parete divisoria con doppia lastra di cartongesso standard su ambo i lati;", 2100, 1000, 254),
  t("spessore complessivo 12,5 cm. Codice EPU: ANP.ARC.001", 2100, 1011, 180),
  t("PAR 02 - parete divisoria con lastra di cartongesso standard", 2100, 1022, 190), t("accoppiata a lastra per ambienti umidi", 2296, 1022, 58),
  t("sull'altro lato; spessore complessivo 15,0 cm.", 2100, 1033, 200),
  t("Codice EPU: ANP.ARC.002", 2100, 1044, 90),
];
const CAMPIONI = [rett("#bd5e00", 2075, 995, 2093, 1001), rett("#415700", 2075, 1017, 2093, 1023)];

describe("tabella dei locali", () => {
  it("legge codice, nome, superficie e altezza, e lascia vuota l’altezza segnata con un trattino", () => {
    expect(leggiLocali([...TABELLA, ...TARGHETTE])).toEqual([
      { codice: "III 030", nome: "Sala TC PET", area: 39.72, altezza: 2.7 },
      { codice: "III 031", nome: "Sala comandi", area: 16.43, altezza: 2.7 },
      { codice: "III 034", nome: "Vano scala", area: 18.1, altezza: null },
    ]);
  });
  it("non scambia per locali le targhette sparse nella pianta", () => {
    expect(leggiLocali(TARGHETTE)).toEqual([]);
  });
});

describe("legenda dei tipi", () => {
  it("ricompone le descrizioni su più righe e separa i codici prezzo", () => {
    expect(leggiTipi([...LEGENDA])).toMatchObject([
      { codice: "PAR 01", descrizione: "parete divisoria con doppia lastra di cartongesso standard su ambo i lati; spessore complessivo 12,5 cm.", codiciPrezzo: ["ANP.ARC.001"], spessoreCm: 12.5 },
      { codice: "PAR 02", descrizione: "parete divisoria con lastra di cartongesso standard accoppiata a lastra per ambienti umidi sull'altro lato; spessore complessivo 15,0 cm.", codiciPrezzo: ["ANP.ARC.002"], spessoreCm: 15 },
    ]);
  });
  it("legge più codici prezzo, l’altezza della schermatura e il numero sotto il campione", () => {
    const tipi = leggiTipi([
      t("PAR 10 - parete anti-rx con schermatura al piombo pari a 8 mm di spessore, altezza 250 cm. Spessore complessivo 13,3", 2100, 1000, 254), t("8", 2082, 1008, 3),
      t("cm. Codice EPU: ANP.ARC.010, CAM25_H05.010.010.B, CAM25_H05.010.010.C.", 2100, 1011, 200)]);
    expect(tipi).toHaveLength(1);
    expect(tipi[0]).toMatchObject({ sigla: "8", altezzaCm: 250, spessoreCm: 13.3, codiciPrezzo: ["ANP.ARC.010", "CAM25_H05.010.010.B", "CAM25_H05.010.010.C"] });
  });
  it("ignora segnaposto, titoli dei dettagli e codici dei locali", () => {
    expect(leggiTipi([t("PAR XX - tipo di parete", 10, 10), t("PARETE INTERNA TIPO PAR 01:", 10, 30), t("III 030 - Sala", 10, 50), t("CON 01", 10, 70)])).toEqual([]);
  });
  it("distingue pareti e superfici dalla descrizione", () => {
    expect(naturaTipo("controparete con doppia lastra")).toBe("parete");
    expect(naturaTipo("controsoffitto continuo in lastra di cartongesso")).toBe("superficie");
    expect(naturaTipo("2 mm piombo")).toBeNull();
  });
});

describe("scala della tavola", () => {
  it("la ricava dalla scala grafica", () => { expect(leggiScala(BARRA_100, null)).toMatchObject({ scala: 100, da: "barra" }); });
  it("usa quella scritta accanto alla pianta quando la scala grafica non c’è", () => {
    expect(leggiScala([t("Pianta 1:50", 40, 60)], null)).toMatchObject({ scala: 50, da: "scritta" });
    expect(leggiScala([t("SCALA", 1525, 1107, 20, 8), t("1.100", 1630, 1108, 20, 9)], null)).toMatchObject({ scala: 100, da: "scritta" });
  });
  it("se scala grafica e titolo si contraddicono decide lo spessore disegnato delle pareti, e lo dice", () => {
    const barra200 = [t("m", 966, 56, 4), ...[0, 1, 2, 3, 4, 5].map(n => t(String(n), 972 + n * 14.17, 56, 3))];
    const r = leggiScala([...barra200, t("Pianta 1:100", 40, 60)], 28.1);
    expect(r.scala).toBe(100);
    expect(r.avviso).toMatch(/1:200.*1:100/);
    expect(leggiScala([...barra200, t("Pianta 1:100", 40, 60)], null).scala).toBeNull();
  });
  it("senza indizi non indovina", () => { expect(leggiScala([t("scala varie", 10, 10)], null).scala).toBeNull(); });
});

describe("pannelli dei controsoffitti", () => {
  it("conta le lastre scritte in pianta, anche quando la misura è sulla riga sotto", () => {
    expect(leggiPannelli([t("18 Lastre", 300, 300, 27), t("60x60", 302, 308, 18), t("1 Lastra 60x60", 500, 300, 40), t("12Lastre", 700, 300, 24), t("60x60", 703, 308, 18)])).toEqual([
      { pezzi: 18, latoA: 60, latoB: 60, x: 313.5, y: 300 }, { pezzi: 1, latoA: 60, latoB: 60, x: 520, y: 300 }, { pezzi: 12, latoA: 60, latoB: 60, x: 712, y: 300 }]);
  });
});

const base = { id: "a".repeat(64), name: "tavola.pdf", size: 1000, page: 1, larghezza: 2976, altezza: 1261 };
const m = (metri: number) => metri * 28.3465;

describe("misura delle pareti dal colore", () => {
  it("somma i tratti pieni e tiene a parte quelli tratteggiati sopra le porte", () => {
    const y = 400, s = m(.125);
    const tratti = Array.from({ length: 6 }, (_, i) => rett("#bd5e00", 300 + m(3) + 2 + i * 5, y, 300 + m(3) + 5 + i * 5, y + s));
    const forme = [...CAMPIONI, rett("#bd5e00", 300, y, 300 + m(3), y + s), ...tratti, rett("#bd5e00", 300 + m(3) + 33, y, 300 + m(3) + 33 + m(2), y + s),
      rett("#415700", 600, 350, 600 + m(.15), 350 + m(4))];
    const tavola = leggiTavola({ ...base, testi: [...TABELLA, ...TARGHETTE, ...LEGENDA, ...BARRA_100], forme, raster: null })!;
    expect(tavola.scala).toBe(100);
    const par01 = tavola.misure.find(x => x.tipi[0] === "PAR 01")!, par02 = tavola.misure.find(x => x.tipi[0] === "PAR 02")!;
    expect(par01.tipi).toEqual(["PAR 01"]);
    expect(par01.metri).toBeCloseTo(5, 1); expect(par01.metriTratteggiati).toBeCloseTo(1.16, 1);
    expect(par02.metri).toBeCloseTo(4, 1); expect(par02.metriTratteggiati).toBe(0);
  });
  it("non misura campioni della legenda, muratura esistente e bordi fuori dalla pianta", () => {
    const forme = [...CAMPIONI, rett("#a37a00", 280, 280, 760, 420), rett("#bd5e00", 1700, 300, 1700 + m(9), 300 + m(.125))];
    const tavola = leggiTavola({ ...base, testi: [...TABELLA, ...TARGHETTE, ...LEGENDA, ...BARRA_100], forme, raster: null })!;
    expect(tavola.misure).toEqual([]);
  });
  it("accetta un colore solo simile alla legenda, ma lo segnala", () => {
    const testi = [...TABELLA, ...TARGHETTE, ...BARRA_100, t("PAR 06 - controparete con doppia lastra, spessore complessivo 7,5 cm. Codice EPU: ANP.ARC.006", 2100, 1000, 254), t("PAR 07 - parete con lastra. Codice EPU: ANP.ARC.007", 2100, 1011, 200)];
    const forme = [rett("#033449", 2075, 995, 2093, 1001), rett("#bd5e00", 2075, 1006, 2093, 1012), rett("#003f7f", 300, 400, 300 + m(2), 400 + m(.1)), rett("#a37a00", 280, 450, 760, 640)];
    const tavola = leggiTavola({ ...base, testi, forme, raster: null })!;
    expect(tavola.misure).toEqual([expect.objectContaining({ tipi: ["PAR 06"], approssimato: true })]);
  });
  it("con lo stesso colore usa il numero scritto accanto alla parete", () => {
    const voce = (n: string, cm: string, y: number) => [t(`PAR ${n} - parete anti-rx con piombo, altezza ${cm} cm. Spessore complessivo 12,7 cm. Codice EPU: ANP.ARC.0${n}`, 2100, y, 254)];
    const testi = [...TABELLA, ...TARGHETTE, ...BARRA_100, ...voce("07", "220", 900), t("2", 2083, 908, 3), ...voce("13", "220", 932), t("4", 2083, 940, 3), ...voce("14", "250", 964), t("4", 2083, 972, 3),
      t("2", 340, 396, 3), t("4", 640, 396, 3), t("H.2.50", 648, 397, 14), t("4", 340, 596, 3)];
    const forme = [...[895, 927, 959].map(y => rett("#7f3f5f", 2075, y, 2093, y + 6)), rett("#7f3f5f", 300, 400, 300 + m(3), 403.5), rett("#7f3f5f", 600, 400, 600 + m(4), 403.5), rett("#7f3f5f", 300, 600, 300 + m(2), 603.5)];
    const misure = leggiTavola({ ...base, testi, forme, raster: null })!.misure;
    expect(misure.map(x => [x.tipi.join("+"), Math.round(x.metri!)])).toEqual([["PAR 07", 3], ["PAR 13+PAR 14", 2], ["PAR 14", 4]]);
  });
  it("una parete che passa accanto a una targhetta non è lo sfondo della targhetta", () => {
    const sfondi = TARGHETTE.map(q => rett("#2c4259", q.x - 3, q.y - 9, q.x + q.w + 3, q.y + 3));
    const forme = [...CAMPIONI, ...sfondi, rett("#bd5e00", 300, 302, 316, 305.5), rett("#bd5e00", 300, 400, 300 + m(3), 403.5)];
    const misure = leggiTavola({ ...base, testi: [...TABELLA, ...TARGHETTE, ...LEGENDA, ...BARRA_100], forme, raster: null })!.misure;
    expect(misure).toHaveLength(1); expect(misure[0].metri).toBeCloseTo(3.56, 1);
  });
  it("se il campione della legenda è un’immagine chiede di guardare la pagina", () => {
    const testi = [...TABELLA, ...TARGHETTE, ...LEGENDA, ...BARRA_100];
    expect(servePagina(testi, CAMPIONI)).toBe(false);
    expect(servePagina(testi, CAMPIONI.slice(0, 1))).toBe(true);
  });
  it("non prende per campione la tabella che sta appena più a sinistra", () => {
    const testata = rett("#2c4259", 2053, 990, 2063, 1003);
    const forme = [testata, ...CAMPIONI, rett("#bd5e00", 300, 400, 300 + m(3), 403.5)];
    expect(leggiTavola({ ...base, testi: [...TABELLA, ...TARGHETTE, ...LEGENDA, ...BARRA_100], forme, raster: null })!.misure[0]?.tipi).toEqual(["PAR 01"]);
  });
  it("dà alla tavola il titolo dell’abaco, non quello di un dettaglio", () => {
    const testi = [...TABELLA, ...TARGHETTE, ...LEGENDA, t("SEZIONE VERTICALE", 1500, 40, 60, 7), t("ABACO DELLE PARTIZIONI VERTICALI: pareti in cartongesso", 40, 40, 200, 11), t("SEZIONE VERTICALE", 1500, 90, 60, 14)];
    expect(leggiTavola({ ...base, testi, forme: [], raster: null })!.titolo).toBe("ABACO DELLE PARTIZIONI VERTICALI: pareti in cartongesso");
  });
  it("senza scala lascia i tipi e non inventa metri", () => {
    const tavola = leggiTavola({ ...base, testi: [...TABELLA, ...TARGHETTE, ...LEGENDA], forme: [...CAMPIONI, rett("#bd5e00", 300, 400, 385, 403.5)], raster: null })!;
    expect(tavola.scala).toBeNull(); expect(tavola.misure).toEqual([]); expect(tavola.tipi).toHaveLength(2);
  });
});

describe("superfici dei controsoffitti dal colore", () => {
  const dipingi = (zone: Array<[string, number, number, number, number]>): RasterTavola => {
    const larghezza = 1500, altezza = 800, dati = new Uint8ClampedArray(larghezza * altezza * 4).fill(255);
    for (const [c, x0, y0, x1, y1] of zone) for (let y = Math.round(y0); y < y1; y++) for (let x = Math.round(x0); x < x1; x++) { const i = (y * larghezza + x) * 4; dati[i] = parseInt(c.slice(1, 3), 16); dati[i + 1] = parseInt(c.slice(3, 5), 16); dati[i + 2] = parseInt(c.slice(5, 7), 16); }
    return { larghezza, altezza, passo: 1, dati };
  };
  const testi = [...TABELLA, ...TARGHETTE, ...BARRA_100,
    t("CON 01 - controsoffitto continuo in lastra di cartongesso. Codice EPU: CAM25_E17.010.020.A", 1300, 500, 180), t("CON 05 - controsoffitto modulare in pannelli dimensione 600X600 mm. Codice EPU: CAM25_E17.050.010.A", 1300, 511, 180),
    t("12 Lastre", 340, 420, 27), t("60x60", 342, 428, 18)];
  it("misura la parte continua e conta i pannelli", () => {
    const raster = dipingi([["#deaf81", 1275, 495, 1293, 501], ["#a1ac81", 1275, 506, 1293, 512], ["#deaf81", 300, 350, 300 + m(4), 350 + m(5)], ["#a1ac81", 330, 380, 330 + m(1.8), 380 + m(2.4)], ["#2c4259", 296, 292, 318, 303]]);
    const misure = leggiTavola({ ...base, testi, forme: [], raster })!.misure;
    const continuo = misure.find(x => x.tipi[0] === "CON 01")!, pannelli = misure.find(x => x.tipi[0] === "CON 05")!;
    expect(continuo.mq).toBeCloseTo(20 - 4.32, 0);
    expect(pannelli).toMatchObject({ pezzi: 12, mq: 4.32 });
  });
});

describe("pannelli scritti e pannelli disegnati", () => {
  it("avvisa quando il numero scritto non torna col disegno, dicendo il locale", () => {
    const conteggio = (scritti: string) => {
      const larghezza = 1500, altezza = 800, dati = new Uint8ClampedArray(larghezza * altezza * 4).fill(255);
      const riga = (x0: number, y0: number, x1: number, y1: number, c: number[]) => { for (let y = Math.round(y0); y < y1; y++) for (let x = Math.round(x0); x < x1; x++) dati.set(c, (y * larghezza + x) * 4); };
      riga(1275, 506, 1293, 512, [161, 172, 129]); riga(330, 380, 330 + m(3), 380 + m(6), [161, 172, 129]);
      // Un'altra stanza a sinistra, sulle stesse righe: il bianco in mezzo non deve fermare la lettura.
      riga(290, 380, 310, 380 + m(6), [161, 172, 129]);
      for (let i = 1; i < 5; i++) riga(330 + m(.6 * i), 380, 330 + m(.6 * i) + 1, 380 + m(6), [90, 96, 72]);
      for (let i = 1; i < 10; i++) riga(330, 380 + m(.6 * i), 330 + m(3), 380 + m(.6 * i) + 1, [90, 96, 72]);
      const testi = [...TABELLA, ...TARGHETTE, ...BARRA_100, t("CON 05 - controsoffitto modulare in pannelli dimensione 600X600 mm. Codice EPU: CAM25_E17.050.010.A", 1300, 511, 180), t("CON 06 - controsoffitto modulare in pannelli REI", 1300, 522, 180),
        t(`${scritti} Lastre`, 350, 440, 27), t("60x60", 352, 448, 18)];
      return leggiTavola({ ...base, testi, forme: [], raster: { larghezza, altezza, passo: 1, dati } })!;
    };
    expect(conteggio("50").avvisi).toEqual([]);
    const sbagliata = conteggio("18");
    expect(sbagliata.avvisi).toEqual([expect.stringMatching(/III 030.*18 pannelli.*circa (?:49|50|51)\./)]);
    expect(sbagliata.misure[0]).toMatchObject({ tipi: ["CON 05"], pezzi: 18 });
  });
});

describe("scritte e bordi sfumati sui controsoffitti", () => {
  /** Due locali affiancati: a sinistra pannelli verdi con la scritta accanto, a destra pannelli grigi. */
  const leggi = (sfuma: boolean) => {
    const larghezza = 1600, altezza = 900, dati = new Uint8ClampedArray(larghezza * altezza * 4).fill(255);
    const riga = (x0: number, y0: number, x1: number, y1: number, c: number[]) => { for (let y = Math.round(y0); y < y1; y++) for (let x = Math.round(x0); x < x1; x++) dati.set([...c, 255], (y * larghezza + x) * 4); };
    const PESCA = [222, 175, 129], VERDE = [161, 172, 129], GRIGIO = [117, 117, 117];
    [PESCA, VERDE, [87, 87, 87], [87, 87, 87]].forEach((c, i) => riga(1275, 495 + 11 * i, 1293, 501 + 11 * i, c));
    riga(300, 350, 300 + m(6), 350 + m(5), PESCA); riga(310, 360, 310 + m(2.4), 360 + m(1.2), VERDE);
    riga(300 + m(6.2), 350, 300 + m(10.2), 350 + m(5), GRIGIO);
    if (sfuma) {
      // Tante scritte il cui bordo somiglia al campione di legenda più del vero grigio della pianta.
      for (let r = 0; r < 6; r++) for (let x = 330; x < 440; x += 3) riga(x, 434 + 9 * r, x + 1, 440 + 9 * r, [75, 75, 75]);
      // Le lettere: tratto nero col bordo grigio, come le disegna il browser.
      for (let x = 330; x < 354; x += 4) { riga(x, 415, x + 3, 421, GRIGIO); riga(x + 1, 415, x + 2, 421, [0, 0, 0]); }
      // Una linea lunga e sottile col bordo grigio, per esempio l'arco di una porta.
      riga(305, 470, 460, 471, GRIGIO);
    }
    const testi = [...TABELLA, ...TARGHETTE, ...BARRA_100, ...["CON 01 - controsoffitto continuo in cartongesso", "CON 05 - controsoffitto modulare in pannelli 600X600 mm", "CON 04 - controsoffitto continuo REI in calcio silicato", "CON 06 - controsoffitto modulare REI in pannelli 600X600 mm"].map((d, i) => t(d, 1300, 500 + 11 * i, 180)),
      t("8 Lastre", 330, 421, 24), t("60x60", 333, 429, 18), t("5 Lastre", 300 + m(7.5), 421, 24), t("60x60", 303 + m(7.5), 429, 18)];
    return leggiTavola({ ...base, testi, forme: [], raster: { larghezza, altezza, passo: 1, dati } })!.misure;
  };
  const mq = (misure: ReturnType<typeof leggi>, codice: string) => misure.find(x => x.tipi[0] === codice)!;
  it("la scritta accanto ai pannelli conta per quei pannelli, non per il tipo di un altro locale", () => {
    for (const sfuma of [false, true]) { const misure = leggi(sfuma); expect(mq(misure, "CON 05")).toMatchObject({ pezzi: 8, mq: 2.88 }); expect(mq(misure, "CON 06")).toMatchObject({ pezzi: 5, mq: 1.8 }); }
  });
  it("trova i pannelli anche quando la scritta cade sul muro, e se non li trova lo dice", () => {
    const leggiMuro = (conPannello: boolean) => {
      const larghezza = 1600, altezza = 900, dati = new Uint8ClampedArray(larghezza * altezza * 4).fill(255);
      const riga = (x0: number, y0: number, x1: number, y1: number, c: number[]) => { for (let y = Math.round(y0); y < y1; y++) for (let x = Math.round(x0); x < x1; x++) dati.set([...c, 255], (y * larghezza + x) * 4); };
      riga(1275, 495, 1293, 501, [222, 175, 129]); riga(1275, 506, 1293, 512, [161, 172, 129]);
      riga(300, 400, 420, 412, [162, 121, 0]); riga(300, 412, 420, 500, [222, 175, 129]); riga(500, 400, 560, 500, [161, 172, 129]);
      // L'unico pannello del locale, coperto a metà dalla targhetta che va da una parte all'altra.
      if (conPannello) { riga(330, 430, 347, 447, [161, 172, 129]); riga(326, 435, 352, 442, [44, 66, 88]); }
      const testi = [...TABELLA, ...TARGHETTE, ...BARRA_100, t("CON 01 - controsoffitto continuo in cartongesso", 1300, 500, 180), t("CON 05 - controsoffitto modulare in pannelli 600X600 mm", 1300, 511, 180), t("1 Lastra", 328, 407, 24), t("60x60", 331, 415, 18), t("III 030", 328, 441, 22, 5)];
      return leggiTavola({ ...base, testi, forme: [], raster: { larghezza, altezza, passo: 1, dati } })!;
    };
    expect(mq(leggiMuro(true).misure, "CON 05")).toMatchObject({ pezzi: 1 });
    expect(leggiMuro(false).avvisi).toEqual([expect.stringMatching(/scritto 1 pannello, ma non trovo dov’è disegnato/)]);
  });
  it("lettere e linee sottili non tolgono superficie a un tipo per darla a un altro", () => {
    const misure = leggi(true);
    expect(mq(misure, "CON 01").mq).toBeCloseTo(30 - 2.88, 0); expect(Math.abs(mq(misure, "CON 01").mq! - (30 - 2.88))).toBeLessThan(.2);
    expect(Math.abs(mq(misure, "CON 04").mq! - (20 - 1.8))).toBeLessThan(.2);
  });
});

describe("riconoscimento e memoria", () => {
  it("una pianta di casa normale non è una tavola tecnica", () => {
    expect(leggiTavola({ ...base, testi: [t("Cucina", 10, 10), t("Bagno", 60, 10), t("4,20", 30, 40)], forme: [], raster: null })).toBeNull();
  });
  it("la lettura salvata si rilegge uguale; una manomessa si rifiuta", () => {
    const tavola = leggiTavola({ ...base, testi: [...TABELLA, ...TARGHETTE, ...LEGENDA, ...BARRA_100], forme: CAMPIONI, raster: null })!;
    expect(readTavolaTecnica(JSON.parse(JSON.stringify(tavola)))).toEqual(tavola);
    expect(() => readTavolaTecnica({ ...tavola, scala: -3 })).toThrow();
    expect(() => readTavolaTecnica({ ...tavola, locali: [{ codice: "x", nome: "y", area: Infinity, altezza: null }] })).toThrow();
  });
});
