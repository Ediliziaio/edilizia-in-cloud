import type { ReactNode } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useFontiPrezzi } from "@/lib/planimetrie/fontiPrezzi";
import type { FontiPrezzi, TipoLavorazione } from "@/lib/planimetrie/prezziProposti";

// Listino e prezzario si caricano interi: basta che ci sia qualcosa da cercare.
const TIPI: readonly TipoLavorazione[] = ["pavimento"];

/** Dà alle finestre dell'editor gli stessi prezzi della scheda e del computo. Si monta solo quando la finestra è aperta. */
export function ConPrezziAzienda({ attivo, children }: { attivo: boolean; children: (fonti?: FontiPrezzi) => ReactNode }) {
  const { effectiveCompany } = useAuth();
  const { fonti } = useFontiPrezzi(effectiveCompany?.id, TIPI, attivo);
  return <>{children(attivo ? fonti : undefined)}</>;
}
