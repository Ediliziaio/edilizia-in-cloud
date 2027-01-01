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
    predicate: ({ queryKey: k }) => !!ordine && !!azienda && (
      fonteConto(k, ordine, azienda) ||
      (k[0] === "order-stime-a-finire" && k[1] === ordine) ||
      (k[0] === "economics" && k[1] === "company-structure" && k[2] === azienda) ||
      ((k[0] === "commessa-consumi-acquisti" || k[0] === "commessa-margini-settimana") && k[1] === azienda && k[2] === ordine)
    ),
  });
  return { stato, aggiorna };
}
