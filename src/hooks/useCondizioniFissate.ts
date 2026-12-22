/** La versione delle condizioni con cui il preventivo è partito, se ne ha una (22/12/2026). */
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { leggiCondizioniPreventivo } from "@/lib/condizioni/letturaPreventivo";
import { versioneFissata, type ModelloArchivio } from "../../supabase/functions/_shared/condizioniArchivio";

export function useCondizioniFissate(origine: unknown): ModelloArchivio | null {
  const { effectiveCompany } = useAuth();
  const azienda = effectiveCompany?.id;
  const v = versioneFissata(origine);
  const { data } = useQuery({
    queryKey: ["condizioni-fissate", azienda, v?.modello_id, v?.versione],
    enabled: !!azienda && !!v,
    staleTime: 5 * 60_000,
    queryFn: async () => (await leggiCondizioniPreventivo(azienda!, origine))?.fissata ?? null,
  });
  return v ? data ?? null : null;
}
