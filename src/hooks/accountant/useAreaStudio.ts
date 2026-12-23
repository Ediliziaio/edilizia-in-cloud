/** Letture e scritture dell'area dello studio. Il server ricontrolla ogni volta studio, ruolo e delega attiva. */
import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useAccountantCompanies, useAccountantFirm } from "./useAccountantPortalData";
import { retryAuthorizedRead } from "@/lib/retryAuthorizedRead";
import { erroreStudio } from "@/lib/commercialista/erroreStudio";
import type { ClienteStudio, CollegaStudio } from "@/lib/commercialista/clientiStudio";
import { GIORNI_INDIETRO, GIORNI_STORICO, giorniDa, unisciScadenze, type RigaScadenza } from "@/lib/commercialista/scadenzarioStudio";
import type { RigaChiusura } from "@/lib/commercialista/chiusuraPeriodo";
import type { RigaBancaStudio, RigaMessaggiStudio } from "@/lib/commercialista/oggiStudio";
import type { RigaPerimetro, RigaRevisione } from "@/lib/commercialista/revisioneMese";
import type { MeseCliente, RigaScaduto } from "@/lib/commercialista/schedaCliente";
import type { ReportSalvato, RigaFascia } from "@/lib/commercialista/reportTitolare";

async function chiama<T>(nome: string, argomenti: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(nome as never, argomenti as never);
  if (error) throw error;
  return data as T;
}

/**
 * Lascia nel registro dello studio una riga per ogni azienda esportata (proposta 20300119104000). Non blocca mai il file:
 * se la funzione non c'è ancora o la scrittura fallisce, l'esportazione resta valida e l'errore finisce in console.
 */
export async function registraEsportazione(studio: string, aziende: string[], dal: string, al: string, cosa: string[]) {
  if (!aziende.length) return;
  try {
    await chiama("studio_registra_esportazione", { p_studio: studio, p_aziende: aziende, p_dal: dal, p_al: al, p_cosa: cosa });
  } catch (e) {
    console.warn("Registro dell'esportazione non scritto", e);
  }
}

/** Righe per pagina: PostgREST ne restituisce al massimo 1000 per chiamata, il resto lo taceva. */
export const PAGINA_STUDIO = 1000;
const PAGINE_MASSIME = 20;

/**
 * Legge un elenco intero, una pagina alla volta. Le funzioni dello studio restituiscono le righe sempre nello stesso
 * ordine a dati fermi; una pagina più corta delle altre chiude la lettura. Il client finto delle prove non ha
 * `range`: lì si legge in un colpo solo.
 */
export async function leggiTutte<T>(nome: string, argomenti: Record<string, unknown>): Promise<T[]> {
  const prima = supabase.rpc(nome as never, argomenti as never) as unknown as { range?: (da: number, a: number) => PromiseLike<{ data: unknown; error: unknown }> } & PromiseLike<{ data: unknown; error: unknown }>;
  if (typeof prima.range !== "function") {
    const { data, error } = await prima;
    if (error) throw error;
    return (data as T[] | null) ?? [];
  }
  const tutte: T[] = [];
  for (let pagina = 0; pagina < PAGINE_MASSIME; pagina++) {
    const q = pagina === 0 ? prima : (supabase.rpc(nome as never, argomenti as never) as unknown as typeof prima);
    const { data, error } = await q.range!(pagina * PAGINA_STUDIO, (pagina + 1) * PAGINA_STUDIO - 1);
    if (error) throw error;
    const righe = (data as T[] | null) ?? [];
    tutte.push(...righe);
    if (righe.length < PAGINA_STUDIO) return tutte;
  }
  console.warn(`${nome}: oltre ${PAGINE_MASSIME * PAGINA_STUDIO} righe, l'elenco è troncato`);
  return tutte;
}

function useLettura<T>(nome: string, argomenti: Record<string, unknown>, attiva = true) {
  const { user } = useAuth();
  const { data: firm } = useAccountantFirm();
  return useQuery({
    queryKey: ["accountant", "area", firm?.id, user?.id, nome, argomenti],
    enabled: attiva && !!user?.id && !!firm?.id,
    staleTime: 30_000,
    retry: retryAuthorizedRead,
    queryFn: () => leggiTutte<T>(nome, { p_studio: firm!.id, ...argomenti }),
  });
}

/** I colleghi e cosa può fare chi guarda. Finché non si sa, non può niente. */
export function useStudioColleghi() {
  const q = useLettura<CollegaStudio>("studio_colleghi", {});
  const io = q.data?.find((c) => c.sono_io);
  // «I miei»: i miei e quelli di chi sostituisco oggi. Stabile fra un render e l'altro (va nelle dipendenze dei memo).
  const chiave = io ? [io.user_id, ...(io.sostituisce ?? [])].join(",") : "";
  const miei = useMemo(() => (chiave ? chiave.split(",") : undefined), [chiave]);
  return {
    ...q, io, miei, colleghi: q.data ?? [],
    /** A chi si può dare un lavoro: i lettori consultano e basta. */
    incaricabili: (q.data ?? []).filter((c) => c.ruolo !== "viewer"),
    puoScrivere: !!io && io.ruolo !== "viewer",
    puoAssegnare: io?.ruolo === "owner" || io?.ruolo === "admin",
  };
}

type RigaCliente = Pick<ClienteStudio, "company_id" | "responsabile" | "nota" | "iva_periodicita" | "iva_regime">;
/** I clienti con delega attiva, in ordine alfabetico, con responsabile e nota dello studio. */
export function useStudioClienti() {
  const righe = useLettura<RigaCliente>("studio_elenco_clienti", {});
  const deleghe = useAccountantCompanies();
  const clienti = useMemo(() => {
    const nomi = new Map((deleghe.data ?? []).map((a) => [a.company_id, a.company]));
    return (righe.data ?? []).map((r): ClienteStudio => ({ ...r, nome: nomi.get(r.company_id)?.name ?? "Azienda", piva: nomi.get(r.company_id)?.vat_number ?? null, citta: nomi.get(r.company_id)?.legal_city ?? null }))
      .sort((a, b) => a.nome.localeCompare(b.nome, "it"));
  }, [righe.data, deleghe.data]);
  return { clienti, isPending: righe.isPending || deleghe.isPending, isError: righe.isError || deleghe.isError, error: righe.error ?? deleghe.error,
    refetch: () => { void righe.refetch(); void deleghe.refetch(); } };
}

export function useScadenzarioStudio(dal: string, al: string) {
  const elenco = useStudioClienti();
  // Le voci scritte e ancora aperte si leggono fino a un anno indietro (il server accetta al massimo 800 giorni).
  const storico = giorniDa(dal, -(GIORNI_STORICO - GIORNI_INDIETRO)), limite = giorniDa(al, -800);
  const vistaDal = storico < dal ? (storico > limite ? storico : limite) : dal;
  const righe = useLettura<RigaScadenza>("studio_scadenze", { p_dal: vistaDal, p_al: al });
  const voci = useMemo(() => (righe.data ? unisciScadenze(elenco.clienti, righe.data, dal, al, vistaDal) : []), [elenco.clienti, righe.data, dal, al, vistaDal]);
  return { voci, clienti: elenco.clienti, isPending: elenco.isPending || righe.isPending, isError: elenco.isError || righe.isError, error: elenco.error ?? righe.error,
    refetch: () => { elenco.refetch(); void righe.refetch(); } };
}

/** La funzione non è ancora sul database: chi legge nasconde la parte invece di segnalare un errore fisso. */
const funzioneAssente = (e: unknown) => { const codice = (e as { code?: string } | null)?.code; return codice === "PGRST202" || codice === "42883"; };

/**
 * Movimenti bancari da lavorare per cliente. `assente`: la funzione non è ancora sul database (proposta in
 * supabase/migrations/20300119094000): chi legge nasconde la categoria invece di segnalare un errore fisso.
 */
export function useMovimentiDaRiconciliare(al?: string) {
  const q = useLettura<RigaBancaStudio>("studio_movimenti_da_riconciliare", al ? { p_al: al } : {});
  return { ...q, assente: funzioneAssente(q.error) };
}

/** Messaggi con l'impresa (proposta 20300119102000): non sono le note interne, l'impresa li legge. */
export interface MessaggioStudio { id: string; da_studio: boolean; autore: string; mio: boolean; testo: string; creato_il: string; letto_il: string | null }
export function useMessaggiCliente(azienda: string | undefined) {
  const q = useLettura<MessaggioStudio>("studio_messaggi_cliente", { p_azienda: azienda }, !!azienda);
  return { ...q, assente: funzioneAssente(q.error) };
}
/** Colleghi disattivati, per riattivarli (proposta 20300119105000). Li legge solo chi può assegnare il lavoro. */
export interface CollegaDisattivato { user_id: string; nome: string; ruolo: string }
export function useColleghiDisattivati(attiva: boolean) {
  const q = useLettura<CollegaDisattivato>("studio_colleghi_disattivati", {}, attiva);
  return { ...q, assente: funzioneAssente(q.error) };
}
export function useMessaggiDaLeggere() {
  const q = useLettura<RigaMessaggiStudio>("studio_messaggi_da_leggere", {});
  return { ...q, assente: funzioneAssente(q.error) };
}

/** Percorsi d'ingresso (proposta 20300119103000): richieste di collegamento e aziende create dallo studio. */
export interface RichiestaCollegamento { id: string; partita_iva: string; messaggio: string | null; chiesta_da: string; creata_il: string; scade_il: string;
  stato: "in_attesa" | "collegata" | "scaduta" | "annullata"; company_id: string | null; azienda: string | null }
export interface PresaInCarico { company_id: string; azienda: string; email_titolare: string | null; creata_il: string;
  invito_esito: "senza_email" | "inviato" | "utente_esistente" | "errore" | "utente_altra_azienda"; invito_il: string | null; invito_errore: string | null;
  tentativi: number; titolare_attivo: boolean; delega_confermata_il: string | null; livello: string }
export function useRichiesteCollegamento() {
  const q = useLettura<RichiestaCollegamento>("studio_richieste_collegamento", {});
  return { ...q, assente: funzioneAssente(q.error) };
}
export function usePreseInCarico() {
  const q = useLettura<PresaInCarico>("studio_prese_in_carico", {});
  return { ...q, assente: funzioneAssente(q.error) };
}

/** Team: sostituzioni e carico di lavoro di ognuno (proposta 20300119101000). */
export interface Sostituzione { id: string; assente: string; sostituto: string; dal: string; al: string; motivo: string | null; creata_da: string | null; creata_il: string }
export interface CaricoCollega { user_id: string; clienti: number; attivita_aperte: number; attivita_in_ritardo: number; controlli_aperti: number }
export function useSostituzioni() {
  const q = useLettura<Sostituzione>("studio_sostituzioni", {});
  return { ...q, assente: funzioneAssente(q.error) };
}
export function useCaricoColleghi(dal: string, al: string) {
  const q = useLettura<CaricoCollega>("studio_carico_colleghi", { p_dal: dal, p_al: al });
  return { ...q, assente: funzioneAssente(q.error) };
}

/** Il report salvato per un cliente e periodo, e i crediti e debiti scaduti per fascia (proposta 20300119100000). */
export function useReportCliente(azienda: string | undefined, dal: string, al: string) {
  const q = useLettura<ReportSalvato>("studio_report_cliente", { p_azienda: azienda, p_dal: dal, p_al: al }, !!azienda);
  return { ...q, assente: funzioneAssente(q.error) };
}
export function useScadutiFasce(azienda: string | undefined) {
  const q = useLettura<RigaFascia>("studio_cliente_scaduti_fasce", { p_azienda: azienda }, !!azienda);
  return { ...q, assente: funzioneAssente(q.error) };
}

/** I controlli fuori incarico di ogni cliente (proposta in supabase/migrations/20300119095000). */
export function usePerimetroClienti() {
  const q = useLettura<RigaPerimetro>("studio_perimetro_clienti", {});
  return { ...q, assente: funzioneAssente(q.error) };
}

/** I controlli della revisione del periodo (proposta in supabase/migrations/20300119095000). */
export function useRevisione(dal: string, al: string) {
  const q = useLettura<RigaRevisione>("studio_revisione_controlli", { p_dal: dal, p_al: al });
  return { ...q, assente: funzioneAssente(q.error) };
}

export const useChiusure = (dal: string, al: string) => useLettura<RigaChiusura>("studio_chiusura_periodo", { p_dal: dal, p_al: al });
export const useAndamentoCliente = (azienda: string | undefined, anno: number) => useLettura<MeseCliente>("studio_cliente_andamento", { p_azienda: azienda, p_anno: anno }, !!azienda);
export const useScadutiCliente = (azienda: string | undefined) => useLettura<RigaScaduto>("studio_cliente_scaduti", { p_azienda: azienda }, !!azienda);

/** Una scrittura dello studio: rilegge le pagine dell'area e dice a parole cosa non è andato. */
export function useAzioneStudio(nome: "studio_assegna_clienti" | "studio_nota_cliente" | "studio_segna_scadenze" | "studio_crea_attivita" | "studio_elimina_attivita" | "studio_salva_chiusura" | "studio_salva_controllo" | "studio_revisione_sollecitata" | "studio_perimetro_cliente" | "studio_report_salva" | "studio_report_consegnato"
  | "studio_crea_sostituzione" | "studio_annulla_sostituzione" | "studio_passa_lavoro" | "studio_disattiva_collega" | "studio_riattiva_collega"
  | "studio_scrivi_messaggio" | "studio_messaggi_letti" | "studio_chiedi_collegamento" | "studio_annulla_collegamento") {
  const qc = useQueryClient();
  const { data: firm } = useAccountantFirm();
  return useMutation({
    mutationFn: async (argomenti: Record<string, unknown>) => {
      if (!firm?.id) throw new Error("Studio non disponibile");
      return chiama<unknown>(nome, { p_studio: firm.id, ...argomenti });
    },
    onError: (e) => { toast.error(erroreStudio(e)); },
    // Anche dopo un errore: se un collega ha cambiato la riga, si vede com'è adesso.
    onSettled: () => qc.invalidateQueries({ queryKey: ["accountant", "area", firm?.id] }),
  });
}
