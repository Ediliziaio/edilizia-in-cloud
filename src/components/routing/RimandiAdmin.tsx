/** Gli indirizzi delle pagine superadmin unite il 26/12/2026: portano alla scheda giusta di quella che le ha raccolte. */
import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";

/** I vecchi indirizzi di Report e Sales OS, con la scheda che chiedevano. */
export function RimandoAndamento({ da }: { da: "report" | "sales-os" }) {
  const params = new URLSearchParams(useLocation().search);
  const tab = params.get("tab");
  if (da === "sales-os" || tab === "oggi") {
    params.delete("tab");
    params.set("sezione", "previsioni");
    if (da === "sales-os" && tab) params.set("vista", tab);
  } else if (!tab && !params.has("sezione")) params.set("sezione", "riepilogo");
  return <Navigate to={`/admin/marketing/dashboard?${params}`} replace />;
}

/** Dove sono finite le schede che non stanno più qui. Prima del permesso: ognuna ha quello della sua pagina. */
const ALTROVE: Record<string, string> = { sync: "/admin/salute?tab=sync", alert: "/admin/salute", audit: "/admin/impostazioni/audit" };

export function RimandoOperazioni({ children }: { children: ReactNode }) {
  const params = new URLSearchParams(useLocation().search);
  const via = ALTROVE[params.get("tab") ?? ""];
  if (!via) return <>{children}</>;
  const registro = params.get("registro");
  return <Navigate to={via + (registro && via.includes("tab=sync") ? `&registro=${encodeURIComponent(registro)}` : "")} replace />;
}
