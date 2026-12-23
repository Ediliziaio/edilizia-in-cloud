// «D.» su un riquadro del foglio non è una doccia finché non lo dice chi ha misurato (23/12/2026).
// Dati inventati: riproducono la forma del difetto, non il foglio di un cliente.
import { describe, expect, it } from "vitest";
import { leggiRispostaAI } from "../../../supabase/functions/planimetria-genera/rispostaAI";
import { costruisciPiani } from "../../../supabase/functions/planimetria-genera/costruisci";
import { collegaControlliDocumento } from "../../../supabase/functions/planimetria-genera/controlliDocumento";
import { docciaDaConfermare, sigleComeAvvisi } from "../../../supabase/functions/planimetria-genera/sigle";
import { generaPlanimetria } from "../../../supabase/functions/planimetria-genera/genera";
import { PROMPT_SCHIZZO } from "../../../supabase/functions/planimetria-genera/prompt";
import { siglaSanitario } from "../../../shared/planimetrie/puntiRilievo";
import { chiarisciSigla, nomeSanitario, oggettoDellaSigla, risposteSigla } from "../../../shared/planimetrie/sigleDaChiarire";
import { confermaVerifica, controlloPrimaDellUso, revocaVerifica, verificaConfermata, verificheDelDocumento } from "../../../shared/planimetrie/verificaDocumento";
import { validaPlanimetria, type Planimetria } from "../../../shared/planimetrie/modello";
import { puntoNelPoligono } from "../../../shared/planimetrie/geometria";
import { calibraDaMisuraLocale } from "@/lib/planimetrie/calibrazioneTavola";
import { domandaVerifica } from "@/lib/planimetrie/domandaVerifica";
import { daPlanimetria } from "@/components/planimetrie/editor/adattatore";
import { riquadroSigla } from "@/components/planimetrie/editor/disegno";
import ro from "@/lib/campo/lingua/dizionari/ro?dizionario";
import sq from "@/lib/campo/lingua/dizionari/sq?dizionario";
import arMA from "@/lib/campo/lingua/dizionari/arMA?dizionario";
import arEG from "@/lib/campo/lingua/dizionari/arEG?dizionario";
import de from "@/lib/campo/lingua/dizionari/de?dizionario";
import fr from "@/lib/campo/lingua/dizionari/fr?dizionario";
import en from "@/lib/campo/lingua/dizionari/en?dizionario";
import es from "@/lib/campo/lingua/dizionari/es?dizionario";

type Riga = Record<string, unknown>;
const VASCA: Riga = { tipo: "vasca", riquadro: [0, 1, 0.7, 2.5], lato_muro: "sinistra", scritta: "Vasca 150×70" };
const RIQUADRO_D: Riga = { tipo: "doccia", riquadro: [0, 0, 0.8, 0.95], lato_muro: "alto", scritta: "D." };
/** Bagno a L da 1,6 × 3,6 m: la gamba in alto è larga 1,6, quella in basso 1. */
const bagnoL = (elementi: Riga[], extra: Riga = {}): Riga => ({
  sistema: "metri", leggibile: true, altezza_m: 2.7,
  locali: [{ nome: "Bagno", destinazione: "bagno", contorno: [[0, 0], [1.6, 0], [1.6, 2.6], [1, 2.6], [1, 3.6], [0, 3.6]], misure_lette: true }],
  aperture: [{ tipo: "porta", da: [0.15, 3.6], a: [0.9, 3.6] }, { tipo: "finestra", da: [0.9, 0], a: [1.5, 0], davanzale_m: 1 }],
  quote: [], elementi, avvisi: [], ...extra,
});
const schizzo = (grezzo: Riga) => {
  const r = docciaDaConfermare(leggiRispostaAI(grezzo, "metri"));
  return collegaControlliDocumento(costruisciPiani(r, { ingresso: "schizzo" }), r);
};
const pianta = (grezzo: Riga) => schizzo(grezzo).planimetria;
const tipi = (d: Planimetria) => d.livelli.flatMap((l) => l.fatto.elementi.map((e) => e.tipo));
const domande = (d: Planimetria) => verificheDelDocumento(d).filter((v) => v.sigla);
const domanda = (d: Planimetria) => domande(d)[0];
const aperta = (d: Planimetria) => !verificaConfermata(d, domanda(d));
const pngDi = (larghezza: number, altezza: number) => {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]).copy(b);
  b.writeUInt32BE(larghezza, 16);
  b.writeUInt32BE(altezza, 20);
  return `data:image/png;base64,${b.toString("base64")}`;
};
const finto = (grezzo: unknown) => async (_m: unknown, tentativo: number) => ({
  modello: "finto",
  testo: JSON.stringify(tentativo === 3
    ? { verifiche: [{ id: "a1", esito: "visibile", evidenza: "simbolo_porta" }, { id: "a2", esito: "visibile", evidenza: "simbolo_finestra" }] }
    : grezzo),
});

describe("le lettere del foglio", () => {
  it.each([
    ["D.", "D.", ["doccia"]], ["«D.»", "D.", ["doccia"]], ["d", "D", ["doccia"]], ["D. 54×33", "D.", ["doccia"]],
    ["D.54x33", "D.", ["doccia"]], ["D. gradino H 17", "D.", ["doccia"]], ["D?", "D", ["doccia"]], ["D. (doccia)", "D.", ["doccia"]], ["doccia (D.)", "D.", ["doccia"]], ["doccia «D.»", "D.", ["doccia"]],
    ["D. = doccia", "D.", ["doccia"]], ["D → doccia", "D", ["doccia"]],
    ["V.", "V.", ["vasca", "wc"]], ["B", "B", ["bidet"]], ["L.", "L.", ["lavabo", "lavatrice"]], ["W", "W", ["wc"]],
    ["K", "K", []], ["LVC", "LVC", ["wc", "lavatrice"]],
  ])("«%s» è una sigla: si propone, non si sceglie", (testo, scritta, possibili) => {
    expect(siglaSanitario(testo)).toEqual({ scritta, possibili });
  });
  it.each(["Doccia", "doccia 80×80", "D. doccia", "doccia (80×80)", "piatto (nuovo)", "a muro", "box", "Vasca 70x160", "Lav.", "WC", "W.C.", "Bidet", "L 120", "H 17", "H17", "F", "F1", "P", "X", "", null, undefined, 12])(
    "%s non è una sigla", (testo) => expect(siglaSanitario(testo)).toBeNull());
});

describe("lettura dello schizzo", () => {
  it("«D.» accanto alla vasca: nessuna doccia in pianta, una domanda col posto giusto", async () => {
    const e = await generaPlanimetria({ ingresso: "schizzo", file: { dataUrl: pngDi(1200, 1600), mime: "image/png" } }, finto(bagnoL([VASCA, RIQUADRO_D])));
    expect(e.ok).toBe(true);
    if (!e.ok) return;
    const d = e.pianta.planimetria;
    expect(tipi(d)).toEqual(["vasca"]);
    expect(domande(d)).toHaveLength(1);
    const v = domanda(d);
    expect(v.sigla).toMatchObject({ scritta: "D.", possibili: ["doccia"], livelloId: d.livelli[0].id, larghezza: 80, profondita: 95 });
    expect(v.descrizione).toBe("Sul foglio c'è scritto solo «D.» in un riquadro di 80 × 95 cm (Bagno): cosa c'è qui?");
    const locale = d.livelli[0].fatto.locali[0], x = locale.contorno.map((p) => p.x), y = locale.contorno.map((p) => p.y);
    // in alto a sinistra, come sul foglio (nel modello la y cresce verso l'alto)
    expect(v.sigla!.posizione.x - Math.min(...x)).toBeCloseTo(40, 0);
    expect(Math.max(...y) - v.sigla!.posizione.y).toBeCloseTo(47.5, 0);
    expect(v.riferimento).toMatchObject({ tipo: "locale", oggettoId: locale.id });
    // la risposta che arriva all'app non porta appunti interni
    expect(JSON.stringify(e.pianta.generazione)).not.toContain("sigle_da_chiarire");
    expect(validaPlanimetria(JSON.parse(JSON.stringify(d))).ok).toBe(true);
  });

  it("la domanda viene prima delle altre e senza risposta ferma 3D, render, computo e PDF definitivo", () => {
    const d = pianta(bagnoL([VASCA, RIQUADRO_D], { verifiche_documento: [{ descrizione: "Profondità 360 oppure 362", locale_nome: "Bagno", ambito_misura: "totale_locale", campo: "profondita", valori_cm: [360, 362] }] }));
    d.letturaDocumento!.protocolloVerifica = 1;
    expect(verificheDelDocumento(d).filter((v) => /^(sigla|lettura)-/.test(v.id)).map((v) => v.id)).toEqual(["sigla-1", "lettura-1"]);
    for (const uso of ["render", "computo"] as const) expect(controlloPrimaDellUso(d, uso).ok).toBe(false);
    expect(controlloPrimaDellUso(d, "render").daVerificare.map((v) => v.id)).toContain("sigla-1");
  });

  it.each([
    ["da sola, senza vasca", [RIQUADRO_D]],
    ["come tipo, senza la scritta", [VASCA, { ...RIQUADRO_D, tipo: "D.", scritta: undefined }]],
    ["anche se il modello ha scelto un altro oggetto", [VASCA, { ...RIQUADRO_D, tipo: "lavabo" }]],
  ])("la lettera sola resta una domanda: %s", (_nome, elementi) => {
    const d = pianta(bagnoL(elementi));
    expect(tipi(d)).not.toContain("doccia");
    expect(tipi(d)).not.toContain("lavabo");
    expect(domanda(d).sigla).toMatchObject({ scritta: "D." });
    expect(domanda(d).sigla!.possibili[0]).toBe("doccia");
  });

  it("scritta per esteso resta quello che dice il foglio", () => {
    for (const scritta of ["doccia", "Doccia 80×95", "piatto doccia"]) {
      const d = pianta(bagnoL([VASCA, { ...RIQUADRO_D, scritta }]));
      expect(tipi(d)).toEqual(["vasca", "doccia"]);
      expect(domande(d)).toEqual([]);
    }
  });

  it("una doccia che il foglio non nomina si conferma solo nella stanza della vasca", () => {
    const muta = { ...RIQUADRO_D, scritta: null as string | null };
    const conVasca = pianta(bagnoL([VASCA, muta]));
    expect(tipi(conVasca)).toEqual(["vasca"]);
    expect(domanda(conVasca).sigla).toMatchObject({ scritta: "", possibili: ["doccia"] });
    expect(domanda(conVasca).descrizione).toContain("ma sul foglio non c'è scritto");
    expect(tipi(pianta(bagnoL([muta])))).toEqual(["doccia"]);
    // una misura o un gradino vicino al riquadro non sono il nome della doccia
    for (const scritta of ["80×95", "gradino H 17", "D. gradino H 17"]) expect(tipi(pianta(bagnoL([VASCA, { ...RIQUADRO_D, scritta }])))).toEqual(["vasca"]);
    // vasca in un bagno, doccia nell'altro: nessuna domanda
    const due = pianta(bagnoL([VASCA, { ...muta, riquadro: [2, 0, 2.8, 0.9] }], { locali: [
      { nome: "Bagno", destinazione: "bagno", contorno: [[0, 0], [1.6, 0], [1.6, 3.6], [0, 3.6]], misure_lette: true },
      { nome: "Bagno 2", destinazione: "bagno", contorno: [[2, 0], [3.6, 0], [3.6, 2], [2, 2]], misure_lette: true }] }));
    expect(tipi(due).sort()).toEqual(["doccia", "vasca"]);
    expect(domande(due)).toEqual([]);
  });

  it("senza un riquadro leggibile resta il dubbio scritto, mai un oggetto", () => {
    for (const riquadro of [undefined, [0, 0, 0.02, 0.9], [0, 0, 80, 95]]) {
      const d = pianta(bagnoL([VASCA, { ...RIQUADRO_D, riquadro }]));
      expect(tipi(d)).toEqual(["vasca"]);
      expect(domande(d)).toEqual([]);
      expect(verificheDelDocumento(d).map((v) => v.descrizione).join()).toContain("Sul foglio c'è scritto «D.», ma non si capisce dove va");
    }
  });

  it("due piani: ogni domanda resta sul suo", () => {
    const locale = (nome: string, piano: string) => ({ nome, piano, destinazione: "bagno", contorno: [[0, 0], [1.6, 0], [1.6, 2.6], [0, 2.6]], misure_lette: true });
    const d = pianta({ sistema: "metri", leggibile: true, altezza_m: 2.7, locali: [locale("Bagno", "Piano terra"), locale("Bagno su", "Primo piano")],
      aperture: [{ tipo: "porta", da: [0.3, 2.6], a: [1.1, 2.6], piano: "Piano terra" }, { tipo: "porta", da: [0.3, 2.6], a: [1.1, 2.6], piano: "Primo piano" }], quote: [], avvisi: [],
      elementi: [{ ...RIQUADRO_D, piano: "Piano terra" }, { ...RIQUADRO_D, scritta: "V.", tipo: "vasca", piano: "Primo piano" }] });
    expect(d.livelli).toHaveLength(2);
    expect(tipi(d)).toEqual([]);
    expect(domande(d)).toHaveLength(2);
    for (const v of domande(d)) {
      const piano = d.livelli.find((l) => l.id === v.sigla!.livelloId)!;
      const locale = piano.fatto.locali.find((l) => l.id === v.riferimento!.oggettoId)!;
      expect(puntoNelPoligono(v.sigla!.posizione, locale.contorno)).toBe(true);
      expect(locale.nome).toBe(v.sigla!.scritta === "D." ? "Bagno" : "Bagno su");
      const risposto = chiarisciSigla(d, v.id, v.sigla!.possibili[0]);
      expect(risposto.livelli.find((l) => l.id === piano.id)!.fatto.elementi).toHaveLength(1);
      expect(risposto.livelli.find((l) => l.id !== piano.id)!.fatto.elementi).toEqual([]);
    }
  });

  it("negli altri ingressi la lettera resta fuori dal disegno e lo si dice; le parole valgono come prima", () => {
    const r = leggiRispostaAI(bagnoL([VASCA, RIQUADRO_D]), "metri");
    const g = sigleComeAvvisi(costruisciPiani(r, { ingresso: "rilievo" }));
    expect(tipi(g.planimetria)).toEqual(["vasca"]);
    expect(g.generazione.avvisi.join()).toContain("Sul foglio c'è scritto solo «D.»");
    expect(JSON.stringify(g)).not.toContain("sigle_da_chiarire");
    const aParole = leggiRispostaAI(bagnoL([{ ...VASCA, scritta: undefined }, { ...RIQUADRO_D, scritta: undefined }]), "metri");
    expect(tipi(sigleComeAvvisi(costruisciPiani(aParole, { ingresso: "descrizione" })).planimetria)).toEqual(["vasca", "doccia"]);
  });

  it("una tavola di progetto non cambia: lì il simbolo disegnato si legge", () => {
    const r = leggiRispostaAI({ sistema: "immagine", leggibile: true, locali: [], aperture: [], quote: [], avvisi: [],
      elementi: [{ tipo: "doccia", riquadro: [100, 100, 200, 200], scritta: "D." }] }, "immagine");
    expect(r.elementi?.map((e) => [e.tipo, e.sigla])).toEqual([["doccia", undefined]]);
  });

  it("il prompt dice di riportare la lettera e di non scegliere", () => {
    for (const s of ["UNA LETTERA SOLA", "non scegliere tu", "scritta"]) expect(PROMPT_SCHIZZO).toContain(s);
    expect(PROMPT_SCHIZZO).not.toMatch(/"D\.?"\s*(=|è|→|:)\s*"?doccia/i);
  });
});

describe("la risposta di chi ha misurato", () => {
  const conD = () => pianta(bagnoL([VASCA, RIQUADRO_D]));

  it("«Doccia» la mette al posto del riquadro e chiude la domanda", () => {
    const d = conD(), v = domanda(d), dopo = chiarisciSigla(d, v.id, "doccia");
    expect(tipi(dopo)).toEqual(["vasca", "doccia"]);
    expect(oggettoDellaSigla(dopo, v)).toMatchObject({ tipo: "doccia", posizione: v.sigla!.posizione, rotazione: v.sigla!.rotazione, larghezza: 80, profondita: 95 });
    expect(aperta(dopo)).toBe(false);
    expect(domanda(dopo).conferma?.nota).toBe("Doccia");
    expect(validaPlanimetria(JSON.parse(JSON.stringify(dopo))).ok).toBe(true);
    // il documento di prima non è stato toccato: «Annulla» lo riporta com'era
    expect(tipi(d)).toEqual(["vasca"]);
    expect(aperta(d)).toBe(true);
  });

  it("resta valida se poi si sposta un muro, e si riapre solo se cambia la scritta", () => {
    const dopo = chiarisciSigla(conD(), "sigla-1", "doccia");
    const spostata = structuredClone(dopo);
    for (const p of spostata.livelli[0].fatto.locali[0].contorno) p.x += 12;
    for (const m of spostata.livelli[0].fatto.muri) { m.p1.x += 12; m.p2.x += 12; }
    expect(aperta(spostata)).toBe(false);
    domanda(spostata).sigla!.scritta = "V.";
    expect(aperta(spostata)).toBe(true);
  });

  it("un oggetto con altre proporzioni prende le misure di catalogo e resta appoggiato alla stessa parete", () => {
    const d = conD(), v = domanda(d), s = v.sigla!;
    const retro = (e: { posizione: { x: number; y: number }; rotazione: number; profondita: number }) => {
      const giro = (e.rotazione * Math.PI) / 180;
      return { x: e.posizione.x - Math.sin(giro) * e.profondita / 2, y: e.posizione.y + Math.cos(giro) * e.profondita / 2 };
    };
    const lavabo = oggettoDellaSigla(chiarisciSigla(d, v.id, "lavabo"), v)!;
    expect(lavabo).toMatchObject({ tipo: "lavabo", larghezza: 60, profondita: 45, fonteIngombro: "catalogo" });
    expect(retro(lavabo).x).toBeCloseTo(retro(s).x, 1);
    expect(retro(lavabo).y).toBeCloseTo(retro(s).y, 1);
    // e resta dentro la stanza
    expect(puntoNelPoligono(lavabo.posizione, d.livelli[0].fatto.locali[0].contorno)).toBe(true);
  });

  it("«Nessuno di questi» non disegna niente e non lascia un passo di annulla vuoto", () => {
    const d = conD(), dopo = chiarisciSigla(d, "sigla-1", null);
    expect(dopo.livelli).toBe(d.livelli);
    expect(aperta(dopo)).toBe(false);
    expect(domanda(dopo).conferma?.nota).toBe("Nessun sanitario: non disegnato");
  });

  it("si cambia idea: doccia, poi lavabo, poi niente, poi di nuovo doccia", () => {
    let d = chiarisciSigla(conD(), "sigla-1", "doccia");
    d = chiarisciSigla(revocaVerifica(d, "sigla-1"), "sigla-1", "lavabo");
    expect(tipi(d)).toEqual(["vasca", "lavabo"]);
    d = chiarisciSigla(revocaVerifica(d, "sigla-1"), "sigla-1", null);
    expect(tipi(d)).toEqual(["vasca"]);
    d = chiarisciSigla(revocaVerifica(d, "sigla-1"), "sigla-1", "doccia");
    expect(tipi(d)).toEqual(["vasca", "doccia"]);
    expect(aperta(d)).toBe(false);
  });

  it("se nel frattempo l'oggetto è stato spostato a mano, cambia nome e resta dov'è", () => {
    const d = chiarisciSigla(conD(), "sigla-1", "doccia");
    const e = d.livelli[0].fatto.elementi.find((x) => x.tipo === "doccia")!;
    e.posizione = { x: e.posizione.x + 20, y: e.posizione.y - 10 };
    e.larghezza = 90;
    const dopo = chiarisciSigla(d, "sigla-1", "lavatrice");
    expect(oggettoDellaSigla(dopo, domanda(dopo))).toMatchObject({ tipo: "lavatrice", posizione: e.posizione, larghezza: 90 });
  });

  it("la risposta arriva anche nelle proposte già aperte, e chi lì l'ha tolto non se lo ritrova", () => {
    const d = conD(), livello = d.livelli[0];
    livello.proposte = [{ ...structuredClone(livello.fatto), id: "prop1", nome: "Soluzione A" }] as never;
    const conDoccia = chiarisciSigla(d, "sigla-1", "doccia");
    expect(conDoccia.livelli[0].proposte[0].elementi.map((e) => e.tipo)).toEqual(["vasca", "doccia"]);
    conDoccia.livelli[0].proposte[0].elementi = conDoccia.livelli[0].proposte[0].elementi.filter((e) => e.tipo !== "doccia");
    const cambiata = chiarisciSigla(conDoccia, "sigla-1", "lavabo");
    expect(cambiata.livelli[0].fatto.elementi.map((e) => e.tipo)).toEqual(["vasca", "lavabo"]);
    expect(cambiata.livelli[0].proposte[0].elementi.map((e) => e.tipo)).toEqual(["vasca"]);
  });

  it("correggere la scala porta con sé il riquadro in attesa", () => {
    const d = conD(), locale = d.livelli[0].fatto.locali[0], prima = domanda(d).sigla!;
    const x = (doc: Planimetria) => doc.livelli[0].fatto.locali[0].contorno.map((p) => p.x);
    const { documento } = calibraDaMisuraLocale(d, d.livelli[0].id, locale.id, "x", 200);
    const k = (Math.max(...x(documento)) - Math.min(...x(documento))) / (Math.max(...x(d)) - Math.min(...x(d)));
    const dopo = domanda(documento).sigla!;
    expect(k).toBeGreaterThan(1.1);
    expect(dopo.larghezza / prima.larghezza).toBeCloseTo(k, 2);
    expect(dopo.profondita / prima.profondita).toBeCloseTo(k, 2);
    expect((dopo.posizione.x - Math.min(...x(documento))) / (prima.posizione.x - Math.min(...x(d)))).toBeCloseTo(k, 1);
    expect(tipi(chiarisciSigla(documento, "sigla-1", "doccia"))).toEqual(["vasca", "doccia"]);
  });

  it("un «Conferma» generico non chiude la domanda", () => {
    expect(() => confermaVerifica(conD(), "sigla-1", {})).toThrow("Scegli cosa c'è in quel riquadro.");
    expect(() => chiarisciSigla(conD(), "non-esiste", "doccia")).toThrow("Controllo non trovato.");
  });

  it("piante salvate prima: senza riquadri in attesa non cambia niente", () => {
    const d = pianta(bagnoL([VASCA, { ...RIQUADRO_D, scritta: "doccia" }]));
    expect(d.letturaDocumento!.verifiche!.some((v) => "sigla" in v)).toBe(false);
    expect(validaPlanimetria({ ...d, letturaDocumento: { ...d.letturaDocumento!, verifiche: [{ id: "x", tipo: "elementi", descrizione: "x", sigla: { scritta: "D." } }] } }).ok).toBe(false);
  });
});

describe("cosa si vede", () => {
  it("il riquadro tratteggiato sta dove l'editor disegnerà l'oggetto", () => {
    for (const lato_muro of ["alto", "destra", "basso", "sinistra"]) {
      const d = pianta(bagnoL([VASCA, { ...RIQUADRO_D, lato_muro }])), v = domanda(d);
      const { centro, angoli } = riquadroSigla(v.sigla!);
      const doccia = daPlanimetria(chiarisciSigla(d, v.id, "doccia"), d.livelli[0].id).elementi!.find((e) => e.tipo === "doccia")!;
      expect(centro.x).toBeCloseTo(doccia.centro.x, 1);
      expect(centro.y).toBeCloseTo(doccia.centro.y, 1);
      expect(Math.max(...angoli.map((p) => p.x)) - Math.min(...angoli.map((p) => p.x))).toBeCloseTo(80, 0);
      expect(Math.max(...angoli.map((p) => p.y)) - Math.min(...angoli.map((p) => p.y))).toBeCloseTo(95, 0);
    }
  });

  it("domanda e risposte sono in parole semplici e tradotte ovunque", () => {
    const frasi: string[] = [];
    const t = (testo: string, valori?: Record<string, string | number>) => { frasi.push(testo); return testo.replace(/\{(\w+)\}/g, (_, k) => String(valori?.[k] ?? "")); };
    const d = pianta(bagnoL([VASCA, RIQUADRO_D]));
    expect(domandaVerifica(d, domanda(d), t)).toEqual({
      titolo: "Sul foglio c’è scritto solo «D.»: cosa c’è qui?",
      dettaglio: "Riquadro di 80 × 95 cm, tratteggiato sulla pianta. Si disegna solo quando scegli.",
    });
    // dopo la risposta il tratteggio non c'è più: il testo non lo promette
    for (const tipo of ["doccia", null]) {
      const risposta = chiarisciSigla(d, domanda(d).id, tipo);
      expect(domandaVerifica(risposta, domanda(risposta), t).dettaglio).toBeUndefined();
    }
    const muta = pianta(bagnoL([VASCA, { ...RIQUADRO_D, scritta: null }]));
    expect(domandaVerifica(muta, domanda(muta), t).titolo).toBe("La lettura vede una doccia accanto alla vasca: cosa c’è davvero?");
    expect(risposteSigla({ possibili: ["wc", "lavatrice"] })).toEqual(["wc", "lavatrice", "doccia", "lavabo", "bidet", "vasca"]);
    const nomi = risposteSigla({ possibili: [] }).map(nomeSanitario);
    expect(nomi).toEqual(["Doccia", "Lavabo", "WC", "Bidet", "Vasca", "Lavatrice"]);
    for (const [lingua, dizionario] of Object.entries({ ro, sq, arMA, arEG, de, fr, en, es }))
      for (const frase of [...frasi, ...nomi, "Nessuno di questi"]) expect((dizionario as Record<string, string>)[frase], `${lingua}: ${frase}`).toBeTruthy();
  });
});
