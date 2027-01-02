import { useCallback, useMemo, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { fonteConto, osservaConto } from "@/lib/orders/statoLetturaConto";

export function useLetturaConto(ordine?: string, azienda?: string | null) {
  const client = useQueryClient();
  const conto = useMemo(() => ordine && azienda ? osservaConto(client, ordine, azienda) : null,
    [client, ordine, azienda]);
  const subscribe = useCallback((notify: () => void) => {
    if (!conto) return () => {};
    // React Query può aggiungere una fonte durante il render della commessa.
    // Aggreghiamo gli eventi nello stesso turno, senza notificare dopo lo smontaggio.
    let attivo = true;
    let inCoda = false;
    const unsubscribe = conto.subscribe(() => {
      if (inCoda) return;
      inCoda = true;
      queueMicrotask(() => {
        inCoda = false;
        if (attivo) notify();
      });
    });
    window.addEventListener("offline", notify);
    window.addEventListener("online", notify);
    return () => {
      attivo = false;
      unsubscribe();
      window.removeEventListener("offline", notify);
      window.removeEventListener("online", notify);
    };
  }, [conto]);
  const stato = useSyncExternalStore(subscribe, () => !conto ? "pronto" :
    !navigator.onLine ? "offline" : conto.stato());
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
