/** Google Drive dell'azienda: stato della copia, cartelle scelte, collegamento. Le chiavi non passano mai dal browser. */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { supabase } from "@/integrations/supabase/client";
import type { CartellaCliente } from "@/lib/driveClienti";

export interface StatoGoogleDrive {
  disponibile: boolean; collegato: boolean; stato?: "collegato" | "da_ricollegare"; email?: string | null; escluse?: CartellaCliente[];
  totale?: number; copiati?: number; con_errore?: number; ultimo_giro?: string | null; ultima_copia_dati?: string | null; errore?: string | null; radice?: string | null;
}
const db = supabase as unknown as { rpc: (n: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string; code?: string } | null }> };

export function useGoogleDrive(abilitato: boolean) {
  const company = useEffectiveCompanyId();
  return useQuery({
    queryKey: ["google-drive", company],
    enabled: abilitato && !!company,
    queryFn: async (): Promise<StatoGoogleDrive> => {
      const { data, error } = await db.rpc("google_drive_stato", { p_company: company });
      // Il database non ha ancora questa parte: per chi guarda è «non ancora attivo», non un errore.
      if (error?.code === "PGRST202") return { disponibile: false, collegato: false };
      if (error) throw new Error(error.message);
      return data as StatoGoogleDrive;
    },
    retry: false,
    staleTime: 15_000,
    // Finché copia, il numero sale da solo.
    refetchInterval: (q) => (q.state.data?.stato === "collegato" && (q.state.data.copiati ?? 0) < (q.state.data.totale ?? 0) ? 30_000 : false),
  });
}

export function useAzioniGoogleDrive() {
  const company = useEffectiveCompanyId();
  const qc = useQueryClient();
  const aggiorna = () => qc.invalidateQueries({ queryKey: ["google-drive", company] });
  const chiama = async (nome: string, args: Record<string, unknown> = {}) => {
    const { error } = await db.rpc(nome, { p_company: company, ...args });
    if (error) throw new Error(error.message);
  };
  return {
    aggiorna,
    scegli: useMutation({ mutationFn: (escluse: string[]) => chiama("google_drive_scegli", { p_escluse: escluse }), onSuccess: aggiorna }),
    scollega: useMutation({ mutationFn: () => chiama("google_drive_scollega"), onSuccess: aggiorna }),
    collega: useMutation({
      mutationFn: async () => {
        // La finestra si apre subito, dentro al clic: dopo l'attesa il browser la bloccherebbe.
        const finestra = window.open("about:blank", "google-drive", "width=520,height=680");
        if (!finestra) throw new Error("Il browser ha bloccato la finestra di Google: consenti i popup e riprova.");
        const { data, error } = await supabase.functions.invoke("google-drive?action=start", { method: "POST" });
        const url = (data as { url?: string } | null)?.url;
        if (error || !url) {
          finestra.close();
          const corpo = await (error as { context?: Response } | null)?.context?.json?.().catch((): null => null) as { error?: string } | null;
          throw new Error(corpo?.error ?? "Google non risponde: riprova tra qualche minuto.");
        }
        finestra.location.href = url;
      },
    }),
  };
}
