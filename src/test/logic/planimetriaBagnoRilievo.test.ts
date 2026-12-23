// Lettura del rilievo di un bagno: i sette difetti accertati il 18/12/2026 sugli schizzi veri.
// I dati sono inventati (nessuno schizzo di cliente): riproducono la forma del difetto.
import { describe, expect, it } from "vitest";
import { leggiRispostaAI } from "../../../supabase/functions/planimetria-genera/rispostaAI";
import { costruisciPiani } from "../../../supabase/functions/planimetria-genera/costruisci";
import { generaPlanimetria } from "../../../supabase/functions/planimetria-genera/genera";
import { PROMPT_RILIEVO, PROMPT_SCHIZZO } from "../../../supabase/functions/planimetria-genera/prompt";
import { planimetriaDaSopralluogo, stanzeDaAreeSopralluogo } from "../../../supabase/functions/planimetria-genera/daSopralluogo";
import { controllaPlanimetria } from "../../../shared/planimetrie/controllo";
import { percorsiImpianti } from "../../../shared/planimetrie/impianti";

const bagno = (extra: Record<string, unknown> = {}) => ({
  sistema: "metri", leggibile: true, altezza_m: 2.7,
  locali: [{ nome: "Bagno", destinazione: "bagno", contorno: [[0, 0], [1.7, 0], [1.7, 2.4], [0, 2.4]], misure_lette: true }],
  aperture: [{ tipo: "porta", da: [0.72, 2.4], a: [1.55, 2.4] }, { tipo: "finestra", da: [0.5, 0], a: [1.1, 0], davanzale_m: 1.47, sistema: "a ribalta" }],
  quote: [] as never[], elementi: [] as never[], avvisi: [] as never[], ...extra,
});
const costruita = (grezzo: unknown) => costruisciPiani(leggiRispostaAI(grezzo, "metri"), { ingresso: "schizzo" });
const pngDi = (larghezza: number, altezza: number) => {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]).copy(b);
  b.writeUInt32BE(larghezza, 16);
  b.writeUInt32BE(altezza, 20);
  return `data:image/png;base64,${b.toString("base64")}`;
};

/** Il modello finto: la lettura, poi (terza chiamata) il revisore che conferma porta e finestra. */
const finto = (grezzo: unknown) => async (_m: unknown, tentativo: number) => ({
  modello: "finto",
  testo: JSON.stringify(tentativo === 3
    ? { verifiche: [{ id: "a1", esito: "visibile", evidenza: "simbolo_porta" }, { id: "a2", esito: "visibile", evidenza: "simbolo_finestra" }] }
    : grezzo),
});

describe("rilievo di un bagno: i difetti della lettura", () => {
  it("1 · il davanzale alto letto («H sotto fin. 147») resta, e la finestra si accorcia per stare sotto il soffitto", () => {
    const f = costruita(bagno()).planimetria.livelli[0].fatto.aperture.find((a) => a.tipo === "finestra")!;
    expect(f.davanzale).toBe(147);
    expect(f.origineMisure?.davanzale ?? f.origine).toBe("da_documento");
    expect(f.davanzale + f.altezza).toBeLessThanOrEqual(270 - 20);
    expect(f.altezza).toBeGreaterThanOrEqual(30);
    expect(f.origineMisure?.altezza).toBe("stimata");
    expect(f.sistema).toBe("vasistas");
  });

  it("1 · un davanzale impossibile (a filo del soffitto) continua a essere scartato", () => {
    const g = bagno();
    (g.aperture[1] as Record<string, unknown>).davanzale_m = 2.6;
    const f = costruita(g).planimetria.livelli[0].fatto.aperture.find((a) => a.tipo === "finestra")!;
    expect(f.davanzale).toBeLessThan(200);
    expect(f.origineMisure?.davanzale).toBe("stimata");
  });

  it("2 · «H piastrelle 220» diventa il rivestimento esistente del locale, non l'altezza del soffitto", () => {
    const g = bagno();
    (g.locali[0] as Record<string, unknown>).altezza_rivestimento_m = 2.2;
    const l = costruita(g).planimetria.livelli[0].fatto.locali[0];
    expect(l.finiture?.rivestimento).toEqual({ altezza: 220, origine: "da_documento" });
    expect(l.altezza).toBe(270);
    // scritta in centimetri dal modello: stessa cosa
    (g.locali[0] as Record<string, unknown>).altezza_rivestimento_m = 220;
    expect(costruita(g).planimetria.livelli[0].fatto.locali[0].finiture?.rivestimento?.altezza).toBe(220);
    expect(costruita(bagno()).planimetria.livelli[0].fatto.locali[0].finiture).toBeUndefined();
  });

  it("3 · termosifone, attacco lavatrice e colonna entrano in pianta sulla parete giusta, con distanza e quota scritte", () => {
    const g = costruita(bagno({ punti_impianto: [
      { tipo: "A/R", posizione: [0, 2.15], distanza_angolo_cm: 9, riferimento: "bordo", larghezza_cm: 35, nota: "A/R" },
      { tipo: "attacco_lavatrice", posizione: [0, 0.31], distanza_angolo_cm: 31, riferimento: "asse", quota_pavimento_cm: 60, nota: "lavatr." },
      { tipo: "colonna di scarico", posizione: [1.7, 0.2], nota: "col." },
      { tipo: "non so", posizione: [1, 1] },
    ] }));
    const fatto = g.planimetria.livelli[0].fatto;
    const [basso, alto] = [Math.min(...fatto.locali[0].contorno.map((p) => p.y)), Math.max(...fatto.locali[0].contorno.map((p) => p.y))];
    const sinistra = Math.min(...fatto.locali[0].contorno.map((p) => p.x));
    expect(fatto.elementi.map((e) => e.tipo)).toEqual(["termosifone", "attacco_lavatrice", "colonna_scarico"]);
    const [termo, lvc, colonna] = fatto.elementi;
    // 9 cm dall'angolo in basso al BORDO di un termosifone da 35: l'asse sta a 9 + 17,5
    expect(termo.posizione.y - basso).toBeCloseTo(26.5, 1);
    expect(termo.posizione.x - sinistra).toBeLessThan(15);
    expect(termo.larghezza).toBe(35);
    expect(termo.origineMisure).toMatchObject({ posizione: "da_documento", larghezza: "da_documento" });
    // 31 cm dall'angolo in alto all'ASSE dell'attacco, a 60 cm da terra
    expect(alto - lvc.posizione.y).toBeCloseTo(31, 1);
    expect(lvc.quotaDaPavimento).toBe(60);
    expect(lvc.localeId).toBe(fatto.locali[0].id);
    expect(lvc.etichetta).toContain("lavatr.");
    // senza distanza scritta la posizione resta stimata
    expect(colonna.origineMisure?.posizione ?? colonna.origine).toBe("stimata");
    expect(fatto.quote.map((q) => q.testoOriginale)).toEqual(["9", "31"]);
    expect(fatto.quote.every((q) => q.origine === "da_documento")).toBe(true);
    expect(controllaPlanimetria(g.planimetria).filter((p) => p.gravita === "errore")).toEqual([]);
    // l'attacco della lavatrice è un'utenza di acqua e di scarico: verso la colonna c'è un percorso
    expect(percorsiImpianti(fatto).percorsi.some((p) => p.linea === "scarico" && [p.daId, p.aId].includes(lvc.id))).toBe(true);
  });

  it("3 · «LVC» può essere un «WC» scritto a mano: resta la posizione, il tipo lo decide chi ha misurato", async () => {
    const grezzo = bagno({ punti_impianto: [{ tipo: "attacco_lavatrice", posizione: [0, 0.31], distanza_angolo_cm: 31, riferimento: "asse", nota: "LVC" }] });
    const e = await generaPlanimetria({ ingresso: "schizzo", file: { dataUrl: pngDi(1200, 1600), mime: "image/png" } }, finto(grezzo));
    expect(e.ok).toBe(true);
    if (!e.ok) return;
    const fatto = e.pianta.planimetria.livelli[0].fatto;
    expect(fatto.elementi.map((x) => x.tipo)).toEqual(["scarico"]);
    expect(fatto.elementi[0].etichetta).toContain("WC o lavatrice?");
    expect(fatto.quote.map((q) => q.testoOriginale)).toContain("31");
    expect(JSON.stringify(e.pianta.planimetria.letturaDocumento?.verifiche)).toContain("La scritta «LVC» a 31 cm dallo spigolo");
    // la scritta per esteso non è un dubbio
    expect(leggiRispostaAI(bagno({ punti_impianto: [{ tipo: "attacco_lavatrice", posizione: [0, 0.31], nota: "lavatrice" }] }), "metri").verifiche_documento).toEqual([]);
  });

  it("3 · un elemento «LVC» non diventa una lavatrice e una colonna di scarico non è un pilastro", () => {
    const r = leggiRispostaAI(bagno({ elementi: [{ tipo: "LVC", riquadro: [0, 0, 0.6, 0.6], lato_muro: "alto" }, { tipo: "colonna scarico", riquadro: [1.5, 0, 1.7, 0.2] }, { tipo: "colonna", riquadro: [1, 1, 1.3, 1.3] }] }), "metri");
    expect(r.elementi.filter((e) => !e.sigla).map((e) => e.tipo)).toEqual(["pilastro"]);
    // il riquadro resta, senza nome: WC o lavatrice lo dice chi ha misurato
    expect(r.elementi.find((e) => e.sigla)?.sigla).toEqual({ scritta: "LVC", possibili: ["wc", "lavatrice"] });
  });

  it("4 · il prompt porta il glossario di cantiere, senza licenza di inventare", () => {
    for (const p of [PROMPT_SCHIZZO, PROMPT_RILIEVO]) {
      for (const s of ['"LVC"', '"A/R"', '"H sotto fin."', '"H piastrelle"', '"int."', '"a ribalta"', "non scegliere tu", "non si somma alla catena", "non a immaginare ciò che non è scritto", "catene_quote", "punti_impianto", "altezza_rivestimento_m"]) expect(p).toContain(s);
    }
    expect(PROMPT_SCHIZZO).toContain("STIPITI");
  });

  it("5 · catena «64 / 8 / 83 / 8 / 23» su una parete da 170: gli stipiti stanno dentro il vano, nessun avviso di incoerenza", async () => {
    const grezzo = bagno({
      catene_quote: [{ locale_nome: "Bagno", parete: "basso", valori_cm: [64, 8, 83, 8, 23], apertura_indice: 1 }],
      avvisi: ["La catena 64+8+83+8+23 = 186 non torna con la larghezza 170: quote incoerenti.", "Finestra a ribalta."],
      verifiche_documento: [{ descrizione: "Larghezza 170 oppure 186", locale_nome: "Bagno", ambito_misura: "totale_locale", campo: "larghezza", valori_cm: [170, 186] }],
    });
    const e = await generaPlanimetria({ ingresso: "schizzo", file: { dataUrl: pngDi(1200, 1600), mime: "image/png" } }, finto(grezzo));
    expect(e.ok).toBe(true);
    if (!e.ok) return;
    const fatto = e.pianta.planimetria.livelli[0].fatto;
    const porta = fatto.aperture.find((a) => a.tipo === "porta")!;
    expect(porta.larghezza).toBe(83);          // vano lordo nel muro
    expect(porta.luceNettaCm).toBe(67);        // passaggio netto fra gli stipiti
    expect(porta.origineMisure?.larghezza ?? porta.origine).toBe("da_documento");
    // il vano comincia a 64 cm dallo spigolo sinistro del locale
    const muro = fatto.muri.find((m) => m.id === porta.muroId)!;
    const sinistra = Math.min(...fatto.locali[0].contorno.map((p) => p.x));
    const inizio = Math.min(...[porta.offset, porta.offset + porta.larghezza].map((o) => muro.p1.x + Math.sign(muro.p2.x - muro.p1.x) * o));
    expect(inizio - sinistra).toBeCloseTo(64, 1);
    const avvisi = e.pianta.generazione.avvisi.join("\n");
    expect(avvisi).not.toMatch(/incoerent|non torna/);
    expect(avvisi).toContain("gli stipiti da 8 e 8 cm stanno dentro il vano da 83 cm");
    expect(avvisi).toContain("Finestra a ribalta.");
    expect(JSON.stringify(e.pianta.generazione)).not.toContain("186");
    expect(avvisi).not.toContain("Foto troppo piccola");
  });

  it("5 · una catena che non torna in nessuna lettura resta un dubbio da rimisurare, senza toccare la porta", async () => {
    const grezzo = bagno({ catene_quote: [{ locale_nome: "Bagno", parete: "basso", valori_cm: [60, 8, 83, 8, 40], apertura_indice: 1 }] });
    const e = await generaPlanimetria({ ingresso: "schizzo", file: { dataUrl: pngDi(1200, 1600), mime: "image/png" } }, finto(grezzo));
    expect(e.ok).toBe(true);
    if (!e.ok) return;
    const porta = e.pianta.planimetria.livelli[0].fatto.aperture.find((a) => a.tipo === "porta")!;
    expect(porta.luceNettaCm).toBeUndefined();
    expect(e.pianta.generazione.avvisi.join("\n")).toMatch(/60 \/ 8 \/ 83 \/ 8 \/ 40.*rimisur/s);
  });

  it("6 · il sopralluogo del bagno salva «mq» e «altezza_soffitto» in centimetri: la stanza esce lo stesso", () => {
    const stanze = stanzeDaAreeSopralluogo([
      { name: "Bagno", area_data: { mq: 3.9, altezza_soffitto: 270 } },
      { name: "Tetto", area_data: { superficie_mq: "42,5" } },
      { name: "Cucina", area_data: { superficie: 12, altezza: 2.85 } },
      { name: "Vuota", area_data: { mq: 0 } },
    ]);
    expect(stanze).toEqual([
      { nome: "Bagno", superficie_mq: 3.9, altezza_m: 2.7 },
      { nome: "Tetto", superficie_mq: 42.5, altezza_m: null },
      { nome: "Cucina", superficie_mq: 12, altezza_m: 2.85 },
      { nome: "Vuota", superficie_mq: null, altezza_m: null },
    ]);
    const locali = planimetriaDaSopralluogo(stanze).planimetria.livelli[0].fatto.locali;
    expect(locali.find((l) => l.nome === "Bagno")).toMatchObject({ altezza: 270 });
  });

  it("7 · una foto da 576 × 1024 px dà la pianta e, per primo, l'avviso di ricaricare l'originale", async () => {
    const chiama = finto(bagno());
    const piccola = await generaPlanimetria({ ingresso: "schizzo", file: { dataUrl: pngDi(576, 1024), mime: "image/png" } }, chiama);
    expect(piccola.ok).toBe(true);
    if (piccola.ok) {
      expect(piccola.pianta.generazione.avvisi[0]).toMatch(/^Foto troppo piccola \(576 × 1024 px\).*Ricarica l'originale/);
    }
    // squadrata coi margini bianchi (1024 × 1024): l'avviso dà le misure del foglio, non del quadrato
    const squadrata = await generaPlanimetria({ ingresso: "schizzo", file: { dataUrl: pngDi(1024, 1024), mime: "image/png", foglio: { larghezza: 576, altezza: 1024 } } }, finto(bagno()));
    if (squadrata.ok) expect(squadrata.pianta.generazione.avvisi[0]).toMatch(/^Foto troppo piccola \(576 × 1024 px\)/);
    // un documento (catastale, PDF rasterizzato) non è una foto di appunti a penna: nessun avviso
    const documento = await generaPlanimetria({ ingresso: "documento", file: { dataUrl: pngDi(576, 1024), mime: "image/png", larghezza: 576, altezza: 1024 } }, async () => ({ testo: JSON.stringify({ ...bagno(), sistema: "immagine", locali: [{ nome: "Bagno", destinazione: "bagno", contorno: [[100, 100], [400, 100], [400, 500], [100, 500]], superficie_scritta_mq: 4 }], aperture: [] }), modello: "finto" }));
    if (documento.ok) expect(documento.pianta.generazione.avvisi.join("\n")).not.toContain("Foto troppo piccola");
  });
});

describe("rilievo di un bagno: doccia e vasca accostate", () => {
  it("il divisorio fra doccia e vasca e il gradino diventano muri del locale, senza cambiarne il contorno", () => {
    const r = costruita(bagno({
      elementi: [{ tipo: "doccia", riquadro: [0, 0, 0.8, 1], lato_muro: "alto" }, { tipo: "vasca", riquadro: [0.88, 0, 1.7, 1.45], lato_muro: "alto" }],
      muretti: [
        { da: [0.84, 0], a: [0.84, 1.035], spessore_m: 0.08, altezza_m: null, nota: "divisorio" },
        { da: [0, 1.05], a: [0.54, 1.05], spessore_m: null, altezza_m: 0.17, nota: "gradino" },
      ],
    }));
    const fatto = r.planimetria.livelli[0].fatto;
    const interni = fatto.muri.filter(m => m.spessore <= 10 && m.tipo === "tramezzo");
    expect(interni.map(m => m.altezza).sort((a, b) => a - b)).toEqual([17, 270]);
    const divisorio = interni.find(m => m.altezza === 270)!;
    expect(Math.round(Math.hypot(divisorio.p2.x - divisorio.p1.x, divisorio.p2.y - divisorio.p1.y))).toBe(119); // agganciato all'asse del muro (103,5 + 15)
    expect(fatto.locali[0].contorno).toHaveLength(4);
    expect(r.generazione.avvisi.join(" ")).toMatch(/Muretto alto 17 cm \(gradino\)/);
    // agganciati al muro, il controllo non li segnala come pareti staccate
    expect(controllaPlanimetria(r.planimetria).filter(p => p.codice === "parete_staccata")).toEqual([]);
  });
  it("il prompt dello schizzo chiede i muretti e di non fondere doccia e vasca", () => {
    expect(PROMPT_SCHIZZO).toMatch(/MURETTI/);
    expect(PROMPT_SCHIZZO).toMatch(/non fondere doccia e vasca/);
  });
});

describe("rilievo di un bagno: il divisorio nei prospetti", () => {
  it("divisorio e gradino esistenti compaiono nel prospetto della parete che toccano, senza diventare lavoro del muratore", async () => {
    const { prospettiDelLocale } = await import("@/lib/planimetrie/prospettoInterno");
    const { schedeMestiere } = await import("@/lib/planimetrie/schedeMestiere");
    const r = costruita(bagno({
      elementi: [{ tipo: "doccia", riquadro: [0, 0, 0.8, 1], lato_muro: "alto" }],
      muretti: [{ da: [0.84, 0], a: [0.84, 1.035], spessore_m: 0.08, altezza_m: null, nota: "divisorio" },
        { da: [0, 1.2], a: [0.54, 1.2], spessore_m: 0.33, altezza_m: 0.17, nota: "gradino" }],
    }));
    const fatto = r.planimetria.livelli[0].fatto;
    const muretti = prospettiDelLocale(fatto.locali[0], fatto).flatMap(p => p.muretti.map(m => m.altezza));
    expect(muretti.sort((a, b) => a - b)).toEqual([17, 270]);
    expect(JSON.stringify(schedeMestiere(fatto.locali[0], fatto).voci)).not.toMatch(/da costruire/i);
  });
});
