import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { leggiPagine } from "@/lib/preventivi/hubAnalisi";
import { statoDocumentoModulo } from "@/lib/preventivi/faseCommerciale";

type Riga = { fv_progetto_id: string | null; created_at: string };

/** Chi può leggere le richieste di firma (regola del database). Agli altri tornano vuote, senza errore. */
const LEGGONO_LE_FIRME = ["company_admin", "company_staff", "super_admin"];

/**
 * I preventivi fotovoltaici mandati al cliente per la firma, con la data dell'ultima richiesta (22/12/2026).
 * Il fotovoltaico non ha un documento in «quotes»: «emesso» dice solo che il PDF è pronto, l'invio è questa richiesta.
 * `ignota`: non si sa (non ancora letta, errore, ruolo che non la vede): allora non si afferma né «pronto» né «inviato».
 * `inCaricamento`: solo il primo tentativo. Se fallisce, chi aspetta va avanti senza le firme, e `errore` lo dice subito.
 */
export function useFirmeFvRichieste(companyId: string | null | undefined, progettoId?: string | null) {
  const { userRoles } = useAuth();
  const leggibile = !!userRoles?.some((r) => LEGGONO_LE_FIRME.includes(r));
  const lettura = useQuery({
    queryKey: ["fv-firme-richieste", companyId, progettoId ?? "tutte"],
    enabled: leggibile && !!companyId && progettoId !== null,
    queryFn: async () => {
      const righe = await leggiPagine((from, to) => {
        const base = supabase.from("signature_requests").select("fv_progetto_id, created_at")
          .eq("company_id", companyId!).not("fv_progetto_id", "is", null).neq("status", "cancelled");
        return (progettoId ? base.eq("fv_progetto_id", progettoId) : base)
          .order("created_at").order("id").range(from, to);
      });
      return new Map((righe as Riga[]).map((r) => [r.fv_progetto_id!, r.created_at]));
    },
  });
  return { richieste: lettura.data, ignota: !lettura.data, inCaricamento: lettura.isLoading && lettura.failureCount === 0, errore: lettura.isError || (!lettura.data && lettura.failureCount > 0) };
}

/** Lo stato da cui parte la fase di un fotovoltaico: uno solo per elenco, popup e pagina del preventivo. */
export function statoDocumentoFv(stato: string | null | undefined, inviatoIl: string | null | undefined, ignota: boolean) {
  if (stato !== "emesso") return statoDocumentoModulo(stato);
  return ignota ? "in_corso" : statoDocumentoModulo(stato, inviatoIl ? { status: "inviata", sent_at: inviatoIl } : null);
}
