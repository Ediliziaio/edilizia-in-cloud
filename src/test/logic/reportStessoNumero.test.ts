/**
 * Stesso periodo, stessi dati: lo stesso numero in ogni scheda della Reportistica (25/12/2026).
 *
 * Prima la stessa azienda leggeva 0 € in «CRM e vendite», 77.900 € nel riquadro delle campagne e 317.200 € in «Venditori».
 * Qui si passano le stesse righe a tutte le schede che contano nell'app. «Oggi» e «Venditori» contano nel database: di
 * quelle si controlla che la regola scritta nella migrazione sia la stessa.
 */
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildAdsCallCenterReportRows, summarizeAdsCallCenterReportRows } from "@/lib/reporting/adsCallCenterReport";
import { buildAdsSalesReportRows, summarizeAdsSalesReportRows } from "@/lib/reporting/adsSalesReport";
import { buildCallCenterOperationalDiagnosis, type CallCenterOperationalInput } from "@/lib/reporting/callCenterOperations";
import { buildFunnelConversion, buildSourceBreakdown, gruppiVolumi, percorsoLead } from "@/lib/reporting/commercialAnalytics";
import type { CommercialAppointmentRow, CommercialContactRow, CommercialOpportunityRow } from "@/lib/reporting/commercialPerformanceReport";
import { buildCommercialTrend } from "@/lib/reporting/commercialTrend";
import { appuntamentoDiVendita, COSA_CONTA, piattaformaDelContatto, valoreVendite, venditeDelPeriodo } from "@/lib/reporting/definizioniReport";

const da = new Date("2026-12-01T00:00:00Z"), a = new Date("2026-12-31T22:00:00Z");
const contacts = [
  { id: "meta", source: "Facebook", created_at: "2026-12-02T09:00:00Z" },
  { id: "google", source: "Google", created_at: "2026-12-03T09:00:00Z" },
  { id: "google2", source: "Google Ads", created_at: "2026-12-04T09:00:00Z" },
] as CommercialContactRow[];
const opportunities = [
  { id: "o1", contact_id: "meta", status: "won", value: 1000, won_at: "2026-12-10T10:00:00Z", created_at: "2026-12-05T10:00:00Z" },
  { id: "o2", contact_id: "google", status: "won", value: 2500.5, won_at: "2026-12-20T10:00:00Z", created_at: "2026-12-06T10:00:00Z" },
  { id: "vecchia", contact_id: "google", status: "won", value: 9000, won_at: "2026-11-20T10:00:00Z", created_at: "2026-11-06T10:00:00Z" },
  { id: "senza-data", contact_id: "meta", status: "won", value: 7000, won_at: null, created_at: "2026-12-06T10:00:00Z" },
  { id: "aperta", contact_id: "google2", status: "open", value: 5000, created_at: "2026-12-06T10:00:00Z" },
] as CommercialOpportunityRow[];
const incontro = (id: string, contact_id: string, x: Partial<CommercialAppointmentRow> = {}) =>
  ({ id, contact_id, calendar_id: "cal", status: "confermato", appointment_date: "2026-12-08", ...x }) as CommercialAppointmentRow;
const appointments = [
  incontro("a1", "meta"), incontro("a2", "google", { status: "no_show" }), incontro("a3", "google2"),
  incontro("annullato", "meta", { status: "annullato" }), incontro("spostato", "meta", { status: "riprogrammato" }),
  incontro("consegna", "google", { appointment_type: "consegna" }), incontro("cantiere", "google", { order_id: "commessa" }),
  incontro("senza-calendario", "google", { calendar_id: null }),
];

const vendite = venditeDelPeriodo(opportunities, da, a);
const righe = { contacts, appointments, quotes: [] as never[], orders: [] as never[], vendite };
// Le trattative arrivano al riquadro delle campagne come le legge `useAdsSalesReport`: le vinte sono quelle del periodo.
const campagne = summarizeAdsSalesReportRows(buildAdsSalesReportRows({ contacts, appointments, costs: [], opportunities: [...opportunities.filter((o) => o.status !== "won"), ...vendite] }));
const chiamate = summarizeAdsCallCenterReportRows(buildAdsCallCenterReportRows({ contacts, appointments, calls: [] }));

describe("lo stesso numero in ogni scheda", () => {
  it("vendite e venduto: numeri in alto, andamento, fonti e campagne", () => {
    const andamento = buildCommercialTrend(righe, { from: da, to: a, granularity: "month" });
    const fonti = buildSourceBreakdown(contacts, [], vendite);
    expect(vendite.length).toBe(2);
    expect([andamento.reduce((n, p) => n + p.vinte, 0), fonti.reduce((n, f) => n + f.vinti, 0), campagne.won]).toEqual([2, 2, 2]);
    expect(valoreVendite(vendite)).toBe(350_050);
    expect([andamento.reduce((n, p) => n + (p.fatturatoCents ?? NaN), 0), fonti.reduce((n, f) => n + (f.fatturatoCents ?? NaN), 0), campagne.revenueCents]).toEqual([350_050, 350_050, 350_050]);
  });

  it("un importo riservato: «—» in tutte, mai zero", () => {
    const nascoste = vendite.map((o, i) => (i ? o : { ...o, value: null, value_visible: false }));
    const totali = summarizeAdsSalesReportRows(buildAdsSalesReportRows({ contacts, appointments, costs: [], opportunities: nascoste }));
    expect(valoreVendite(nascoste)).toBeNull();
    expect([totali.revenueCents, totali.roas, totali.won]).toEqual([null, null, 2]);
  });

  it("contatti da campagne: «CRM e vendite», Meta, Google e «Call center»", () => {
    const attesi = contacts.filter((c) => piattaformaDelContatto(c)).length;
    expect(attesi).toBe(3);
    expect([campagne.leads, chiamate.leads]).toEqual([3, 3]);
  });

  it("appuntamenti: percorso, volumi, campagne e chiamate", () => {
    expect(appointments.filter(appuntamentoDiVendita).map((x) => x.id)).toEqual(["a1", "a2", "a3"]);
    expect([percorsoLead(righe).appuntamentiTotali, buildFunnelConversion(righe).appuntamentiTotali, gruppiVolumi(righe)[1].length, campagne.appointments, chiamate.appointments]).toEqual([3, 3, 3, 3, 3]);
  });
});

describe("«Oggi» e «Venditori» seguono la stessa regola nel database", () => {
  const cartella = "supabase/migrations/";
  // Solo le migrazioni delle vendite: rileggere tutta la cartella a ogni prova costa minuti su un disco carico.
  const testi = readdirSync(cartella).filter((f) => /vendit|vendor|sales_os/.test(f) && f.endsWith(".sql")).sort().reverse().map((f) => readFileSync(cartella + f, "utf8"));
  const ultima = (nome: string) => testi.find((s) => new RegExp(`create or replace function public\\.${nome}\\b`, "i").test(s))!;
  it("la vendita è la trattativa vinta, datata dal giorno in cui è stata vinta", () => {
    const sql = ultima("vendite_opportunita").replace(/\s+/g, " ");
    expect(sql).toMatch(/o\.status = 'won' and o\.won_at >= \(p_da::timestamp at time zone 'Europe\/Rome'\)/i);
    for (const f of ["get_vendor_kpi_per_agent", "get_sales_velocity"]) expect(ultima(f)).toContain("vendite_opportunita(");
  });
  it("gli appuntamenti: la proposta esclude gli stessi tipi dell'app", () => {
    const sql = readFileSync("docs/migrazioni-proposte/vendite_appuntamenti_solo_commerciali.sql", "utf8");
    const elenco = sql.match(/not in \(\s*('blocked'[^)]*)\)/i)![1].match(/'[^']+'/g)!.map((x) => x.slice(1, -1));
    expect(elenco.length).toBeGreaterThan(5);
    for (const tipo of elenco) expect(appuntamentoDiVendita(incontro("x", "meta", { appointment_type: tipo }))).toBe(false);
  });
});

describe("«niente da fare» solo se è vero", () => {
  const sano = { lead_assegnati: 40, lead_lavorati: 40, pct_lead_lavorati: 100, lead_contattati: 30, tasso_contatto: 75, tentativi_totali: 80, tentativi_per_contatto: 2, avg_speed_to_lead_min: 3, median_speed_to_lead_min: 3, pct_entro_5min: 90, pct_entro_1ora: 95, pct_oltre_24ore: 0, appuntamenti_fissati: 12, tasso_app_su_contattati: 40, tasso_app_su_assegnati: 30, show_up_count: 11, tasso_show_up: 92, durata_media_min: 4, chiamate_per_giorno: 50, giorni_lavorati: 5 } as CallCenterOperationalInput;
  it("con un richiamo scaduto il call center non è «sotto controllo»", () => {
    expect(buildCallCenterOperationalDiagnosis(sano).actions.map((x) => x.key)).toEqual(["protect-system"]);
    expect(buildCallCenterOperationalDiagnosis(sano, 2).actions.map((x) => x.key)).toEqual(["richiami-scaduti"]);
  });
  it("una sola chiamata lenta non basta per un giudizio sui tempi", () => {
    const uno = { ...sano, lead_assegnati: 1, lead_lavorati: 1, lead_contattati: 1, avg_speed_to_lead_min: 500 };
    expect(buildCallCenterOperationalDiagnosis(uno).actions.map((x) => x.key)).not.toContain("speed-sla");
  });
  it("ogni scheda dice cosa conta", () => {
    for (const f of ["src/components/reporting/crm-sales/CrmSalesReportPanel.tsx", "src/components/reporting/ads-sales/AdsSalesReportPanel.tsx", "src/components/reporting/ads-callcenter/AdsCallCenterReportPanel.tsx", "src/components/reporting/callcenter/CallCenterReport.tsx", "src/components/reporting/venditori/VenditoriPerformanceReport.tsx", "src/pages/azienda/marketing/SalesOSDashboard.tsx"])
      expect(readFileSync(f, "utf8"), f).toContain("<CosaConta voci=");
    expect(Object.values(COSA_CONTA).every((x) => x.endsWith("."))).toBe(true);
  });

  it("la salute delle trattative non chiama «in salute» chi ha un'azione scaduta", () => {
    const salute = readFileSync("src/components/opportunities/DealHealthOverview.tsx", "utf8");
    expect(salute).toContain("next_action_date");
    expect(salute).toContain("c[scaduta && health.status === 'healthy' ? 'at_risk' : health.status]++");
  });
});
