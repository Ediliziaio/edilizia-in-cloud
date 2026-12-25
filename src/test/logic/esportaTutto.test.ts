import { describe, expect, it } from "vitest";
import { SEZIONI, appiattisci, formatoNumero, tabellaCE, tabellaCommesse, etichetta, htmlEsportazione, nomeFoglio, tabellaInCsv, tabellePiano } from "@/lib/controlloGestione/esportaTutto";
import type { CommessaRiga } from "../../../supabase/functions/_shared/marginalitaCommesse";

describe("esportazione del controllo di gestione", () => {
  it("dà nomi leggibili alle chiavi del database", () => {
    expect(etichetta("debiti_fornitori")).toBe("Debiti fornitori");
    expect(etichetta("meta.patrimonio.tfr_iniziale")).toBe("Meta › Patrimonio › TFR iniziale");
  });

  it("appiattisce valori in un riepilogo ed elenchi in tabelle, senza trasformare i codici in numeri", () => {
    const t = appiattisci({ anno: 2026, quadrato: false, codice: "06", indici: { dso: 61.5 }, righe: [{ nome: "A", importo: 10 }, { nome: "B", extra: { x: 1 } }] }, "Prova");
    expect(t[0].titolo).toBe("Prova");
    expect(t[0].righe).toEqual([["Anno", 2026], ["Quadrato", "no"], ["Codice", "06"], ["Indici › DSO", 61.5]]);
    expect(t[1].titolo).toBe("Prova · righe");
    expect(t[1].colonne).toEqual(["Nome", "Importo", "Extra › X"]);
    expect(t[1].righe).toEqual([["A", 10, null], ["B", null, 1]]);
  });

  it("scrive CSV per Excel italiano: punto e virgola, virgola decimale, niente formule", () => {
    const csv = tabellaInCsv({ titolo: "x", colonne: ["Voce", "Importo"], righe: [["=SOMMA(A1)", 1234.5], ["a;b", null]] });
    expect(csv).toBe("Voce;Importo\r\n'=SOMMA(A1);1234,5\r\n\"a;b\";");
  });

  it("dà nomi di foglio validi e unici", () => {
    const usati = new Set<string>();
    expect(nomeFoglio("Conto economico: mese/per [mese]", usati)).toBe("Conto economico mese per mese");
    expect(nomeFoglio("Conto economico: mese/per [mese]", usati)).toBe("Conto economico mese per 2");
  });

  it("nel PDF scrive i testi senza interpretarli come HTML", () => {
    const html = htmlEsportazione([{ chiave: "x", titolo: "<b>Sezione</b>", dati: null, tabelle: [{ titolo: "T", colonne: ["A"], righe: [["<script>"]] }] }],
      { azienda: "Ditta & C", titolo: "Prova", anno: 2026 });
    expect(html).toContain("&lt;b&gt;Sezione&lt;/b&gt;");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("Ditta &amp; C");
    expect(html).not.toContain("<script>");
  });

  it("mette il piano industriale anno per anno, con le ipotesi a parte", () => {
    const t = tabellePiano({
      meta: { scenario: "base", tasso_debito_pct: 4.5 },
      periodi: [
        { tipo: "consuntivo", anno: 2026, ricavi: 1000, utile: 100, rating_classe: "B" },
        { tipo: "proiezione", anno: 2027, ricavi: 1100, utile: 120, rating_classe: "BB" },
      ],
    });
    expect(t[0].colonne).toEqual(["Voce", "2026 (consuntivo)", "2027 (previsione)"]);
    expect(t[0].righe[0]).toEqual(["Ricavi", 1000, 1100]);
    expect(t[0].righe.find((r) => r[0] === "Classe di rating")).toEqual(["Classe di rating", "B", "BB"]);
    expect(t[1].righe).toEqual([["Scenario", "Base"], ["Tasso sui nuovi debiti %", 4.5]]);
    expect(tabellePiano(null)).toEqual([]);
  });

  it("il conto economico mese per mese esce dalle voci complete, costi da classificare compresi", () => {
    const s = SEZIONI.find((x) => x.chiave === "ce_mensile")!;
    // La serie di prima sommava solo i costi classificati: nel file uscivano a zero.
    expect(s.rpc).toBe("cg_get_ce_mensile_dettaglio");
    const mese = (n: number, costo: number) => ({ mese: n, voci: [{ codice: "08b", label: "Costi non classificati", valore: costo }] });
    const [t] = s.tabelle!({ mesi: [mese(2, 20.2), mese(1, 10.1)] }, s.titolo);
    expect(t.colonne).toEqual(["Codice", "Voce", "Gen", "Feb", "Totale (€)"]);
    expect(t.righe).toEqual([["08b", "Costi non classificati", 10.1, 20.2, 30.3]]);
  });

  it("non fa uscire i codici interni e scrive le date all'italiana", () => {
    const [t] = appiattisci({ company_id: "d2000000", bep_data: "2026-08-14", generato_il: "2026-12-25T19:28:29Z" }, "Prova");
    expect(t.righe).toEqual([["BEP data", "14/08/2026"]]);
  });

  it("i nomi delle voci sono quelli della pagina, non quelli del database", () => {
    const t = tabellaCE([{ codice: "A", label: "PRODOTTO INTERNO LORDO", valore: 200 }, { codice: "06", label: "Costo del personale", valore: 50 }], "CE");
    expect(t.righe).toEqual([["A", "Valore della produzione", 200, 100], ["06", "Costo del personale", 50, 25]]);
    expect(t.forti).toEqual([0]);
  });

  it("sceglie il formato dal nome: anni senza migliaia, percentuali, conteggi interi", () => {
    const t = { titolo: "x", colonne: ["Voce", "Valore"], righe: [["Anno", 2026], ["Margine %", 41.5], ["Commesse", 28], ["Ricavi (€)", 5000]] };
    expect(t.righe.map((r) => formatoNumero(t, r, 1))).toEqual(["anno", "percento", "intero", "euro"]);
  });

  it("un cantiere senza costi ha il margine vuoto, non del 100%", () => {
    const riga = { order_code: "C1", description: "Tetto", cliente: "Rossi ", work_state: "open", pct_avanzamento: 0.28, work_start: "2026-10-05", work_end: null,
      preventivo: 1000, consuntivo: 0, costo_manodopera: 0, margine: 1000, margine_perc: 100, costo_atteso: null, margine_atteso: null, margine_atteso_perc: null,
      semaforo: "grigio", dati_economici_completi: false } as CommessaRiga;
    const t = tabellaCommesse([riga], "Cantieri");
    const di = (c: string) => t.righe[0][t.colonne.indexOf(c)];
    expect([di("Cliente"), di("Stato"), di("Inizio"), di("Avanzamento %"), di("Contratto − costi (€)"), di("Giudizio")])
      .toEqual(["Rossi", "In corso", "05/10/2026", 28, null, "Non valutabile"]);
  });

  it("nel PDF le tabelle coi dodici mesi vanno in orizzontale, gli anni restano anni", () => {
    const mesi = Array.from({ length: 12 }, (_, i) => `M${i}`);
    const html = htmlEsportazione([{ chiave: "x", titolo: "S", dati: null, tabelle: [
      { titolo: "Mesi", colonne: ["Voce", ...mesi], righe: [["Ricavi", ...mesi.map(() => 5000)]] },
      { titolo: "Note", colonne: ["Voce", "Valore"], righe: [["Anno", 2026], ["Costi (€)", 5000]] }] }], { titolo: "P", anno: 2026 });
    expect(html.match(/class="fitta"/g)).toHaveLength(1);
    expect(html).toContain(">5.000<");
    expect(html).toContain(">2026<");
    expect(html).toContain(">5.000,00<");
  });
});
