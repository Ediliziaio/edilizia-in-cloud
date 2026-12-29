import type { QueryClient } from "@tanstack/react-query";

// L’elenco unificato usa una cache separata da quella del modulo FV.
export function invalidaElencoPreventiviFv(client: QueryClient, companyId: string | null) {
  if (companyId) {
    void client.invalidateQueries({ queryKey: ["unified-prev-fv", companyId], exact: true });
  }
}
