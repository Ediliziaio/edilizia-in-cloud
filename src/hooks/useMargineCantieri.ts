/**
 * La lettura dietro `marginiCantieri` (23/12/2026): economia e costo previsto delle commesse
 * degli ultimi dodici mesi e dei cantieri aperti, una volta sola per numero, elenco e avvisi.
 */
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { useCruscottoWorkOrders } from "@/hooks/useCruscottoWorkOrders";
import { eAperto } from "@/lib/comeStiamoAndando";
import type { OrdineMarginalitaRow } from "@/lib/commesse/scostamenti";
import { marginiCantieri } from "@/lib/cruscotto/marginiCantieri";
import { leggiEconomiaCommesse } from "@/lib/economiaCommesse";
import { leggiCostoPrevistoCommesse } from "@/lib/orders/costoPrevistoCommesse";

type Lavori = NonNullable<ReturnType<typeof useCruscottoWorkOrders>["data"]>;

export function useMargineCantieri({ companyId, commesseAnno, lavori, soglia, attivo }: {
  companyId: string | null | undefined;
  commesseAnno: readonly string[];
  lavori: Lavori;
  /** Margine minimo dell'azienda; 0 = non impostato. */
  soglia: number;
  /** Falso senza il permesso sui margini, o finché le commesse non sono lette. */
  attivo: boolean;
}) {
  const aperti = useMemo(() => lavori.filter((l) => eAperto(l)).map((l) => l.id), [lavori]);
  const ids = useMemo(() => [...new Set([...commesseAnno, ...aperti])].sort(), [commesseAnno, aperti]);
  const lettura = useQuery({
    queryKey: ["cruscotto-margine-cantieri", companyId, ids],
    enabled: attivo && !!companyId && ids.length > 0,
    staleTime: 2 * 60_000,
    queryFn: async ({ signal }) => {
      const [righe, previsti] = await Promise.all([
        leggiEconomiaCommesse<OrdineMarginalitaRow>(ids, { companyId: companyId!, signal }),
        leggiCostoPrevistoCommesse(ids),
      ]);
      return { righe, previsti };
    },
  });
  const margini = useMemo(() => (lettura.data ? marginiCantieri({
    ...lettura.data,
    anno: new Set(commesseAnno),
    aperti: new Set(aperti),
    finite: new Set(lavori.filter((l) => l.work_state === "completed").map((l) => l.id)),
    soglia,
  }) : null), [lettura.data, commesseAnno, aperti, lavori, soglia]);

  return { margini, caricando: lettura.isLoading, errore: lettura.error, riprova: lettura.refetch };
}
