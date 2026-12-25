// Le misure scritte sullo schizzo di un bagno restano quelle scritte: i casi che il 22/12/2026
// uscivano cambiati (segnati «dal documento») e le catene di quote che non tornano.
import { describe, expect, it } from "vitest";
import { leggiRispostaAI } from "../../../supabase/functions/planimetria-genera/rispostaAI";
import { costruisciPiani } from "../../../supabase/functions/planimetria-genera/costruisci";
import { applicaCateneQuote, confrontaCateneTotali, togliAsseSommato } from "../../../supabase/functions/planimetria-genera/riscontroQuoteVani";
import { generaPlanimetria } from "../../../supabase/functions/planimetria-genera/genera";
import { prospettiDelLocale } from "@/lib/planimetrie/prospettoInterno";
import { controllaPlanimetria } from "../../../shared/planimetrie/controllo";

type P = [number, number];
const locale = (nome: string, cm: P[]) => ({ nome, destinazione: "bagno", contorno: cm.map(([x, y]) => [x / 100, y / 100]), misure_lette: true });
const grezza = (locali: unknown[], extra: Record<string, unknown> = {}) => ({ sistema: "metri", leggibile: true, altezza_m: 2.7, locali, aperture: [] as never[], quote: [] as never[], elementi: [] as never[], avvisi: [] as never[], ...extra });
const costruita = (...locali: unknown[]) => costruisciPiani(leggiRispostaAI(grezza(locali), "metri"), { ingresso: "schizzo" });
const lati = (c: Array<{ x: number; y: number }>) => c.map((p, i) => { const q = c[(i + 1) % c.length]; return Math.round(Math.hypot(q.x - p.x, q.y - p.y) * 10) / 10; });
const attesi = (cm: P[]) => lati(cm.map(([x, y]) => ({ x, y })));

describe("le misure scritte non cambiano", () => {
  const casi: Array<[string, P[][]]> = [
    ["fuori squadra 200 / 215", [[[0, 0], [200, 0], [215, 300], [0, 300]]]],
    ["rientro di 10 cm", [[[0, 0], [150, 0], [150, 10], [220, 10], [220, 250], [0, 250]]]],
    ["nicchia 30 × 25", [[[0, 25], [100, 25], [100, 0], [130, 0], [130, 25], [220, 25], [220, 275], [0, 275]]]],
    ["nicchia 40 × 25", [[[0, 25], [100, 25], [100, 0], [140, 0], [140, 25], [220, 25], [220, 275], [0, 275]]]],
    ["due stanze profonde 250 e 242", [[[0, 0], [200, 0], [200, 250], [0, 250]], [[200, 0], [400, 0], [400, 242], [200, 242]]]],
    ["le stesse due con una stanza comune dietro", [[[0, 0], [200, 0], [200, 250], [0, 250]], [[200, 0], [400, 0], [400, 242], [200, 242]], [[0, 250], [400, 250], [400, 600], [0, 600]]]],
  ];
  it.each(casi)("%s", (_nome, stanze) => {
    const g = costruita(...stanze.map((c, i) => locale(`Bagno ${i + 1}`, c)));
    const fatto = g.planimetria.livelli[0].fatto;
    stanze.forEach((c, i) => {
      const l = fatto.locali.find((x) => x.nome === `Bagno ${i + 1}`)!;
      const usciti = lati(l.contorno).sort((a, b) => a - b);
      attesi(c).sort((a, b) => a - b).forEach((v, k) => expect(Math.abs(usciti[k] - v)).toBeLessThanOrEqual(1));
      expect(l.origine).toBe("da_documento");
    });
    // i muri chiudono davvero ogni locale: niente capi staccati
    expect(controllaPlanimetria(g.planimetria)).toEqual([]);
  });

  it("un bagno fuori squadra lo dice, e le sue pareti hanno spessore da pareti", () => {
    const g = costruita(locale("Bagno", [[0, 0], [200, 0], [215, 300], [0, 300]]));
    expect(g.generazione.avvisi.join()).toContain("fuori squadra");
    expect(g.planimetria.livelli[0].fatto.muri.map((m) => m.spessore)).toEqual([30, 30, 30, 30]);
    expect(costruita(locale("Bagno", [[0, 0], [200, 0], [200, 300], [0, 300]])).generazione.avvisi.join()).not.toContain("fuori squadra");
  });
});

describe("porta e finestra attorno a uno spigolo sporgente", () => {
  it("una spalletta di 5 cm non fa perdere né la porta né la finestra, e le distanze restano quelle", () => {
    const g = costruisciPiani(leggiRispostaAI(grezza([locale("Bagno", [[0, 0], [250, 0], [250, 242], [158, 242], [158, 365], [0, 365]])], { aperture: [
      { tipo: "finestra", da: [2.35, 2.42], a: [1.63, 2.42], altezza_m: 1, davanzale_m: 1 }, { tipo: "porta", da: [1.58, 2.47], a: [1.58, 3.27], altezza_m: 2.1 },
    ] }), "metri"), { ingresso: "schizzo" });
    const { locali, aperture, ...fatto } = g.planimetria.livelli[0].fatto;
    const viste = prospettiDelLocale(locali[0], { ...fatto, locali, aperture }).flatMap((p) => p.aperture.map((x) => [x.tipo, Math.round(x.u2 - x.u1), Math.round(Math.min(x.u1, p.parete.lunghezza - x.u2))]));
    expect(viste.sort()).toEqual([["finestra", 72, 5], ["porta", 80, 5]]);
    expect(g.generazione.avvisi.join()).not.toContain("chiaramente su un muro");
    expect(controllaPlanimetria(g.planimetria)).toEqual([]);
  });
});

describe("le catene di quote che non tornano", () => {
  // La forma del foglio vero: a destra 387, a sinistra 383,5; con l'asse del WC contato due volte fa 421,5.
  const aElle = (profondita: number): P[] => [[0, 0], [150, 0], [150, 103.5], [220, 103.5], [220, profondita], [0, profondita]];
  const catene: unknown[] = [
    { locale_nome: "Bagno", parete: "destra", valori_cm: [150, 64, 59, 67, 47], apertura_indice: null },
    { locale_nome: "Bagno", parete: "sinistra", valori_cm: [103.5, 60, 185, 35], apertura_indice: null },
  ];
  const letta = (profondita: number, c: unknown[] = catene) => leggiRispostaAI(grezza([locale("Bagno", aElle(profondita))], { catene_quote: c }), "metri");

  it("la profondità disegnata oltre le due catene del foglio diventa una verifica, e la misura non è più «dal documento»", () => {
    const { risposta, discordanze } = confrontaCateneTotali(letta(421.5));
    expect(discordanze).toHaveLength(1);
    expect(discordanze[0]).toContain("150 + 64 + 59 + 67 + 47 = 387 cm");
    expect(risposta.locali[0].misure_lette).toBe(false);
    expect(risposta.verifiche_documento?.at(-1)).toMatchObject({ campo: "profondita", ambito_misura: "totale_locale", valori_cm: [421.5, 387, 383.5] });
  });

  it("la profondità giusta passa: 3,5 cm fra le due pareti sono la tolleranza di un metro", () => {
    expect(confrontaCateneTotali(letta(387)).discordanze).toEqual([]);
    // una catena che si ferma al rientro non è una discordanza
    expect(confrontaCateneTotali(letta(387, [{ locale_nome: "Bagno", parete: "destra", valori_cm: [200, 83.5], apertura_indice: null }])).discordanze).toEqual([]);
  });

  // La forma completa del foglio vero: scalini di 6, 8 e 10 cm a destra, nicchia della porta in basso.
  const vera = (extra = 0): P[] => [[0, 0], [144.5, 0], [144.5, 150], [150.5, 150], [150.5, 214], [142.5, 214], [142.5, 273], [152.5, 273], [152.5, 340 + extra], [94.5, 340 + extra],
    [94.5, 387 + extra], [21.5, 387 + extra], [21.5, 352 + extra], [1, 352 + extra], [1, 163.5], [23, 163.5], [23, 103.5], [0, 103.5]];
  const vere = [...catene, { locale_nome: "Bagno", parete: "basso", valori_cm: [20.5, 73, 58], apertura_indice: null }];
  const conCatene = (extra: number) => leggiRispostaAI(grezza([locale("Bagno", vera(extra))], { catene_quote: vere }), "metri");

  it("sulla forma vera l'errore di 34,5 cm si vede, anche se un rientro opposto fa tornare la somma per caso", () => {
    const { discordanze } = confrontaCateneTotali(conCatene(34.5));
    expect(discordanze).toHaveLength(1);
    expect(discordanze[0]).toContain("a destra fa 150 + 64 + 59 + 67 + 47 = 387 cm");
    expect(confrontaCateneTotali(conCatene(0)).discordanze).toEqual([]);
    // girando il contorno al contrario non cambia niente
    const inversa = leggiRispostaAI(grezza([locale("Bagno", vera(34.5).reverse())], { catene_quote: vere }), "metri");
    expect(confrontaCateneTotali(inversa).discordanze).toHaveLength(1);
  });

  it("una catena che corre lungo tre tratti rientrati e torna non viene detta «da rimisurare»", () => {
    expect(applicaCateneQuote(conCatene(0)).note).toEqual([]);
  });

  it("gli scalini di pochi centimetri tengono la pianta chiusa e il gradino resta dritto", () => {
    const g = costruisciPiani(leggiRispostaAI(grezza([locale("Bagno", vera())], { muretti: [{ da: [0.23, 1.1], a: [0.775, 1.1], spessore_m: 0.13, altezza_m: 0.17 }] }), "metri"), { ingresso: "schizzo" });
    expect(controllaPlanimetria(g.planimetria)).toEqual([]);
    const fatto = g.planimetria.livelli[0].fatto;
    expect(lati(fatto.locali[0].contorno).sort((a, b) => a - b)).toEqual(attesi(vera()).sort((a, b) => a - b));
    const gradino = fatto.muri.find((m) => m.altezza === 17)!;
    expect(gradino.p1.y).toBe(gradino.p2.y);
  });

  it("il secondo giro riceve le somme e, se rilegge bene, consegna la pianta giusta", async () => {
    const richieste: string[] = [];
    const risposta = (p: number) => JSON.stringify(grezza([locale("Bagno", aElle(p))], { catene_quote: catene }));
    const e = await generaPlanimetria({ ingresso: "schizzo", file: { dataUrl: "data:image/png;base64,AAAA", mime: "image/png" } }, async (m) => {
      richieste.push(JSON.stringify(m));
      return { modello: "finto", testo: risposta(richieste.length === 1 ? 421.5 : 387) };
    });
    expect(richieste).toHaveLength(2);
    expect(richieste[1]).toContain("= 387 cm");
    expect(e.ok).toBe(true);
    if (!e.ok) return;
    const l = e.pianta.planimetria.livelli[0].fatto.locali[0];
    const y = l.contorno.map((p) => p.y);
    expect(Math.max(...y) - Math.min(...y)).toBeCloseTo(387, 0);
    expect(l.origine).toBe("da_documento");
  });
});

// La risposta vera dell'AI dell'app sul bagno a L (22/12/2026): il disegno segue la catena sbagliata.
describe("la distanza del WC sommata come un pezzo di muro", () => {
  const contorno: P[] = [[0, 0], [148.2, 0], [148.2, 374.5], [93.5, 374.5], [93.5, 421.5], [20.5, 421.5], [20.5, 386.5], [0, 386.5], [0, 163.5], [22, 163.5], [22, 103.5], [0, 103.5]];
  const destra = [150, 64, 59, 67, 34.5, 47], sinistra = [103.5, 60, 185, 35];
  const catena = (parete: string, valori_cm: number[]) => ({ locale_nome: "Bagno", parete, valori_cm, apertura_indice: null as number | null });
  const wc = { tipo: "wc", riquadro: [0.932, 3.174, 1.482, 3.576], lato_muro: "destra" };
  const base = (extra: Record<string, unknown> = {}) => leggiRispostaAI(grezza([locale("Bagno", contorno)], {
    catene_quote: [catena("destra", destra), catena("sinistra", sinistra)], elementi: [wc],
    aperture: [{ tipo: "porta", da: [0.205, 4.215], a: [0.935, 4.215] }, { tipo: "finestra", da: [1.482, 1.5], a: [1.482, 2.14] }],
    avvisi: ["La catena destra (421,5 cm) non torna con quella sinistra (383,5 cm).", "Il verso della porta non è certo."], ...extra }), "metri");
  const profondita = (r: { locali: Array<{ contorno: P[] }> }) => { const y = r.locali[0].contorno.map((p) => p[1] * 100); return Math.round((Math.max(...y) - Math.min(...y)) * 10) / 10; };

  it("toglie il 34,5, accorcia il bagno a 387 e lascia la misura da confermare", () => {
    const { risposta, note } = togliAsseSommato(base());
    expect(profondita(risposta)).toBe(387);
    expect(note[0]).toContain("da 421,5 a 387 cm");
    expect(risposta.locali[0].misure_lette).toBe(false);
    expect(risposta.verifiche_documento?.at(-1)).toMatchObject({ campo: "profondita", valori_cm: [387, 383.5, 421.5] });
    expect(risposta.avvisi).toEqual(["Il verso della porta non è certo."]);
    // la porta segue il muro, la finestra resta dov'era, il WC torna dentro il suo tratto
    expect(risposta.aperture[0].da[1]).toBeCloseTo(3.87, 3);
    expect(risposta.aperture[1]).toMatchObject({ da: [1.482, 1.5], a: [1.482, 2.14] });
    const [, y0, , y1] = risposta.elementi![0].riquadro;
    expect((y0 + y1) / 2).toBeCloseTo(3.055, 3);
    expect(y1).toBeLessThanOrEqual(3.4);
    expect(confrontaCateneTotali(risposta).discordanze).toEqual([]);
  });

  // Lettura vera del 23/12/2026: accorciato il lato, la domanda diceva ancora 223, che sul foglio è l'altezza delle piastrelle.
  const domanda = (descrizione: string, valori_cm: number[]) => ({ descrizione, locale_nome: "Bagno", campo: "contorno", valori_cm });
  const domande = (d: unknown[], extra: Record<string, unknown> = {}) => togliAsseSommato(base({ verifiche_documento: d, ...extra })).risposta;

  it("le domande sui lati accorciati citano la misura di adesso, e solo quelle", () => {
    const rientro = domanda("Rientro in basso a destra: 58 è scritto, 54,7 è ricavato dal contorno.", [58, 54.7]);
    const dopo = domande([domanda("Tratto sinistro scritto 185; nel contorno è stato usato 223, valore dedotto.", [185, 223]), rientro],
      { avvisi: ["Altezza letta come «H soffitto 280». H piastrelle 223 è stata messa nel rivestimento.", "A sinistra il disegno fa 223 invece di 185."] });
    expect(dopo.verifiche_documento).toHaveLength(3);
    expect(dopo.verifiche_documento![0]).toMatchObject({ descrizione: "Tratto sinistro scritto 185; nel contorno è stato usato 188,5, valore dedotto.", valori_cm: [185, 188.5] });
    expect(dopo.verifiche_documento![1]).toMatchObject({ descrizione: rientro.descrizione, valori_cm: [58, 54.7] });
    expect(dopo.avvisi).toEqual(["Altezza letta come «H soffitto 280». H piastrelle 223 è stata messa nel rivestimento.", "A sinistra il disegno fa 188,5 invece di 185."]);
  });

  it("una domanda che la correzione ha già risolto non resta aperta", () => {
    // il lato disegnato ora è proprio quello scritto
    expect(domande([domanda("Tratto sinistro scritto 188,5; nel contorno è stato usato 223.", [188.5, 223])], { catene_quote: [catena("destra", destra), catena("sinistra", [103.5, 60, 188.5, 35])] }).verifiche_documento).toHaveLength(1);
    // la somma sbagliata la racconta la nota della correzione
    expect(domande([domanda("Lato destro disegnato 374,5: è la somma 150 + 64 + 59 + 67 + 34,5.", [374.5])]).verifiche_documento).toHaveLength(1);
  });

  it("un numero scritto nelle catene resta com'è, anche se è lungo come il lato accorciato", () => {
    const d = domanda("Tratto sinistro disegnato 223 come scritto nella catena.", [223]);
    expect(domande([d], { catene_quote: [catena("destra", destra), catena("sinistra", [103.5, 60, 185, 35]), catena("sinistra", [223, 60])] }).verifiche_documento![0]).toMatchObject({ descrizione: d.descrizione, valori_cm: [223] });
  });

  it("vale anche con la catena trascritta dal basso e girando il foglio di un quarto", () => {
    expect(profondita(togliAsseSommato(base({ catene_quote: [catena("destra", [...destra].reverse()), catena("sinistra", sinistra)] })).risposta)).toBe(387);
    const girato = leggiRispostaAI(grezza([locale("Bagno", contorno.map(([x, y]): P => [y, x]))], {
      catene_quote: [catena("basso", destra), catena("alto", sinistra)], elementi: [{ tipo: "wc", riquadro: [3.174, 0.932, 3.576, 1.482], lato_muro: "basso" }] }), "metri");
    const x = togliAsseSommato(girato).risposta.locali[0].contorno.map((p) => p[0] * 100);
    expect(Math.max(...x) - Math.min(...x)).toBeCloseTo(387, 1);
  });

  const prudenza: Array<[string, Record<string, unknown>]> = [
    ["nessun sanitario lì accanto", { elementi: [] }],
    ["il WC sta sulla parete opposta", { elementi: [{ ...wc, riquadro: [0, 3.174, 0.55, 3.576], lato_muro: "sinistra" }] }],
    ["i due lati non tornano nemmeno senza", { catene_quote: [catena("destra", destra), catena("sinistra", [103.5, 60, 160, 35])] }],
    ["due quote possibili", { catene_quote: [catena("destra", [150, 64, 33.5, 34.5, 92.5, 47]), catena("sinistra", sinistra)] }],
    ["una porta di mezzo", { aperture: [{ tipo: "porta", da: [0, 2.9], a: [0, 3.6] }] }],
    ["un lato solo quotato", { catene_quote: [catena("destra", destra)] }],
  ];
  it.each(prudenza)("non tocca il disegno: %s", (_nome, extra) => {
    const r = base(extra);
    const esito = togliAsseSommato(r);
    expect(esito.risposta).toBe(r);
    expect(esito.note).toEqual([]);
  });

  it("se non sa spiegarlo, i due lati diversi si vedono: prima il 383,5 tornava per caso", () => {
    expect(confrontaCateneTotali(base({ elementi: [] })).discordanze[0]).toContain("103,5 + 60 + 185 + 35 = 383,5 cm");
  });

  it("dalla risposta dell'AI alla pianta: 387 cm, chiusa, con porta e finestra, senza rileggere", async () => {
    let chiamate = 0;
    const testo = JSON.stringify(grezza([locale("Bagno", contorno)], { catene_quote: [catena("destra", destra), catena("sinistra", sinistra)], elementi: [wc],
      aperture: [{ tipo: "porta", da: [0.205, 4.215], a: [0.935, 4.215] }, { tipo: "finestra", da: [1.482, 1.5], a: [1.482, 2.14] }] }));
    const e = await generaPlanimetria({ ingresso: "schizzo", file: { dataUrl: "data:image/png;base64,AAAA", mime: "image/png" } }, async (_m, n) => {
      if (n === 3) return { modello: "finto", testo: JSON.stringify({ verifiche: [{ id: "a1", esito: "visibile", evidenza: "simbolo_porta" }, { id: "a2", esito: "visibile", evidenza: "simbolo_finestra" }] }) };
      chiamate++;
      return { modello: "finto", testo };
    });
    expect(e.ok).toBe(true);
    if (!e.ok) return;
    expect(chiamate).toBe(1);
    const fatto = e.pianta.planimetria.livelli[0].fatto;
    const y = fatto.locali[0].contorno.map((p) => p.y);
    expect(Math.max(...y) - Math.min(...y)).toBeCloseTo(387, 1);
    expect(fatto.locali[0].origine).toBe("stimata");
    expect(fatto.aperture.map((a) => a.tipo).sort()).toEqual(["finestra", "porta"]);
    expect(controllaPlanimetria(e.pianta.planimetria)).toEqual([]);
  });
});
