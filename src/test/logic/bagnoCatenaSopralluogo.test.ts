import { describe, expect, it } from "vitest";
import {
  ALTEZZA_RIVESTIMENTO_DI_SERIE_M, campiAreaDallaPianta, collegamentoArea, datiBagnoDalRilievo, differenzeLocale,
  indicazioniRenderDalPreventivo, leggiCollegamentoBagno, misureDelLocale, mqRivestimento, percorsoNuovoBagno,
  piantaDellArea, quantitaDalLocale, riempiBagnoVuoto, valoriAreaDallaPianta, type MisureBagno,
} from "@/lib/bagni/catenaSopralluogo";
import { ambientiDaAppunti, ambientiDaAreeSalvate, bozzaDaAmbienti, pianteLetteDelleAree } from "@/lib/planimetrie/avvioGuidato";
import { percorsoRenderDalPreventivo, preventivoDelRender, giaTraIMedia, nomeMediaCollegato } from "@/lib/bagni/collegamentoBagno";
import type { FieldDefinition, SurveyAreaRow } from "@/types/surveys";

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
    expect(mqRivestimento(9, 2.1, misure().aperture)).toEqual({ lordoMq: 18.9, detrazioniMq: 2.2, nettoMq: 16.7 });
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
      immobile_superficie_mq: 5.04, perimetro_ml: 9, altezza_rivestimento_m: ALTEZZA_RIVESTIMENTO_DI_SERIE_M, numero_bagni: 2,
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
