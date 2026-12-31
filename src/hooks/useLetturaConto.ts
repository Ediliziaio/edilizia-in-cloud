import { useCallback, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { fonteConto, statoLetturaConto } from "@/lib/orders/statoLetturaConto";

export function useLetturaConto(ordine?: string, azienda?: string | null) {
  const client = useQueryClient();
  const subscribe = useCallback((notify: () => void) => {
    if (!ordine || !azienda) return () => {};
    const unsubscribe = client.getQueryCache().subscribe(event => {
      if (event.type !== "observerResultsUpdated" && fonteConto(event.query.queryKey, ordine, azienda)) notify();
    });
    window.addEventListener("offline", notify);
    window.addEventListener("online", notify);
    return () => {
      unsubscribe();
      window.removeEventListener("offline", notify);
      window.removeEventListener("online", notify);
    };
  }, [client, ordine, azienda]);
  const stato = useSyncExternalStore(subscribe, () => !ordine || !azienda ? "pronto" :
    !navigator.onLine ? "offline" : statoLetturaConto(client, ordine, azienda));
  const aggiorna = () => client.invalidateQueries({
    predicate: q => !!ordine && !!azienda && fonteConto(q.queryKey, ordine, azienda),
  });
  return { stato, aggiorna };
}
