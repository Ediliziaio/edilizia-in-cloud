/**
 * Dashboard Studio — registro metriche, periodi, formule, filtro effettivo.
 * I casi numerici sono quelli del capitolato (caso commerciale: 100 lead, 30
 * appuntamenti fissati, 24 svolti, 6 contratti, 1.000 € di spesa).
 */
import { describe, expect, it } from "vitest";
import {
  REGISTRO_METRICHE,
  confrontabile,
  esitoVariazione,
  nomeMetrica,
  seguePeriodo,
} from "@/lib/dashboardBuilder/metricRegistry";
import {
  calcolaFormula,
  controllaFormula,
  leggiFormula,
  metricheDellaFormula,
} from "@/lib/dashboardBuilder/formulaEngine";
import {
  filtroDiConfronto,
  filtroNormalizzato,
  intervalloDelFiltro,
  intervalloDiConfronto,
  spostaMesi,
} from "@/lib/dashboardBuilder/periodi";
import { filtroEffettivo } from "@/lib/dashboardBuilder/useWidgetArricchiti";
import { ALL_RECIPES } from "@/lib/dashboardBuilder/widgetRecipes";
import { FORMULE_PRONTE } from "@/components/dashboardBuilder/builder/ConfigCalcoli";
import type { DashboardWidget } from "@/lib/dashboardBuilder/types";

/** Le metriche attive in `metric_catalog` (letto dal database il 18/12/2026). */
const ATTIVE_NEL_CATALOGO = [
  "appointments_completed", "appointments_count", "customers_new", "customers_top", "customers_total",
  "cashflow_forecast_30d", "installments_overdue", "margin_total", "overdue_receivables", "payments_real",
  "revenue_real", "revenue_total", "stock_low", "leads_new", "opportunities_open", "opportunities_won",
  "pipeline_value", "order_avg_duration", "order_avg_value", "orders_by_status", "orders_count", "orders_open",
  "bank_inflows", "bank_outflows", "cash_balance",
  "ad_spend", "contracts_signed", "contracts_value", "appointments_booked",
];
/** Spente nel catalogo: le ricette che le usano non vengono proposte. */
const SPENTE = ["items_below_min", "items_urgent", "stock_value", "hours_worked_total", "productivity_hpo", "teams_active_today"];

const iso = (d: Date) => d.toISOString();

describe("registro delle metriche", () => {
  it("ogni metrica attiva ha la sua definizione, completa", () => {
    for (const id of ATTIVE_NEL_CATALOGO) {
      const d = REGISTRO_METRICHE[id];
      expect(d, `manca la definizione di ${id}`).toBeTruthy();
      expect(d.id).toBe(id);
      expect(d.formula.length).toBeGreaterThan(20);
      expect(d.significato.length).toBeGreaterThan(20);
      // Un flusso ha una data che decide il periodo; una fotografia no, e non segue il periodo.
      if (d.natura === "flusso") {
        expect(d.dataRiferimento, id).toBeTruthy();
        expect(d.filtri, id).toContain("period");
      } else {
        expect(d.dataRiferimento, id).toBeNull();
        expect(d.filtri, id).not.toContain("period");
      }
    }
  });

  it("nessuna definizione orfana, e nessuna ricetta su una metrica sconosciuta", () => {
    expect(Object.keys(REGISTRO_METRICHE).sort()).toEqual([...ATTIVE_NEL_CATALOGO].sort());
    for (const r of ALL_RECIPES) {
      const m = r.defaultConfig?.metric;
      if (m) expect([...ATTIVE_NEL_CATALOGO, ...SPENTE], r.label).toContain(m);
    }
  });

  it("il valore delle commesse non si chiama fatturato", () => {
    expect(nomeMetrica("revenue_total")).not.toMatch(/fattur/i);
    for (const r of ALL_RECIPES.filter((x) => x.defaultConfig?.metric === "revenue_total" || x.defaultConfig?.metric === "customers_top")) {
      expect(`${r.label} ${r.defaultConfig?.title ?? ""}`, r.label).not.toMatch(/fattur/i);
    }
  });

  it("le ricette chiedono solo scomposizioni che il catalogo ammette per il valore delle commesse", () => {
    for (const r of ALL_RECIPES.filter((x) => x.defaultConfig?.metric === "revenue_total")) {
      expect(["none", "month", "customer", "order_status", undefined]).toContain(r.defaultConfig?.breakdown);
    }
  });

  it("un aumento non è sempre una buona notizia", () => {
    expect(esitoVariazione("revenue_real", 12)).toBe("meglio");
    expect(esitoVariazione("revenue_real", -12)).toBe("peggio");
    expect(esitoVariazione("overdue_receivables", 12)).toBe("peggio");
    expect(esitoVariazione("payments_real", -12)).toBe("meglio");
    expect(esitoVariazione("orders_open", 12)).toBe("neutro");
    expect(esitoVariazione("revenue_real", 0.3)).toBe("uguale");
  });

  it("una fotografia a oggi non si confronta col periodo prima", () => {
    expect(confrontabile("cash_balance")).toBe(false);
    expect(seguePeriodo("pipeline_value")).toBe(false);
    expect(confrontabile("leads_new")).toBe(true);
  });
});

describe("formule dei KPI calcolati", () => {
  const caso = { lead: 100, fissati: 30, svolti: 24, contratti: 6, spesa: 1000 };
  const valori = {
    leads_new: caso.lead, appointments_count: caso.fissati, appointments_completed: caso.svolti,
    opportunities_won: caso.contratti, payments_real: caso.spesa,
  };
  const calcola = (f: string, v: Record<string, number | null> = valori) => calcolaFormula(leggiFormula(f), v);

  it("caso commerciale del capitolato", () => {
    expect(calcola("{payments_real} / {leads_new}")).toBe(10); // CPL
    expect(calcola("{appointments_count} / {leads_new} * 100")).toBe(30);
    expect(calcola("{appointments_completed} / {appointments_count} * 100")).toBe(80);
    expect(calcola("{opportunities_won} / {appointments_completed} * 100")).toBe(25);
    expect(calcola("{opportunities_won} / {leads_new} * 100")).toBe(6);
    expect(calcola("round({payments_real} / {opportunities_won}, 2)")).toBe(166.67);
  });

  it("caso contabile 1: totale, incassato, residuo", () => {
    const v = { imponibile: 10000, iva: 2200, incassato: 4000 };
    expect(calcola("{imponibile} + {iva}", v)).toBe(12200);
    expect(calcola("{imponibile} + {iva} - {incassato}", v)).toBe(8200);
  });

  it("precedenza, parentesi, meno unario, virgola decimale", () => {
    expect(calcola("2 + 3 * 4", {})).toBe(14);
    expect(calcola("(2 + 3) * 4", {})).toBe(20);
    expect(calcola("-2 * -3", {})).toBe(6);
    expect(calcola("1,5 × 2 ÷ 3", {})).toBe(1);
    expect(calcola("max(1, min(5, 3)) + abs(-2)", {})).toBe(5);
  });

  it("divisione per zero e dato mancante danno null, non zero", () => {
    expect(calcola("{opportunities_won} / {leads_new}", { opportunities_won: 3, leads_new: 0 })).toBeNull();
    expect(calcola("{opportunities_won} / {leads_new}", { opportunities_won: 3, leads_new: null })).toBeNull();
    expect(calcola("{leads_new} + 1", {})).toBeNull();
  });

  it("niente codice: solo numeri, metriche, operatori e quattro funzioni", () => {
    for (const cattiva of [
      "alert(1)", "{leads_new}; drop table x", "constructor", "{leads_new}.toString()", "a => a",
      "select 1", "{__proto__}", "{Leads}", "1 +", "(1 + 2", "{leads_new", "", "2 ** 3", "`x`", "eval(1)", "round(1; 2; 3)", "max(1,2)",
    ]) {
      expect(() => leggiFormula(cattiva), cattiva).toThrow();
    }
    expect(() => leggiFormula("(".repeat(60) + "1" + ")".repeat(60))).toThrow(/annidata/);
    expect(() => leggiFormula("{a1}+{a2}+{a3}+{a4}+{a5}+{a6}+{a7}")).toThrow(/al massimo/);
  });

  it("il controllo rifiuta una metrica che non è nel catalogo", () => {
    expect(controllaFormula("{leads_new} / {inventata}", ATTIVE_NEL_CATALOGO).ok).toBe(false);
    expect(controllaFormula("1 + 2", ATTIVE_NEL_CATALOGO).ok).toBe(false);
    const ok = controllaFormula("{opportunities_won} / {leads_new} * 100", ATTIVE_NEL_CATALOGO);
    expect(ok.ok).toBe(true);
    expect(ok.metriche).toEqual(["opportunities_won", "leads_new"]);
  });

  it("le formule pronte e quelle delle ricette sono valide e usano metriche attive", () => {
    const tutte = [
      ...FORMULE_PRONTE.map((f) => f.formula),
      ...ALL_RECIPES.map((r) => r.defaultConfig?.formula).filter((f): f is string => !!f),
    ];
    expect(tutte.length).toBeGreaterThan(5);
    for (const f of tutte) expect(controllaFormula(f, ATTIVE_NEL_CATALOGO).ok, f).toBe(true);
    expect(metricheDellaFormula(leggiFormula("{aa} + {aa} * {bb}"))).toEqual(["aa", "bb"]);
    expect(calcolaFormula(leggiFormula("round(10 / 3; 2)"), {})).toBe(3.33);
  });
});

describe("periodi e confronti", () => {
  const adesso = new Date("2026-12-18T10:30:00.000Z");

  it("un periodo chiuso finisce un attimo prima del successivo: il primo del mese dopo resta fuori", () => {
    const m = intervalloDelFiltro({ period: "last_month" }, adesso);
    expect(iso(m.from)).toBe("2026-11-01T00:00:00.000Z");
    expect(iso(m.to)).toBe("2026-11-30T23:59:59.999Z");
    const a = intervalloDelFiltro({ period: "last_year" }, adesso);
    expect(iso(a.from)).toBe("2025-01-01T00:00:00.000Z");
    expect(iso(a.to)).toBe("2025-12-31T23:59:59.999Z");
    const t = intervalloDelFiltro({ period: "last_quarter" }, adesso);
    expect(iso(t.from)).toBe("2026-07-01T00:00:00.000Z");
    expect(iso(t.to)).toBe("2026-09-30T23:59:59.999Z");
  });

  it("la settimana comincia di lunedì", () => {
    expect(iso(intervalloDelFiltro({ period: "this_week" }, adesso).from)).toBe("2026-12-14T00:00:00.000Z");
    expect(iso(intervalloDelFiltro({ period: "this_week" }, new Date("2026-12-20T23:00:00Z")).from)).toBe("2026-12-14T00:00:00.000Z");
  });

  it("«questo mese» si confronta con lo stesso tratto del mese scorso", () => {
    const c = intervalloDiConfronto({ period: "this_month" }, "prev_period", adesso);
    expect(iso(c.from)).toBe("2026-11-01T00:00:00.000Z");
    expect(iso(c.to)).toBe("2026-11-18T10:30:00.000Z");
  });

  it("il mese scorso si confronta col mese prima, intero", () => {
    const c = intervalloDiConfronto({ period: "last_month" }, "prev_period", adesso);
    expect(iso(c.from)).toBe("2026-10-01T00:00:00.000Z");
    expect(iso(c.to)).toBe("2026-10-31T23:59:59.999Z");
  });

  it("i periodi mobili scalano della propria lunghezza, senza sovrapporsi", () => {
    const ora = intervalloDelFiltro({ period: "last_30_days" }, adesso);
    const prima = intervalloDiConfronto({ period: "last_30_days" }, "prev_period", adesso);
    expect(prima.to.getTime()).toBe(ora.from.getTime() - 1);
    expect(ora.to.getTime() - ora.from.getTime()).toBe(prima.to.getTime() - prima.from.getTime());
  });

  it("anno prima, anche dal 29 febbraio e dal 31 marzo", () => {
    const c = intervalloDiConfronto({ period: "ytd" }, "prev_year", adesso);
    expect(iso(c.from)).toBe("2025-01-01T00:00:00.000Z");
    expect(iso(c.to)).toBe("2025-12-18T10:30:00.000Z");
    expect(iso(spostaMesi(new Date("2028-02-29T12:00:00Z"), -12))).toBe("2027-02-28T12:00:00.000Z");
    expect(iso(spostaMesi(new Date("2026-03-31T00:00:00Z"), -1))).toBe("2026-02-28T00:00:00.000Z");
    expect(iso(spostaMesi(new Date("2026-01-15T00:00:00Z"), -1))).toBe("2025-12-15T00:00:00.000Z");
  });

  it("un «al» a mano comprende tutto l'ultimo giorno", () => {
    expect(filtroNormalizzato({ period: "custom", from: "2026-11-01", to: "2026-11-30" })?.to).toBe("2026-11-30T23:59:59.999Z");
    expect(filtroNormalizzato({ period: "this_month" })).toEqual({ period: "this_month" });
    expect(filtroNormalizzato(null)).toBeNull();
    const c = intervalloDelFiltro({ period: "custom", from: "2026-11-01", to: "2026-11-30" }, adesso);
    expect(iso(c.to)).toBe("2026-11-30T23:59:59.999Z");
  });

  it("il filtro di confronto è un periodo a mano e tiene gli altri filtri", () => {
    const f = filtroDiConfronto({ period: "this_month", customer_id: "c1" }, "prev_period", adesso);
    expect(f).toMatchObject({ period: "custom", customer_id: "c1", from: "2026-11-01T00:00:00.000Z" });
  });
});

describe("filtro effettivo di un widget", () => {
  const w = (filter?: DashboardWidget["config"] extends infer C ? C extends { filter?: infer F } ? F : never : never): DashboardWidget =>
    ({ id: "w", type: "kpi_card", x: 0, y: 0, w: 3, h: 2, config: { metric: "leads_new", filter } });

  it("il periodo scelto da chi guarda vince su quello del widget", () => {
    expect(filtroEffettivo(w({ period: "ytd" }), { period: "this_month" }, { period: "last_month" }).period).toBe("last_month");
  });
  it("…tranne quando il widget è bloccato sul suo", () => {
    const f = filtroEffettivo(w({ period: "ytd", lockPeriod: true }), { period: "this_month" }, { period: "custom", from: "2026-01-01", to: "2026-01-31" });
    expect(f.period).toBe("ytd");
    expect(f.from).toBeUndefined();
    expect(f.to).toBeUndefined();
    expect("lockPeriod" in f).toBe(false);
  });
  it("senza scelte vale il periodo della dashboard", () => {
    expect(filtroEffettivo(w(), { period: "this_quarter" }, null).period).toBe("this_quarter");
  });
});
