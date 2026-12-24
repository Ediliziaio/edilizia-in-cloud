import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { contractWorkflowProfile } from "@/lib/orders/contractPreparation";
import { letturaImpostazioniAvvio } from "@/lib/orders/impostazioniAvvio";

/** Opt-in aziendale: nessun nome, settore o contenuto del PDF abilita il profilo. */
export function useContractWorkflowProfile() {
  const { effectiveCompany } = useAuth();
  // Sta nella stessa riga delle impostazioni di avvio: è la stessa lettura, non una seconda.
  return useQuery({
    ...letturaImpostazioniAvvio(effectiveCompany?.id),
    select: (impostazioni) => contractWorkflowProfile(impostazioni.profiloContratto),
  });
}
