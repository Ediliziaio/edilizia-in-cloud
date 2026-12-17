import type { Permissions } from "@/hooks/usePermissions";

/**
 * Chi registra in contabilità e nell'IVA: l'amministratore dell'azienda e lo studio con delega
 * operativa. È la stessa regola del server (contabilita_puo_scrivere); chi legge soltanto vede
 * tutto senza comandi che verrebbero rifiutati.
 */
export function puoScrivereContabilita(
  p: Pick<Permissions, "isAdmin" | "solaLettura"> & Partial<Pick<Permissions, "isLoading" | "studioOperativo">>,
): boolean {
  return (p.isAdmin || p.studioOperativo === true) && !p.solaLettura && !p.isLoading;
}
