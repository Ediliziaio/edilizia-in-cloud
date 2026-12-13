/**
 * Il registro unico dei campi personalizzati, letto dalla vista `v_campi_personalizzati_azienda`.
 * La vista legge coi permessi di chi chiede: quello che non si può vedere non arriva, senza errori.
 * Un database senza la vista (42P01 / PGRST205) non rompe la pagina: il registro resta vuoto.
 */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import type { CampoRegistro } from "@/lib/custom-fields/registroCampi";

// La vista non è ancora nei tipi generati dal database.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = () => supabase as any;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const VISTA_ASSENTE = new Set(["42P01", "PGRST205", "PGRST202"]);

export function useRegistroCampi(attivo = true) {
  const { effectiveCompany, user } = useAuth();
  const companyId = effectiveCompany?.id;
  const query = useQuery<CampoRegistro[]>({
    queryKey: ["registro-campi-personalizzati", companyId, user?.id],
    enabled: attivo && !!companyId && UUID.test(companyId ?? ""),
    staleTime: 60_000,
    retry: false,
    queryFn: async ({ signal }) => {
      const { data, error } = await db()
        .from("v_campi_personalizzati_azienda")
        .select("*")
        .eq("company_id", companyId)
        .order("provenienza")
        .order("nome")
        .abortSignal(signal);
      if (error) {
        if (VISTA_ASSENTE.has(error.code)) return [];
        throw error;
      }
      return (data ?? []).map((r: Record<string, unknown>) => ({
        ...r,
        opzioni: Array.isArray(r.opzioni) ? r.opzioni : [],
        obbligatorio: r.obbligatorio === true,
        archiviato: r.archiviato === true,
        documenti_con_valore: Number(r.documenti_con_valore ?? 0),
      })) as CampoRegistro[];
    },
  });
  return query;
}
