/**
 * Incarico L10 (30/11/2026): i riferimenti normativi hanno una data di validità.
 *
 * Dal 1° gennaio 2027 il DPR 633/72 è sostituito dal Testo unico IVA (D.Lgs. 10/2026,
 * artt. 170-171). Il documento cita la norma in vigore alla DATA DELL'OPERAZIONE: una
 * fattura del 2026 ristampata nel 2027 cita ancora il DPR. Dove una corrispondenza non è
 * verificata, niente articolo.
 */
import { describe, expect, it } from "vitest";
import {
  FATTISPECIE_PER_NATURA,
  RIFERIMENTI_IVA,
  riferimentoNormativo,
  riferimentoNormativoXml,
  riferimentoPerCodiceIva,
  riferimentoPerNatura,
} from "../../../shared/fiscale/riferimentiNormativiIva";
import { causaleReverseCharge, causaleSplitPayment, bozzaFatturaPagamento } from "@/lib/orders/generali/fatture";
import { clausola, testoClausolaAllaData } from "@/lib/fatturazione/clausoleFattura";
import { testoInversioneContabile } from "@/lib/documentiOperativi/modello";
import { normaInversioneContratto } from "@/lib/subappaltatori/contrattoSubappaltoHtml";
import { noteFiscali } from "../../../supabase/functions/generate-native-pdf/documentoHtml";

const DIC_2026 = "2026-12-15";
const GEN_2027 = "2027-01-15";

describe("lo stesso codice IVA, due date, due riferimenti", () => {
  it.each([
    ["ES10", "art. 10 DPR 633/1972", "art. 37 D.Lgs. 10/2026"],
    ["EL15", "art. 15 DPR 633/1972", "art. 29 D.Lgs. 10/2026"],
    ["4RE", "art. 17, c. 6, lett. a) e a-ter), DPR 633/1972", "art. 64, c. 6, lett. a) e c), D.Lgs. 10/2026"],
    ["22re", "art. 17, c. 6, lett. a) e a-ter), DPR 633/1972", "art. 64, c. 6, lett. a) e c), D.Lgs. 10/2026"],
    ["CS22", "art. 17, c. 2, DPR 633/1972", "art. 64, c. 2, D.Lgs. 10/2026"],
  ])("%s: dicembre 2026 → DPR, gennaio 2027 → Testo unico", (codice, vecchio, nuovo) => {
    const a = riferimentoPerCodiceIva(codice, DIC_2026);
    const b = riferimentoPerCodiceIva(codice, GEN_2027);
    expect(a.ok && a.norma).toBe(vecchio);
    expect(b.ok && b.norma).toBe(nuovo);
  });

  it("il confine è il 31/12/2026 → 01/01/2027, giorno per giorno", () => {
    expect(riferimentoNormativo("esente", "2026-12-31")).toMatchObject({ ok: true, breve: "art. 10 DPR 633/72" });
    expect(riferimentoNormativo("esente", "2027-01-01")).toMatchObject({ ok: true, breve: "art. 37 D.Lgs. 10/2026" });
    // Una data con l'ora tiene il giorno scritto, non quello UTC.
    expect(riferimentoNormativo("esente", "2026-12-31T23:30:00+01:00")).toMatchObject({ ok: true, breve: "art. 10 DPR 633/72" });
    expect(riferimentoNormativo("esente", new Date(2027, 0, 1, 0, 5))).toMatchObject({ ok: true, breve: "art. 37 D.Lgs. 10/2026" });
  });

  it("un documento del 2026 ristampato oggi cita ancora il DPR: conta la data dell'operazione", () => {
    expect(riferimentoNormativoXml("N6.3", "2026-06-30")).toBe("Inversione contabile art. 17 c.6 lett. a DPR 633/72");
    expect(riferimentoNormativoXml("N6_3", "2027-06-30")).toBe("Inversione contabile art. 64 c.6 lett. a D.Lgs. 10/2026");
  });
});

describe("senza corrispondenza verificata si ferma, non inventa", () => {
  it("fattispecie sconosciuta", () => {
    const e = riferimentoNormativo("art_99_inventato", GEN_2027);
    expect(e.ok).toBe(false);
  });

  it("codici senza titolo di inapplicabilità (imponibili, fuori campo generico)", () => {
    for (const c of ["22", "ND10", "FCI", "XYZ"]) expect(riferimentoPerCodiceIva(c, GEN_2027).ok).toBe(false);
  });

  it.each([
    ["aliquota_4_prima_casa", "II, n. 19"],
    ["aliquota_4_costruzione_prima_casa", "II, n. 30"],
    ["aliquota_10_abitazione_non_prima_casa", "IV, n. 114"],
    ["manutenzione_abitazioni", "IV, n. 121"],
  ])("Tabella A per %s", (voce, parte) => {
    expect(riferimentoNormativo(voce, GEN_2027)).toMatchObject({ ok: true, norma: `Tabella A, parte ${parte}, D.Lgs. 10/2026` });
  });

  it("art. 64 c. 8 TU: proroga fino al 31/12/2030 per cellulari, elettronica ed energia", () => {
    for (const n of ["N6.5", "N6.6", "N6.8"]) {
      expect(riferimentoPerNatura(n, DIC_2026).ok).toBe(true);
      expect(riferimentoPerNatura(n, GEN_2027)).toMatchObject({ ok: true, al: "2030-12-31" });
      const lettera = n === "N6.5" ? "e" : n === "N6.6" ? "f" : "g, h e i";
      const previsto = `Inversione contabile art. 64 c.6 lett. ${lettera} D.Lgs. 10/2026`;
      expect(riferimentoNormativoXml(n, "2027-01-01")).toBe(previsto);
      expect(riferimentoNormativoXml(n, "2030-12-31")).toBe(previsto);
      expect(riferimentoNormativoXml(n, "2031-01-01")).toBe("");
    }
  });

  it("data non valida", () => {
    expect(riferimentoNormativo("esente", "31/12/2026").ok).toBe(false);
    expect(riferimentoNormativo("esente", "2026-02-30").ok).toBe(false);
    expect(riferimentoNormativo("esente", new Date("x")).ok).toBe(false);
  });
});

describe("la tabella è coerente", () => {
  it("le versioni non si sovrappongono e non lasciano buchi fino al 2026", () => {
    for (const [f, voce] of Object.entries(RIFERIMENTI_IVA)) {
      const v = voce.versioni;
      expect(v.length, f).toBeGreaterThan(0);
      for (let i = 1; i < v.length; i++) expect(v[i].dal! > v[i - 1].al!, f).toBe(true);
      // Ogni voce ha una versione valida il 31/12/2026.
      expect(riferimentoNormativo(f, "2026-12-31").ok, f).toBe(true);
      // Nessuna versione del DPR vale nel 2027, nessuna del TU prima.
      for (const x of v) {
        if (/DPR 633|DL 331|DL 41|D\.L\./.test(x.norma)) expect(x.al, f).toBe("2026-12-31");
        if (/10\/2026/.test(x.norma)) expect(x.dal, f).toBe("2027-01-01");
      }
    }
  });

  it("dal 2027 nessuna voce cita il DPR 633", () => {
    for (const f of Object.keys(RIFERIMENTI_IVA)) {
      const e = riferimentoNormativo(f, GEN_2027);
      if (e.ok) expect(e.norma, f).not.toMatch(/633/);
    }
  });

  it("nel 2026 l'XML resta identico, carattere per carattere, alla tabella di prima", () => {
    // La tabella RIFERIMENTO_NORMATIVO di generateXML.ts fino al 30/11/2026.
    const prima: Record<string, string> = {
      "N1": "Escluse ex art. 15 DPR 633/72",
      "N2.1": "Non soggette art. 7-7septies DPR 633/72",
      "N2.2": "Non soggette - altri casi",
      "N3.1": "Non imponibili art. 8 c.1 lett. a-b DPR 633/72",
      "N3.2": "Non imponibili art. 41 DL 331/93",
      "N3.3": "Non imponibili art. 71 DPR 633/72",
      "N3.4": "Non imponibili art. 8-bis, 9, 72 DPR 633/72",
      "N3.5": "Non imponibili art. 8 c.1 lett. c DPR 633/72",
      "N3.6": "Non imponibili - altre operazioni",
      "N4": "Esenti art. 10 DPR 633/72",
      "N5": "Regime del margine artt. 36-40 DL 41/95",
      "N6.1": "Inversione contabile art. 74 c.7-8 DPR 633/72",
      "N6.2": "Inversione contabile art. 17 c.5 DPR 633/72",
      "N6.3": "Inversione contabile art. 17 c.6 lett. a DPR 633/72",
      "N6.4": "Inversione contabile art. 17 c.6 lett. a-bis DPR 633/72",
      "N6.5": "Inversione contabile art. 17 c.6 lett. b DPR 633/72",
      "N6.6": "Inversione contabile art. 17 c.6 lett. c DPR 633/72",
      "N6.7": "Inversione contabile art. 17 c.6 lett. a-ter DPR 633/72",
      "N6.8": "Inversione contabile art. 17 c.6 lett. d-bis, d-ter, d-quater DPR 633/72",
      "N6.9": "Inversione contabile art. 17 DPR 633/72",
      "N7": "IVA assolta in altro Stato UE",
    };
    expect(Object.keys(FATTISPECIE_PER_NATURA).sort()).toEqual(Object.keys(prima).sort());
    for (const [n, t] of Object.entries(prima)) expect(riferimentoNormativoXml(n, DIC_2026), n).toBe(t);
  });

  it("nel 2027 i testi stanno nei 100 caratteri dell'XML e seguono le specifiche SdI v1.10", () => {
    for (const n of Object.keys(FATTISPECIE_PER_NATURA)) expect(riferimentoNormativoXml(n, GEN_2027).length).toBeLessThanOrEqual(100);
    expect(riferimentoNormativoXml("N1", GEN_2027)).toBe("Escluse ex art. 29 D.Lgs. 10/2026");
    expect(riferimentoNormativoXml("N2.1", GEN_2027)).toBe("Non soggette artt. 2 c.1, 15, 17-20, 22 D.Lgs. 10/2026");
    expect(riferimentoNormativoXml("N4", GEN_2027)).toBe("Esenti art. 37 D.Lgs. 10/2026");
    expect(riferimentoNormativoXml("N6.7", GEN_2027)).toBe("Inversione contabile art. 64 c.6 lett. c D.Lgs. 10/2026");
  });
});

describe("i testi dei documenti seguono la data", () => {
  it("causali delle bozze (SAL, rendiconto, vendita)", () => {
    expect(causaleReverseCharge(DIC_2026)).toContain("art. 17, c. 6, lett. a), DPR 633/1972");
    expect(causaleReverseCharge(GEN_2027)).toContain("art. 64, c. 6, lett. a), D.Lgs. 10/2026");
    expect(causaleSplitPayment(DIC_2026)).toBe("Scissione dei pagamenti — art. 17-ter DPR 633/1972");
    expect(causaleSplitPayment(GEN_2027)).toBe("Scissione dei pagamenti — art. 65 D.Lgs. 10/2026");
    const pagamento = { pagamento: { id: "p", tipo: "acconto", importo: 10000, data: null }, cliente: null } as never;
    expect(bozzaFatturaPagamento(pagamento, "esente", true, DIC_2026).causale?.[1]).toContain("n. 8-bis), DPR 633/1972");
    expect(bozzaFatturaPagamento(pagamento, "esente", true, GEN_2027).causale?.[1]).toBe("Operazione esente IVA — art. 37, c. 1, lett. i), D.Lgs. 10/2026");
    expect(bozzaFatturaPagamento(pagamento, "4", true, GEN_2027).causale?.[1]).toBe("IVA 4% — agevolazione «prima casa», Tabella A, parte II, n. 19, D.Lgs. 10/2026");
  });

  it("clausole della fattura da commessa", () => {
    const rc = clausola("reverse_charge_completamento")!;
    expect(testoClausolaAllaData(rc, DIC_2026)).toBe("Operazione soggetta a inversione contabile ai sensi dell'art. 17, c. 6, lett. a-ter), DPR 633/1972: l'IVA è assolta dal committente.");
    expect(testoClausolaAllaData(rc, GEN_2027)).toBe("Operazione soggetta a inversione contabile ai sensi dell'art. 64, c. 6, lett. c), D.Lgs. 10/2026: l'IVA è assolta dal committente.");
    const pc = clausola("iva_4_prima_casa")!;
    expect(testoClausolaAllaData(pc, GEN_2027)).toBe("Aliquota IVA del 4% ai sensi della Tabella A, parte II, n. 30, D.Lgs. 10/2026 (costruzione di abitazione non di lusso «prima casa»), come da dichiarazione del committente agli atti.");
    expect(testoClausolaAllaData(pc, GEN_2027)).not.toContain("{norma}");
  });

  it("documenti operativi, contratto di subappalto, PDF della fattura", () => {
    expect(testoInversioneContabile({ clausolaInversione: null, data: DIC_2026 })).toBe("Inversione contabile, art. 17, c. 6, DPR 633/1972: fattura senza IVA.");
    expect(testoInversioneContabile({ clausolaInversione: "a", data: GEN_2027 })).toBe("Inversione contabile, art. 64, c. 6, lett. a), D.Lgs. 10/2026: fattura senza IVA.");
    expect(normaInversioneContratto({ dataStipula: DIC_2026 }, (n) => n)).toBe("art. 17, c. 6, lett. a), DPR 633/1972");
    expect(normaInversioneContratto({ dataStipula: GEN_2027 }, (n) => n)).toBe("art. 64, c. 6, lett. a), D.Lgs. 10/2026");
    const doc = (data: string) => ({ data_emissione: data, esigibilita_iva: "S", riepilogo_iva: [{ natura: "N4", aliquota: 0, imponibile: 100, imposta: 0 }] });
    expect(noteFiscali(doc(DIC_2026))).toEqual(["N4 — Esenti art. 10 DPR 633/72", "Scissione dei pagamenti ai sensi dell'art. 17-ter DPR 633/1972: l'IVA è versata dal cliente all'Erario"]);
    expect(noteFiscali(doc(GEN_2027))).toEqual(["N4 — Esenti art. 37 D.Lgs. 10/2026", "Scissione dei pagamenti ai sensi dell'art. 65 D.Lgs. 10/2026: l'IVA è versata dal cliente all'Erario"]);
  });
});
