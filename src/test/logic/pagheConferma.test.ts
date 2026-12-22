import { describe, expect, it } from "vitest";
import { REGOLE_BLOCCHI, spiegaBlocchi } from "@/lib/paghe/spiegaBlocchi";
import { controlliConferma, controlliPerServer } from "@/lib/paghe/controlliConferma";

describe("prima nota paghe: blocchi del server spiegati", () => {
  it("ogni blocco dell'anteprima ha una spiegazione e il passo che lo risolve", () => {
    for (const testo of [
      "Netti dei cedolini diversi dal prospetto",
      "Crediti F24 già movimentati in Avere su 13.12. Verifica la compensazione con i conti attivi",
      "Debito collaboratori non spiegato da CXX dell'F24, quota INAIL e arrotondamento",
    ]) {
      const [b] = spiegaBlocchi(testo);
      expect(b.messaggio).not.toBe(testo);
      expect(b.passo).toBe("Voci");
    }
  });
  it("la conferma che unisce più blocchi con « · » li spiega uno per uno", () => {
    const b = spiegaBlocchi(
      "Netti dei cedolini diversi dal prospetto · Crediti F24 già movimentati in Avere su 13.12. Verifica",
    );
    expect(b).toHaveLength(2);
  });
  it("il conto mancante porta il nome della voce e manda ai conti", () => {
    const [b] = spiegaBlocchi("Conto mancante o incompatibile per Salari e stipendi");
    expect(b.valori).toEqual({ voce: "Salari e stipendi" });
    expect(b.passo).toBe("Conti");
  });
  it("l'F24 diverso dice quali tributi non tornano e dove guardare", () => {
    const [b] = spiegaBlocchi("F24 diverso dal prospetto: 1001, 1712");
    expect(b).toMatchObject({ valori: { voce: "1001, 1712" }, passo: "Voci" });
    expect(b.messaggio).not.toContain("1001");
  });
  it("un tributo col segno sbagliato manda a ricaricare il prospetto", () => {
    expect(spiegaBlocchi("Segno del tributo non previsto: 1631")[0]).toMatchObject({ valori: { voce: "1631" }, passo: "PDF" });
  });
  it("un testo sconosciuto resta com'è, senza azione", () => {
    expect(spiegaBlocchi("Qualcosa di nuovo")).toEqual([
      { messaggio: "Qualcosa di nuovo", originale: "Qualcosa di nuovo" },
    ]);
    expect(spiegaBlocchi("")).toEqual([]);
  });
  it("ogni regola con un passo ha anche l'etichetta del pulsante", () => {
    for (const r of REGOLE_BLOCCHI) expect(!!r.passo).toBe(!!r.azione);
  });
});

describe("prima nota paghe: controlli della conferma", () => {
  const base = { decisioni: {}, compensoB7: false, f24Coerente: false, manuali: {} };
  it("senza scelte e con l'F24 che non quadra, nessun controllo è superato", () => {
    expect(controlliConferma(base).every((c) => !c.ok)).toBe(true);
  });
  it("il compenso dell'amministratore richiede il conto in B.7", () => {
    const d = { decisioni: { compenso: "amministratore" } };
    expect(controlliConferma({ ...base, ...d }).find((c) => c.chiave === "compenso")?.ok).toBe(false);
    expect(controlliConferma({ ...base, ...d, compensoB7: true }).find((c) => c.chiave === "compenso")?.ok).toBe(true);
  });
  it("Cassa Edile e commesse restano dichiarazioni esplicite, mai dedotte", () => {
    const tutto = controlliConferma({
      decisioni: { tfr: "chiusura", inail: "chiusura", compenso: "altro" },
      compensoB7: false,
      f24Coerente: true,
      manuali: {},
    });
    expect(tutto.filter((c) => !c.ok).map((c) => c.chiave)).toEqual(["cassa", "commesse"]);
    expect(tutto.filter((c) => !c.automatico).map((c) => c.chiave)).toEqual(["cassa", "commesse"]);
  });
  it("al server arrivano le sei chiavi che la conferma pretende", () => {
    expect(Object.keys(controlliPerServer(controlliConferma(base))).sort()).toEqual(
      ["cassa", "commesse", "compenso", "inail", "pagamenti", "tfr"],
    );
  });
});
