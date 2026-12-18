import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { retryAuthorizedRead } from "@/lib/retryAuthorizedRead";
import type { Collegamento, DatiCommerciale } from "@/lib/agenzia/commerciale";
import type { DatiPercorso, ModoPercorso } from "@/lib/agenzia/kpi";
import type { GiornoSpesa } from "@/lib/agenzia/spesaBudget";
import type { AttivitaAgenzia, CampagnaClienti, DatiReport, IoAgenzia, Marchio, PaginaLead, PersonaAgenzia, ReportSalvato, SchedaCliente } from "@/lib/agenzia/lavoro";

// Le funzioni agenzia_* non sono ancora nei tipi generati dal database.
async function chiama<T>(funzione: string, argomenti: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(funzione as never, argomenti as never);
  if (error) throw error;
  return data as T;
}

/** La funzione non c'è (ancora) su questo database: PostgREST risponde PGRST202. */
export const funzioneAssente = (e: unknown) => (e as { code?: string } | null)?.code === "PGRST202";

/**
 * Prima con gli argomenti nuovi; se il database ha ancora la firma vecchia (proposta SQL non
 * applicata), di nuovo con quelli vecchi. Così la pagina funziona prima e dopo.
 */
export async function chiamaConRipiego<T>(funzione: string, argomenti: Record<string, unknown>, ripiego?: Record<string, unknown>): Promise<T> {
  try {
    return await chiama<T>(funzione, argomenti);
  } catch (e) {
    if (ripiego && funzioneAssente(e)) return chiama<T>(funzione, ripiego);
    throw e;
  }
}
function useLettura<T>(chiave: unknown[], funzione: string, argomenti: Record<string, unknown> = {}, opzioni: { attivo?: boolean; tieni?: boolean } = {}) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["agenzia", funzione, user?.id, ...chiave], enabled: !!user?.id && (opzioni.attivo ?? true), staleTime: 60_000, retry: retryAuthorizedRead,
    placeholderData: opzioni.tieni ? keepPreviousData : undefined, queryFn: () => chiama<T>(funzione, argomenti),
  });
}

export interface FiltriLead { dal: string; al: string; azienda: string; stato: string; canale: string; cerca: string }
const argomentiLead = (f: FiltriLead, limite: number, salta: number) =>
  ({ p_dal: f.dal, p_al: f.al, p_azienda: f.azienda || null, p_stato: f.stato || null, p_canale: f.canale || null, p_cerca: f.cerca || null, p_limite: limite, p_salta: salta });
export const useLeadAgenzia = (f: FiltriLead, limite: number, salta: number) => useLettura<PaginaLead>([f, limite, salta], "agenzia_lead", argomentiLead(f, limite, salta), { tieni: true });
export const leggiLead = (f: FiltriLead, limite: number) => chiama<PaginaLead>("agenzia_lead", argomentiLead(f, limite, 0));

export const useCampagneClienti = (dal: string, al: string) => useLettura<CampagnaClienti[]>([dal, al], "agenzia_campagne_clienti", { p_dal: dal, p_al: al });
export const useCommerciale = (dal: string, al: string) => useLettura<DatiCommerciale>([dal, al], "agenzia_commerciale", { p_dal: dal, p_al: al }, { tieni: true });
export const useCollegamenti = () => useLettura<Collegamento[]>([], "agenzia_collegamenti");
export const useSchedeClienti = (mese: string) => useLettura<SchedaCliente[]>([mese], "agenzia_schede", { p_mese: mese });
export const usePersoneAgenzia = () => useLettura<PersonaAgenzia[]>([], "agenzia_persone");
export const useAttivitaAgenzia = (fatte = false) => useLettura<AttivitaAgenzia[]>([fatte], "agenzia_attivita_elenco", { p_fatte: fatte });
export const useDatiReport = (azienda: string, dal: string, al: string, attivo: boolean) => useLettura<DatiReport>([azienda, dal, al], "agenzia_report_dati", { p_azienda: azienda, p_dal: dal, p_al: al }, { attivo });
export const useReportSalvati = (azienda: string | null, attivo = true) => useLettura<ReportSalvato[]>([azienda], "agenzia_report_elenco", { p_azienda: azienda }, { attivo });
export const useReportSalvato = (id: string) => useLettura<{ id: string; company_id: string; dal: string; al: string; commento: string; salvato_il: string; dati: DatiReport }>([id], "agenzia_report_apri", { p_id: id });
export const useIoAgenzia = () => useLettura<IoAgenzia>([], "agenzia_io");
/** La spesa giorno per giorno (proposta 20291221120000): null finché il database non ha la funzione. */
export function useSpesaGiorni(azienda: string, dal: string, al: string, attivo: boolean) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["agenzia", "agenzia_spesa_giorni", user?.id, azienda, dal, al], enabled: !!user?.id && !!azienda && attivo, staleTime: 60_000, retry: retryAuthorizedRead,
    queryFn: async () => {
      try { return await chiama<GiornoSpesa[]>("agenzia_spesa_giorni", { p_azienda: azienda, p_dal: dal, p_al: al }); }
      catch (e) { if (funzioneAssente(e)) return null; throw e; }
    },
  });
}
export function useMarchio() {
  const q = useLettura<Marchio[]>([], "agenzia_marchio");
  return { ...q, marchio: q.data?.[0] ?? null };
}

/** Scrive e rilegge: gli errori si dicono qui, chi chiama sa solo se è riuscito. */
export function useScriviAgenzia() {
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: ({ funzione, argomenti, ripiego }: { funzione: string; argomenti: Record<string, unknown>; ripiego?: Record<string, unknown> }) => chiamaConRipiego<unknown>(funzione, argomenti, ripiego),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["agenzia"] }),
  });
  async function scrivi<T = unknown>(funzione: string, argomenti: Record<string, unknown>, ripiego?: Record<string, unknown>): Promise<{ ok: true; esito: T } | { ok: false }> {
    try {
      return { ok: true, esito: (await m.mutateAsync({ funzione, argomenti, ripiego })) as T };
    } catch (e) {
      const codice = (e as { code?: string } | null)?.code;
      toast.error(codice === "PGRST202" ? "Questa funzione non è ancora attiva su questo ambiente." : messaggioErrore(e, "Non salvato. Riprova."));
      return { ok: false };
    }
  }
  return { scrivi, inCorso: m.isPending };
}
export const usePercorso = (azienda: string, dal: string, al: string, modo: ModoPercorso, finestra: number) =>
  useLettura<DatiPercorso>([azienda, dal, al, modo, finestra], "agenzia_percorso", { p_azienda: azienda, p_dal: dal, p_al: al, p_modo: modo, p_finestra: finestra }, { attivo: !!azienda, tieni: true });
