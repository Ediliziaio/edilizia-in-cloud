import { describe, expect, it } from "vitest";
import { generaDistinta, type VoceComputo, type Scomposizione } from "@/lib/distinta/generaDistinta";
import { applicaCorrezioniFabbisogno, improntaOriginiFabbisogno, type CorrezioneFabbisogno } from "@/lib/distinta/rettificheFabbisogno";
import { articoloDaMateriale, collegaMateriali, convertiInConfezioni, nomiInConflitto, quantitaAcquisto, rigaDaSalvare } from "@/lib/distinta/collegaArticoli";
import { pianoAcquisti } from "@/lib/distinta/pianoAcquisti";
import { interpretaVoce } from "@/lib/distinta/interpretaVoce";

const v = (extra: Partial<VoceComputo> = {}): VoceComputo => ({ id: "sorgente", descrizione_breve: "Fornitura di cemento CEM II", quantita: 40, unita_misura: "kg", ...extra });
const genera = (extra: Partial<VoceComputo> = {}) => generaDistinta({ voci: [v(extra)], scomposizioni: [] });
const collega = (extra: Partial<VoceComputo> = {}) => collegaMateriali(genera(extra).righe, { articoli: [], listini: [], giaUsati: [] });
const contesto: Parameters<typeof pianoAcquisti>[1] = { magazzino: [], esistenti: [], coperture: [], fasi: [], fornitori: [] };

describe("Integrità del fabbisogno deterministico", () => {
  it.each([NaN, Infinity, -Infinity, -1, 0])("non trasforma la quantità %s in un acquisto", quantita => {
    expect(genera({ quantita }).righe).toEqual([]);
  });
  it("unità assente: chiarimento, nessun pezzo implicito", () => {
    expect(genera({ unita_misura: null }).righe).toEqual([]);
    expect(interpretaVoce(v({ unita_misura: null }))).toMatchObject({ esito: "da_chiarire", daChiarire: [expect.stringMatching(/Unità/)] });
  });
  it("codice esatto non supera la base fisica incompatibile della ricetta", () => {
    const ricetta: Scomposizione = { id: "r", nome: "Resa per superficie", attiva: true, codice_prezzario: "X", unita_misura: "mq", componenti: [{ descrizione: "Cemento", quantita_per_unita: 25, unita_misura: "kg" }] };
    const r = generaDistinta({ voci: [v({ codice_prezzario: "X", descrizione_breve: "Opera strutturale da definire", unita_misura: "mc" })], scomposizioni: [ricetta] });
    expect(r.righe).toEqual([]); expect(r.senzaScomposizione).toHaveLength(1);
  });
  it("due ricette con identico codice e unità non vengono scelte per ordine di caricamento", () => {
    const r: Scomposizione = { id: "a", nome: "Resa A", attiva: true, codice_prezzario: "X", unita_misura: "mq", componenti: [{ descrizione: "Malta", quantita_per_unita: 25, unita_misura: "kg" }] };
    const esito = generaDistinta({ voci: [v({ codice_prezzario: "X", descrizione_breve: "Opera strutturale da definire", unita_misura: "mq" })], scomposizioni: [r, { ...r, id: "b", nome: "Resa B" }] });
    expect(esito.righe).toEqual([]); expect(esito.senzaScomposizione).toHaveLength(1);
  });
  it("due identità uguali con valori diversi restano in conflitto, senza sommarle", () => {
    const r = generaDistinta({ voci: [v(), v({ quantita: 400 })], scomposizioni: [] });
    expect(r.righe[0].quantita_calcolata).toBe(40);
    expect(r.righe[0].verifica_acquisto?.campi_mancanti).toContain("quantita");
  });
  it("gli avvisi OCR nativi arrivano fino al piano acquisti, senza adattatori di test", () => {
    const [m] = collega({ warnings: ["Lettura incerta: quantità 8 oppure 80 kg"] });
    expect(m.verifica_acquisto?.stato).toBe("da_verificare");
    expect(pianoAcquisti([m], contesto)[0].nuovoOrdine).toBeNull();
    expect(rigaDaSalvare(m).origini[0].verifica_acquisto?.motivi.join(" ")).toContain("8 oppure 80");
  });
  it("prezzo di lavorazione mancante: non inventa un prezzo né blocca una quantità tecnica leggibile", () => {
    const [m] = collega({ warnings: ["Manca il prezzo"] });
    expect(m.quantita_calcolata).toBe(40); expect(m.verifica_acquisto).toBeUndefined();
    expect(m.collegamento).toBeNull(); expect(pianoAcquisti([m], contesto)[0].nuovoOrdine).toBe(40);
  });
  it("certificazione e manodopera incluse non cancellano una vera fornitura", () => {
    expect(genera({ descrizione_breve: "Fornitura e posa di tubo multistrato, compresa manodopera e certificazione" }).righe).toHaveLength(1);
  });
  it("pagina e formula si conservano nelle origini salvate", () => {
    const [m] = collega({ provenienza_documentale: { file: "computo.pdf", pagina: 3, posizione: "riga 12" } });
    const o = rigaDaSalvare(m).origini[0];
    expect(o).toMatchObject({ provenienza_documentale: { pagina: 3, posizione: "riga 12" }, calcolo: { base: 40, coefficiente: 1, quantita_netta: 40, unita: "kg" } });
  });
  it("confezione consueta resta ipotesi e non diventa un articolo da 25 kg", () => {
    const [m] = collega();
    expect(m.conversione?.comune).toBe(true);
    expect(quantitaAcquisto(m)).toEqual({ quantita: 40, unita: "kg" });
    expect(rigaDaSalvare(m)).toMatchObject({ quantita_calcolata: 40, unita_misura: "kg" });
    expect(articoloDaMateriale(m)).toMatchObject({ name: m.descrizione, unit_of_measure: "kg" });
    expect(pianoAcquisti([m], contesto)[0].acquisto).toEqual({ quantita: 40, unita: "kg" });
  });
  it("due scatole parziali si aggregano prima dell'arrotondamento", () => {
    const r = generaDistinta({ voci: [v({ id: "a", descrizione_breve: "Fornitura piastrelle gres", unita_misura: "mq", quantita: 0.6 }), v({ id: "b", descrizione_breve: "Fornitura piastrelle gres", unita_misura: "mq", quantita: 0.6 })], scomposizioni: [] });
    const [m] = collegaMateriali(r.righe, { articoli: [{ id: "tile", name: "Piastrelle gres confezione 1,44 m²", unit_of_measure: "confezione" }], listini: [], giaUsati: [] });
    expect(m.quantita_calcolata).toBe(1.2); expect(m.conversione?.quantita).toBe(1);
  });
  it.each([NaN, Infinity, -1])("nessuna confezione da input %s", quantita => {
    expect(convertiInConfezioni(quantita, "kg", null, "Cemento")).toBeNull();
  });
  it.each([
    ["Lastra spessore 12,5 mm", "Lastra spessore 15 mm"],
    ["Tubo Ø20 mm", "Tubo Ø32 mm"],
    ["Cavo FS17 1x2,5 mmq", "Cavo FS17 1x1,5 mmq"],
    ["Lastra EI60", "Lastra EI120"],
  ])("esclude un conflitto tecnico %s / %s", (richiesto, offerto) => expect(nomiInConflitto(richiesto, offerto)).toBe(true));
  it("specifica richiesta assente dal prodotto: non abbina automaticamente", () => {
    const righe = genera({ descrizione_breve: "Fornitura lastra cartongesso spessore 12,5 mm", unita_misura: "mq" }).righe;
    const [m] = collegaMateriali(righe, { articoli: [{ id: "a", name: "Lastra cartongesso", unit_of_measure: "mq" }], listini: [], giaUsati: [] });
    expect(m.collegamento).toBeNull();
  });
  it("più articoli equivalenti non vengono scelti per ordine di caricamento", () => {
    const righe = genera().righe;
    const [m] = collegaMateriali(righe, { articoli: [{ id: "a", name: "Cemento CEM II", unit_of_measure: "kg" }, { id: "b", name: "Cemento CEM II", unit_of_measure: "kg" }], listini: [], giaUsati: [] });
    expect(m.candidati).toHaveLength(2); expect(m.collegamento).toBeNull();
  });
  it("anche una scelta manuale incompatibile resta da correggere", () => {
    const r = genera({ descrizione_breve: "Fornitura lastra cartongesso spessore 12,5 mm", unita_misura: "mq" }).righe;
    const [m] = collegaMateriali(r, { articoli: [{ id: "a", name: "Lastra cartongesso spessore 15 mm", unit_of_measure: "mq" }], listini: [], giaUsati: [] }, { [r[0].chiave]: { tipo: "articolo", id: "a" } });
    expect(m.collegamento).toBeNull(); expect(pianoAcquisti([m], contesto)[0].nuovoOrdine).toBeNull();
  });
});

describe("Rettifiche separate dal documento originale", () => {
  const [base] = genera().righe;
  const correzione = (extra: Partial<CorrezioneFabbisogno> = {}): CorrezioneFabbisogno => ({ chiave: base.chiave, impronta_origini: improntaOriginiFabbisogno(base), quantita_netta: 50, sfrido_percentuale: 10, motivazione: "Rilievo aggiornato", fonte_tecnica: "Scheda tecnica verificata", utente: "utente-demo", data: "2026-12-01T10:00:00Z", ...extra });
  it("ricalcola lordo e conserva sorgente e motivazione", () => {
    const snapshot = structuredClone(base);
    const [r] = applicaCorrezioniFabbisogno([base], { [base.chiave]: correzione() });
    expect(r).toMatchObject({ quantita_netta: 50, quantita_calcolata: 55, sfrido: 10, rettifica_fabbisogno: { stato: "applicata", quantita_netta_precedente: 40 } });
    expect(base).toEqual(snapshot);
    expect(rigaDaSalvare(collegaMateriali([r], { articoli: [], listini: [], giaUsati: [] })[0]).origini[0]).toMatchObject({ quantita_voce: 40, rettifica_fabbisogno: { motivazione: "Rilievo aggiornato" } });
  });
  it("nuova fonte: sospende la rettifica precedente e blocca acquisto", () => {
    const nuova = { ...base, quantita_netta: 60, quantita_calcolata: 60 };
    const [r] = applicaCorrezioniFabbisogno([nuova], { [base.chiave]: correzione() });
    expect(r.quantita_calcolata).toBe(60); expect(r.rettifica_fabbisogno?.stato).toBe("sospesa");
    expect(pianoAcquisti(collegaMateriali([r], { articoli: [], listini: [], giaUsati: [] }), contesto)[0].nuovoOrdine).toBeNull();
  });
  it("terzi: quantità tecnica conservata, nessun nuovo acquisto", () => {
    const [r] = applicaCorrezioniFabbisogno([base], { [base.chiave]: correzione({ fornitura: "committente" }) });
    expect(r.quantita_netta).toBe(50); expect(r.quantita_calcolata).toBe(0);
  });
  it("una rettifica senza evidenza non promuove quantità in certezza", () => {
    const [r] = applicaCorrezioniFabbisogno([base], { [base.chiave]: correzione({ fonte_tecnica: "" }) });
    expect(r.verifica_acquisto?.campi_mancanti).toContain("fonte_tecnica");
  });
  it("sfridi misti senza nuova scelta: sospende senza rompere la riapertura", () => {
    const mista = { ...base, sfrido: null as number | null };
    const [r] = applicaCorrezioniFabbisogno([mista], { [base.chiave]: correzione({ impronta_origini: improntaOriginiFabbisogno(mista), sfrido_percentuale: undefined }) });
    expect(r.quantita_calcolata).toBe(base.quantita_calcolata); expect(r.rettifica_fabbisogno?.stato).toBe("sospesa");
  });
  it.each([NaN, Infinity, -1])("rifiuta rettifica numerica %s", quantita_netta => expect(() => applicaCorrezioniFabbisogno([base], { [base.chiave]: correzione({ quantita_netta }) })).toThrow(/non valida/));
});
