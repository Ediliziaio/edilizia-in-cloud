// Le misure scritte sullo schizzo di un bagno restano quelle scritte: i casi che il 22/12/2026
// uscivano cambiati (segnati «dal documento») e le catene di quote che non tornano.
import { describe, expect, it } from "vitest";
import { leggiRispostaAI } from "../../../supabase/functions/planimetria-genera/rispostaAI";
import { costruisciPiani } from "../../../supabase/functions/planimetria-genera/costruisci";
import { applicaCateneQuote, confrontaCateneTotali } from "../../../supabase/functions/planimetria-genera/riscontroQuoteVani";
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
