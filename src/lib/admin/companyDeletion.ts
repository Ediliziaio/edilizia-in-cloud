import type { QueryClient } from "@tanstack/react-query";
import { edgeErrorMessage } from "@/lib/edgeFunctionError";
import { queryKeys } from "@/lib/queryKeys";
/** The existing server still owns backup, authorization and reversible deletion. */
export async function requestCompanyDeletion(companyId: string, invoke: () => PromiseLike<{ data: unknown; error: unknown }>): Promise<void> {
  if (!companyId.trim()) throw new Error("Azienda non disponibile: aggiorna la scheda prima di riprovare.");
  const { data, error } = await invoke();
  if (error) throw new Error(await edgeErrorMessage(error, "Cancellazione non confermata: verifica l’elenco prima di riprovare."));
  const result = data as { success?: unknown; ok?: unknown; error?: unknown } | null;
  if (result?.error != null) throw new Error(typeof result.error === "string" && result.error ? result.error : "Risposta di cancellazione non valida: verifica l’elenco prima di riprovare.");
  if (result?.success !== true || result.ok === false) throw new Error("Il server non ha confermato la cancellazione. Verifica l’elenco prima di riprovare.");
}
const companyListKeys = [
  queryKeys.admin.companiesFull, ["admin-companies-summary"], ["admin-company-quick-enter"],
  ["admin-home-aziende"], ["admin-home-soldi"], ["admin-briefing-operativo"],
  queryKeys.admin.revenueIntelligence(), queryKeys.admin.companiesUserCounts,
  queryKeys.admin.companiesOrderStats, queryKeys.admin.companiesLastAccess,
];
/** Cancel stale reads before clearing their cached rows; never alters company data. */
export async function refreshAfterCompanyDeletion(client: QueryClient, companyId: string): Promise<void> {
  await Promise.all([...companyListKeys, queryKeys.companyDetail.detail(companyId)].map(queryKey => client.cancelQueries({ queryKey })));
  client.setQueryData(queryKeys.companyDetail.detail(companyId), null);
  await Promise.all(companyListKeys.map(queryKey => client.resetQueries({ queryKey })));
}
