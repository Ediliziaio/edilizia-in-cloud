import { useAuth } from "@/contexts/AuthContext";
import { useHrSiteReferences } from "@/hooks/useHrSiteReferences";

export interface SedeCampo {
  id: string;
  nome: string | null;
}

/** Le sedi attive dell'azienda (magazzino, ufficio…): luoghi da cui si può iniziare la giornata. */
export function useCampoSedi() {
  const { profile } = useAuth();
  const companyId = profile?.company_id ?? null;
  return useHrSiteReferences("clock", { companyId });
}
