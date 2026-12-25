// I difetti 4-12 trovati il 20/12/2026 sul bagno: ogni prova rifà il caso che dava il numero sbagliato.
import { describe, expect, it } from "vitest";
import { bagnoAElle, bagnoRettangolare } from "@/lib/planimetrie/esempiBagno";
import { paretiDelLocale, prospettiDelLocale, puntoSullaParete } from "@/lib/planimetrie/prospettoInterno";
import { proposteDaProspetto } from "@/lib/planimetrie/prospettoDaLettura";
import { disegnoProspetto } from "@/lib/planimetrie/disegnoProspettoInterno";
import { schedeMestiere } from "@/lib/planimetrie/schedeMestiere";
import { buildSeedRows } from "@/lib/bagni/seedListino";
import {
  campiElementiDallaPianta, chiaveElemento, collegamentoArea, datiBagnoDalRilievo, differenzeLocale, misureDelLocale, mqRivestimento,
  riempiBagnoVuoto, CHIAVE_PIANTA_AREA, type MisureBagno,
} from "@/lib/bagni/catenaSopralluogo";
import { misuraDellaVoce, misurePasso2 } from "@/lib/preventivatore/misurePasso2";
import modelloBagno from "@/test/fixtures/modelloSopralluogoBagno.json";
import type { TemplateSchema } from "@/types/surveys";
import type { Muro, Planimetria, Punto } from "../../../shared/planimetrie/modello.ts";
import { leggiLetturaProspetto } from "../../../shared/planimetrie/letturaProspetto.ts";
import { applicaQuotaDocumento } from "@/lib/planimetrie/confermaQuoteDocumento";
import { leggiRispostaAI } from "../../../supabase/functions/planimetria-genera/rispostaAI";
import { costruisciPiani } from "../../../supabase/functions/planimetria-genera/costruisci";
import { generaPlanimetria } from "../../../supabase/functions/planimetria-genera/genera";
import { leggiProspetto } from "../../../supabase/functions/planimetria-genera/prospetto";
import { planimetriaDaSopralluogo, stanzeDaAreeSopralluogo } from "../../../supabase/functions/planimetria-genera/daSopralluogo.ts";
import { bagnoDaVerificare } from "../fixtures/bagnoDaVerificare";

const TIPI = (modelloBagno as unknown as TemplateSchema).element_types;
/** Un muretto alto 120 addossato alla parete ovest, dentro la stanza. */
const addossato = (campi: Partial<Muro> = {}): Muro =>
  ({ id: "addossato", p1: { x: 5, y: 10 }, p2: { x: 5, y: 120 }, spessore: 10, altezza: 120, tipo: "tramezzo", stato: "esistente", origine: "rilevata", ...campi });
const documento = (e: ReturnType<typeof bagnoRettangolare>) =>
  ({ schema: 1, unita: "cm", scala: 100, livelli: [{ id: "pt", nome: "Piano", quota: 0, fatto: { ...e.stato, locali: [e.locale] }, proposte: [] }] } as unknown as Planimetria);

describe("nomi nel disegno della parete", () => {
  it("la vasca accanto alla doccia ha il suo nome, scritto dentro la sagoma", () => {
    const { locale, stato } = bagnoRettangolare();
    const c = paretiDelLocale(locale, stato)[2];
    const pezzo = (id: string, tipo: string, u: number, larghezza: number) => {
      const q = puntoSullaParete(c, u, 35);
      return { id, tipo, posizione: q, rotazione: 0, larghezza, profondita: 70, stato: "esistente" as const, origine: "rilevata" as const };
    };
    const s = { ...stato, elementi: [pezzo("d", "doccia", 45, 90), pezzo("v", "vasca", 128, 76.5)] };
    const p = prospettiDelLocale(locale, s)[2], v = p.elementi.find(e => e.id === "v")!;
    const testo = disegnoProspetto(p).segni.find(x => x.t === "testo" && x.testo === "Vasca");
    expect(testo).toBeDefined();
    expect((testo as { z: number }).z).toBeLessThan(v.z2);
  });
});

describe("muretto basso contro una parete", () => {
  it("non abbassa la parete e non le toglie piastrelle", () => {
    const { locale, stato } = bagnoRettangolare();
    const prima = schedeMestiere(locale, stato);
    const dopo = schedeMestiere(locale, { ...stato, muri: [...stato.muri, addossato()] });
    expect(dopo.pareti.map(p => p.parete.altezza)).toEqual([281, 281, 281, 281]);
    expect(dopo.rivestimentoNettoMq).toBe(prima.rivestimentoNettoMq);
    expect(dopo.pareti.find(p => p.parete.lettera === "B")!.muretti.find(m => m.id === "addossato")).toMatchObject({ altezza: 120, u1: 10, u2: 120 });
  });
  it("una controparete nuova a tutta altezza si chiama parete, non muretto", () => {
    const { locale, stato } = bagnoRettangolare();
    const s = { ...stato, muri: [...stato.muri, addossato({ stato: "nuovo", altezza: 281 })] };
    const schede = schedeMestiere(locale, s), b = schede.pareti.find(p => p.parete.lettera === "B")!;
    expect(schede.voci.find(v => v.rif.id === "addossato" && v.parete === "B")!.testo).toMatch(/^Parete da costruire/);
    const testi = JSON.stringify(disegnoProspetto(b, { mestieri: ["muratore"], voci: schede.voci.filter(v => v.parete === "B") }).segni);
    expect(testi).toContain("PARETE DA COSTRUIRE H 281");
    expect(testi).toContain("MURETTO DA COSTRUIRE H 120");
  });
  it("il gradino della doccia che continua un risvolto non ne fa una parete alta 17", () => {
    const { locale, stato } = bagnoRettangolare();
    const ovest = stato.muri.find(m => m.id === "ovest")!, x = ovest.p1.x, ys = [ovest.p1.y, ovest.p2.y].sort((a, b) => a - b);
    const muri = [...stato.muri.filter(m => m !== ovest), { ...ovest, p1: { x, y: ys[0] }, p2: { x, y: 80 } }, { ...ovest, id: "gradino", altezza: 17, p1: { x, y: 80 }, p2: { x, y: ys[1] } }];
    expect(paretiDelLocale(locale, { ...stato, muri }).map(p => p.altezza)).toEqual([281, 281, 281, 281]);
  });
  it("se la parete vera è bassa, resta bassa", () => {
    const { locale, stato } = bagnoRettangolare();
    const muri = stato.muri.map(m => m.id === "ovest" ? { ...m, altezza: 150 } : m);
    expect(paretiDelLocale(locale, { ...stato, muri }).map(p => p.altezza)).toEqual([281, 150, 281, 281]);
  });
});

describe("un bagno disegnato girato di 10°", () => {
  it("resta squadrato: nessuna parete obliqua", () => {
    const { locale, stato } = bagnoRettangolare(), a = 10 * Math.PI / 180;
    const gira = (p: Punto): Punto => ({ x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) });
    const pareti = paretiDelLocale({ ...locale, contorno: locale.contorno.map(gira) }, { ...stato, muri: stato.muri.map(m => ({ ...m, p1: gira(m.p1), p2: gira(m.p2) })) });
    expect(pareti.map(p => p.obliqua)).toEqual([false, false, false, false]);
    expect(pareti.map(p => p.lunghezza)).toEqual([167, 232, 167, 232]);
  });
});

describe("schede: cosa c'è, cosa è nuovo, cosa si toglie", () => {
  const { locale, stato } = bagnoRettangolare();
  it("un pezzo già presente resta in elenco ma non si conta da montare", () => {
    const tutti = schedeMestiere(locale, { ...stato, elementi: stato.elementi.map(e => ({ ...e, stato: "esistente" as const })) });
    const voci = tutti.voci.filter(v => v.mestiere === "montatori");
    expect(voci.length).toBeGreaterThan(0);
    expect(voci.every(v => /\(già presente\)$/.test(v.testo))).toBe(true);
    expect(tutti.riepiloghi.montatori.join()).not.toMatch(/da montare/);
    expect(schedeMestiere(locale, stato).riepiloghi.montatori[0]).toMatch(/da montare/);
  });
  it("il bidet da togliere e la finestra da chiudere compaiono, con la loro posizione, e si vedono sul disegno", () => {
    const s = { ...stato,
      elementi: stato.elementi.map(e => e.tipo === "bidet" ? { ...e, stato: "da_demolire" as const } : e),
      aperture: stato.aperture.map(a => a.id === "finestra" ? { ...a, stato: "da_demolire" as const } : a) };
    const schede = schedeMestiere(locale, s);
    const bidet = schede.voci.filter(v => /bidet/i.test(v.testo) && v.mestiere === "montatori");
    expect(bidet).toHaveLength(1);
    expect(bidet[0]).toMatchObject({ stato: "da_demolire", parete: "B" });
    expect(bidet[0].testo).toMatch(/^Da smontare: .*asse a .* da spigolo/);
    const vano = schede.voci.find(v => v.rif.id === "finestra")!;
    expect(vano.testo).toBe("Vano finestra da chiudere: 72,5x105, a 47 da spigolo sx, davanzale H 147");
    expect(schede.riepiloghi.muratore.join()).toMatch(/1 vano da chiudere/);
    const c = schede.pareti.find(p => p.parete.lettera === "C")!;
    expect(c.aperture).toEqual([]);
    expect(JSON.stringify(disegnoProspetto(c, { mestieri: ["muratore"], voci: schede.voci.filter(v => v.parete === "C") }).segni)).toContain("VANO DA CHIUDERE 72,5x105");
  });
  it("una finestra cambiata al suo posto è una sostituzione, non un vano da chiudere", () => {
    const vecchia = stato.aperture.find(a => a.id === "finestra")!;
    const s = { ...stato, aperture: [...stato.aperture.filter(a => a !== vecchia), { ...vecchia, stato: "da_demolire" as const }, { ...vecchia, id: "nuova", stato: "nuovo" as const }] };
    const testi = schedeMestiere(locale, s).voci.map(v => v.testo).join("\n");
    expect(testi).toMatch(/Vecchio vano finestra da togliere, sostituito/);
    expect(testi).not.toMatch(/da chiudere/);
  });
});

describe("m² di rivestimento uguali fra preventivo e schede", () => {
  it("fascia bassa e zona doccia più alta: stesso totale", () => {
    const e = bagnoRettangolare();
    const locale = { ...e.locale, finiture: { ...e.locale.finiture, rivestimento: { altezza: 120 } } };
    const stato = { ...e.stato, superficiFiniture: (e.stato.superficiFiniture ?? []).map(s => s.tipo === "parete" ? { ...s, quotaInferioreCm: 0, quotaSuperioreCm: 240 } : s) };
    const m = misureDelLocale(documento({ locale, stato }), { localeId: locale.id })!;
    expect(m.zoneRivestimento?.length).toBeGreaterThan(0);
    const schede = schedeMestiere(locale, stato).rivestimentoNettoMq;
    expect(Math.abs(mqRivestimento(m.perimetroMl, 1.2, m.aperture, m.zoneRivestimento).nettoMq - schede)).toBeLessThanOrEqual(0.02);
    expect(mqRivestimento(m.perimetroMl, 1.2, m.aperture).nettoMq).toBeLessThan(schede - 0.5);
    // La misura che arriva nel computo è la stessa: comprende la doccia più alta.
    const nelComputo = misurePasso2("bagni", { immobile_superficie_mq: 4, perimetro_ml: m.perimetroMl, altezza_rivestimento_m: 1.2 }, { aperture: m.aperture, zone: m.zoneRivestimento }).valori.rivestimento!.valore;
    expect(Math.abs(nelComputo - schede)).toBeLessThanOrEqual(0.02);
  });
});

describe("le quantità del computo", () => {
  it("dal listino di serie prende solo pavimento e rivestimento: non la pittura, le guaine o le demolizioni", () => {
    const righe = buildSeedRows("azienda");
    const voci = righe.voci.map((v, i) => ({ id: `${i}`, descrizione: v.descrizione, unita_misura: v.unita_misura, quantita: 0, capitolo_nome: righe.capitoli.find(c => c.id === v.capitolo_id)?.nome }));
    const misure = misurePasso2("bagni", { immobile_superficie_mq: 5, perimetro_ml: 8, altezza_rivestimento_m: 2 });
    const scelte = voci.flatMap(v => { const m = misuraDellaVoce(v, misure); return m ? [[v.descrizione, m.valore]] : []; });
    expect(scelte).toEqual([
      ["Fornitura e posa pavimento in gres porcellanato 60x60", 5],
      ["Fornitura e posa rivestimento a parete fino a h 2,20 m", 16],
    ]);
  });
});

describe("scelte a mano e dati vecchi", () => {
  const e = bagnoRettangolare();
  const misure = misureDelLocale(documento(e), { localeId: "bagno" })!;
  const area = (elementi: { compilati?: Record<string, unknown>; tenuti?: Record<string, unknown> }) =>
    ({ name: "Bagno", area_data: { [CHIAVE_PIANTA_AREA]: collegamentoArea("p1", misure, {}, {}, elementi) } });
  const rilievo = (values: Record<string, unknown>) => [{ id: "e1", element_type: "rilievo_locale", values: { forma_locale: "rettangolare", ...values } }];

  it("«Tieni il mio» su una parete arriva al preventivo", () => {
    const dati = datiBagnoDalRilievo({ survey: {}, tipi: TIPI, area: area({ tenuti: { "rilievo_locale.parete_a_lunghezza": 167 } }),
      elementi: rilievo({ parete_a_lunghezza: 200, parete_b_lunghezza: 232, parete_c_lunghezza: 167, parete_d_lunghezza: 232 }) }, misure);
    expect(dati).toMatchObject({ immobile_superficie_mq: 4.64, perimetro_ml: 8.64 });
  });
  it("senza una scelta vale la pianta", () => {
    expect(datiBagnoDalRilievo({ survey: {}, tipi: TIPI, area: area({}), elementi: rilievo({ parete_a_lunghezza: 200, parete_b_lunghezza: 232 }) }, misure))
      .toMatchObject({ immobile_superficie_mq: 3.87, perimetro_ml: 7.98 });
  });
  it("piastrelle: il 220 messo dalla pianta segue la pianta a 240, il 200 scritto a mano resta", () => {
    const oggi: MisureBagno = { ...misure, rivestimentoAltezzaCm: 240 };
    const con = (valore: number) => datiBagnoDalRilievo({ survey: {}, tipi: TIPI,
      area: area({ compilati: { [chiaveElemento("opere_murarie", "rivestimento_altezza_attuale")]: 220 } }),
      elementi: [{ id: "e2", element_type: "opere_murarie", values: { rivestimento_altezza_attuale: valore } }] }, oggi).altezza_rivestimento_m;
    expect(con(220)).toBe(2.4);
    expect(con(200)).toBe(2);
  });
  it("«Riallinea» non propone il 2,10 di serie al posto del 2,40 scritto a mano, ma riempie il campo vuoto", () => {
    const dati = datiBagnoDalRilievo({ survey: {} }, { ...misure, rivestimentoAltezzaCm: null });
    const form = { immobile_superficie_mq: 3.87, perimetro_ml: 7.98, altezza_rivestimento_m: 2.4 as number | null };
    expect(differenzeLocale(form, dati)).toEqual([]);
    expect(differenzeLocale({ ...form, altezza_rivestimento_m: null }, dati)).toHaveLength(1);
    expect(riempiBagnoVuoto({ altezza_rivestimento_m: null as number | null }, dati)).toMatchObject({ altezza_rivestimento_m: 2.1 });
    expect(riempiBagnoVuoto({}, dati)).not.toHaveProperty("altezza_di_serie");
  });
  it("da L a rettangolo: le pareti E e F messe dalla pianta non restano, si chiede di toglierle", () => {
    const l = misureDelLocale(documento(bagnoAElle()), {})!;
    const prima = campiElementiDallaPianta(l, TIPI, []);
    const valori = prima.scritture.find(s => s.elemento === "rilievo_locale")!.patch;
    expect(String(valori.altre_pareti)).toMatch(/E .* F /);
    const dopo = campiElementiDallaPianta(misure, TIPI, [{ id: "e1", element_type: "rilievo_locale", values: valori }], prima.compilati);
    expect(dopo.conflitti.find(c => c.key === "altre_pareti")).toMatchObject({ proposto: null });
  });
});

describe("prospetto letto dalla foto", () => {
  const { locale, stato } = bagnoRettangolare();
  const parete = paretiDelLocale(locale, stato)[1]; // 232 cm
  it("un mobile con la distanza scritta resta a quella distanza", () => {
    const lettura = leggiLetturaProspetto({ leggibile: true, parete: { larghezza_cm: 155, misure_lette: { larghezza: false } }, punti: [],
      elementi: [{ tipo: "mobile_lavabo", da_spigolo: "sinistra", distanza_cm: 50, quota_base_cm: 30, larghezza_cm: 60, altezza_cm: 50, misure_lette: { distanza: true, quota_base: true, larghezza: true, altezza: true } }] });
    expect(proposteDaProspetto(lettura, parete, locale.id).proposte[0].u).toBe(80);
  });
  it("rileggere lo stesso foglio non ripropone gli attacchi già in pianta", () => {
    const lettura = leggiLetturaProspetto({ leggibile: true, parete: { larghezza_cm: 232, misure_lette: { larghezza: true } }, elementi: [],
      punti: [{ tipo: "scarico", serve: "lavabo", da_spigolo: "sinistra", distanza_cm: 60, quota_cm: 50, misure_lette: { distanza: true, quota: true } },
        { tipo: "presa", da_spigolo: "sinistra", distanza_cm: 150, quota_cm: 110, misure_lette: { distanza: true, quota: true } }] });
    const una = proposteDaProspetto(lettura, parete, locale.id);
    expect(una.proposte.map(p => p.giaPresente)).toEqual([false, false]);
    const due = proposteDaProspetto(lettura, parete, locale.id, [una.proposte[0].elemento]);
    expect(due.proposte.map(p => p.giaPresente)).toEqual([true, false]);
    const tolto = { ...una.proposte[0].elemento, stato: "da_demolire" as const, posizione: puntoSullaParete(parete, 60, 12) };
    expect(proposteDaProspetto(lettura, parete, locale.id, [tolto]).proposte[0].giaPresente).toBe(false);
  });
  it("una risposta valida ma vuota è «non leggibile»: il credito torna indietro", async () => {
    const file = { dataUrl: "data:image/jpeg;base64,AAAA", mime: "image/jpeg" };
    const r = await leggiProspetto({ file }, async () => ({ testo: '{"leggibile":true,"parete":{},"elementi":[],"punti":[]}', modello: "prova" }));
    expect(r).toMatchObject({ ok: false, codice: "non_leggibile" });
  });
});

describe("dallo schizzo alla pianta", () => {
  type C = [number, number];
  const bagno = (nome: string, contorno: C[], extra = {}) => ({ nome, destinazione: "bagno", contorno, misure_lette: true, ...extra });
  const grezza = (extra: Record<string, unknown>) => ({ sistema: "metri", leggibile: true, altezza_m: 2.7, locali: [bagno("Bagno", [[0, 0], [2, 0], [2, 3], [0, 3]])], aperture: [] as unknown[], ...extra });
  const pianta = (extra: Record<string, unknown>) => costruisciPiani(leggiRispostaAI(grezza(extra), "metri"), { ingresso: "schizzo" });
  const interni = (g: ReturnType<typeof pianta>, i = 0) => g.planimetria.livelli[i].fatto.muri.filter(m => m.spessore === 8 || m.spessore === 17);

  it("una linea fra doccia e vasca senza altezza non diventa una parete fino al soffitto; un muro col suo spessore sì, e lo si dice", () => {
    const linea = pianta({ muretti: [{ da: [0, 1.5], a: [0.8, 1.5], spessore_m: null, altezza_m: null }] });
    expect(interni(linea).map(m => m.altezza)).toEqual([200]);
    expect(linea.generazione.avvisi.join()).toMatch(/senza altezza scritta: l'ho messo alto 200 cm/);
    const muro = pianta({ muretti: [{ da: [0, 1.5], a: [0.8, 1.5], spessore_m: 0.17, altezza_m: null }] });
    expect(interni(muro).map(m => m.altezza)).toEqual([270]);
    expect(muro.generazione.avvisi.join()).toMatch(/alto 270 cm/);
  });
  it("il muretto segue la sua stanza quando si sposta per far posto al muro", () => {
    const g = pianta({ locali: [bagno("Uno", [[0, 0], [2, 0], [2, 3], [0, 3]]), bagno("Due", [[2, 0], [4, 0], [4, 3], [2, 3]])], muretti: [{ da: [3, 0.5], a: [3, 1.5], spessore_m: null, altezza_m: 1.2 }] });
    const fatto = g.planimetria.livelli[0].fatto, due = fatto.locali.find(l => l.nome === "Due")!;
    const sinistra = Math.min(...due.contorno.map(p => p.x));
    expect(interni(g)[0].p1.x - sinistra).toBeCloseTo(100, 0);
  });
  it("con due piani sul foglio il muretto sta solo sul suo", () => {
    const g = pianta({ locali: [bagno("Sotto", [[0, 0], [2, 0], [2, 3], [0, 3]], { piano: "Piano terra" }), bagno("Sopra", [[10, 0], [12, 0], [12, 3], [10, 3]], { piano: "Primo piano" })],
      muretti: [{ da: [10, 1.5], a: [10.8, 1.5], spessore_m: null, altezza_m: 1.2 }] });
    expect(g.planimetria.livelli.map((_, i) => interni(g, i).length)).toEqual([0, 1]);
  });
  it("un'apertura scartata non fa slittare i controlli sulle altre", () => {
    const r = leggiRispostaAI(grezza({
      aperture: [{ tipo: "porta", da: null, a: [1, 0] }, { tipo: "finestra", da: [0.5, 3], a: [1.2, 3] }],
      verifiche_documento: [{ descrizione: "Finestra 70 o 72", campo: "larghezza", ambito_misura: "vano_apertura", apertura_indice: 2, valori_cm: [70, 72] }, { descrizione: "Porta", campo: "larghezza", apertura_indice: 1, valori_cm: [80] }],
      catene_quote: [{ locale_nome: "Bagno", parete: "alto", valori_cm: [50, 70, 80], apertura_indice: 2 }],
    }), "metri");
    expect(r.aperture).toHaveLength(1);
    expect(r.verifiche_documento!.map(v => v.apertura_indice)).toEqual([1, null]);
    expect(r.catene_quote![0].apertura_indice).toBe(1);
  });
  it("davanzale zero resta zero", () => {
    const g = planimetriaDaSopralluogo(stanzeDaAreeSopralluogo([{ id: "a1", name: "Bagno", area_data: {} }], [{ area_id: "a1", element_type: "rilievo_locale",
      values: { forma_locale: "rettangolare", parete_a_lunghezza: 167, parete_b_lunghezza: 232, finestra_presente: true, fin_parete: "C", fin_larghezza: 70, fin_altezza: 210, fin_altezza_davanzale: 0, fin_distanza_spigolo: 20 } }]), null);
    expect(g.planimetria.livelli[0].fatto.aperture.find(a => a.tipo === "finestra")!.davanzale).toBe(0);
  });
  it("se la seconda lettura scade, la prima (con due stanze sovrapposte) non si butta", async () => {
    const px = (nome: string, x1: number, y1: number, x2: number, y2: number) => ({ nome, destinazione: "altro", contorno: [[x1, y1], [x2, y1], [x2, y2], [x1, y2]] });
    const risposta = { sistema: "immagine", leggibile: true, altezza_m: 2.7, scala: { metri_per_1000: 10, fonte: "scala_dichiarata", dettaglio: "" }, locali: [px("Soggiorno", 100, 100, 600, 600), px("Portico", 100, 300, 600, 700)], aperture: [] as unknown[] };
    let chiamate = 0;
    const esito = await generaPlanimetria({ ingresso: "documento", file: { dataUrl: "data:image/jpeg;base64,AAAA", mime: "image/jpeg", larghezza: 1000, altezza: 1000 } }, async () => {
      if (++chiamate > 1) throw new Error("tempo scaduto");
      return { testo: JSON.stringify(risposta), modello: "prova" };
    });
    expect(chiamate).toBe(2);
    expect(esito.ok).toBe(true);
  });
});

describe("conferma di una quota", () => {
  it("non allarga un vano sopra l'apertura accanto", () => {
    const d = bagnoDaVerificare(), v = d.letturaDocumento!.verifiche!.find(x => x.id === "lettura-2")!;
    const fatto = d.livelli[0].fatto, porta = fatto.aperture.find(a => a.id === v.riferimento!.oggettoId)!;
    const muro = fatto.muri.find(m => m.id === porta.muroId)!;
    const lunga = Math.hypot(muro.p2.x - muro.p1.x, muro.p2.y - muro.p1.y);
    // Spazio per 8 cm in più prima dell'angolo: li occupa un altro vano.
    porta.offset = 10;
    fatto.aperture.push({ ...porta, id: "accanto", offset: 10 + porta.larghezza + 1, larghezza: Math.min(40, lunga - 12 - porta.larghezza) });
    expect(() => applicaQuotaDocumento(d, "lettura-2", porta.larghezza + 5)).toThrow(/sopra un'altra apertura/);
  });
});
