/**
 * Call Center sulle definizioni comuni (`@/lib/kpi/definizioniComuni`):
 * tassi sui totali, «nessun dato» al posto di 0, periodo sui giorni di calendario locali.
 */
process.env.TZ = "Europe/Rome";

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { endOfMonth, startOfMonth } from "date-fns";

import {
  aggregaKpiTeam,
  fasciaSoglie,
  giornoPeriodo,
  indicatori,
  percentuale,
  tassiOperatore,
  testoPercento,
} from "@/lib/reporting/callCenterNumeri";
import { buildCallCenterOperationalDiagnosis } from "@/lib/reporting/callCenterOperations";
import {
  buildAdsCallCenterReportRows,
  summarizeAdsCallCenterReportRows,
} from "@/lib/reporting/adsCallCenterReport";
import type { CallCenterKPI } from "@/hooks/useCallCenterReport";

const leggi = (percorso: string) => readFileSync(resolve(process.cwd(), percorso), "utf8");

function operatore(parziale: Partial<CallCenterKPI>): CallCenterKPI {
  return {
    operatore_id: "op",
    nome_operatore: "Operatore",
    email_operatore: "",
    lead_assegnati: 0,
    lead_lavorati: 0,
    pct_lead_lavorati: null,
    lead_contattati: 0,
    tasso_contatto: null,
    tentativi_totali: 0,
    tentativi_per_contatto: null,
    avg_speed_to_lead_min: null,
    median_speed_to_lead_min: null,
    pct_entro_5min: null,
    pct_entro_1ora: null,
    pct_oltre_24ore: null,
    appuntamenti_fissati: 0,
    tasso_app_su_contattati: null,
    tasso_app_su_assegnati: null,
    show_up_count: 0,
    tasso_show_up: null,
    durata_media_min: null,
    chiamate_per_giorno: 0,
    giorni_lavorati: 0,
    ...parziale,
  };
}

// Un operatore grande e uno piccolo: la media semplice dei loro tassi inganna.
const grande = operatore({
  operatore_id: "a",
  lead_assegnati: 200, lead_lavorati: 180, lead_contattati: 90, tentativi_totali: 400,
  appuntamenti_fissati: 30, show_up_count: 24,
  pct_lead_lavorati: 90, tasso_contatto: 50, tasso_app_su_contattati: 33.3, tasso_app_su_assegnati: 15, tasso_show_up: 80,
  avg_speed_to_lead_min: 10, median_speed_to_lead_min: 6, pct_entro_5min: 40, pct_entro_1ora: 90, pct_oltre_24ore: 2,
  durata_media_min: 4, chiamate_per_giorno: 40, giorni_lavorati: 20,
});
const piccolo = operatore({
  operatore_id: "b",
  lead_assegnati: 4, lead_lavorati: 2, lead_contattati: 2, tentativi_totali: 2,
  appuntamenti_fissati: 2, show_up_count: 0,
  pct_lead_lavorati: 50, tasso_contatto: 100, tasso_app_su_contattati: 100, tasso_app_su_assegnati: 50, tasso_show_up: 0,
  avg_speed_to_lead_min: 300, median_speed_to_lead_min: 300, pct_entro_5min: 0, pct_entro_1ora: 0, pct_oltre_24ore: 50,
  durata_media_min: 10, chiamate_per_giorno: 1, giorni_lavorati: 2,
});

describe("callCenterKpi: i tassi passano dalle definizioni comuni", () => {
  it("contatto comune sui lead, contatto del report sui lavorati: due numeri con due nomi", () => {
    const t = tassiOperatore(grande);
    expect(t.tasso_contatto).toBe(50); // 90 contattati su 180 lavorati
    expect(t.contattoSuiLead).toBe(45); // 90 contattati su 200 lead
    expect(t.tasso_app_su_assegnati).toBe(15); // fissaggio: 30 su 200 lead
    expect(t.tasso_show_up).toBe(80); // 24 presentati su 30 fissati
  });

  it("senza divisore il tasso è «nessun dato», non 0", () => {
    const t = tassiOperatore(operatore({ lead_assegnati: 5 }));
    expect(t.pct_lead_lavorati).toBe(0); // zero su un totale vero è uno zero vero
    expect(t.tasso_contatto).toBeNull(); // nessun lead lavorato
    expect(t.tasso_app_su_contattati).toBeNull();
    expect(t.tasso_show_up).toBeNull(); // nessun appuntamento fissato
    expect(t.tentativi_per_contatto).toBeNull();
    expect(percentuale(3, 0)).toBeNull();
    expect(testoPercento(null)).toBe("—");
    expect(testoPercento(0)).toBe("0%");
  });

  it("senza dato non c'è colore: né buono né scarso", () => {
    expect(fasciaSoglie(null, [50, 70])).toBeNull();
    expect(fasciaSoglie(0, [50, 70])).toBe("scarso");
    expect(fasciaSoglie(75, [50, 70])).toBe("buono");
    expect(fasciaSoglie(3, [5, 60], true)).toBe("buono");
    expect(fasciaSoglie(null, [5, 60], true)).toBeNull();
  });
});

describe("callCenterKpi: il team si calcola sui totali", () => {
  const team = aggregaKpiTeam([grande, piccolo])!;

  it("i tassi vengono dai conteggi sommati, non dalla media dei tassi", () => {
    expect(team.lead_assegnati).toBe(204);
    expect(team.tasso_contatto).toBe(50.5); // 92 su 182; la media dei tassi darebbe 75
    expect(team.pct_lead_lavorati).toBe(89.2); // 182 su 204; la media darebbe 70
    expect(team.tasso_show_up).toBe(75); // 24 su 32; la media darebbe 40
    expect(team.tasso_app_su_assegnati).toBe(15.7); // 32 su 204
    expect(team.tentativi_per_contatto).toBe(4.37); // 402 su 92
  });

  it("tempi e quote si pesano sui lead lavorati", () => {
    // (10×180 + 300×2) / 182 = 13,2 — la media semplice darebbe 155.
    expect(team.avg_speed_to_lead_min).toBe(13.2);
    expect(team.pct_entro_5min).toBe(39.6);
    // Durata pesata sui contattati: (4×90 + 10×2) / 92.
    expect(team.durata_media_min).toBe(4.1);
    expect(team.chiamate_per_giorno).toBe(41);
  });

  it("la mediana del team non si inventa dalle mediane degli operatori", () => {
    expect(team.median_speed_to_lead_min).toBeNull();
    expect(aggregaKpiTeam([grande, operatore({ operatore_id: "c" })])!.median_speed_to_lead_min).toBe(6);
  });

  it("un team senza lavoro non ha tassi a zero", () => {
    const vuoto = aggregaKpiTeam([operatore({}), operatore({ operatore_id: "z" })])!;
    expect(vuoto.tasso_contatto).toBeNull();
    expect(vuoto.tasso_show_up).toBeNull();
    expect(vuoto.avg_speed_to_lead_min).toBeNull();
    expect(vuoto.durata_media_min).toBeNull();
    expect(aggregaKpiTeam([])).toBeNull();
  });

  it("il report e la classifica usano l'aggregazione sui totali", () => {
    const report = leggi("src/components/reporting/callcenter/CallCenterReport.tsx");
    expect(report).toContain("aggregaKpiTeam");
    expect(report).not.toContain("withSpeed.length");
    const classifica = leggi("src/components/reporting/callcenter/OperatoriRanking.tsx");
    expect(classifica).toContain("aggregaKpiTeam");
    expect(classifica).not.toContain("teamAvg");
    const trend = leggi("src/components/reporting/callcenter/CallCenterTrendChart.tsx");
    expect(trend).toContain("tassoSuiTotali");
  });
});

describe("callCenterKpi: la diagnosi non punisce ciò che non si misura", () => {
  it("tassi mancanti non contano come zero nel punteggio", () => {
    // Tutti i lead lavorati in fretta, nessuno ancora contattato: appuntamenti su contattati non esiste.
    const d = buildCallCenterOperationalDiagnosis(operatore({
      lead_assegnati: 10, lead_lavorati: 10, pct_lead_lavorati: 100, tasso_contatto: 60,
      lead_contattati: 6, avg_speed_to_lead_min: 4, tasso_app_su_contattati: null,
    }));
    expect(d.healthScore).toBe(100);
    expect(d.actions.map((a) => a.key)).not.toContain("script");
  });

  it("senza prima chiamata misurata non c'è un'azione sui tempi", () => {
    const d = buildCallCenterOperationalDiagnosis(operatore({ lead_assegnati: 10, pct_lead_lavorati: 0 }));
    expect(d.actions.map((a) => a.key)).toEqual(["recover-unworked"]);
    expect(d.healthScore).toBe(0);
    expect(d.healthLabel).toBe("Critico");
  });
});

describe("callCenterKpi: lead delle campagne", () => {
  it("senza lead o senza chiamate misurate i tassi sono «nessun dato»", () => {
    const totali = summarizeAdsCallCenterReportRows([]);
    expect(totali.leads).toBe(0);
    expect(totali.contactRatePct).toBeNull();
    expect(totali.appointmentRatePct).toBeNull();
    expect(totali.calledRatePct).toBeNull();
    expect(totali.attemptsPerLead).toBeNull();
    expect(totali.avgSpeedToLeadMin).toBeNull();
    expect(totali.avgAnsweredDurationMin).toBeNull();

    const righe = buildAdsCallCenterReportRows({
      contacts: [{ id: "l1", created_at: "2026-05-01T08:00:00.000Z", source: "Meta Lead Ads", meta_campaign_id: "1" }],
      calls: [],
    });
    expect(righe[0].metrics.contactRatePct).toBe(0); // un lead, nessuna risposta: zero vero
    expect(righe[0].metrics.avgSpeedToLeadMin).toBeNull(); // mai chiamato: nessun tempo
  });

  it("il totale pesa i tempi sui campioni e i tassi sui lead", () => {
    const contatto = (id: string, campagna: string) => ({
      id, created_at: "2026-05-01T08:00:00.000Z", source: "Meta Lead Ads", meta_campaign_id: campagna,
    });
    const righe = buildAdsCallCenterReportRows({
      contacts: [contatto("a1", "A"), contatto("a2", "A"), contatto("a3", "A"), contatto("b1", "B")],
      calls: [
        { id: "c1", contact_id: "a1", outcome: "answered", started_at: "2026-05-01T08:10:00.000Z", duration_sec: 60 },
        { id: "c2", contact_id: "a2", outcome: "no_answer", started_at: "2026-05-01T08:10:00.000Z" },
        { id: "c3", contact_id: "a3", outcome: "no_answer", started_at: "2026-05-01T08:10:00.000Z" },
        { id: "c4", contact_id: "b1", outcome: "answered", started_at: "2026-05-01T09:40:00.000Z", duration_sec: 600 },
      ],
    });
    const totali = summarizeAdsCallCenterReportRows(righe);
    expect(totali.contactRatePct).toBe(50); // 2 su 4 lead; la media delle campagne darebbe 66,7
    expect(totali.avgSpeedToLeadMin).toBe(32.5); // (10×3 + 100) / 4; la media delle medie darebbe 55
  });
});

describe("callCenterKpi: il periodo del report è fatto di giorni di calendario italiani", () => {
  it("il primo del mese resta il primo del mese", () => {
    const oggi = new Date(2026, 11, 18, 10, 0, 0);
    const inizio = startOfMonth(oggi);
    // Il difetto: mezzanotte italiana, letta in UTC, è il giorno prima.
    expect(inizio.toISOString().slice(0, 10)).toBe("2026-11-30");
    expect(giornoPeriodo(inizio)).toBe("2026-12-01");
    expect(giornoPeriodo(endOfMonth(oggi))).toBe("2026-12-31");
    // D'estate (UTC+2) lo scarto è lo stesso.
    expect(giornoPeriodo(startOfMonth(new Date(2026, 6, 10)))).toBe("2026-07-01");
    expect(giornoPeriodo(new Date(2026, 11, 18, 0, 30))).toBe("2026-12-18");
  });

  it("l'hook del report non converte più le date in UTC", () => {
    const hook = leggi("src/hooks/useCallCenterReport.ts");
    expect(hook).not.toContain("toISOString().slice(0, 10)");
    expect(hook).toContain("giornoLocale");
  });
});

describe("callCenterKpi: dashboard", () => {
  it("gli indicatori senza attività restano «nessun dato»", () => {
    const i = indicatori({
      chiamate: 0, contatti_chiamati: 0, contatti_raggiunti: 0, giorni_attivi: 0, appuntamenti_fissati: 0,
      appuntamenti_annullati: 0, svolti_totale: 0, svolti_presentati: 0, svolti_assenti: 0, lead_assegnati: 0,
      lead_chiamati: 0, lead_con_appuntamento: 0, mediana_minuti: null, entro_5_min: 0,
    });
    expect(Object.values(i).every((v) => v === null)).toBe(true);
  });

  it("la variazione sui conteggi viene dalla definizione comune (base 0 = nessuna variazione)", () => {
    const pagina = leggi("src/pages/azienda/CallCenterDashboard.tsx");
    // 23/12/2026: la pagina è stata rifatta; la definizione comune resta la sola a dire di quanto è cambiato un numero.
    expect(pagina).toContain("variazionePercentuale(ora, era)");
    expect(pagina).toMatch(/import \{ variazionePercentuale \} from "@\/lib\/kpi\/definizioniComuni"/);
  });
});

describe("Chiamate al giorno sui giorni già passati", () => {
  it("conta dal lunedì al venerdì, estremi compresi", async () => {
    const { giorniLavorativi } = await import("@/lib/reporting/callCenterNumeri");
    expect(giorniLavorativi("2026-12-01", "2026-12-31")).toBe(23);
    expect(giorniLavorativi("2026-12-01", "2026-12-03")).toBe(3);
    expect(giorniLavorativi("2026-12-05", "2026-12-06")).toBe(0); // sabato e domenica
  });

  it("a mese appena iniziato divide per i giorni passati, non per tutto il mese", async () => {
    const { conChiamateAlGiorno } = await import("@/lib/reporting/callCenterNumeri");
    const righe = [{ tentativi_totali: 90, chiamate_per_giorno: 4.1 }];
    // 1–3 dicembre: tre giorni lavorativi → 30 al giorno (il database dava 90 / 21 = 4,3)
    expect(conChiamateAlGiorno(righe, "2026-12-01", "2026-12-31", "2026-12-03")[0].chiamate_per_giorno).toBe(30);
    // periodo tutto nel passato: i 23 giorni lavorativi del mese
    expect(conChiamateAlGiorno(righe, "2026-12-01", "2026-12-31", "2027-02-10")[0].chiamate_per_giorno).toBe(3.9);
    // periodo nel futuro: non tocca niente
    expect(conChiamateAlGiorno(righe, "2027-01-01", "2027-01-31", "2026-12-18")[0].chiamate_per_giorno).toBe(4.1);
  });
});

