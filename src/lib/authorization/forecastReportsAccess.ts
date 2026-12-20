import { consultazioneNegata } from "./consultazioniAccess";
import type { Permissions } from "@/hooks/usePermissions";
import type { AuthorizationResult } from "../../../shared/authorization/types";

export const FORECAST_ACTIONS = { view: "can_view_forecast.1", scenarios: "can_view_forecast.2" } as const;
export const REPORTS_ACTIONS = { view: "can_view_financial_reports.1", detail: "can_view_financial_reports.2", export: "can_view_financial_reports.3" } as const;

type Facts = Pick<Permissions, "canViewForecast" | "canViewFinancialReports" | "isLoading" | "actionPolicyInvalid">;
type Decide = (id: string, legacyAllowed: boolean) => AuthorizationResult;

/** Previsionale: la scheda «Scenari» richiede anche .2. Report finanziari: dettaglio (.2) ed esportazione (.3) sono distinti. */
export function forecastReportsAuthorization(p: Facts, decide: Decide) {
  const ok = (id: string, legacy: boolean) => !p.isLoading && !p.actionPolicyInvalid && decide(id, legacy).allowed;
  const forecast = ok(FORECAST_ACTIONS.view, p.canViewForecast);
  const reports = ok(REPORTS_ACTIONS.view, p.canViewFinancialReports);
  return {
    forecast,
    scenarios: forecast && ok(FORECAST_ACTIONS.scenarios, p.canViewForecast),
    reports,
    reportDetail: reports && ok(REPORTS_ACTIONS.detail, p.canViewFinancialReports),
    reportExport: reports && ok(REPORTS_ACTIONS.export, p.canViewFinancialReports),
  };
}

/** Il previsionale e la tesoreria hanno già il loro accesso nativo.
 * Entrambi i CSV contengono anche i singoli movimenti e le controparti. */
export function esportazioneMovimentiConsentita(p: Pick<Permissions, "isAdmin" | "isLoading" | "actionPolicy" | "actionPolicyInvalid">) {
  return !p.isLoading && !p.actionPolicyInvalid &&
    !consultazioneNegata(p, REPORTS_ACTIONS.detail) && !consultazioneNegata(p, REPORTS_ACTIONS.export);
}
