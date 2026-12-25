import { readCompanySegments, withCompanySegments } from "@/lib/admin/savedCompanyViews";
import { EMPTY_FILTERS } from "@/hooks/superadmin/useCompanyFilters";

export type ClientView = "all" | "follow" | "trial" | "trial_expiring" | "no_payment" | "stripe_issue" | "inactive"
  | "paying" | "complimentary" | "free_plan" | "suspended" | "expired";

const PER_INCASSO = ["stripe_issue", "paying", "complimentary", "free_plan"] as const;
const PER_STATO = ["suspended", "expired"] as const;

/** Ordine utile di una vista, usato solo se non se n'è scelto un altro. */
const ORDINE_VISTA: Partial<Record<ClientView, string>> = { trial_expiring: "trial", inactive: "lastAccess" };

const giorniProva = (params: URLSearchParams) => readCompanySegments(params.get("segments"))?.trialExpiringDays ?? null;

export function clientView(params: URLSearchParams): ClientView | null {
  const attive: ClientView[] = [];
  const status = params.get("status") || "all";
  const health = params.get("health") || "all";
  const perStato = PER_STATO.find(s => s === status);
  if (status !== "all" && status !== "trial" && !perStato) return null;
  if (health !== "all" && health !== "attenzione") return null;
  if (status === "trial") attive.push(giorniProva(params) === 7 ? "trial_expiring" : "trial");
  if (perStato) attive.push(perStato);
  if (health === "attenzione") attive.push("follow");
  if (params.get("noPayment") === "1") attive.push("no_payment");
  const incasso = PER_INCASSO.find(v => v === params.get("revenue"));
  if (incasso) attive.push(incasso);
  if (params.get("inactive") === "1") attive.push("inactive");
  // Due condizioni insieme non sono nessuna delle viste pronte.
  return attive.length > 1 ? null : attive[0] ?? "all";
}

/** Cambia vista e lascia com'erano ricerca, ordinamento e altri filtri. */
export function changeClientView(params: URLSearchParams, view: ClientView) {
  const precedente = clientView(params);
  let next = new URLSearchParams(params);
  for (const chiave of ["status", "health", "noPayment", "inactive"]) next.delete(chiave);
  if (PER_INCASSO.some(v => v === next.get("revenue"))) next.delete("revenue");
  const segmenti = readCompanySegments(next.get("segments")) ?? EMPTY_FILTERS;
  next = withCompanySegments(next, { ...segmenti, trialExpiringDays: view === "trial_expiring" ? 7 : null });
  const ordinePrecedente = precedente && ORDINE_VISTA[precedente];
  if (ordinePrecedente && next.get("sort") === ordinePrecedente && next.get("dir") === "asc") { next.delete("sort"); next.delete("dir"); }

  if (view === "trial" || view === "trial_expiring") next.set("status", "trial");
  if (view === "follow") next.set("health", "attenzione");
  if (view === "no_payment") next.set("noPayment", "1");
  if (PER_INCASSO.some(v => v === view)) next.set("revenue", view);
  if (PER_STATO.some(v => v === view)) next.set("status", view);
  if (view === "inactive") next.set("inactive", "1");
  const ordine = ORDINE_VISTA[view];
  if (ordine && !next.has("sort")) { next.set("sort", ordine); next.set("dir", "asc"); }
  return next;
}

export function clientDetailHref(id: string, search: string, tab?: string) {
  const params = new URLSearchParams();
  if (search) params.set("list", search);
  if (tab) params.set("tab", tab);
  return `/admin/aziende/${encodeURIComponent(id)}${params.size ? `?${params}` : ""}`;
}

export function clientListHref(search: string | null) {
  if (!search || search.length > 8000) return "/admin/aziende";
  const params = new URLSearchParams(search);
  // The destination is always the local client list, never a supplied URL.
  return `/admin/aziende?${params}`;
}
