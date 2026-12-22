import { describe, expect, it } from "vitest";
import {
  ALTEZZA_RIVESTIMENTO_DI_SERIE_M, campiAreaDallaPianta, campiElementiDallaPianta, valoriElementiDallaPianta, collegamentoArea, datiBagnoDalRilievo, differenzeLocale,
  indicazioniRenderDalPreventivo, leggiCollegamentoBagno, misureDelLocale, mqRivestimento, percorsoNuovoBagno,
  piantaDellArea, quantitaDalLocale, riempiBagnoVuoto, valoriAreaDallaPianta, type MisureBagno,
} from "@/lib/bagni/catenaSopralluogo";
import { ambientiDaAppunti, ambientiDaAreeSalvate, bozzaDaAmbienti, pianteLetteDelleAree } from "@/lib/planimetrie/avvioGuidato";
import { percorsoRenderDalPreventivo, preventivoDelRender, giaTraIMedia, nomeMediaCollegato } from "@/lib/bagni/collegamentoBagno";
import modelloBagno from "@/test/fixtures/modelloSopralluogoBagno.json";
import type { FieldDefinition, SurveyAreaRow, TemplateSchema } from "@/types/surveys";
import type { Apertura, Planimetria } from "../../../shared/planimetrie/modello.ts";

const misure = (over: Partial<MisureBagno> = {}): MisureBagno => ({
  livelloId: "piano", localeId: "bagno-1", nome: "Bagno", superficieMq: 5.04, perimetroMl: 9, altezzaM: 2.7,
  larghezzaM: 2.1, profonditaM: 2.4,
  aperture: [
    { tipo: "porta", larghezzaCm: 80, altezzaCm: 210, davanzaleCm: 0, stimata: false },
    { tipo: "finestra", larghezzaCm: 60, altezzaCm: 100, davanzaleCm: 120, stimata: true },
  ],
  elementi: [{ tipo: "wc", etichetta: "WC", larghezzaCm: 36, profonditaCm: 55 }],
  stimate: { contorno: false, altezza: true },
  ...over,
});

/** Le chiavi del modello bagno di oggi: mq, altezza in cm, finestra composta. */
const CAMPI: FieldDefinition[] = [
  { key: "mq", label: "Superficie", type: "number", unit: "mq" },
  { key: "altezza_soffitto", label: "Altezza soffitto", type: "dimension", unit: "cm" },
  { key: "finestra", label: "Finestra", type: "compound_boolean", nested_fields: [
    { key: "finestra_larghezza", label: "Larghezza finestra", type: "dimension", unit: "cm" },
    { key: "finestra_altezza", label: "Altezza finestra", type: "dimension", unit: "cm" },
  ] },
] as FieldDefinition[];

const UUID_A = "11111111-1111-4111-8111-111111111111";
const UUID_B = "22222222-2222-4222-8222-222222222222";

describe("Rivestimento del bagno", () => {
  it("perimetro × altezza, meno porte e finestre sotto l'altezza del rivestimento", () => {
    // 9 m × 2,10 = 18,9; porta 0,80 × 2,10 = 1,68; finestra da 1,20 a 2,20 → sotto 2,10 restano 0,90 × 0,60 = 0,54
    expect(mqRivestimento(9, 2.1, misure().aperture)).toEqual({ lordoMq: 18.9, detrazioniMq: 2.22, nettoMq: 16.68 });
  });
  it("una finestra col davanzale sopra il rivestimento non toglie niente", () => {
    expect(mqRivestimento(9, 1.2, [{ larghezzaCm: 60, altezzaCm: 100, davanzaleCm: 120 }])).toEqual({ lordoMq: 10.8, detrazioniMq: 0, nettoMq: 10.8 });
  });
  it("non va mai sotto zero e regge numeri mancanti", () => {
    expect(mqRivestimento(1, 1, [{ larghezzaCm: 900, altezzaCm: 300, davanzaleCm: 0 }]).nettoMq).toBe(0);
    expect(mqRivestimento(Number.NaN, 2)).toEqual({ lordoMq: 0, detrazioniMq: 0, nettoMq: 0 });
  });
});

describe("Pianta → campi dell'area del sopralluogo", () => {
  it("legge superficie, perimetro e altezza della stanza dalla pianta", () => {
    const doc = bozzaDaAmbienti(ambientiDaAppunti("Bagno 2,10 × 2,40 m, altezza 270 cm"), "sopralluogo", "");
    const m = misureDelLocale(doc, { nome: "Bagno" });
    expect(m).toMatchObject({ nome: "Bagno", superficieMq: 5.04, perimetroMl: 9, altezzaM: 2.7, larghezzaM: 2.1, profonditaM: 2.4 });
  });
  it("propone i valori nell'unità di ogni campo, solo per le chiavi che il modello ha", () => {
    expect(valoriAreaDallaPianta(misure(), CAMPI)).toEqual([
      { key: "mq", label: "Superficie", valore: 5.04 },
      { key: "altezza_soffitto", label: "Altezza soffitto", valore: 270 },
      { key: "finestra", label: "Finestra", valore: true },
      { key: "finestra_larghezza", label: "Larghezza finestra", valore: 60 },
      { key: "finestra_altezza", label: "Altezza finestra", valore: 100 },
    ]);
  });
  it("compila i campi vuoti e non sovrascrive quelli scritti a mano: li segnala", () => {
    const { patch, conflitti, compilati } = campiAreaDallaPianta(misure(), CAMPI, { mq: "4,8", altezza_soffitto: "" });
    expect(patch).toEqual({ altezza_soffitto: 270, finestra: true, finestra_larghezza: 60, finestra_altezza: 100 });
    expect(conflitti).toEqual([{ key: "mq", label: "Superficie", attuale: "4,8", proposto: 5.04 }]);
    expect(compilati).toEqual(patch);
  });
  it("una rilettura aggiorna i campi che aveva compilato lei, se nessuno li ha toccati", () => {
    const prima = { mq: 5.04, altezza_soffitto: 270 };
    const dopo = campiAreaDallaPianta(misure({ superficieMq: 5.2 }), CAMPI, { mq: 5.04, altezza_soffitto: 265 }, prima);
    expect(dopo.patch.mq).toBe(5.2);
    expect(dopo.conflitti.map((c) => c.key)).toEqual(["altezza_soffitto"]);
  });
  it("«Tieni il mio» non richiede lo stesso valore, ma un valore nuovo della pianta sì", () => {
    const dati = { mq: 4.8, altezza_soffitto: 270, finestra: true, finestra_larghezza: 60, finestra_altezza: 100 };
    expect(campiAreaDallaPianta(misure(), CAMPI, dati, {}, { mq: 5.04 }).conflitti).toEqual([]);
    expect(campiAreaDallaPianta(misure({ superficieMq: 5.3 }), CAMPI, dati, {}, { mq: 5.04 }).conflitti.map((c) => c.key)).toEqual(["mq"]);
  });
  it("il collegamento salvato nell'area si rilegge, e una chiave sporca non rompe niente", () => {
    const c = collegamentoArea(UUID_A, misure(), { mq: 5.04 }, { altezza_soffitto: 270 });
    expect(piantaDellArea({ _pianta: c })).toMatchObject({ id: UUID_A, localeId: "bagno-1", superficieMq: 5.04, compilati: { mq: 5.04 }, tenuti: { altezza_soffitto: 270 } });
    expect(piantaDellArea({ _pianta: "x" })).toBeNull();
    expect(piantaDellArea({ _pianta: { id: "" } })).toBeNull();
    expect(piantaDellArea(null)).toBeNull();
  });
  it("l'avvio guidato parte dalla pianta letta, non dai soli metri quadri", () => {
    const area = (name: string, area_data: Record<string, unknown>): SurveyAreaRow => ({
      id: name, survey_id: "s", name, position: 0, area_data, notes: null, audio_url: null, audio_transcription: null, is_complete: true, created_at: "", updated_at: "",
    });
    const aree = [area("Bagno", { mq: 4.8, _pianta: collegamentoArea(UUID_A, misure(), {}) }), area("Cucina", { mq: 12 })];
    expect(ambientiDaAreeSalvate(aree, CAMPI, "Stanza")).toEqual([
      { nome: "Bagno", superficieMq: 5.04, larghezzaM: 2.1, profonditaM: 2.4, altezzaM: 2.7 },
      { nome: "Cucina", superficieMq: 12 },
    ]);
    expect(pianteLetteDelleAree(aree)).toEqual([{ areaId: "Bagno", nome: "Bagno", planimetriaId: UUID_A }]);
  });
});

describe("Sopralluogo / pianta → preventivo bagno", () => {
  const survey = { code: "SOP-1", address: "Via Roma", address_number: "12", city: "Torino", province: "TO", zip: "10100", notes: "Scarico a parete", contact_id: UUID_A, opportunity_id: UUID_B };
  it("prende i numeri dalla pianta e il resto dal sopralluogo", () => {
    expect(datiBagnoDalRilievo({ survey, area: { name: "Bagno", notes: "Piastrelle da togliere", area_data: { mq: 4.8 } }, numeroAree: 2, campi: CAMPI }, misure())).toEqual({
      immobile_superficie_mq: 5.04, perimetro_ml: 9, altezza_rivestimento_m: ALTEZZA_RIVESTIMENTO_DI_SERIE_M, altezza_di_serie: true, numero_bagni: 2,
      note: "Piastrelle da togliere\nScarico a parete", cantiere_indirizzo: "Via Roma 12", cantiere_citta: "Torino", cantiere_provincia: "TO", cantiere_cap: "10100",
      cliente_id: UUID_A, opportunita_id: UUID_B,
    });
  });
  it("senza pianta usa i campi scritti a mano e non inventa il perimetro", () => {
    const d = datiBagnoDalRilievo({ survey: {}, area: { name: "Bagno", area_data: { mq: "4,8", altezza_rivestimento: 220 } }, campi: CAMPI }, null);
    expect(d).toMatchObject({ immobile_superficie_mq: 4.8, perimetro_ml: null, altezza_rivestimento_m: 2.2, numero_bagni: 1, note: null, cliente_id: null });
  });
  it("il rivestimento di serie non supera il soffitto", () => {
    expect(datiBagnoDalRilievo({ survey: {} }, misure({ altezzaM: 1.9 })).altezza_rivestimento_m).toBe(1.9);
  });
  it("riempie solo i campi vuoti del preventivo", () => {
    const form = { immobile_superficie_mq: 6, perimetro_ml: null as number | null, note: "" };
    expect(riempiBagnoVuoto(form, { immobile_superficie_mq: 5.04, perimetro_ml: 9, note: "dal rilievo", cliente_id: null }))
      .toEqual({ immobile_superficie_mq: 6, perimetro_ml: 9, note: "dal rilievo" });
  });
  it("«Riallinea» elenca solo i numeri diversi dal rilievo", () => {
    const dati = datiBagnoDalRilievo({ survey: {} }, misure());
    expect(differenzeLocale({ immobile_superficie_mq: 6, perimetro_ml: 9, altezza_rivestimento_m: 2.1 }, dati))
      .toEqual([{ campo: "immobile_superficie_mq", nelPreventivo: 6, nelRilievo: 5.04 }]);
    expect(differenzeLocale({ immobile_superficie_mq: 5.04, perimetro_ml: 9, altezza_rivestimento_m: 2.1 }, dati)).toEqual([]);
  });
  it("il link «Crea preventivo bagno» si rilegge uguale e scarta ciò che non è un id", () => {
    const percorso = percorsoNuovoBagno({ survey_id: UUID_A, planimetria_id: UUID_B, planimetria_locale_id: "bagno-1", contact_id: UUID_A });
    const q = new URLSearchParams(percorso.split("?")[1]);
    expect(q.get("contact_id")).toBe(UUID_A);
    expect(leggiCollegamentoBagno(q)).toEqual({ survey_id: UUID_A, survey_area_id: null, planimetria_id: UUID_B, planimetria_locale_id: "bagno-1" });
    expect(leggiCollegamentoBagno(new URLSearchParams("sopralluogo=non-un-id&locale=<script>"))).toBeNull();
    expect(leggiCollegamentoBagno({ survey_id: UUID_A, planimetria_id: null })).toMatchObject({ survey_id: UUID_A, planimetria_id: null });
    expect(leggiCollegamentoBagno({ id: "x" })).toBeNull();
  });
});

describe("Modello nuovo del sopralluogo bagno: le misure stanno negli elementi", () => {
  const schema = modelloBagno as unknown as TemplateSchema;
  const TIPI = schema.element_types;
  const CAMPI_AREA = schema.area_definition!.fields;

  /**
   * Il bagno dello schizzo: 167 × 232, alto 281. Porta (vano 83,5) su un lato corto, finestra
   * larga 72,5 col davanzale a 147 sul lato opposto, piastrelle fino a 220.
   * La porta è sul lato in basso del disegno: la parete A NON è il primo lato del contorno.
   */
  function bagnoDelloSchizzo(origine: "rilevata" | "stimata" = "rilevata"): Planimetria {
    const doc = structuredClone(bozzaDaAmbienti(ambientiDaAppunti("Bagno 1,67 × 2,32 m, altezza 281 cm"), "sopralluogo", "")) as Planimetria;
    const fatto = doc.livelli[0].fatto;
    const locale = fatto.locali[0];
    locale.origine = origine;
    locale.finiture = { ...locale.finiture, rivestimento: { altezza: 220, origine: "da_documento" } };
    const orizzontali = fatto.muri.filter((m) => m.p1.y === m.p2.y).sort((a, b) => a.p1.y - b.p1.y);
    const [sotto, sopra] = [orizzontali[0], orizzontali[orizzontali.length - 1]];
    const x0 = Math.min(...locale.contorno.map((p) => p.x));
    // `offset` parte da p1 del muro; i muri orizzontali della bozza vanno da sinistra a destra.
    const dalMuro = (m: typeof sotto, x: number) => x0 + x - Math.min(m.p1.x, m.p2.x);
    const apertura = (campi: Pick<Apertura, "id" | "muroId" | "tipo" | "offset" | "larghezza" | "altezza" | "davanzale">): Apertura =>
      ({ manovra: "battente", stato: "esistente", origine, ...campi } as Apertura);
    fatto.aperture.push(
      apertura({ id: "porta", muroId: sotto.id, tipo: "porta", offset: dalMuro(sotto, 20), larghezza: 83.5, altezza: 210, davanzale: 0 }),
      apertura({ id: "finestra", muroId: sopra.id, tipo: "finestra", offset: dalMuro(sopra, 50), larghezza: 72.5, altezza: 95, davanzale: 147 }),
    );
    return doc;
  }
  const lette = (origine?: "rilevata" | "stimata") => misureDelLocale(bagnoDelloSchizzo(origine), { nome: "Bagno" })!;
  const perChiave = (m: MisureBagno, tipi = TIPI) => Object.fromEntries(valoriElementiDallaPianta(m, tipi).map((v) => [`${v.elemento}.${v.key}`, v.valore]));

  it("la pianta porta pareti, aperture e altezza delle piastrelle", () => {
    const m = lette();
    expect(m).toMatchObject({ superficieMq: 3.87, perimetroMl: 7.98, altezzaM: 2.81, rivestimentoAltezzaCm: 220 });
    // A è la parete della porta (lato corto), poi in senso orario: la finestra sta di fronte, sulla C.
    expect(m.pareti).toEqual([
      { lettera: "A", lunghezzaCm: 167, obliqua: false }, { lettera: "B", lunghezzaCm: 232, obliqua: false },
      { lettera: "C", lunghezzaCm: 167, obliqua: false }, { lettera: "D", lunghezzaCm: 232, obliqua: false },
    ]);
    expect(m.aperture).toEqual([
      // Guardando la parete A da dentro lo spigolo sinistro è quello a destra nel disegno: 167 − 20 − 83,5.
      { tipo: "porta", larghezzaCm: 83.5, altezzaCm: 210, davanzaleCm: 0, stimata: false, parete: "A", distanzaSpigoloCm: 63.5 },
      { tipo: "finestra", larghezzaCm: 72.5, altezzaCm: 95, davanzaleCm: 147, stimata: false, parete: "C", distanzaSpigoloCm: 50 },
    ]);
  });

  it("propone il «Rilievo del locale» e i metri quadri dei rivestimenti, con le chiavi del modello", () => {
    expect(perChiave(lette())).toEqual({
      "rilievo_locale.forma_locale": "rettangolare",
      "rilievo_locale.parete_a_lunghezza": 167, "rilievo_locale.parete_b_lunghezza": 232,
      "rilievo_locale.parete_c_lunghezza": 167, "rilievo_locale.parete_d_lunghezza": 232,
      "rilievo_locale.altezza_locale": 281,
      "rilievo_locale.porta_larghezza": 83.5, "rilievo_locale.porta_altezza": 210, "rilievo_locale.porta_distanza_spigolo": 63.5,
      "rilievo_locale.finestra_presente": true, "rilievo_locale.fin_parete": "C",
      "rilievo_locale.fin_larghezza": 72.5, "rilievo_locale.fin_altezza": 95, "rilievo_locale.fin_altezza_davanzale": 147,
      "rilievo_locale.fin_distanza_spigolo": 50,
      "rivestimenti.pavimento_mq": 3.87,
      // 7,98 × 2,81 = 22,42 meno porta (0,835 × 2,10) e finestra (0,725 × 0,95)
      "rivestimenti.pareti_mq_totali": 19.98,
      // 7,98 × 2,20 = 17,56 meno porta e la parte di finestra sotto i 2,20 (0,725 × 0,73)
      "rivestimenti.pareti_mq_rivestire": 15.27,
      "opere_murarie.rivestimento_altezza_attuale": 220,
    });
    // Nei campi dell'ambiente il modello nuovo ha solo superficie, altezza e finestra.
    expect(valoriAreaDallaPianta(lette(), CAMPI_AREA).map((v) => v.key)).toEqual(["mq", "altezza_soffitto", "finestra", "finestra_larghezza", "finestra_altezza"]);
  });

  it("le misure stimate dalla lettura restano segnate: non passano per rilevate", () => {
    const stimati = (m: MisureBagno) => valoriElementiDallaPianta(m, TIPI).filter((v) => v.stimato).map((v) => v.key);
    expect(stimati(lette())).toEqual([]);
    const s = stimati(lette("stimata"));
    expect(s).toEqual(expect.arrayContaining(["parete_a_lunghezza", "porta_larghezza", "fin_altezza_davanzale", "pavimento_mq", "pareti_mq_rivestire"]));
    // L'altezza delle piastrelle era scritta sul foglio: quella non è una stima.
    expect(s).not.toContain("rivestimento_altezza_attuale");
    expect(campiElementiDallaPianta(lette("stimata"), TIPI, []).stimati).toBe(s.length);
  });

  it("senza l'elemento lo fa nascere; con l'elemento compila i vuoti e segnala il campo scritto a mano", () => {
    const m = lette();
    const daCreare = campiElementiDallaPianta(m, TIPI, []);
    expect(daCreare.scritture.map((s) => [s.elemento, s.elementoId])).toEqual([["rilievo_locale", null], ["rivestimenti", null], ["opere_murarie", null]]);
    expect(daCreare.conflitti).toEqual([]);
    expect(daCreare.campi).toBe(19);

    const elementi = [
      { id: "e1", element_type: "rilievo_locale", values: { parete_a_lunghezza: "170", parete_b_lunghezza: 232, altezza_locale: "", note_rilievo: "Muro umido" } },
      { id: "e2", element_type: "rivestimenti", values: { pavimento_tipo_nuovo: "gres_porcellanato" } },
    ];
    const r = campiElementiDallaPianta(m, TIPI, elementi);
    expect(r.conflitti).toEqual([{ key: "parete_a_lunghezza", elemento: "rilievo_locale", label: "Rilievo del locale · Parete A", attuale: "170", proposto: 167 }]);
    const rilievo = r.scritture.find((s) => s.elemento === "rilievo_locale")!;
    expect(rilievo.elementoId).toBe("e1");
    expect(rilievo.patch).toMatchObject({ altezza_locale: 281, parete_c_lunghezza: 167, porta_larghezza: 83.5, fin_parete: "C" });
    // Né il campo scritto a mano, né quello già uguale, né quelli che la pianta non conosce.
    expect(Object.keys(rilievo.patch)).not.toEqual(expect.arrayContaining(["parete_a_lunghezza", "parete_b_lunghezza", "note_rilievo"]));
    expect(r.compilati).not.toHaveProperty(["rilievo_locale.parete_a_lunghezza"]);
    expect(r.compilati).not.toHaveProperty(["rilievo_locale.parete_b_lunghezza"]);
    expect(r.scritture.find((s) => s.elemento === "rivestimenti")).toMatchObject({ elementoId: "e2", patch: { pavimento_mq: 3.87, pareti_mq_rivestire: 15.27 } });
  });

  it("«Tieni il mio» e «Usa la pianta» valgono anche per gli elementi; una rilettura aggiorna solo ciò che aveva scritto lei", () => {
    const m = lette();
    const elementi = [{ id: "e1", element_type: "rilievo_locale", values: { parete_a_lunghezza: 170, altezza_locale: 280 } }];
    const tenuto = campiElementiDallaPianta(m, TIPI, elementi, { "rilievo_locale.altezza_locale": 280 }, { "rilievo_locale.parete_a_lunghezza": 167 });
    expect(tenuto.conflitti).toEqual([]);
    const patch = tenuto.scritture.find((s) => s.elemento === "rilievo_locale")!.patch;
    expect(patch.altezza_locale).toBe(281);
    expect(patch).not.toHaveProperty("parete_a_lunghezza");
    const forzato = campiElementiDallaPianta(m, TIPI, elementi, {}, {}, { "rilievo_locale.parete_a_lunghezza": 167 });
    expect(forzato.scritture.find((s) => s.elemento === "rilievo_locale")!.patch.parete_a_lunghezza).toBe(167);
    // L'altezza a 280 non l'aveva scritta la pianta: resta una domanda.
    expect(forzato.conflitti.map((c) => c.key)).toEqual(["altezza_locale"]);
  });

  it("un modello senza «Rilievo del locale» non riceve niente di nuovo, e una chiave sconosciuta non si scrive", () => {
    const m = lette();
    const vecchio = [{ key: "sanitari", label: "Sanitari", sections: [{ key: "s", label: "S", fields: [{ key: "modello", label: "Modello", type: "text" }] }] }] as never;
    expect(valoriElementiDallaPianta(m, vecchio)).toEqual([]);
    expect(valoriElementiDallaPianta(m, [])).toEqual([]);
    expect(campiElementiDallaPianta(m, vecchio, [{ id: "e", element_type: "sanitari", values: {} }])).toEqual({ scritture: [], conflitti: [], compilati: {}, campi: 0, stimati: 0 });
    // I campi dell'ambiente restano quelli di sempre.
    expect(valoriAreaDallaPianta(m, CAMPI).map((v) => v.key)).toEqual(["mq", "altezza_soffitto", "finestra", "finestra_larghezza", "finestra_altezza"]);
    // Un modello personalizzato con le sole pareti A e B riceve solo quelle.
    const ridotto = [{ key: "rilievo_locale", label: "Rilievo", sections: [{ key: "p", label: "P", fields: [
      { key: "parete_a_lunghezza", label: "A", type: "dimension", unit: "m" }, { key: "parete_b_lunghezza", label: "B", type: "dimension", unit: "mm" },
    ] }] }] as never;
    expect(perChiave(m, ridotto)).toEqual({ "rilievo_locale.parete_a_lunghezza": 1.67, "rilievo_locale.parete_b_lunghezza": 2320 });
    // Una misura della pianta fatta a mano prima di oggi (senza pareti né rivestimento) non rompe niente.
    expect(perChiave(misure(), TIPI)).toMatchObject({ "rilievo_locale.altezza_locale": 270, "rivestimenti.pavimento_mq": 5.04 });
    expect(perChiave(misure(), TIPI)).not.toHaveProperty(["rilievo_locale.parete_a_lunghezza"]);
    expect(perChiave(misure(), TIPI)).not.toHaveProperty(["rivestimenti.pareti_mq_rivestire"]);
  });

  it("il collegamento ricorda cosa ha scritto negli elementi", () => {
    const c = collegamentoArea(UUID_A, misure(), {}, {}, { compilati: { "rilievo_locale.altezza_locale": 281 }, tenuti: { "rilievo_locale.parete_a_lunghezza": 167 } });
    expect(piantaDellArea({ _pianta: JSON.parse(JSON.stringify(c)) })).toMatchObject({
      compilatiElementi: { "rilievo_locale.altezza_locale": 281 }, tenutiElementi: { "rilievo_locale.parete_a_lunghezza": 167 },
    });
    expect(collegamentoArea(UUID_A, misure(), {})).not.toHaveProperty("compilatiElementi");
    expect(piantaDellArea({ _pianta: { id: UUID_A, compilatiElementi: "x" } })).toMatchObject({ compilatiElementi: {}, tenutiElementi: {} });
  });

  it("il preventivo prende l'altezza delle piastrelle dalla pianta: 2,20 m, non i 2,10 di serie", () => {
    const d = datiBagnoDalRilievo({ survey: {}, area: { name: "Bagno", area_data: { mq: 3.87 } }, campi: CAMPI_AREA, tipi: TIPI, elementi: [] }, lette());
    expect(d).toMatchObject({ immobile_superficie_mq: 3.87, perimetro_ml: 7.98, altezza_rivestimento_m: 2.2 });
    // Una pianta senza altezza scritta resta sul valore di serie; una più alta del soffitto si ferma al soffitto.
    expect(datiBagnoDalRilievo({ survey: {} }, { ...lette(), rivestimentoAltezzaCm: null }).altezza_rivestimento_m).toBe(ALTEZZA_RIVESTIMENTO_DI_SERIE_M);
    expect(datiBagnoDalRilievo({ survey: {} }, { ...lette(), rivestimentoAltezzaCm: 300 }).altezza_rivestimento_m).toBe(2.81);
  });

  it("quello che è scritto nel sopralluogo vince sulla pianta, anche se sta in un elemento", () => {
    const elementi = [{ element_type: "opere_murarie", values: { rivestimento_altezza_attuale: 200 } }];
    expect(datiBagnoDalRilievo({ survey: {}, tipi: TIPI, elementi }, lette()).altezza_rivestimento_m).toBe(2);
    // …e il campo dell'ambiente dei modelli di prima vince su tutti.
    expect(datiBagnoDalRilievo({ survey: {}, area: { name: "Bagno", area_data: { altezza_rivestimento: 180 } }, tipi: TIPI, elementi }, lette()).altezza_rivestimento_m).toBe(1.8);
  });

  it("senza pianta superficie e perimetro vengono dalle pareti del «Rilievo del locale»", () => {
    const con = (values: Record<string, unknown>, altri: Array<{ element_type: string; values: Record<string, unknown> }> = []) =>
      datiBagnoDalRilievo({ survey: {}, area: { name: "Bagno", area_data: {} }, campi: CAMPI_AREA, tipi: TIPI, elementi: [{ element_type: "rilievo_locale", values }, ...altri] }, null);
    const quattro = { parete_a_lunghezza: 167, parete_b_lunghezza: "232", parete_c_lunghezza: 167, parete_d_lunghezza: 232 };
    expect(con({ forma_locale: "rettangolare", ...quattro })).toMatchObject({ immobile_superficie_mq: 3.87, perimetro_ml: 7.98, altezza_rivestimento_m: null });
    // Rettangolare con le sole due pareti obbligatorie: le altre sono le opposte.
    expect(con({ forma_locale: "rettangolare", parete_a_lunghezza: 167, parete_b_lunghezza: 232 })).toMatchObject({ immobile_superficie_mq: 3.87, perimetro_ml: 7.98 });
    // Altre forme: solo il perimetro, e solo con tutte le pareti.
    expect(con({ forma_locale: "irregolare", ...quattro, parete_c_lunghezza: 150 })).toMatchObject({ immobile_superficie_mq: null, perimetro_ml: 7.81 });
    expect(con({ forma_locale: "a_l", ...quattro, altre_pareti: "E 60, F 40" })).toMatchObject({ immobile_superficie_mq: null, perimetro_ml: null });
    expect(con({ forma_locale: "irregolare", parete_a_lunghezza: 167, parete_b_lunghezza: 232 })).toMatchObject({ immobile_superficie_mq: null, perimetro_ml: null });
    // I metri quadri scritti nei «Rivestimenti» vincono sul conto A × B.
    expect(con({ forma_locale: "rettangolare", ...quattro }, [{ element_type: "rivestimenti", values: { pavimento_mq: "3,9" } }]).immobile_superficie_mq).toBe(3.9);
  });
});

describe("Locale → quantità del computo", () => {
  const voce = (id: string, descrizione: string, extra: Record<string, unknown> = {}) => ({ id, descrizione, capitolo_nome: "Opere", unita_misura: "mq", quantita: 0, ...extra });
  it("riempie pavimento e rivestimento solo dove la quantità manca", () => {
    const voci = [
      voce("a", "Posa pavimento in gres 60×60"),
      voce("b", "Posa rivestimento pareti in gres", { quantita: null }),
      voce("c", "Demolizione rivestimento esistente", { quantita: 12 }),
      voce("d", "Massetto autolivellante"),
      voce("e", "Fornitura piastrelle", { capitolo_nome: "Rivestimenti" }),
    ];
    expect(quantitaDalLocale(voci, { pavimentoMq: 5.04, rivestimentoMq: 16.7 })).toEqual([
      { id: "a", tipo: "pavimento", quantita: 5.04 }, { id: "b", tipo: "rivestimento", quantita: 16.7 },
      { id: "d", tipo: "pavimento", quantita: 5.04 }, { id: "e", tipo: "rivestimento", quantita: 16.7 },
    ]);
  });
  it("non tocca le voci ambigue, quelle non a m² e quelle di cui non sa niente", () => {
    const voci = [
      voce("a", "Posa pavimento e rivestimento"),
      voce("b", "Battiscopa a pavimento", { unita_misura: "ml" }),
      voce("c", "Tinteggiatura soffitto"),
      voce("d", "Posa pavimento"),
    ];
    expect(quantitaDalLocale(voci, { pavimentoMq: null, rivestimentoMq: 16.7 })).toEqual([]);
    expect(quantitaDalLocale(voci, { pavimentoMq: 5 }).map((q) => q.id)).toEqual(["d"]);
  });
});

describe("Render dal progetto per il preventivo bagno", () => {
  it("le indicazioni sono i prodotti per capitolo, senza doppioni e senza prezzi", () => {
    expect(indicazioniRenderDalPreventivo([
      { capitolo_nome: "Rivestimenti", descrizione: "Gres effetto marmo  60×120" },
      { capitolo_nome: "Rivestimenti", descrizione: "Gres effetto marmo 60×120" },
      { capitolo_nome: "Sanitari", descrizione: "WC sospeso bianco opaco" },
      { capitolo_nome: null, descrizione: "  " },
    ])).toBe("Rivestimenti: Gres effetto marmo 60×120.\nSanitari: WC sospeso bianco opaco.");
    expect(indicazioniRenderDalPreventivo([{ capitolo_nome: "A", descrizione: "x".repeat(300) }]).length).toBeLessThan(130);
    expect(indicazioniRenderDalPreventivo([])).toBe("");
  });
  it("il link del render porta il preventivo, e accetta solo un uuid", () => {
    const percorso = percorsoRenderDalPreventivo(UUID_A, "bagno-1", "piano", UUID_B);
    expect(percorso).toContain(`/${UUID_A}/stanza/bagno-1?`);
    expect(preventivoDelRender(new URLSearchParams(percorso.split("?")[1]))).toBe(UUID_B);
    expect(preventivoDelRender(new URLSearchParams("bagno=../../altro"))).toBeNull();
  });
  it("la stessa foto o lo stesso render non entra due volte tra i media", () => {
    const media = [{ url: `progetti-media/az/bagni/p/${nomeMediaCollegato("sop", UUID_A)}.jpg` }];
    expect(giaTraIMedia(media, "sop", UUID_A)).toBe(true);
    expect(giaTraIMedia(media, "render", UUID_A)).toBe(false);
    expect(giaTraIMedia(media, "sop", UUID_B)).toBe(false);
  });
});

it("il computo rispetta Tieni il mio solo nel locale scelto, anche dopo riapertura", () => {
  const m = misure();
  const _pianta = collegamentoArea(UUID_A, m, {}, { mq: 5.04, perimetro_ml: 9 });
  const area = { name: "Bagno", area_data: { mq: "6,2", perimetro_ml: 10, _pianta } };
  const letto = datiBagnoDalRilievo({ survey: {}, area: JSON.parse(JSON.stringify(area)) }, m);
  expect(letto).toMatchObject({ immobile_superficie_mq: 6.2, perimetro_ml: 10 });
  expect(datiBagnoDalRilievo({ survey: {}, area, planimetriaId: "altra" }, m).perimetro_ml).toBe(9);
  expect(datiBagnoDalRilievo({ survey: {}, area }, misure({ localeId: "altro" })))
    .toMatchObject({ immobile_superficie_mq: 5.04, perimetro_ml: 9 });
  const elementi = [{ element_type: "rivestimenti", values: { pavimento_mq: 6 } }];
  area.area_data._pianta = collegamentoArea(UUID_A, m, {}, {}, { tenuti: { "rivestimenti.pavimento_mq": 5.04 } });
  expect(datiBagnoDalRilievo({ survey: {}, area, elementi }, m).immobile_superficie_mq).toBe(6);
  area.area_data._pianta = collegamentoArea(UUID_A, m, {});
  expect(datiBagnoDalRilievo({ survey: {}, area, elementi }, m).immobile_superficie_mq).toBe(5.04);
});

it("quando spariscono finestra e rivestimento propone solo i campi automatici rimasti invariati", () => {
  const m = misure({ aperture: [], rivestimentoAltezzaCm: null });
  const a = campiAreaDallaPianta(m, CAMPI, { finestra_larghezza: 60, finestra_altezza: 101 }, { finestra_larghezza: 60, finestra_altezza: 100 });
  expect(a.conflitti.map(c => [c.key, c.proposto])).toEqual([["finestra_larghezza", null]]);
  expect(a.patch).not.toHaveProperty("finestra_larghezza");
  const tipi = (modelloBagno as unknown as TemplateSchema).element_types;
  const elementi = [
    { id: "a", element_type: "rilievo_locale", values: { fin_larghezza: 60, fin_altezza: 101 } },
    { id: "b", element_type: "opere_murarie", values: { rivestimento_altezza_attuale: 220 } },
  ];
  const f = "rilievo_locale.fin_larghezza", h = "opere_murarie.rivestimento_altezza_attuale";
  const prima = { [f]: 60, "rilievo_locale.fin_altezza": 100, [h]: 220 };
  const proposta = campiElementiDallaPianta(m, tipi, elementi, prima);
  expect(proposta.conflitti.map(c => c.key).sort()).toEqual(["fin_larghezza", "rivestimento_altezza_attuale"]);
  const scelta = campiElementiDallaPianta(m, tipi, elementi, proposta.compilati, { [h]: null }, { [f]: null });
  expect(scelta.conflitti).toHaveLength(0);
  expect(scelta.scritture.find(s => s.elementoId === "a")?.patch).toMatchObject({ fin_larghezza: null });
  expect(scelta.scritture.find(s => s.elementoId === "b")).toBeUndefined();
});

it("non calcola un rettangolo con lati incompatibili o tratti mancanti", () => {
  const dati = (extra: Record<string, unknown>) => datiBagnoDalRilievo({ survey: {}, elementi: [{
    element_type: "rilievo_locale", values: { forma_locale: "rettangolare", parete_a_lunghezza: 167, parete_b_lunghezza: 232,
      parete_c_lunghezza: 150, parete_d_lunghezza: 232, ...extra },
  }] }, null);
  expect(dati({})).toMatchObject({ immobile_superficie_mq: null, perimetro_ml: 7.81 });
  expect(dati({ forma_locale: "a_l" })).toMatchObject({ immobile_superficie_mq: null, perimetro_ml: null });
  expect(dati({ altre_pareti: "E 50" }).perimetro_ml).toBeNull();
});
