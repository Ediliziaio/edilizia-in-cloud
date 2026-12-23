/** Le quattro schede del Cruscotto: nome, indirizzo, icona e chi le vede. Un elenco solo per cornice, libreria e modelli. */
import { HardHat, Headphones, LayoutGrid, TrendingUp, type LucideIcon } from "lucide-react";
import type { Permissions } from "@/hooks/usePermissions";
import type { IdScheda } from "@/lib/cruscotto/pannelli";

export interface SchedaCruscotto {
  id: IdScheda;
  label: string;
  url: string;
  icon: LucideIcon;
  permesso: "canViewCruscotto" | "canViewDashboard" | "canViewMarketingDashboard" | "canViewCallcenterDashboard";
  /** I suoi numeri seguono il periodo scelto: altrimenti il comando non c'è. */
  conPeriodo: boolean;
  /** Dal telefono `/azienda` apre le Attività (AziendaIndex): offrirla porterebbe altrove. */
  soloComputer?: boolean;
}

export const SCHEDE: readonly SchedaCruscotto[] = [
  { id: "economico", label: "Economico", url: "/azienda/cruscotto/aziendale", icon: LayoutGrid, permesso: "canViewCruscotto", conPeriodo: true },
  { id: "operativo", label: "Operativo", url: "/azienda", icon: HardHat, permesso: "canViewDashboard", conPeriodo: false, soloComputer: true },
  { id: "marketing", label: "Marketing", url: "/azienda/marketing", icon: TrendingUp, permesso: "canViewMarketingDashboard", conPeriodo: true },
  { id: "call-center", label: "Call center", url: "/azienda/call-center", icon: Headphones, permesso: "canViewCallcenterDashboard", conPeriodo: true },
];

/** Le quattro pagine e quelle create: nel menu è accesa la stessa voce. */
export function nelCruscotto(pathname: string): boolean {
  const qui = pathname.replace(/\/+$/, "");
  return qui === "/azienda/cruscotto" || SCHEDE.some((s) => s.url === qui);
}

/** Le aree che chi guarda può vedere: vale per le schede e per i blocchi dentro una dashboard creata. */
export function areeVisibili(p: Pick<Permissions, "isAdmin" | "isLoading" | SchedaCruscotto["permesso"]>): Set<IdScheda> {
  return new Set(p.isLoading ? [] : SCHEDE.filter((s) => p.isAdmin || p[s.permesso]).map((s) => s.id));
}
