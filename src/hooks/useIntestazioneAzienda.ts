import { useQuery } from "@tanstack/react-query";
import { useAnagraficaAzienda } from "@/hooks/useAnagraficaAzienda";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { leggiSchedaAzienda, type AziendaIntestazione } from "@/lib/contabilita/documentoContabile";

/**
 * La testata delle stampe contabili: l'anagrafica fiscale oppure, quando manca o chi stampa non la può leggere
 * (lo studio esterno: lì stanno anche le chiavi dello SDI), nome, partita IVA e sede della scheda azienda.
 * Senza, il libro giornale usciva con la testata vuota.
 */
export function useIntestazioneAzienda(): AziendaIntestazione {
  const companyId = useEffectiveCompanyId();
  const anagrafica = useAnagraficaAzienda();
  const scheda = useQuery({
    queryKey: ["intestazione-azienda", companyId],
    enabled: !!companyId && !!anagrafica.isFetched && !anagrafica.data,
    queryFn: () => leggiSchedaAzienda(companyId!),
    staleTime: 5 * 60 * 1000,
  });
  return anagrafica.data ?? scheda.data ?? {};
}
