import { describe, expect, it } from "vitest";
import { creaAccorpamentoPos, verificaAccorpamentoPos } from "@/lib/sicurezza/posAccorpamento";
import { creaLavorazioniDaFontiPos, valutaPropostaLavorazionePos, type SelezioneFontePos } from "@/lib/sicurezza/proposteLavorazioniPos";
import { chiaviFontiLavorazionePos, normalizzaFontiSchedaPos } from "../../../supabase/functions/_shared/posFontiScheda";
import { normalizzaPos } from "../../../supabase/functions/_shared/posModello";
import { esempioPdfPos } from "../fixtures/posEsempioPdf";
import { costruisciHtmlPos } from "../../../supabase/functions/_shared/posHtml";
import { generaDocxBozzaPos } from "@/lib/sicurezza/posDocx";
import { strFromU8, unzipSync } from "fflate";
import { suggerisciSchedePos } from "../../../supabase/functions/_shared/posSchedeStandard";

const testo = `Demolizione controllata. ${"Dettaglio documentale da conservare. ".repeat(12)}FINEINTEGRALE: intervento solo nella zona Nord.`;
const contesto = { titolo: "Demolizione zona Nord", fase: "Rimozioni", zona: "Nord piano primo", modalita: "Manuale con area segregata", confermato: true };
const fonti = (n = 2): SelezioneFontePos[] => Array.from({ length: n }, (_, i) => ({
  voce: { chiave: `computo:c1:r${i}`, titolo: testo.slice(0, 320), computo: { id: "c1", titolo: "Computo sintetico", voci: [{ id: `r${i}`, codice: `TEST.${i}`, titolo: testo.slice(0, 320), descrizione_integrale: testo, capitolo: "Nord", quantita: 10 + i, unita: i % 2 ? "mc" : "mq" }] } },
  standardId: "demolizioni", assegnazione: "diretto",
}));

describe("accorpamento controllato delle fonti POS", () => {
  it("conserva tutte le identità, descrizioni e quantità, senza approvazione né somma", () => {
    const selezioni = fonti(20), prima = structuredClone(selezioni);
    const separate = creaLavorazioniDaFontiPos(selezioni, [], [], true);
    expect(separate).toHaveLength(20);
    const l = creaAccorpamentoPos(selezioni, [], [], contesto);
    expect(l).toMatchObject({ titolo: contesto.titolo, verificata: false, origine: "modello", svolgimento: "diretto", fase_id: null });
    expect(l.tecnica?.riesaminata).toBe(false); expect(l.fonti_scheda?.quesiti?.every(q => !q.risposta)).toBe(true);
    expect(chiaviFontiLavorazionePos(l)).toEqual(selezioni.map(s => s.voce.chiave));
    expect(l.fonti_scheda?.computo?.voci).toEqual(selezioni.flatMap(s => s.voce.computo!.voci));
    expect(normalizzaFontiSchedaPos(l.fonti_scheda)).toEqual(l.fonti_scheda);
    expect(selezioni).toEqual(prima); l.fonti_scheda!.computo!.voci[0].quantita = 999; expect(selezioni).toEqual(prima);
  });
  it("rifiuta 1 e21 fonti e non lascia un gruppo parziale", () => {
    for (const n of [1, 21]) expect(() => creaAccorpamentoPos(fonti(n), [], [], contesto)).toThrow(/2 a 20/);
    expect(creaLavorazioniDaFontiPos(fonti(21), [], [], true)).toHaveLength(21);
  });
  it("blocca duplicati, fonti già usate, computi/fasi misti, imprese e modelli differenti", () => {
    const mutate: Array<(s: SelezioneFontePos[]) => void> = [
      s => { s[1] = structuredClone(s[0]); },
      s => { s[1].voce.computo!.id = "altro"; },
      s => { s[1].voce.faseId = "f1"; },
      s => { s[1].assegnazione = "ditta:Beta"; },
      s => { s[1].standardId = "impianto_elettrico"; },
      s => { s[1].assegnazione = ""; },
      s => { s[1].voce.chiave = "computo:c1:nonvalida"; },
      s => { s[1].voce.computo!.voci[0].capitolo = "Sud"; },
      s => { s[1].voce.computo!.voci[0].capitolo = "N".repeat(180); },
    ];
    for (const muta of mutate) { const s = fonti(); muta(s); expect(verificaAccorpamentoPos(s, [], ["Beta"]).errore).not.toBeNull(); }
    const s = fonti(), prima = creaAccorpamentoPos(s, [], [], contesto);
    expect(() => creaAccorpamentoPos(s, [prima], [], contesto)).toThrow(/già nel POS/);
    expect(() => creaAccorpamentoPos(s.map(v => ({ ...v, assegnazione: "ditta:Rimossa" })), [], [], contesto)).toThrow(/impresa/);
  });
  it("ammette solo variazioni di maiuscole e spazi, conserva numeri e precisazioni finali", () => {
    const s = fonti(); s[1].voce.computo!.voci[0].descrizione_integrale = testo.toUpperCase().replace(/ /g, "\n  ");
    expect(verificaAccorpamentoPos(s, [], []).errore).toBeNull();
    for (const finale of ["Zona Sud", "Non demolire", "Manuale diversa", "Spessore 21 cm"]) {
      s[1].voce.computo!.voci[0].descrizione_integrale = testo + finale;
      expect(verificaAccorpamentoPos(s, [], []).errore).toMatch(/descrizioni/);
    }
  });
  it("classifica il testo integrale e vede la sola fornitura dopo il320°carattere", () => {
    const s = fonti()[0]; s.voce.computo!.voci[0].descrizione_integrale = "Fornitura e posa serramenti. " + "Dettagli. ".repeat(45) + " Esclusa la posa: sola fornitura.";
    s.voce.titolo = s.voce.computo!.voci[0].titolo = s.voce.computo!.voci[0].descrizione_integrale.slice(0, 320);
    expect(suggerisciSchedePos(s.voce.titolo).map(v => v.id)).toEqual(["serramenti"]);
    expect(valutaPropostaLavorazionePos(s.voce, []).schede).toEqual([]);
    expect(() => creaAccorpamentoPos([s, { ...structuredClone(s), voce: { ...structuredClone(s.voce), chiave: "computo:c1:r2", computo: { ...s.voce.computo!, voci: [{ ...s.voce.computo!.voci[0], id: "r2" }] } } }], [], [], contesto)).toThrow(/modello/);
  });
  it("blocca testi incompleti, ambigui e consenso o contesto mancanti", () => {
    for (const modifica of [
      { descrizione_integrale: undefined }, { descrizione_integrale: "Demolizione e posa impianto elettrico" },
      { descrizione_integrale: "Sola fornitura serramenti" }, { descrizione_oltre_limite: true as const },
    ]) {
      const s = fonti(); for (const v of s) Object.assign(v.voce.computo!.voci[0], modifica);
      expect(() => creaAccorpamentoPos(s, [], [], contesto)).toThrow();
    }
    for (const campi of [{ confermato: false }, { fase: "" }, { zona: "" }, { modalita: "" }, { titolo: "" }])
      expect(() => creaAccorpamentoPos(fonti(), [], [], { ...contesto, ...campi })).toThrow();
  });
  it("round-trip del POS, HTML e DOCX mantengono testo finale e provenienza senza eseguire markup", () => {
    const s = fonti(); for (const f of s) f.voce.computo!.voci[0].descrizione_integrale += '\n<script>alert("fonte")</script>';
    const dati = esempioPdfPos(); dati.contenuto.lavorazioni = [creaAccorpamentoPos(s, [], [], contesto)];
    const riletto = normalizzaPos(JSON.parse(JSON.stringify(dati.contenuto)));
    expect(riletto.lavorazioni[0].fonti_scheda).toEqual(dati.contenuto.lavorazioni[0].fonti_scheda);
    const html = costruisciHtmlPos({ ...dati, contenuto: riletto, stato: "bozza" });
    expect(html).toContain("FINEINTEGRALE"); expect(html).toContain("TEST.0"); expect(html).toContain("TEST.1");
    expect(html).toContain("Quantità conservate per singola voce"); expect(html).not.toContain('<script>alert');
    const doc = strFromU8(unzipSync(generaDocxBozzaPos({ ...dati, contenuto: riletto }))["word/document.xml"]);
    expect(doc).toContain("FINEINTEGRALE"); expect(doc).toContain("TEST.0"); expect(doc).toContain("TEST.1");
  });
});
