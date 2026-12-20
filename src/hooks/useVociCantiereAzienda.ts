/**
 * Le scelte dell'azienda: a quale voce del conto economico del cantiere va ogni conto di costo
 * (tabella `conti_costo_voce_cantiere`, migrazione 20291223090000_conti_costo_voce_cantiere).
 *
 * Il codice va online PRIMA della tabella: finché la migrazione non è applicata PostgREST
 * risponde PGRST205 (404). Quello non è un errore da mostrare: vuol dire «nessuna scelta», e
 * il conto economico resta sulla mappa di serie. `tabellaPresente: false` spegne la tendina
 * delle impostazioni, che non avrebbe dove salvare.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { chiaveConto, mappaContoVoce, type MappaContoVoce, type VoceCantiere } from "@/lib/orders/vociCantierePerConto";

/** La riga della tabella: non è ancora nei tipi generati (si toglie il cast dopo la rigenerazione). */
export interface RigaContoVoceCantiere {
  id: string;
  company_id: string;
  conto: string;
  chiave: string;
  voce: VoceCantiere;
}

// conti_costo_voce_cantiere non è ancora in types.ts.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export const chiaveVociCantiere = (companyId: string | undefined) => ["conti-costo-voce-cantiere", companyId] as const;

/** La tabella non c'è ancora (migrazione non applicata): PGRST205, 42P01 o un 404 nudo. */
export function tabellaMancante(errore: unknown): boolean {
  const e = (errore ?? {}) as { code?: unknown; status?: unknown; message?: unknown };
  if (e.code === "PGRST205" || e.code === "42P01" || e.status === 404) return true;
  return typeof e.message === "string" && /conti_costo_voce_cantiere/.test(e.message) && /schema cache|does not exist/i.test(e.message);
}

export interface VociCantiereAzienda {
  righe: RigaContoVoceCantiere[];
  mappa: MappaContoVoce;
  tabellaPresente: boolean;
}

const VUOTE: VociCantiereAzienda = { righe: [], mappa: new Map(), tabellaPresente: false };

/** Legge le righe; senza tabella torna «nessuna scelta» invece di un errore. */
export async function leggiVociCantiere(companyId: string): Promise<VociCantiereAzienda> {
  const { data, error } = await db.from("conti_costo_voce_cantiere").select("id, company_id, conto, chiave, voce").eq("company_id", companyId).order("chiave");
  if (error) {
    if (tabellaMancante(error)) return VUOTE;
    throw error;
  }
  const righe = (data ?? []) as RigaContoVoceCantiere[];
  return { righe, mappa: mappaContoVoce(righe), tabellaPresente: true };
}

export function useVociCantiereAzienda(companyIdScelto?: string | null) {
  const { effectiveCompany } = useAuth();
  const companyId = companyIdScelto ?? effectiveCompany?.id;
  const query = useQuery({
    queryKey: chiaveVociCantiere(companyId),
    enabled: !!companyId,
    staleTime: 5 * 60_000,
    // La tabella mancante non si riprova: tornerebbe uguale.
    retry: (n, e) => !tabellaMancante(e) && n < 2,
    queryFn: () => leggiVociCantiere(companyId!),
  });
  const dati = query.data ?? VUOTE;
  return { ...dati, isLoading: query.isLoading, isError: query.isError, refetch: query.refetch };
}

/**
 * Salva la scelta di un conto. `voce: null` = torna alla proposta di serie (la riga si toglie):
 * la tabella tiene solo ciò che l'azienda ha cambiato.
 */
export function useSalvaVoceCantiere(companyId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ conto, voce }: { conto: string; voce: VoceCantiere | null }) => {
      if (!companyId) throw new Error("Azienda non selezionata");
      const chiave = chiaveConto(conto);
      if (!chiave) throw new Error("Conto senza nome");
      if (voce == null) {
        const { error } = await db.from("conti_costo_voce_cantiere").delete().eq("company_id", companyId).eq("chiave", chiave);
        if (error) throw error;
        return;
      }
      const { error } = await db.from("conti_costo_voce_cantiere")
        .upsert({ company_id: companyId, conto, voce }, { onConflict: "company_id,chiave" })
        .select("id");
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["conti-costo-voce-cantiere"] });
    },
  });
}
