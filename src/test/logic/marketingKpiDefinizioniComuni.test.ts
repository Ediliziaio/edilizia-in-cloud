// Dashboard Marketing e reportistica vendite sulle definizioni comuni
// (`src/lib/kpi/definizioniComuni.ts`), tappa 3 dell'audit del 18/12/2026.
// Ogni blocco tiene ferma una correzione: se torna il comportamento vecchio
// (0% senza base, +100% da zero, media dei tassi, «Chiusi» sempre 0, lettura
// tagliata a 1.000 righe) uno di questi diventa rosso.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { calcDelta, formatValue } from "@/components/marketing/dashboard/utils";
import {
  fatturatoMedioTeam,
  ritornoFonte,
  roasTesto,
  scostamentoDallaMedia,
  showRateRiga,
  showRateTeamDalleRighe,
  tassiDashboard,
  tassoTestoDashboard,
  vinteSuChiuseRiga,
} from "@/components/marketing/dashboard/tassiDashboard";
import { getConversioniColor } from "@/components/marketing/dashboard/SemaforoMarketing";
import { calcScore } from "@/components/marketing/dashboard/SaluteCommerciale";
import { pct } from "@/components/marketing/dashboard/PercorsoLead";
import { variazionePercento } from "@/lib/reporting/variazioneKpi";
import { variazionePercentuale } from "@/lib/kpi/definizioniComuni";
import { buildCommercialPerformanceReport, preventivoAccettato } from "@/lib/reporting/commercialPerformanceReport";
import { buildSourceBreakdown } from "@/lib/reporting/commercialAnalytics";
import { buildPeriodComparison } from "@/lib/reporting/commercialTrend";
import { aggregateTeamKPI } from "@/lib/reporting/venditoriRegole";
import { leggiReport } from "@/lib/reporting/reportRows";
import { aBlocchi } from "@/components/reporting/facebook-ads/CRMFunnelSection";
import { tassoMese } from "@/components/reporting/venditori/VenditoriTrend";
import type { VendorKPI } from "@/hooks/useVendorReport";

const sorgente = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

describe("marketingKpi — variazione: una regola sola", () => {
  it("calcDelta con base 0 non dà +100%: nessuna variazione", () => {
    expect(calcDelta(12, 0)).toBeNull();
    expect(calcDelta(0, 0)).toBeNull();
    expect(calcDelta(null, 10)).toBeNull();
    expect(calcDelta(10, null)).toBeNull();
  });

  it("calcDelta è la variazione comune, arrotondata e col verso", () => {
    expect(calcDelta(120, 100)).toEqual({ value: 20, direction: "up" });
    expect(calcDelta(75, 100)).toEqual({ value: 25, direction: "down" });
    expect(calcDelta(100, 100)).toEqual({ value: 0, direction: "flat" });
    for (const [ora, prima] of [[120, 100], [3, 7], [50, 200]] as const) {
      expect(calcDelta(ora, prima)!.value).toBe(Math.abs(Math.round(variazionePercentuale(ora, prima)!)));
    }
  });

  it("variazionePercento delega: stessa percentuale, e da zero niente verde", () => {
    expect(variazionePercento(120, 100)).toEqual({ testo: "▲ +20% vs periodo precedente", buona: true });
    expect(variazionePercento(5, 0)?.buona).toBeNull();
    expect(variazionePercento(5, 0)?.testo).not.toMatch(/%/);
    // base negativa: il verso è quello reale (da −100 a −50 si migliora)
    expect(variazionePercento(-50, -100)).toEqual({ testo: "▲ +50% vs periodo precedente", buona: true });
  });

  it("il confronto periodi della reportistica: base 0 = null", () => {
    const vuoto = { contacts: [] as never[], quotes: [] as never[], vendite: [] as never[] };
    const pieno = { contacts: [{ id: "c1", created_at: "2026-12-01T10:00:00Z" }], quotes: [] as never[], vendite: [] as never[] };
    const lead = buildPeriodComparison(pieno, vuoto).find((m) => m.key === "lead");
    expect(lead?.deltaPct).toBeNull();
  });
});

describe("marketingKpi — tassi senza base: «nessun dato», non 0%", () => {
  const vuoto = {
    leads_new: 0, appointments_set: 0, appointments_done: 0, appointments_no_show: 0, show_rate: 0,
    contracts_won: 0, opps_won: 0, contracts_lost: 0, close_rate: 0, revenue: 0, avg_ticket: 0,
    total_spend: 0, calls_total: 0, calls_answered: 0, contact_rate: 0,
  };

  it("senza appuntamenti con l'esito, opportunità chiuse, chiamate o vendite tutto è null", () => {
    const t = tassiDashboard(vuoto);
    expect(t.showRateEsitati).toBeNull();
    expect(t.vinteSuChiuse).toBeNull();
    expect(t.rispostaChiamate).toBeNull();
    expect(t.ticketMedio).toBeNull();
    expect(t.comuni.tassoFissaggio).toBeNull();
    expect(t.comuni.costoPerLead).toBeNull();
    expect(tassiDashboard(undefined).showRateEsitati).toBeNull();
  });

  it("uno 0% vero resta 0: tre no-show su tre, due perse su due", () => {
    const t = tassiDashboard({ ...vuoto, appointments_no_show: 3, contracts_lost: 2 });
    expect(t.showRateEsitati).toBe(0);
    expect(t.vinteSuChiuse).toBe(0);
  });

  it("con la base, il numero è quello del database (non si ricalcola)", () => {
    const t = tassiDashboard({
      ...vuoto, leads_new: 100, appointments_set: 30, appointments_done: 24, appointments_no_show: 6, show_rate: 80,
      contracts_won: 6, opps_won: 6, contracts_lost: 18, close_rate: 25, revenue: 60000, avg_ticket: 10000,
      total_spend: 1000, calls_total: 50, calls_answered: 20, contact_rate: 40,
    });
    expect(t.showRateEsitati).toBe(80);
    expect(t.vinteSuChiuse).toBe(25);
    expect(t.rispostaChiamate).toBe(40);
    expect(t.ticketMedio).toBe(10000);
    // i tassi col denominatore comune, dal caso di prova di definizioniComuni
    expect(t.comuni.tassoFissaggio).toBe(30);
    expect(t.comuni.showRate).toBe(80);
    expect(t.comuni.tassoChiusura).toBe(25);
    expect(t.comuni.costoPerLead).toBe(10);
    expect(t.comuni.roas).toBe(60);
    expect(t.comuni.roi).toBeNull(); // senza margine non c'è ROI
  });

  it("le schede scrivono «—» e non colorano", () => {
    expect(formatValue(null, "percent")).toBe("—");
    expect(formatValue(null, "currency")).toBe("—");
    expect(formatValue(0, "percent")).toBe("0%");
    expect(tassoTestoDashboard(null)).toBe("—");
    expect(tassoTestoDashboard(33.36, 1)).toBe("33.4%");
    expect(pct(3, 0)).toBeNull();
    expect(pct(1, 3)).toBe(33);
  });

  it("il semaforo: un tasso che manca non fa rosso né verde", () => {
    expect(getConversioniColor(null, null)).toBe("yellow");
    expect(getConversioniColor(null, 30)).toBe("yellow");
    expect(getConversioniColor(80, null)).toBe("yellow");
    expect(getConversioniColor(40, null)).toBe("red");
    expect(getConversioniColor(80, 20)).toBe("green");
  });

  it("la salute commerciale: senza esiti e senza chiuse le due voci sono neutre", () => {
    const base = { leadsNew: 10, staleLeads: 0, pipelineValue: 1000, pipelineDeclining: false, revenue: 0, contractsWon: 0, appointmentsDone: 0, appointmentsSet: 4 };
    // 25 (lead) + 12 + 12 (neutre) + 25 (pipeline); prima era 25 + 0 + 0 + 25
    expect(calcScore({ ...base, showRate: null, closeRate: null })).toBe(74);
    expect(calcScore({ ...base, showRate: 0, closeRate: 0 })).toBe(50);
  });

  it("il trend venditori: un mese senza base non ha un tasso", () => {
    expect(tassoMese(0, 0)).toBeNull();
    expect(tassoMese(null, 5)).toBeNull();
    expect(tassoMese(0, 5)).toBe(0);
    expect(tassoMese(40, 5)).toBe(40);
  });

  it("i preventivi: senza emessi il tasso di accettazione è null", () => {
    const r = buildCommercialPerformanceReport({ contacts: [], appointments: [], quotes: [], opportunities: [], orders: [] });
    expect(r.quotes.acceptanceRate).toBeNull();
  });
});

describe("marketingKpi — niente medie di medie", () => {
  const righe = [
    { revenue: 90000, appointments_done: 80, show_rate: 80, close_rate: 30, contracts_lost: 14 },
    { revenue: 10000, appointments_done: 1, show_rate: 100, close_rate: 100, contracts_lost: 0 },
    { revenue: 0, appointments_done: 0, show_rate: 0, close_rate: 0, contracts_lost: 0 },
  ];

  it("lo show rate del team pesa sugli appuntamenti con un esito", () => {
    // 80 svolti su 100 esitati + 1 su 1 → 81/101 = 80,2%; la media dei tassi era 60%
    expect(showRateTeamDalleRighe(righe)).toBeCloseTo(80.198, 2);
    expect(showRateTeamDalleRighe([])).toBeNull();
  });

  it("la riga senza base non mostra 0%", () => {
    expect(showRateRiga(righe[2])).toBeNull();
    expect(vinteSuChiuseRiga(righe[2])).toBeNull();
    expect(vinteSuChiuseRiga({ close_rate: 0, contracts_lost: 3 })).toBe(0);
    expect(vinteSuChiuseRiga(righe[0])).toBe(30);
  });

  it("fatturato medio e scostamento: senza media niente «0%»", () => {
    expect(fatturatoMedioTeam(righe)).toBeCloseTo(33333.33, 1);
    expect(fatturatoMedioTeam([])).toBeNull();
    expect(scostamentoDallaMedia(50000, 0)).toBeNull();
    expect(scostamentoDallaMedia(150, 100)).toBe(50);
  });

  it("la tabella non fa più la media dei tassi delle righe", () => {
    const s = sorgente("src/components/marketing/dashboard/DashboardSalesTable.tsx");
    expect(s).not.toMatch(/reduce\([^)]*close_rate/);
    expect(s).not.toMatch(/reduce\([^)]*show_rate/);
  });

  it("il margine per fonte è pesato sul valore dei preventivi", () => {
    const contatti = [{ id: "c1", source: "Meta" }];
    const preventivi = [
      { id: "q1", contact_id: "c1", total: 100000, margine_totale_percentuale: 10 },
      { id: "q2", contact_id: "c1", total: 1000, margine_totale_percentuale: 50 },
    ];
    const fonte = buildSourceBreakdown(contatti, preventivi, []).find((r) => r.source === "Meta");
    // (10×100.000 + 50×1.000) / 101.000 = 10,4; la media semplice dava 30
    expect(fonte?.marginePct).toBe(10.4);
  });

  it("il totale team dei venditori si ricompone dai conteggi", () => {
    const riga = (o: Partial<VendorKPI>) => ({
      agent_id: "a", nome_agente: "A", email_agente: "", opp_totali: 0, opp_vinte: 0, opp_perse: 0, opp_aperte: 0,
      tasso_chiusura: null, tasso_conversione: null, fatturato_generato: 0, importo_medio_chiusura: 0, pipeline_valore: 0,
      fatturato_perso: 0, appuntamenti_fissati: 0, appuntamenti_effettuati: 0, appuntamenti_no_show: 0, tasso_show_up: null,
      tasso_app_to_opp: null, tasso_app_to_close: null, avg_giorni_chiusura: 0, avg_giorni_chiusura_perse: 0,
      min_giorni_chiusura: 0, max_giorni_chiusura: 0, nuovi_contatti: 0, ...o,
    }) as VendorKPI;
    const team = aggregateTeamKPI([
      riga({ opp_vinte: 9, opp_perse: 1, tasso_chiusura: 90, fatturato_generato: 90000, avg_giorni_chiusura: 10 }),
      riga({ opp_vinte: 1, opp_perse: 9, tasso_chiusura: 10, fatturato_generato: 30000, avg_giorni_chiusura: 50 }),
      riga({}),
    ]);
    expect(team?.tasso_chiusura).toBe(50); // 10 su 20, non la media di 90, 10 e «0»
    expect(team?.tasso_show_up).toBeNull();
    expect(team?.importo_medio_chiusura).toBe(12000);
    expect(team?.avg_giorni_chiusura).toBe(14); // (10×9 + 50×1) / 10
  });
});

describe("marketingKpi — ROAS, non ROI, quando c'è solo il fatturato", () => {
  it("valore venduto ÷ spesa è un moltiplicatore; il ROI resta null senza margine", () => {
    const r = ritornoFonte(30000, 10000, 200, 4);
    expect(r.roas).toBe(3);
    expect(r.costoPerLead).toBe(50);
    expect(r.costoPerVendita).toBe(2500);
    expect(r.roi).toBeNull();
    expect(roasTesto(r.roas)).toBe("3,0×");
  });

  it("senza spesa non c'è ritorno", () => {
    expect(ritornoFonte(30000, 0, 200, 4).roas).toBeNull();
    expect(roasTesto(null)).toBe("—");
  });

  it("la scheda Fonti non chiama più ROI un rapporto sul fatturato", () => {
    const s = sorgente("src/components/marketing/dashboard/tabs/TabFonti.tsx");
    expect(s).toMatch(/>ROAS<\/TableHead>/);
    expect(s).not.toMatch(/>ROI<\/TableHead>/);
    expect(s).not.toMatch(/valore_vinto - spesa/);
  });
});

describe("marketingKpi — «Chiusi» del funnel Meta", () => {
  it("accettata e convertita sono preventivi accettati; gli stati al maschile non esistono", () => {
    expect(preventivoAccettato({ status: "accettata" })).toBe(true);
    expect(preventivoAccettato({ status: "convertita" })).toBe(true);
    expect(preventivoAccettato({ status: "inviata", signed_at: "2026-12-01T10:00:00Z" })).toBe(true);
    for (const stato of ["bozza", "inviata", "rifiutata", "scaduta"]) expect(preventivoAccettato({ status: stato })).toBe(false);
  });

  it("il funnel usa la regola comune e non cerca più «accettato»/«firmato»", () => {
    const s = sorgente("src/components/reporting/facebook-ads/CRMFunnelSection.tsx");
    expect(s).toMatch(/preventivoAccettato\(q\)/);
    expect(s).not.toMatch(/=== "accettato"/);
    expect(s).not.toMatch(/=== "firmato"/);
  });

  it("il report commerciale conta i convertiti senza firma fra gli accettati", () => {
    const r = buildCommercialPerformanceReport({
      contacts: [], appointments: [], opportunities: [], orders: [],
      quotes: [
        { id: "q1", status: "convertita", total: 1000, created_at: "2026-12-01T10:00:00Z", sent_at: "2026-12-01T10:00:00Z" },
        { id: "q2", status: "inviata", total: 1000, created_at: "2026-12-01T10:00:00Z", sent_at: "2026-12-01T10:00:00Z" },
      ],
    });
    expect(r.quotes.accepted).toBe(1);
    expect(r.quotes.acceptanceRate).toBe(50);
  });

  it("gli id dei contatti vanno a blocchi: una richiesta sola fino a 200", () => {
    expect(aBlocchi(Array.from({ length: 200 }, (_, i) => i))).toHaveLength(1);
    expect(aBlocchi(Array.from({ length: 450 }, (_, i) => i)).map((b) => b.length)).toEqual([200, 200, 50]);
    expect(aBlocchi([])).toEqual([]);
  });
});

describe("marketingKpi — lettura completa oltre le 1.000 righe", () => {
  // La lettura a pagine è quella comune della reportistica (`leggiReport`, blocchi da 500).
  const BLOCCO = 500;
  const tabella = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i }));
  const lettore = (righe: Array<{ id: number }>, chiamate: Array<[number, number]>) => (da: number, a: number) => {
    chiamate.push([da, a]);
    return Promise.resolve({ data: righe.slice(da, a + 1), error: null });
  };

  it("sotto il blocco fa una richiesta sola, come prima", async () => {
    const chiamate: Array<[number, number]> = [];
    const righe = await leggiReport(lettore(tabella(420), chiamate));
    expect(righe).toHaveLength(420);
    expect(chiamate).toEqual([[0, BLOCCO - 1]]);
  });

  it("2.300 righe: cinque blocchi, tutte lette (prima si fermava a 1.000 in silenzio)", async () => {
    const chiamate: Array<[number, number]> = [];
    const righe = await leggiReport(lettore(tabella(2300), chiamate));
    expect(righe).toHaveLength(2300);
    expect(new Set(righe.map((r) => r.id)).size).toBe(2300);
    expect(chiamate).toHaveLength(5);
  });

  it("oltre le 5.000 righe non si ferma: niente dato tagliato in silenzio", async () => {
    const chiamate: Array<[number, number]> = [];
    const righe = await leggiReport(lettore(tabella(5500), chiamate));
    expect(righe).toHaveLength(5500);
    expect(chiamate).toHaveLength(Math.ceil(5501 / BLOCCO));
  });

  it("una lettura fallita non diventa «zero righe» muto: l'errore arriva alla pagina", async () => {
    await expect(leggiReport(() => Promise.resolve({ data: null, error: { message: "boom" } }))).rejects.toEqual({ message: "boom" });
    await expect(leggiReport(() => Promise.resolve({ data: null, error: null }))).rejects.toThrow(/incompleta/);
  });

  it("l'hook non chiede più un .limit() che PostgREST taglia", () => {
    const s = sorgente("src/hooks/useCommercialPerformanceReport.ts");
    expect(s).not.toMatch(/^[^/*]*\.limit\(/m); // nel codice, non nei commenti
    expect(s.match(/leggiReport(<[^>]*>)?\(\(da, a\) => q\.range\(da, a\)\)/g)).toHaveLength(5); // una per tabella
    expect(s).not.toMatch(/catch\s*\{\s*return \[\]/); // un errore non diventa un elenco vuoto
  });
});
