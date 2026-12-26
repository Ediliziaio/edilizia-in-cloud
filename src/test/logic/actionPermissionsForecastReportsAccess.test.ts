import { esportazioneMovimentiConsentita } from "@/lib/authorization/forecastReportsAccess";
import { describe, expect, it } from "vitest";
import { FORECAST_ACTIONS, REPORTS_ACTIONS, forecastReportsAuthorization } from "@/lib/authorization/forecastReportsAccess";

const base = { canViewForecast: true, canViewFinancialReports: true, isLoading: false, actionPolicyInvalid: false };
const decideWith = (denied: string[]) => (id: string, legacy: boolean) => ({ allowed: legacy && !denied.includes(id) }) as never;

describe("previsionale e report finanziari", () => {
  it("senza regole tutto resta come prima", () => {
    expect(forecastReportsAuthorization(base, decideWith([]))).toEqual({ forecast: true, scenarios: true, reports: true, reportDetail: true, reportExport: true });
  });
  it("il no sugli scenari toglie solo gli scenari", () => {
    expect(forecastReportsAuthorization(base, decideWith([FORECAST_ACTIONS.scenarios]))).toMatchObject({ forecast: true, scenarios: false, reports: true });
  });
  it("il no sulla consultazione toglie anche gli scenari", () => {
    expect(forecastReportsAuthorization(base, decideWith([FORECAST_ACTIONS.view]))).toMatchObject({ forecast: false, scenarios: false });
  });
  it("il no sull'esportazione lascia vedere i report", () => {
    expect(forecastReportsAuthorization(base, decideWith([REPORTS_ACTIONS.export]))).toMatchObject({ reports: true, reportDetail: true, reportExport: false });
  });
  it("il no sul dettaglio lascia consultazione ed esportazione", () => {
    expect(forecastReportsAuthorization(base, decideWith([REPORTS_ACTIONS.detail]))).toMatchObject({ reports: true, reportDetail: false, reportExport: true });
  });
  it("senza il permesso vecchio nessuna regola concede; durante il caricamento niente", () => {
    expect(forecastReportsAuthorization({ ...base, canViewForecast: false }, decideWith([])).scenarios).toBe(false);
    expect(forecastReportsAuthorization({ ...base, isLoading: true }, decideWith([])).reports).toBe(false);
  });
});

it.each(Object.values(REPORTS_ACTIONS))("CSV dettagliati con diniego %s", id => {
  const p = { isAdmin: false, isLoading: false, actionPolicyInvalid: false };
  expect(esportazioneMovimentiConsentita(p)).toBe(true);
  expect(esportazioneMovimentiConsentita({ ...p, isLoading: true })).toBe(false);
  expect(esportazioneMovimentiConsentita({ ...p, actionPolicy: {
    version: 1, actions: { [id]: { decision: "deny", scope: "company" } },
  } })).toBe(false);
});
