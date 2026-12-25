// src/hooks/useModelliFasi.ts
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { userErrorMessage } from "@/lib/userErrorMessage";
import { assemblaModelli, type ModelloFasi, type ModelloPerServer, type PayloadModello } from "@/lib/orders/modelliFasi";

// Le tabelle non sono ancora nei tipi generati: cast localizzato.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

interface ModelliAzienda {
  modelli: ModelloFasi[];
  /** I modelli di partenza sono già stati fatti suoi dall'azienda. */
  inizializzati: boolean;
  /** La lettura è andata a buon fine (le tabelle ci sono): senza, si offrono i modelli di partenza e non si tenta nulla. */
  disponibile: boolean;
}
const NESSUNO: ModelliAzienda = { modelli: [], inizializzati: false, disponibile: false };

export const chiaveModelliFasi = (companyId: string | undefined) => ["modelli-fasi", companyId] as const;

/**
 * Messaggi in italiano per gli errori che l'utente può causare. `cosa` dice che cosa non si può modificare: i modelli
 * (predefinito) o, per le regole della pagina, «queste impostazioni».
 */
export function messaggioModello(e: unknown, cosa = "i modelli di fasi"): string {
  const err = e as { code?: string; message?: string } | null;
  if (err?.code === "23505") return "Esiste già un modello con questo nome.";
  if (err?.code === "42501") return `Non hai il permesso di modificare ${cosa}.`;
  // I controlli del database (nome mancante, nessuna fase, scelta non valida…) rispondono già in italiano: si leggono così.
  if (err?.code === "22023" || err?.code === "P0002") return err.message || "Controlla i dati e riprova.";
  // Tutto il resto (rete, sessione scaduta, errori interni) non arriva al titolare con il suo testo tecnico.
  return userErrorMessage(e);
}

/** I modelli di fasi dell'azienda. `abilitato`: chi li mostra solo in una finestra li chiede quando la finestra serve. */
export function useModelliFasi(abilitato = true) {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const qc = useQueryClient();
  const t = useT();

  const query = useQuery({
    queryKey: chiaveModelliFasi(companyId),
    enabled: !!companyId && abilitato,
    staleTime: 60_000,
    queryFn: async (): Promise<ModelliAzienda> => {
      // Una lettura fallita deve restare distinguibile dall'assenza di modelli.
        const [m, f, s, impostazioni] = await Promise.all([
          db.from("work_phase_templates").select("id, name, hint, position, template_scope").eq("company_id", companyId!).order("position"),
          db.from("work_phase_template_phases").select("id, template_id, name, position").eq("company_id", companyId!).order("position"),
          db.from("work_phase_template_subphases").select("id, template_phase_id, name, position, peso, giorni, in_parallelo").eq("company_id", companyId!).order("position"),
          db.from("company_fasi_settings").select("modelli_inizializzati").eq("company_id", companyId!).maybeSingle(),
        ]);
        for (const r of [m, f, s, impostazioni]) if (r.error) throw r.error;
        return {
          modelli: assemblaModelli(m.data ?? [], f.data ?? [], s.data ?? []),
          inizializzati: Boolean(impostazioni.data?.modelli_inizializzati),
          disponibile: true,
        };
    },
  });

  const riparti = () => qc.invalidateQueries({ queryKey: chiaveModelliFasi(companyId) });
  const onError = (e: unknown) => toast.error(t(messaggioModello(e)));

  const salva = useMutation({
    mutationFn: async (modello: PayloadModello): Promise<string> => {
      if (!companyId) throw new Error("Azienda non disponibile");
      const { data, error } = await db.rpc("salva_modello_fasi", { p_company_id: companyId, p_modello: modello });
      if (error) throw error;
      return data as string;
    },
    onSuccess: riparti,
    onError,
  });

  const elimina = useMutation({
    mutationFn: async (id: string) => {
      if (!companyId) throw new Error("Azienda non disponibile");
      const { error } = await db.rpc("elimina_modello_fasi", { p_company_id: companyId, p_id: id });
      if (error) throw error;
    },
    onSuccess: riparti,
    onError,
  });

  // I modelli di partenza diventano dell'azienda (una volta), o si rimettono quelli che mancano.
  const inizializza = useMutation({
    mutationFn: async ({ modelli, soloMancanti }: { modelli: ModelloPerServer[]; soloMancanti: boolean }): Promise<number> => {
      if (!companyId) throw new Error("Azienda non disponibile");
      const { data, error } = await db.rpc("inizializza_modelli_fasi", {
        p_company_id: companyId, p_modelli: modelli, p_solo_mancanti: soloMancanti,
      });
      if (error) throw error;
      return Number(data) || 0;
    },
    onSuccess: riparti,
    onError,
  });

  return {
    modelli: query.data?.modelli ?? NESSUNO.modelli,
    inizializzati: query.data?.inizializzati ?? false,
    disponibile: query.data?.disponibile ?? false,
    isLoading: query.isLoading,
    isError: query.isError,
    refetch: query.refetch,
    salva, elimina, inizializza,
  };
}
