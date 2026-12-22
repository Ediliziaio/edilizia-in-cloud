/**
 * Chiudere l'intervento di una visita programmata cambiando solo lo stato non dice
 * alla ricorrenza che la visita è stata fatta: la scadenza resta ferma e la
 * manutenzione risulta in ritardo. La firma del tecnico lo fa già da sé
 * (`firma_visita`); qui lo si propone a chi chiude dall'ufficio.
 */
import type { QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { TICKET_STATI_CHIUSI } from "@/types/tickets";

/** Stati con cui l'intervento è finito davvero: un annullato non è una visita fatta. */
const FATTI = ["risolto", "chiuso", "da_fatturare"];

export const chiudeUnaVisita = (prima: string | null | undefined, dopo: unknown): boolean =>
  typeof dopo === "string" && FATTI.includes(dopo)
  && !!prima && !FATTI.includes(prima) && !TICKET_STATI_CHIUSI.includes(prima as never);

export interface VisitaChiusa { id: string; piano: string; impianto: string; data: string }

interface RigaVisita {
  id: string; created_at: string; data_intervento_prevista: string | null; data_intervento_effettiva: string | null;
  piano: { id: string; impianto_id: string | null; ultima_esecuzione: string | null; attivo: boolean | null } | null;
}

const giorno = (d: string | Date) => new Date(d).toLocaleDateString("en-CA", { timeZone: "Europe/Rome" });

/**
 * Il giorno in cui si è andati, da cui si conta la scadenza dopo. Chi chiude dall'ufficio lo fa
 * spesso giorni dopo e la data effettiva diventa «adesso»: in quel caso vale la data prevista.
 */
export function giornoDellaVisita(r: { data_intervento_prevista: string | null; data_intervento_effettiva: string | null }): string {
  const oggi = giorno(new Date());
  const effettiva = r.data_intervento_effettiva ? giorno(r.data_intervento_effettiva) : oggi;
  const prevista = r.data_intervento_prevista ? giorno(r.data_intervento_prevista) : null;
  if (effettiva >= oggi) return prevista && prevista < oggi ? prevista : oggi;
  return effettiva;
}

/** Le visite programmate fra questi interventi che la ricorrenza non sa ancora fatte. */
export async function visiteDaSegnare(companyId: string, ids: string[]): Promise<VisitaChiusa[]> {
  if (!ids.length) return [];
  // I tipi generati non hanno ancora il legame fra intervento e ricorrenza.
  const campi: string = "id, created_at, data_intervento_prevista, data_intervento_effettiva, piano:piani_manutenzione!tickets_piano_visita_id_fkey(id, impianto_id, ultima_esecuzione, attivo)";
  const { data, error } = await supabase
    .from("tickets")
    .select(campi)
    .eq("company_id", companyId)
    .not("piano_visita_id", "is", null)
    .in("id", ids);
  if (error) throw error;
  const righe = (data ?? []) as unknown as RigaVisita[];
  return righe.flatMap((r): VisitaChiusa[] => {
    const p = r.piano;
    if (!p?.impianto_id || p.attivo === false) return [];
    // Già segnata a mano dopo la nascita dell'intervento: non si propone due volte.
    if (p.ultima_esecuzione && p.ultima_esecuzione >= r.created_at.slice(0, 10)) return [];
    return [{ id: r.id, piano: p.id, impianto: p.impianto_id, data: giornoDellaVisita(r) }];
  });
}

export async function proponiVisitaFatta({ companyId, ids, t, queryClient }: {
  companyId: string; ids: string[]; t: (s: string) => string; queryClient: QueryClient;
}): Promise<void> {
  const visite = await visiteDaSegnare(companyId, ids).catch((): VisitaChiusa[] => []);
  if (!visite.length) return;
  const segna = async () => {
    // L'id dell'operazione è quello dell'intervento: un secondo tocco non segna due visite.
    const esiti = await Promise.all(visite.map((v) => supabase.rpc("manutenzione_registra_esecuzione", {
      p_piano_id: v.piano, p_impianto_id: v.impianto, p_operazione: v.id, p_data: v.data, p_esito: "ok",
    })));
    for (const chiave of ["esecuzioni-impianto", "piani-impianto", "piani-attivi", "cal-manutenzioni", "visite-pianificate"]) {
      void queryClient.invalidateQueries({ queryKey: [chiave] });
    }
    if (esiti.some((e) => e.error)) toast.error(t("Visita non segnata: aprila da Manutenzioni e riprova."));
    else toast.success(t("Visita segnata: la prossima scadenza è aggiornata."));
  };
  toast(t("Era una visita programmata. La segno come fatta?"), {
    description: t("Così si aggiorna la prossima scadenza."),
    duration: 20_000,
    action: { label: t("Segna fatta"), onClick: () => void segna() },
  });
}
