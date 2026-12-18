import { useQuery } from "@tanstack/react-query";
import type { AvvioSicurezza } from "@/hooks/useAvvioSicurezza";
import { useAvviiSicurezzaAzienda } from "@/hooks/useAvvioSicurezza";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { usePermissions } from "@/hooks/usePermissions";
import { chiavePsc, leggiPscAzienda } from "@/hooks/usePscCommessa";
import { avvioConPscDisponibile } from "@/lib/sicurezza/posIter";

export interface AvviiPerElencoPos {
  /** Le due letture sono arrivate: prima di allora l'elenco non mostra nessun bollino (né verde né giallo). */
  pronto: boolean;
  errore: boolean;
  riprova: () => void;
  /** L'Avvio sicurezza della commessa, come lo vede l'editor: senza PSC se il file non è più fra quelli della commessa. */
  avvioDi: (orderId: string) => AvvioSicurezza | null;
}

/**
 * L'Avvio sicurezza di tutte le commesse per l'elenco dei POS: due letture in tutto (decisioni e file dei PSC),
 * non una per riga. È la stessa lettura dell'editor (`useAvvioSicurezza` + `usePscCommessa`), fatta per l'azienda.
 */
export function useAvviiPerElencoPos(): AvviiPerElencoPos {
  const companyId = useEffectiveCompanyId() ?? "";
  const p = usePermissions();
  const abilitato = !!companyId && !!p.canViewSicurezzaCantiere;
  const avvii = useAvviiSicurezzaAzienda(companyId, abilitato);
  const psc = useQuery({
    queryKey: [...chiavePsc, "azienda", companyId],
    enabled: abilitato,
    refetchOnWindowFocus: true,
    queryFn: () => leggiPscAzienda(companyId),
  });
  return {
    pronto: avvii.isSuccess && psc.isSuccess,
    errore: avvii.isError || psc.isError,
    riprova: () => { void avvii.refetch(); void psc.refetch(); },
    avvioDi: (orderId) => avvioConPscDisponibile(avvii.data?.[orderId], psc.data?.filter((f) => f.order_id === orderId)),
  };
}
