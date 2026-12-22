/**
 * Due stanze nello stesso spazio (22/12/2026). Fra soggiorno e cucina spesso non c'è una parete: aggiungendone o
 * togliendone una, il pavimento veniva contato due volte, una stanza spariva o ne nasceva una finta. Il pavimento dentro
 * i muri deve essere sempre di una stanza e di una sola, in «Com'è oggi» e nel progetto.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { aPlanimetria, contornoInterno, daPlanimetria, type Pianta } from "@/components/planimetrie/editor/adattatore";
import { aggiungiParete, chiudiStanze, correggiLato, eliminaMuro, modificabile, riunisciStanze, seguiDocumento, stanzeSchiacciate, statoNuovo, type Vista } from "@/components/planimetrie/editor/comandi";
import { areaPoligono, contornoIncrociato, puntoNelPoligono } from "../../../shared/planimetrie/geometria";
import type { Locale, Muro, Planimetria, Punto } from "../../../shared/planimetrie/modello";
import { areaComune, ripartisci, spaziAbitabili } from "../../../shared/planimetrie/ripartizione";
import { piantaAiPorteSbagliate } from "@/test/fixtures/piantaAiPorteSbagliate";
import { piantaAiTrilocaleIsolato } from "@/test/fixtures/piantaAiTrilocaleIsolato";
import { piantaCollaudo } from "@/test/fixtures/piantaCollaudo";

const mq = (cm2: number) => Math.round(cm2 / 100) / 100;
const rettangolo = (x0: number, y0: number, x1: number, y1: number): Punto[] => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
const proposta = (d: Planimetria) => d.livelli[0].proposte.find(p => p.id === "A")!;
const inPari = (d: Planimetria): Planimetria => {
  if (!proposta(d)) d.livelli[0].proposte = [{ ...structuredClone(d.livelli[0].fatto), id: "A", nome: "Variante A" }];
  return d;
};
/** La casa di collaudo col soggiorno (20 m²) e la cucina (16,4 m²) senza parete in mezzo. */
const soggiornoCucina = () => {
  const d = piantaCollaudo(), f = d.livelli[0].fatto;
  f.muri = f.muri.filter(m => m.id !== "t1");
  f.aperture = f.aperture.filter(a => a.muroId !== "t1");
  Object.assign(f.locali.find(l => l.id === "l1")!, { contorno: rettangolo(0, 0, 500, 400) });
  Object.assign(f.locali.find(l => l.id === "l2")!, { nome: "Cucina", destinazione: "cucina", contorno: rettangolo(500, 0, 910, 400) });
  return inPari(d);
};
const cinqueStanze = () => inPari(piantaCollaudo());

/** I lati di stanza che da un capo all'altro si scostano più di 1,5 cm da ogni muro parallelo: lì la stanza si è storta. */
const latiStorti = (stanze: readonly Locale[], muri: readonly Pick<Muro, "p1" | "p2">[]) => stanze.flatMap(l => l.contorno.flatMap((a, i) => {
  const b = l.contorno[(i + 1) % l.contorno.length], lungo = Math.hypot(b.x - a.x, b.y - a.y);
  const parallelo = muri.some(({ p1, p2 }) => Math.abs((b.x - a.x) * (p2.y - p1.y) - (b.y - a.y) * (p2.x - p1.x)) <= 1.5 * Math.hypot(p2.x - p1.x, p2.y - p1.y));
  return !parallelo ? [`${l.nome}: un lato di ${Math.round(lungo)} cm è storto`] : [];
}));

/** Le mosse dell'editor. Il documento si ricava dall'ultimo salvataggio, non dal passo prima: `salva` dice quando si salva. */
function editor(documento: Planimetria, vista: Vista) {
  const livello = documento.livelli[0].id;
  let doc = documento, pianta = daPlanimetria(doc, livello, "A"), base = { doc, pianta };
  const documentoDi = (nuova: Pianta, da: typeof base) => aPlanimetria(nuova, da.doc, livello, "A", da.pianta);
  const stato = () => vista === "progetto" ? proposta(doc) : doc.livelli[0].fatto, stanze = (): Locale[] => stato().locali;
  // Un muro tolto non storce la stanza che gli stava accanto: valgono anche quelli di prima.
  const muriVisti = [...stato().muri], storti = () => latiStorti(stanze(), muriVisti), giaStorti = storti().length;
  const applica = (nuova: Pianta) => {
    const dopo = vista === "fatto" ? nuova
      : [{ doc, pianta }, base].reduce((p, da) => seguiDocumento(p, proposta(documentoDi(p, da))), nuova);
    doc = documentoDi(dopo, base);
    pianta = dopo;
    muriVisti.push(...stato().muri);
  };
  return {
    stanze,
    storti: () => { const s = storti(); return s.length > giaStorti ? s : []; },
    documento: () => doc,
    pianta: () => pianta,
    salva: () => { base = { doc, pianta }; },
    metri: () => Object.fromEntries(stanze().map(l => [l.nome, mq(areaPoligono(l.contorno))])),
    parete(x1: number, y1: number, x2: number, y2: number) {
      const r = aggiungiParete(pianta, { x: x1, y: -y1 }, { x: x2, y: -y2 }, { stato: statoNuovo(vista) });
      if (r.id) applica(chiudiStanze(r.pianta, vista, r.id, stanze()));
      return r.id;
    },
    /** Dice quali stanze restano nello stesso spazio. */
    togli(id: string): string[] {
      const senza = eliminaMuro(pianta, id, vista), r = vista === "fatto" ? riunisciStanze(pianta, senza) : { pianta: senza, insieme: [] };
      applica(r.pianta);
      return r.insieme;
    },
    correggi(id: string, lato: number, cm: number): boolean {
      const mostrata = stanze().find(l => l.id === id)!, mia = pianta.locali.find(l => l.id === id && modificabile(l.stato, vista));
      const nuova = correggiLato(pianta, mia ?? { ...mostrata, contorno: mostrata.contorno.map(p => ({ x: p.x, y: -p.y })) }, lato, cm, vista);
      if (!nuova || stanzeSchiacciate(pianta, nuova, vista).length) return false;
      applica(nuova);
      return true;
    },
    /** Il contorno che si vede: è quello su cui si scrive la misura. */
    contorno(id: string): Punto[] {
      const mia = pianta.locali.find(l => l.id === id && modificabile(l.stato, vista));
      return mia ? contornoInterno(pianta, mia) : stanze().find(l => l.id === id)!.contorno;
    },
  };
}

/** Numeri a caso, sempre gli stessi. */
const caso = (seme: number) => () => { seme = (seme * 1103515245 + 12345) % 2147483648; return seme / 2147483648; };
/** Il pavimento contato due volte, in m². */
const doppioPavimento = (l: readonly Pick<Locale, "contorno">[]) =>
  l.reduce((t, a, i) => t + l.slice(i + 1).reduce((s, b) => s + areaComune(a.contorno, b.contorno), 0), 0) / 1e4;

/** Quel che non va: pavimento contato due volte o di nessuno, contorni che si incrociano, stanze ripetute o storte. */
function guai(e: ReturnType<typeof editor>, vista: Vista, giaDoppio = 0): string[] {
  const stanze = e.stanze(), doppio = doppioPavimento(stanze), livello = e.documento().livelli[0], trovati: string[] = [];
  if (doppio > giaDoppio + 0.06) trovati.push(`${doppio.toFixed(2)} m² contati due volte`);
  if (new Set(stanze.map(l => l.id)).size !== stanze.length) trovati.push("una stanza compare due volte");
  for (const l of stanze) if (contornoIncrociato(l.contorno)) trovati.push(`${l.nome}: il contorno si incrocia`);
  trovati.push(...e.storti());
  for (const f of spaziAbitabili((vista === "progetto" ? proposta(e.documento()) : livello.fatto).muri)) {
    const tutto = areaPoligono(f.contorno), coperto = stanze.reduce((t, l) => t + areaComune(l.contorno, f.contorno), 0);
    if (coperto > 5000 && tutto - coperto > 3000 + tutto * 0.03) trovati.push(`${mq(tutto - coperto)} m² di nessuno su ${mq(tutto)}`);
  }
  return trovati;
}

describe.each<Vista>(["fatto", "progetto"])("aggiungere e togliere una parete (%s)", vista => {
  it("il nome resta al pezzo più grande e togliendola torna tutto com'era", () => {
    const e = editor(cinqueStanze(), vista), prima = e.metri();
    const id = e.parete(120, 0, 120, 405)!;
    expect(e.metri()).toMatchObject({ Soggiorno: 15, "Stanza 6": 4.6 });
    e.togli(id);
    expect(e.metri()).toEqual(prima);
    expect(e.pianta().locali.map(l => l.nome)).not.toContain("Stanza 6");
  });

  it("fra soggiorno e cucina divide le due stanze che ci sono, senza inventarne una terza", () => {
    const e = editor(soggiornoCucina(), vista), prima = e.metri();
    const id = e.parete(380, 0, 380, 405)!;
    expect(e.stanze()).toHaveLength(5);
    expect(e.metri()).toMatchObject({ Soggiorno: 15, Cucina: 21 });
    e.togli(id);
    if (vista === "progetto") expect(e.metri()).toEqual(prima);
    else expect(e.metri()).toMatchObject({ Soggiorno: 15.2, Cucina: 21.2 });
  });

  it("lontano dal confine taglia solo la stanza dove passa", () => {
    const e = editor(soggiornoCucina(), vista);
    e.parete(800, 0, 800, 405);
    expect(e.metri()).toMatchObject({ Soggiorno: 20, Cucina: 11.8, "Stanza 6": 4.2 });
  });

  it("corretta una stanza, l'altra cede o prende il pavimento", () => {
    for (const [lato, cucina] of [[530, 15.2], [470, 17.6]]) {
      const e = editor(soggiornoCucina(), vista);
      // Nel progetto le stanze di oggi non hanno una parete nuova da spostare: non c'è niente da correggere.
      expect(e.correggi("l1", 0, lato)).toBe(vista === "fatto");
      if (vista === "progetto") continue;
      expect(e.metri()).toMatchObject({ Soggiorno: mq(lato * 400), Cucina: cucina });
    }
  });

  it("riaprendo e salvando senza toccare niente non cambia niente", () => {
    const e = editor(soggiornoCucina(), vista);
    e.parete(380, 0, 380, 405);
    e.parete(0, 200, 380, 200);
    const salvato = e.documento(), riaperta = daPlanimetria(salvato, "pt", "A");
    expect(aPlanimetria(riaperta, salvato, "pt", "A", riaperta)).toEqual(salvato);
  });
});

describe("pareti di oggi tolte", () => {
  it("in «Com'è oggi» restano due stanze coi loro nomi, e si dice quali", () => {
    const e = editor(cinqueStanze(), "fatto");
    expect(e.togli("t1")).toEqual(["Soggiorno", "Camera"]);
    expect(e.metri()).toMatchObject({ Soggiorno: 20.2, Camera: 16.2 });
    expect(doppioPavimento(e.stanze())).toBeCloseTo(0, 2);
  });

  it("se il muro prosegue accanto all'altra stanza il bordo fa uno scalino, e i metri sono quelli giusti", () => {
    // Trilocale: tolta la parete fra cucina e soggiorno, sotto l'ingresso il muro resta.
    const e = editor(JSON.parse(readFileSync("shared/planimetrie/esempi/trilocale.json", "utf8")) as Planimetria, "fatto");
    expect(e.togli("t2a")).toEqual(["Soggiorno", "Cucina"]);
    // 5,95 × 3,95 più la striscia di 5 cm sotto la parete tolta, larga 2,95.
    expect(e.metri()).toMatchObject({ Soggiorno: 23.65, Cucina: 8.85 });
    const c = e.contorno("soggiorno"), lati = c.map((p, i) => Math.hypot(p.x - c[(i + 1) % c.length].x, p.y - c[(i + 1) % c.length].y));
    expect(lati.map(Math.round).sort((a, b) => a - b)).toEqual([5, 295, 300, 395, 400, 595]);
  });

  it("nel progetto demolita qui e rifatta là: ogni stanza ritrova il suo nome", () => {
    const e = editor(cinqueStanze(), "progetto");
    e.togli("t1");
    expect(e.metri()).toMatchObject({ Soggiorno: 36.4 });
    e.parete(300, 0, 300, 405);
    expect(e.metri()).toMatchObject({ Soggiorno: 11.8, Camera: 24.2 });
    expect(e.documento().livelli[0].fatto.locali).toEqual(cinqueStanze().livelli[0].fatto.locali);
  });

  it("tolta una parete esterna le stanze del progetto restano com'erano", () => {
    const e = editor(cinqueStanze(), "progetto"), prima = e.metri();
    e.togli("e1");
    expect(e.metri()).toEqual(prima);
  });
});

describe("casi difficili", () => {
  it("una controparete accostata al muro non crea una stanza finta", () => {
    const e = editor(cinqueStanze(), "progetto");
    e.parete(0, 10, 500, 10);
    expect(e.stanze()).toHaveLength(5);
  });

  it("una parete che finisce in mezzo alla stanza non la divide e non lascia denti nel contorno", () => {
    const e = editor(cinqueStanze(), "progetto");
    e.parete(250, 0, 250, 200);
    expect(e.stanze()).toHaveLength(5);
    expect(e.stanze().find(l => l.id === "l1")!.contorno).toHaveLength(4);
  });

  it("salvando solo ogni tanto non nascono stanze doppie", () => {
    const e = editor(soggiornoCucina(), "progetto");
    const prima = e.parete(380, 0, 380, 405)!;
    e.parete(700, 0, 700, 405);
    e.salva();
    e.togli(prima);
    e.parete(200, 0, 200, 405);
    expect(doppioPavimento(e.stanze())).toBeCloseTo(0, 2);
    expect(new Set(e.stanze().map(l => l.nome)).size).toBe(e.stanze().length);
    const nuove = e.pianta().locali.filter(l => l.stato === "nuovo").map(l => l.id);
    expect(e.stanze().map(l => l.id)).toEqual(expect.arrayContaining(nuove));
  });

  it("tolta la parete su cui finivano altre due, le stanze restano senza denti", () => {
    const e = editor(cinqueStanze(), "fatto");
    e.togli("t2");
    expect(Object.fromEntries(e.stanze().map(l => [l.nome, l.contorno.length]))).toEqual({ Soggiorno: 4, Camera: 4, Bagno: 4, Disimpegno: 4, Studio: 4 });
  });

  it.each<[string, () => Planimetria, Vista, (e: ReturnType<typeof editor>) => void]>([
    // La casa di collaudo ha i muri esterni che non si chiudono di preciso, come tante piante lette da una foto.
    ["si corregge una stanza appena divisa, contro il muro scostato", cinqueStanze, "fatto", e => { e.parete(245, 544, 505, 544); expect(e.correggi("l4", 3, 144)).toBe(true); }],
    ["la stanza accanto segue il muro scostato", cinqueStanze, "fatto", e => { e.parete(-15, 515, 245, 515); expect(e.correggi("l4", 3, 336)).toBe(true); }],
    ["si corregge, si toglie una parete e si corregge ancora", cinqueStanze, "fatto", e => { e.correggi("l4", 1, 311); e.togli("t2"); expect(e.stanze().map(l => l.contorno.length)).toEqual([4, 4, 4, 4, 4]); e.correggi("l1", 1, 417); }],
    ["tolto un muro esterno si divide una stanza del progetto", soggiornoCucina, "progetto", e => { e.parete(505, 509, 925, 509); e.parete(-15, 205, 925, 205); e.togli("e2"); e.parete(819, -15, 819, 205); }],
    ["tolte due pareti di oggi si divide tutto da capo", soggiornoCucina, "progetto", e => { e.togli("t4"); e.togli("t2"); e.parete(245, 489, 925, 489); e.parete(-15, 197, 925, 197); }],
    // Due muri esterni che non combaciano di 13 cm: prima si inclinava tutta la facciata.
    ["i muri che non combaciano restano dritti", cinqueStanze, "fatto", e => { e.parete(426, 405, 426, 735); }],
    ["il tramezzo contro la facciata di sbieco resta attaccato", cinqueStanze, "fatto", e => { e.parete(746, 405, 746, 661.75); expect(e.correggi("l5", 3, 206)).toBe(true); }],
    ["il confine senza parete non si piega se si sposta la parete sotto", cinqueStanze, "fatto", e => { e.togli("t1"); expect(e.correggi("l4", 0, 240)).toBe(true); }],
    ["il lato senza parete si sposta parallelo", cinqueStanze, "fatto", e => { e.togli("t4"); e.togli("t2"); expect(e.correggi("l5", 2, 449)).toBe(true); }],
    ["la stanza accanto segue la parete anche oltre la sua punta", cinqueStanze, "fatto", e => { e.togli("e4"); expect(e.correggi("l4", 2, 285)).toBe(true); }],
  ])("%s", (_, casa, vista, mosse) => {
    const e = editor(casa(), vista);
    mosse(e);
    expect(guai(e, vista)).toEqual([]);
  });

  it("una misura che lascia senza spazio la stanza accanto si rifiuta, e si dice quale", () => {
    const e = editor(cinqueStanze(), "fatto");
    // Un ripostiglio di 30 cm fra il disimpegno e lo studio.
    e.parete(545, 405, 545, 712);
    const p = e.pianta(), disimpegno = p.locali.find(l => l.id === "l4")!, prima = e.metri();
    expect(stanzeSchiacciate(p, correggiLato(p, disimpegno, 0, 285, "fatto")!, "fatto")).toEqual(["Stanza 6"]);
    expect(stanzeSchiacciate(p, correggiLato(p, disimpegno, 0, 240, "fatto")!, "fatto")).toEqual([]);
    expect(e.correggi("l4", 0, 285)).toBe(false);
    expect(e.metri()).toEqual(prima);
  });

  it("il pavimento sotto una parete che divide a metà due stanze non è di nessuna", () => {
    const parete: Muro = { ...piantaCollaudo().livelli[0].fatto.muri.find(m => m.id === "t1")!, p1: { x: 300, y: 0 }, p2: { x: 300, y: 200 }, spessore: 10 };
    const divise = [{ id: "a", prima: rettangolo(0, 0, 295, 400) }, { id: "b", prima: rettangolo(305, 0, 600, 400) }];
    const area = (pareti: Muro[]) => [...ripartisci(rettangolo(0, 0, 600, 400), divise, { pareti })!.contorni.values()].reduce((t, c) => t + areaPoligono(c), 0);
    expect(mq(area([]))).toBeCloseTo(24, 1);
    expect(mq(area([parete]))).toBeCloseTo(23.8, 1);
  });

  it("contorni che quasi si toccano, come quelli letti dall'AI, non fanno perdere pavimento", () => {
    const r = caso(20261222), mosso = (p: Punto): Punto => ({ x: p.x + (r() - 0.5) * scarto, y: p.y + (r() - 0.5) * scarto });
    let scarto = 0;
    for (let k = 0; k < 300; k++) {
      scarto = 10 ** -(1.5 + r() * 5);
      const stanze = [rettangolo(0, 0, 300, 250), rettangolo(300, 0, 600, 400), rettangolo(0, 250, 300, 400)].map((c, i) => ({ id: `${i}`, prima: c.map(mosso) }));
      const contorni = [...ripartisci(rettangolo(0, 0, 600, 400), stanze)!.contorni.values()];
      expect(Math.abs(contorni.reduce((t, c) => t + areaPoligono(c), 0) - 240_000), `caso ${k}, scarto ${scarto}`).toBeLessThan(200);
      expect(doppioPavimento(contorni.map(contorno => ({ contorno })))).toBeLessThan(0.02);
    }
  });
});

/** Mosse a caso, sempre le stesse: dopo ognuna il pavimento dentro i muri è tutto di qualcuno, e di uno solo. */
describe("tante modifiche di fila su case vere", () => {
  const esempio = (nome: string) => () => JSON.parse(readFileSync(`shared/planimetrie/esempi/${nome}.json`, "utf8")) as Planimetria;
  const case_: [string, () => Planimetria][] = [
    ["bilocale", esempio("bilocale")], ["trilocale", esempio("trilocale")],
    ["letta dall'AI", piantaAiPorteSbagliate], ["trilocale letto dall'AI", piantaAiTrilocaleIsolato],
    ["cinque stanze", cinqueStanze], ["soggiorno e cucina insieme", soggiornoCucina],
  ];
  /** Da `c` fino al primo muro in quella direzione. */
  const finoAlMuro = (c: Punto, dx: number, dy: number, muri: Pianta["muri"]): Punto | null => {
    const passi = muri.flatMap(m => {
      const a = { x: m.p1.x, y: -m.p1.y }, e = { x: m.p2.x - m.p1.x, y: m.p1.y - m.p2.y }, den = dx * e.y - dy * e.x;
      if (Math.abs(den) < 1e-6) return [];
      const k = ((a.x - c.x) * e.y - (a.y - c.y) * e.x) / den, lungo = ((a.x - c.x) * dy - (a.y - c.y) * dx) / den;
      return k > 0 && lungo >= 0 && lungo <= 1 ? [k] : [];
    });
    return passi.length ? { x: c.x + dx * Math.min(...passi), y: c.y + dy * Math.min(...passi) } : null;
  };

  it.each(case_)("%s", (_, casa) => {
    let mosse = 0;
    for (let seme = 1; seme <= 60; seme++) {
      const r = caso(seme * 7919), vista: Vista = seme % 3 ? "progetto" : "fatto", d = casa();
      d.livelli = [d.livelli[0]];
      const e = editor(inPari(d), vista), giaDoppio = doppioPavimento(e.stanze()), storia: string[] = [];
      for (let k = 0; k < 5; k++) {
        const muri = e.pianta().muri.filter(m => m.stato !== (vista === "progetto" ? "da_demolire" : "nuovo")), quale = r();
        const s = e.stanze()[Math.floor(r() * e.stanze().length)];
        if (quale < 0.5) {
          const xs = s.contorno.map(p => p.x), ys = s.contorno.map(p => p.y), fra = (v: number[]) => Math.round(Math.min(...v) + (Math.max(...v) - Math.min(...v)) * (0.15 + r() * 0.7));
          const c = { x: fra(xs), y: fra(ys) }, [dx, dy] = r() < 0.5 ? [1, 0] : [0, 1];
          const a = puntoNelPoligono(c, s.contorno) && finoAlMuro(c, -dx, -dy, muri), b = a && finoAlMuro(c, dx, dy, muri);
          if (!a || !b || !e.parete(a.x, a.y, b.x, b.y)) continue;
          storia.push(`parete in ${s.nome} ${dx ? `y ${c.y}` : `x ${c.x}`}`);
        } else if (quale < 0.8) {
          const m = muri[Math.floor(r() * muri.length)];
          if (m.bloccato) continue;
          e.togli(m.id);
          storia.push(`tolgo ${m.id}`);
        } else {
          const c = e.contorno(s.id), i = Math.floor(r() * c.length), a = c[i], b = c[(i + 1) % c.length];
          const cm = Math.round(Math.hypot(a.x - b.x, a.y - b.y) + (r() - 0.5) * 80);
          if (cm < 60 || !e.correggi(s.id, i, cm)) continue;
          storia.push(`${s.nome} lato ${i} a ${cm}`);
        }
        if (r() < 0.4) e.salva();
        mosse++;
        expect(guai(e, vista, giaDoppio), `${vista}, seme ${seme}: ${storia.join(" → ")}`).toEqual([]);
      }
    }
    expect(mosse).toBeGreaterThan(90);
  }, 30_000);
});
