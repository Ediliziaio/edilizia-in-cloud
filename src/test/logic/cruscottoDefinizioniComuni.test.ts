/**
 * Cruscotto economico sulle definizioni comuni (18/12/2026, tappa 3 dell'audit
 * `docs/dashboard-builder/03-audit-2026-12.md`).
 *
 * Prima: il margine % colorato con tre soglie (20 nel dettaglio, 10/25 nel
 * riquadro, 15 per la sua icona), il pareggio «0 €» e verde con margine
 * negativo, lo scaduto delle rate contato tre volte con tre cicli, «7 giorni»
 * da +6 e da +7 nello stesso hook.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { margineCommesseNelPeriodo, margineSuiTotali, tonoMargine } from "@/lib/cruscottoMargine";
import { tonoControPrima } from "@/lib/cruscottoMetrics";
import { finestraSetteGiorni, scadutoPerEta, scadutoRate } from "@/hooks/useCruscottoData";
import { statoPareggio } from "@/hooks/useMarginData";
import { SOGLIE_MARGINE } from "@/lib/kpi/definizioniComuni";

const leggi = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

describe("margine: una formula e una scala di colori", () => {
  it("si calcola sui totali, mai come media delle percentuali", () => {
    // 10% su 1.000 € e 50% su 100.000 €: la media delle percentuali direbbe 30%.
    const r = margineSuiTotali([
      { margine: 100, preventivo_totale: 1000, consuntivo: 900 },
      { margine: 50_000, preventivo_totale: 100_000, consuntivo: 50_000 },
    ]);
    expect(r.percentuale).toBeCloseTo((50_100 / 101_000) * 100, 6);
    expect(r.valutabili).toBe(2);
  });

  it("senza commesse valutabili è «nessun dato», non 0%", () => {
    expect(margineSuiTotali([]).percentuale).toBeNull();
    expect(margineSuiTotali([{ margine: 5000, preventivo_totale: 5000, consuntivo: 0 }]).percentuale).toBeNull();
    // il vecchio contratto resta: 0 per chi vuole un numero
    expect(margineCommesseNelPeriodo([])).toBe(0);
  });

  it("valutabile vuol dire con un ricavo E con costi, come nel pareggio e in Marginalità Cantieri", () => {
    const r = margineSuiTotali([
      { margine: 300, preventivo_totale: 1000, consuntivo: 700 },
      { margine: -400, preventivo_totale: 0, consuntivo: 400 }, // solo costi: nessun margine % possibile
    ]);
    expect(r.valutabili).toBe(1);
    expect(r.percentuale).toBeCloseTo(30, 6);
  });

  it("le fasce sono quelle comuni: 0, 10, 25", () => {
    expect(SOGLIE_MARGINE).toEqual({ basso: 10, buono: 25 });
    expect(tonoMargine(-0.1).fascia).toBe("perdita");
    expect(tonoMargine(0).fascia).toBe("basso");
    expect(tonoMargine(9.9).fascia).toBe("basso");
    expect(tonoMargine(10).fascia).toBe("medio");
    // 22%: nel dettaglio era verde (soglia 20), nel riquadro ambra. Ora ambra ovunque.
    expect(tonoMargine(22).fascia).toBe("medio");
    expect(tonoMargine(22).testo).toBe("text-amber-600");
    expect(tonoMargine(25).fascia).toBe("buono");
  });

  it("senza dato il colore è neutro: né rosso né verde", () => {
    for (const v of [null, undefined, Number.NaN]) {
      const t = tonoMargine(v);
      expect(t.fascia).toBeNull();
      expect(`${t.testo} ${t.bollino} ${t.barra}`).not.toMatch(/red|green|emerald/);
    }
  });

  it("riquadro e dettaglio non hanno più soglie loro", () => {
    const widget = leggi("src/components/cruscotto/MarginalitaWidget.tsx");
    const dettaglio = leggi("src/components/cruscotto/DrilldownDrawer.tsx");
    // nessun confronto con una soglia (10, 15, 20, 25…): resta solo il segno «+» davanti alla cifra
    expect(widget).not.toMatch(/(marginePerc|avgPerc|perc)\s*[<>]=?\s*[1-9]/);
    expect(dettaglio).not.toMatch(/marginPct\s*[<>]=?\s*[1-9]/);
    expect(widget).toContain("tonoMargine(row.marginePerc)");
    expect(dettaglio).toContain("tonoMargine(marginPct)");
  });
});

describe("punto di pareggio", () => {
  it("con margine negativo o nullo il pareggio non è calcolabile (prima: 0 €, e verde)", () => {
    expect(statoPareggio(-12, 20_000)).toBe("margine_non_positivo");
    expect(statoPareggio(0, 20_000)).toBe("margine_non_positivo");
    expect(statoPareggio(30, 20_000)).toBe("calcolabile");
  });

  it("senza commesse valutabili o senza costi fissi mancano i dati", () => {
    expect(statoPareggio(null, 20_000)).toBe("dati_mancanti");
    expect(statoPareggio(30, 0)).toBe("dati_mancanti");
  });

  it("senza pareggio non c'è nemmeno una distanza dal pareggio", () => {
    const hook = leggi("src/hooks/useMarginData.ts");
    expect(hook).toContain('pareggio === "calcolabile" ? currentMonthlyRevenue - breakEvenRevenue : 0');
    expect(hook).not.toMatch(/avgMarginPercent > 0\s*\?\s*totalFixedCostsMonthly/);
    const riquadro = leggi("src/components/cruscotto/PuntoDiPareggio.tsx");
    expect(riquadro).toContain("const isAboveBreakEven = calcolabile && breakEvenDelta >= 0;");
    expect(riquadro).not.toContain("avgMarginPercent === 0 ||");
  });
});

describe("scaduto delle rate e finestre", () => {
  const rate = [
    { amount: 100, expected_date: "2026-12-10", finanziamento: false },
    { amount: 300, expected_date: "2026-09-01", finanziamento: false },
    { amount: 999, expected_date: "2026-09-01", finanziamento: true },   // la paga la banca
    { amount: 50, expected_date: "2026-12-18", finanziamento: false },   // scade oggi: non è scaduta
    { amount: 70, expected_date: null, finanziamento: false },           // senza data: da pianificare
    { amount: 0, expected_date: "2026-01-01", finanziamento: false },    // già incassata
  ];

  it("residuo con scadenza prima di oggi, senza la finanziaria", () => {
    expect(scadutoRate(rate, "2026-12-18")).toEqual({ importo: 400, quante: 2 });
  });

  it("lo stesso numero dello scaduto per età", () => {
    const perEta = scadutoPerEta(rate, "2026-12-18");
    const totale = scadutoRate(rate, "2026-12-18");
    expect(perEta.totale).toBe(totale.importo);
    expect(perEta.rate).toBe(totale.quante);
  });

  it("«7 giorni» è oggi più i sei successivi, in ogni punto dell'hook", () => {
    expect(finestraSetteGiorni("2026-12-18")).toEqual({ da: "2026-12-18", a: "2026-12-24" });
    expect(finestraSetteGiorni("2026-12-28")).toEqual({ da: "2026-12-28", a: "2027-01-03" });
    const hook = leggi("src/hooks/useCruscottoData.ts");
    expect(hook).not.toMatch(/addDays\((now|new Date\(\)), [67]\)/);
    expect((hook.match(/finestraSetteGiorni\(/g) ?? []).length).toBeGreaterThanOrEqual(3);
  });

  it("l'hook non conta più lo scaduto con cicli suoi", () => {
    const hook = leggi("src/hooks/useCruscottoData.ts");
    expect(hook).not.toMatch(/!inst\.finanziamento && inst\.expected_date && inst\.expected_date < todayStr/);
    expect((hook.match(/scadutoRate\(/g) ?? []).length).toBeGreaterThanOrEqual(3); // definizione + due usi
  });
});

describe("letture mai mostrate e zeri finti", () => {
  const hook = leggi("src/hooks/useCruscottoData.ts");
  const pagina = leggi("src/pages/azienda/CruscottoAziendale.tsx");

  it("niente più lead, appuntamenti e costi pagati letti a ogni cambio di filtro e mai mostrati", () => {
    for (const morto of ["leadsToday", "appointmentsToday", "costsPaidInRange", "loadArchivedOrderIds", 'from("marketing_contacts")', 'from("appointments")']) {
      expect(hook).not.toContain(morto);
    }
    // la lettura delle scadenze dei fornitori non dipende più dal periodo del filtro
    expect(hook).toContain('queryKeys.cruscotto.today(companyId, oggi, oggi)');
  });

  it("zero contro zero non è verde", () => {
    expect(tonoControPrima(0, 0)).toBe("neutro");
    expect(tonoControPrima(null, undefined)).toBe("neutro");
    expect(tonoControPrima(10, 10)).toBe("buono");
    expect(tonoControPrima(5, 10)).toBe("attenzione");
    expect(pagina).not.toMatch(/>= finance\.revenuePrevMonth \? "buono"/);
  });

  it("se il Previsionale non si legge lo scaduto non diventa «0 €»", () => {
    expect(pagina).toContain("const previsionaleNonLetto = previsionale.isError && !previsionale.data;");
    expect(pagina).toContain("totale: previsionaleNonLetto ? cruscotto.operations.overdueAmount : scadutoTesoreria?.totale ?? 0,");
    expect(pagina).toContain('fontiMancanti: previsionaleNonLetto ? [tr("scadenze e fatture del Previsionale")]');
    expect(pagina).toContain("nonDisponibile={previsionaleNonLetto}");
  });

  it("senza il venduto del mese la barra dell'obiettivo non c'è (non è 0%)", () => {
    expect(pagina).not.toContain("cashFlowForecast?.monthRevenue ?? 0");
  });
});
