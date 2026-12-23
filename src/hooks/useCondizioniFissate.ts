/** La versione delle condizioni con cui il preventivo è partito, se ne ha una (22/12/2026). */
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { useCondizioniArchivio } from "@/hooks/useCondizioniArchivio";
import { leggiCondizioniPreventivo } from "@/lib/condizioni/letturaPreventivo";
import { versioneFissata, type ModelloArchivio } from "../../supabase/functions/_shared/condizioniArchivio";

export function useCondizioniFissate(origine: unknown): ModelloArchivio | null {
  const { effectiveCompany } = useAuth();
  const azienda = effectiveCompany?.id;
  const archivio = useCondizioniArchivio();
  const v = versioneFissata(origine);
  const { data } = useQuery({
    queryKey: ["condizioni-fissate", azienda, v?.modello_id, v?.versione],
    enabled: !!azienda && !!v,
    staleTime: 5 * 60_000,
    queryFn: async () => (await leggiCondizioniPreventivo(azienda!, origine))?.fissata ?? null,
  });
  // Appena scelta dall'elenco è la versione di oggi: c'è già, senza aspettare la rilettura.
  const diOggi = v ? archivio.modelli.find((m) => m.id === v.modello_id && m.versione === v.versione) : undefined;
  return v ? data ?? diOggi ?? null : null;
}
