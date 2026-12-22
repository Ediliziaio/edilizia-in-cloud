import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { dopoDecisione } from "@/hooks/useRichieste";
import { supabase } from "@/integrations/supabase/client";
import { riduciFoto } from "@/lib/commesse/riduciFoto";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";
import type { AssenzaCollega } from "@/lib/personale/richieste";
import type { HrRichiesta, RichiestaTipo } from "@/types/hr";

/**
 * Altre date, responsabili, documenti e orari delle rettifiche. Vivono tutti nella migrazione 20291231090000: finché
 * non è nel database `disponibile` è falso, i comandi nuovi non si mostrano e tutto resta come prima.
 */
export type RegoleRichieste = { responsabile_ufficio: boolean; responsabile_squadra: boolean };
const COME_OGGI: RegoleRichieste = { responsabile_ufficio: false, responsabile_squadra: false };

type Rpc = { rpc: (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { code?: string; message: string } | null }> };
const chiama = async (fn: string, args?: Record<string, unknown>) => {
  const { data, error } = await (supabase as unknown as Rpc).rpc(fn, args);
  if (error) throw error;
  return data;
};

/** Le regole le legge solo chi gestisce il personale; agli altri serve sapere se le funzioni ci sono. */
export function useRegoleRichieste(companyId: string | null | undefined) {
  const { data } = useQuery({
    queryKey: ["hr-richieste-regole", companyId],
    enabled: !!companyId,
    staleTime: 10 * 60 * 1000,
    retry: false,
    queryFn: async (): Promise<{ disponibile: boolean; regole: RegoleRichieste }> => {
      const { data: riga, error } = await supabase.from("hr_richieste_regole" as never)
        .select("responsabile_ufficio, responsabile_squadra").eq("company_id", companyId!).maybeSingle();
      if (error && ["42P01", "PGRST205"].includes(error.code)) return { disponibile: false, regole: COME_OGGI };
      if (error) throw error;
      return { disponibile: true, regole: (riga as RegoleRichieste | null) ?? COME_OGGI };
    },
  });
  return { disponibile: !!data?.disponibile, regole: data?.regole ?? COME_OGGI };
}

export function useSalvaRegoleRichieste(companyId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (regole: RegoleRichieste) => {
      const { error } = await supabase.from("hr_richieste_regole" as never)
        .upsert({ company_id: companyId, ...regole, updated_at: new Date().toISOString() } as never, { onConflict: "company_id" });
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Scelta salvata"); return qc.invalidateQueries({ queryKey: ["hr-richieste-regole", companyId] }); },
    onError: (e) => toast.error(messaggioErrore(e, "Scelta non salvata. Riprova.")),
  });
}

const aggiornaTutto = (qc: ReturnType<typeof useQueryClient>) => {
  dopoDecisione(qc);
  void qc.invalidateQueries({ queryKey: ["campo-mie-richieste"] });
};

export function useProponiDate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (p: { id: string; dal: string; al: string; nota: string }) =>
      chiama("hr_richiesta_proponi_date", { p_id: p.id, p_dal: p.dal, p_al: p.al, p_nota: p.nota.trim() || null }),
    onSuccess: () => { aggiornaTutto(qc); toast.success("Date proposte. Ti avvisiamo quando risponde."); },
    onError: (e) => { aggiornaTutto(qc); toast.error(messaggioErrore(e, "Date non inviate. Riprova.")); },
  });
}

export function useRispondiProposta() {
  const t = useT();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (p: { id: string; accetta: boolean; dal: string; al: string }) =>
      chiama("hr_richiesta_rispondi_proposta", { p_id: p.id, p_accetta: p.accetta, p_dal: p.dal, p_al: p.al }),
    onSuccess: (_e, { accetta }) => { aggiornaTutto(qc); toast.success(accetta ? t("Date accettate: richiesta approvata") : t("Risposta inviata")); },
    onError: (e) => { aggiornaTutto(qc); toast.error(messaggioErrore(e, t("Risposta non inviata. Riprova."))); },
  });
}

export type RichiestaDaDecidere = Pick<HrRichiesta, "id" | "data_inizio" | "data_fine" | "ore_richieste" | "motivo" | "rettifica_entrata" | "rettifica_uscita" | "proposta_stato" | "proposta_inizio" | "proposta_fine" | "created_at"> & {
  nome: string; tipo: RichiestaTipo; riservato: boolean; assenti: AssenzaCollega[];
};

/** Le richieste che spettano a chi è responsabile. Vuoto per tutti gli altri, amministratori compresi. */
export function useRichiesteDaDecidere(companyId: string | null | undefined) {
  const { disponibile } = useRegoleRichieste(companyId);
  return useQuery({
    queryKey: ["hr-richieste-da-decidere", companyId],
    enabled: disponibile,
    staleTime: 30 * 1000,
    queryFn: async () => ((await chiama("hr_richieste_da_decidere")) ?? []) as RichiestaDaDecidere[],
  });
}

// ── Documenti ──────────────────────────────────────────────────────────────
const ARCHIVIO = "hr-richieste";
const ESTENSIONE: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };
export const FILE_AMMESSI = "image/*,application/pdf";

type ConAllegato = Pick<HrRichiesta, "id" | "company_id" | "profilo_id">;

/** Solo i file dell'archivio delle richieste: un percorso di altra provenienza non si apre. */
export const haDocumento = (r: Pick<HrRichiesta, "company_id" | "profilo_id" | "allegato_url">) =>
  !!r.profilo_id && !!r.allegato_url?.startsWith(`${r.company_id}/${r.profilo_id}/`);

export async function allegaDocumento(r: ConAllegato, originale: File) {
  const { file } = await riduciFoto(originale);
  const estensione = ESTENSIONE[file.type];
  if (!estensione) throw new Error("Scegli una foto o un PDF");
  if (file.size > 10 * 1024 * 1024) throw new Error("Il file supera 10 MB");
  const percorso = `${r.company_id}/${r.profilo_id}/${crypto.randomUUID()}.${estensione}`;
  const { error } = await supabase.storage.from(ARCHIVIO).upload(percorso, file, { contentType: file.type });
  if (error) throw new Error("Documento non caricato. Riprova.");
  await chiama("hr_richiesta_allega", { p_id: r.id, p_percorso: percorso });
}

export function useAllegaDocumento() {
  const t = useT();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ richiesta, file }: { richiesta: ConAllegato; file: File }) => allegaDocumento(richiesta, file),
    onSuccess: () => toast.success(t("Documento caricato")),
    onError: (e) => toast.error(t(messaggioErrore(e, "Documento non caricato. Riprova."))),
    onSettled: () => aggiornaTutto(qc),
  });
}

export async function apriDocumento(percorso: string) {
  // La finestra si apre subito, sul tocco: dopo un'attesa i telefoni la bloccano.
  const finestra = window.open("", "_blank");
  const { data, error } = await supabase.storage.from(ARCHIVIO).createSignedUrl(percorso, 300);
  if (error || !data?.signedUrl) { finestra?.close(); toast.error("Documento non disponibile"); return; }
  (finestra ?? window).location.assign(data.signedUrl);
}
