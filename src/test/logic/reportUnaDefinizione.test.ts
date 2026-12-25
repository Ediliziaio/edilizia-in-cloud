/** Vendite, lead delle campagne e appuntamenti contati allo stesso modo in ogni report (25/12/2026). */
import { describe, expect, it } from "vitest";
import { piattaformaDelContatto } from "@/lib/ads/crmAttribution";
import { isSalesAppointment, type CommercialAppointmentRow, type CommercialOpportunityRow } from "@/lib/reporting/commercialPerformanceReport";
import { valoreVendite, venditeDelPeriodo } from "@/lib/reporting/commercialTrend";
import { buildSalesOSCommandActions } from "@/pages/azienda/marketing/SalesOSDashboard";

const trattativa = (o: Partial<CommercialOpportunityRow>) => ({ id: "o", status: "won", value: 1000, won_at: "2026-12-10T10:00:00Z", ...o }) as CommercialOpportunityRow;
const da = new Date("2026-12-01T00:00:00Z"), a = new Date("2026-12-31T23:59:59Z");

describe("una sola definizione", () => {
  it("la vendita è la trattativa vinta nel periodo, anche senza preventivo collegato", () => {
    const vendite = venditeDelPeriodo([trattativa({ id: "1" }), trattativa({ id: "2", won_at: "2026-11-30T10:00:00Z" }), trattativa({ id: "3", status: "open" }), trattativa({ id: "4", won_at: null })], da, a);
    expect(vendite.map((v) => v.id)).toEqual(["1"]);
    expect(valoreVendite(vendite)).toBe(100_000);
  });

  it("se un importo è riservato il totale non c'è: non è una somma a metà", () => {
    expect(valoreVendite([trattativa({}), trattativa({ value_visible: false })])).toBeNull();
    expect(valoreVendite([])).toBe(0);
  });

  it("il contatto da campagna: Google scritto a mano sì, scheda Google e passaparola no", () => {
    expect(piattaformaDelContatto({ source: "Google Ads" })).toBe("google");
    expect(piattaformaDelContatto({ source: "Facebook" })).toBe("meta");
    expect(piattaformaDelContatto({ gclid: "x" })).toBe("google");
    expect(piattaformaDelContatto({ source: "Google Maps" })).toBeNull();
    expect(piattaformaDelContatto({ source: "Passaparola" })).toBeNull();
    expect(piattaformaDelContatto(null)).toBeNull();
  });

  it("consegne e inizi lavori non sono appuntamenti di vendita", () => {
    const app = (x: Partial<CommercialAppointmentRow>) => isSalesAppointment({ id: "a", ...x } as CommercialAppointmentRow);
    expect(app({ appointment_type: "sopralluogo" })).toBe(true);
    expect(app({ appointment_type: "consegna" })).toBe(false);
    expect(app({ appointment_type: "inizio_lavori" })).toBe(false);
    expect(app({ appointment_type: "sopralluogo", order_id: "commessa" })).toBe(false);
  });
});

describe("cosa fare adesso", () => {
  const base = { azioniScadute: 0, staleCount: 0, criticalStalledCount: 0, topLeadName: null as string | null, topLeadScore: 0, hasUsefulLeadScore: null as boolean | null, weightedForecast: 100, activeQuotesValue: 0, activeQuotesCount: 0 };
  it("le azioni scadute vengono prima di tutto", () => {
    const azioni = buildSalesOSCommandActions({ ...base, azioniScadute: 15, staleCount: 2 });
    expect(azioni.map((x) => x.key)).toEqual(["azioni-scadute", "stalled"]);
    expect(azioni[0]).toMatchObject({ gravita: "urgente", valori: { n: 15 } });
  });
  it("contatti non arrivati: non dice che manca il punteggio", () => {
    expect(buildSalesOSCommandActions(base)).toEqual([]);
    expect(buildSalesOSCommandActions({ ...base, hasUsefulLeadScore: false }).map((x) => x.key)).toEqual(["lead-scoring"]);
  });
});
