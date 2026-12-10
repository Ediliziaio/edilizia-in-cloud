/**
 * I percorsi stradali dei giri della Programmazione (26/11/2026).
 *
 * Una sola chiave di cache per giro (i punti nell'ordine), condivisa fra le viste:
 *  - la Mappa li CHIEDE (`chiedi: true`) alla edge mappa-operativa → HERE senza
 *    traffico, con tetto giornaliero e cache di un giorno sul server;
 *  - Persone e Giorno li LEGGONO soltanto (`chiedi: false`): se la mappa li ha già
 *    presi usano la strada vera, altrimenti la stima in linea d'aria. Aprire
 *    quelle viste non consuma mai HERE (Florin: «HERE solo quando si apre la mappa»).
 */
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useQueries } from "@tanstack/react-query";
import { servizioMappa } from "@/components/calendar/mappa/servizio";
import type { Punto } from "@/lib/programmazione/giornata";
import type { PercorsoStradale } from "../../shared/mappa-operativa/calcoli";

export const chiaveStrada = (companyId: string | null, punti: Punto[], authority: readonly unknown[] = []) =>
  ["programmazione", "strada", companyId, ...authority, punti.map((x) => `${x.lat.toFixed(5)},${x.lng.toFixed(5)}`).join(";")] as const;

export function useStradeGiri(companyId: string | null, giri: Punto[][], { chiedi }: { chiedi: boolean }) {
  const auth = useAuth();
  const permissions = usePermissions();
  const allowed = !!companyId && auth.effectiveCompany?.id === companyId && !!auth.user?.id && !permissions.isLoading && !permissions.loadError && permissions.canViewCalendar && permissions.canViewOrders;
  const authority = [auth.user?.id, auth.viewAsUserId, auth.viewAsRole, JSON.stringify(permissions)];
  const results = useQueries({
    queries: giri.map((punti, index) => ({
      queryKey: chiaveStrada(companyId, punti, authority),
      enabled: chiedi && allowed && index < 10 && punti.length >= 2 && punti.length <= 25,
      staleTime: 30 * 60_000,
      gcTime: 60 * 60_000,
      retry: false,
      meta: { silent: true },
      queryFn: async ({ signal }: { signal: AbortSignal }) => {
        const result = await servizioMappa<PercorsoStradale>(companyId!, "lavori", { azione: "percorso", punti, profilo: "auto" }, signal);
        signal.throwIfAborted();
        return result;
      },
    })),
  });
  return results.map(result => !allowed || result.isError ? { ...result, data: undefined as PercorsoStradale | undefined } : result);
}
